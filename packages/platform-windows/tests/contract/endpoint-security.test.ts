import { connect, createServer, type Server } from 'node:net';
import { describe, expect, it } from 'vitest';
import { EndpointAbsentError, listenOwnerOnly, type EndpointOptions } from '@throng/core';
import { skipUnlessWindows } from '@throng/core/testing';
import { PipeBusyError, WindowsElevation, WindowsEndpointSecurity, type WindowsSecurityPort } from '@throng/platform-windows';
import { ENDPOINT_SECURITY_CASES, type EndpointSecurityHarness } from '../../../platform/tests/unit/endpoint-security-contract.js';
import { describeEndpoint, exchangeAsNormalRights, PROBE_PING, PROBE_PONG } from './restricted-client.js';

// Layer: contract — the shared endpoint contract over a real named pipe; the other identity is a port that
// reports every server as another account's.
describe.skipIf(skipUnlessWindows('named pipes and their access lists are Windows ones'))('Windows EndpointSecurity', () => {
  let count = 0;
  const harness: EndpointSecurityHarness = {
    current: () => new WindowsEndpointSecurity(),
    other: () => new WindowsEndpointSecurity({ restrictNewObjectsToCurrentUser: () => () => undefined, pipeServerIsCurrentUser: () => false }),
    newAddress: () => `\\\\.\\pipe\\throng-test-${process.pid}-${++count}`,
    cleanup: () => undefined,
  };
  for (const { name, run } of ENDPOINT_SECURITY_CASES) it(name, () => run(harness));

  // UI main builds three of these (the composition root, the instance guard, the restart path). koffi's types are
  // process-wide, so binding them per instance made the second construction throw "Duplicate type name".
  it('lets several instances in one process each make an owner-only endpoint', async () => {
    for (const security of [new WindowsEndpointSecurity(), new WindowsEndpointSecurity(), new WindowsEndpointSecurity()]) {
      const address = harness.newAddress();
      const server = await serve(security, address);
      try {
        expect(await reach(address)).toBe('hello\n');
        expect(await security.confirmPeerIsCurrentUser(address)).toBe(true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  it.skipIf(!new WindowsElevation().isElevated())('makes an administrators-only endpoint that an elevated process reaches', async () => {
    const security = new WindowsEndpointSecurity();
    const address = harness.newAddress();
    const server = await serve(security, address, { elevatedClientsOnly: true });
    try {
      expect(await reach(address)).toBe('hello\n');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  /*
   * #880 — what a normal-rights process of the same account can do with an endpoint. An endpoint owned by the user gives
   * it full control, so it can send requests: the first case, and what an elevated background component's pipe allowed
   * whenever the user owned it. The client is this account's own token with Administrators deny-only, as UAC gives a
   * normal launch; the runner has UAC off, so the test makes that token itself.
   */
  describe.skipIf(!new WindowsElevation().isElevated())('from a normal-rights process of the same account', () => {
    /** The client's exchange with an echo server made with `options`, and the pipe's owner and access list for a failure. */
    async function exchange(options?: EndpointOptions): Promise<{ outcome: string; endpoint: string }> {
      const address = harness.newAddress();
      const server = createServer((socket) => {
        socket.setEncoding('utf8');
        socket.on('data', (text: string) => {
          if (text.includes(PROBE_PING)) socket.end(`${PROBE_PONG}\n`);
        });
        socket.on('error', () => undefined); // the description below opens and drops a connection of its own
      });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        listenOwnerOnly(new WindowsEndpointSecurity(), server, address, () => resolve(), options);
      });
      try {
        const endpoint = describeEndpoint(address);
        console.log(`#880 ${options?.elevatedClientsOnly === true ? 'elevated-only' : 'current-user'} endpoint: ${endpoint}`);
        return { outcome: await exchangeAsNormalRights(address), endpoint };
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }

    it('sends a request to an endpoint made for the current user', async () => {
      const { outcome, endpoint } = await exchange();
      // Owned by the user (the runner's built-in Administrator token) the client has full control; owned by Administrators
      // (a UAC-elevated developer machine) it may only read. Either way the client itself must have run.
      if (/pipe O:S-1-5-21-/.test(endpoint)) expect(outcome, endpoint).toBe('answered');
      else expect(['answered', 'refused', 'no answer'], `${outcome}; ${endpoint}`).toContain(outcome);
    });

    /*
     * A pipe Node makes takes the named pipe default access list, whatever the token's default DACL says: full control to
     * SYSTEM, Administrators and the owner, read to Everyone. So the client may still open it for reading; what it must not
     * do is send a request. The endpoint is owned by Administrators for that, which also makes this runner, whose
     * built-in Administrator token would otherwise own it as the user, behave as a UAC-elevated throng does.
     */
    it('cannot send a request to an endpoint made for elevated clients only', async () => {
      const { outcome, endpoint } = await exchange({ elevatedClientsOnly: true });
      expect(['refused', 'no answer'], `${outcome}; ${endpoint}`).toContain(outcome);
      if (endpoint.includes('pipe O:')) expect(endpoint).toContain('pipe O:BA');
    });
  });
});

function serve(security: WindowsEndpointSecurity, address: string, options?: EndpointOptions): Promise<Server> {
  const server = createServer((socket) => socket.end('hello\n'));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    listenOwnerOnly(security, server, address, () => resolve(server), options);
  });
}

function reach(address: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(address);
    let text = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => (text += chunk));
    socket.on('end', () => resolve(text));
    socket.on('error', reject);
  });
}

// Layer: unit-sized, kept here with the contract it supports — the rules over a fake port.
describe('Windows EndpointSecurity rules', () => {
  const port = (log: string[]): WindowsSecurityPort => ({
    restrictNewObjectsToCurrentUser: () => {
      log.push('restricted');
      return () => log.push('restored');
    },
    pipeServerIsCurrentUser: () => true,
  });

  it('narrows the default access list for the creation and puts it back, once', () => {
    const log: string[] = [];
    const scope = new WindowsEndpointSecurity(port(log)).createOwnerOnly('\\\\.\\pipe\\x');
    scope.begin();
    scope.end();
    scope.end();
    expect(log).toEqual(['restricted', 'restored']);
  });

  it('does not call a pipe that stayed busy refused: the confirmation fails to complete instead', async () => {
    const busy: WindowsSecurityPort = { restrictNewObjectsToCurrentUser: () => () => undefined, pipeServerIsCurrentUser: () => { throw new PipeBusyError(); } };
    await expect(new WindowsEndpointSecurity(busy).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).rejects.toBeInstanceOf(PipeBusyError);
  });

  it('reports a pipe that does not exist as absent, not refused', async () => {
    const missing: WindowsSecurityPort = { restrictNewObjectsToCurrentUser: () => () => undefined, pipeServerIsCurrentUser: () => { throw new EndpointAbsentError(); } };
    await expect(new WindowsEndpointSecurity(missing).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).rejects.toBeInstanceOf(EndpointAbsentError);
  });

  it('does not confirm a peer when the port cannot tell', async () => {
    const failing: WindowsSecurityPort = { restrictNewObjectsToCurrentUser: () => () => undefined, pipeServerIsCurrentUser: () => { throw new Error('no access'); } };
    expect(await new WindowsEndpointSecurity(failing).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).toBe(false);
  });
});
