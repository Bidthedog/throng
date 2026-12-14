import { connect, createServer, type Server, type Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { EndpointAbsentError, listenOwnerOnly, type EndpointOptions } from '@throng/core';
import { skipUnlessWindows } from '@throng/core/testing';
import { PipeBusyError, WindowsElevation, WindowsEndpointSecurity, type WindowsSecurityPort } from '@throng/platform-windows';
import { ENDPOINT_SECURITY_CASES, type EndpointSecurityHarness } from '../../../platform/tests/unit/endpoint-security-contract.js';
import { describeEndpoint, exchangeAsNormalRights, openForReadingAsAnotherIdentity, PROBE_PING, PROBE_PONG } from './restricted-client.js';

/** The parts of a fake port that make and protect nothing. */
const INERT = { ownNewObjects: () => () => undefined, protectPipe: () => undefined } satisfies Partial<WindowsSecurityPort>;

// Layer: contract — the shared endpoint contract over a real named pipe; the other identity is a port that
// reports every server as another account's.
describe.skipIf(skipUnlessWindows('named pipes and their access lists are Windows ones'))('Windows EndpointSecurity', () => {
  let count = 0;
  const harness: EndpointSecurityHarness = {
    current: () => new WindowsEndpointSecurity(),
    other: () => new WindowsEndpointSecurity({ ...INERT, pipeServerIsCurrentUser: () => false }),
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
      // #893: the pipe's access list grants this account full access whoever owns the pipe, at either level of rights.
      expect(outcome, endpoint).toBe('answered');
    });

    /*
     * The pipe's access list names Administrators and SYSTEM, and a normal-rights token holds Administrators deny-only, so
     * the client cannot open it. The pipe is also owned by Administrators, which makes this runner, whose built-in
     * Administrator token would otherwise own it as the user, behave as a UAC-elevated throng does.
     */
    it('cannot send a request to an endpoint made for elevated clients only', async () => {
      const { outcome, endpoint } = await exchange({ elevatedClientsOnly: true });
      // #893: the pipe's own access list names Administrators and SYSTEM only, so the client cannot open it at all.
      expect(outcome, endpoint).toBe('refused');
      if (endpoint.includes('pipe O:')) expect(endpoint).toContain('pipe O:BA');
    });
  });

  /*
   * #893 — the access list on the pipe itself. Node creates a pipe with no security descriptor, so it took the named pipe
   * default, which lets Everyone and Anonymous read it. Every instance must carry throng's own list instead, the ones libuv
   * creates as clients connect included: so the readout and the foreign open are repeated with more clients connected than
   * libuv keeps instances waiting (four).
   */
  for (const [kind, options] of [
    ['current-user', undefined],
    ['elevated-only', { elevatedClientsOnly: true }],
  ] as const) {
    it(`gives every instance of a ${kind} pipe an access list that refuses another identity, even for reading`, async () => {
      const address = harness.newAddress();
      const held: Socket[] = [];
      const server = createServer((socket) => {
        held.push(socket);
        socket.on('error', () => undefined); // the probes below open and drop connections of their own
      });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        listenOwnerOnly(new WindowsEndpointSecurity(), server, address, () => resolve(), options);
      });
      const clients: Socket[] = [];
      try {
        const readouts = [await whenFree(() => pipeAccessList(address))];
        const refusals = [await whenFree(() => openForReadingAsAnotherIdentity(address))];
        for (let n = 0; n < 6; n += 1) clients.push(await connected(address));
        readouts.push(await whenFree(() => pipeAccessList(address)));
        refusals.push(await whenFree(() => openForReadingAsAnotherIdentity(address)));
        for (const readout of readouts) {
          expect(readout, readout).toMatch(/D:P/); // protected: nothing inherited, nothing defaulted
          expect(readout, readout).not.toMatch(/;;;(WD|AN|S-1-1-0|S-1-5-7)\)/); // no Everyone, no Anonymous
          // OWNER RIGHTS caps what the owner gets implicitly, so the owner cannot widen the list
          expect(readout, readout).toMatch(/\(A;;RC;;;OW\)/);
        }
        expect(refusals, readouts.join(' | ')).toEqual(['refused', 'refused']);
      } finally {
        for (const socket of [...clients, ...held]) socket.destroy();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  }
});

/**
 * Runs a probe of the pipe again while every instance is busy (ERROR_PIPE_BUSY, 231). libuv posts the next waiting
 * instance from the event loop once a client takes one, and the probes are synchronous, so each retry yields to the
 * loop first. A probe still busy after two seconds is returned as it is, for the assertion to report.
 */
async function whenFree<T extends string>(probe: () => T): Promise<T> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const result = probe();
    if (!result.includes('error 231') || Date.now() > deadline) return result;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** The pipe's owner and access list in SDDL, from the readout that also names the server token's owner. */
function pipeAccessList(address: string): string {
  return describeEndpoint(address).split('; ').find((part) => part.startsWith('pipe ')) ?? describeEndpoint(address);
}

function connected(address: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(address, () => resolve(socket));
    socket.once('error', reject);
  });
}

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
  const port = (log: string[], protect: () => void = () => undefined): WindowsSecurityPort => ({
    ownNewObjects: () => {
      log.push('owned');
      return () => log.push('restored');
    },
    protectPipe: (address) => {
      log.push(`protected ${address}`);
      protect();
    },
    pipeServerIsCurrentUser: () => true,
  });

  /** A server that records what `listenOwnerOnly` does with it; `listening` is what it reports once `listen` returns. */
  function fakeServer(log: string[], listening: boolean): { listen(address: string, done: () => void): void; once(): void; listening: boolean; close(): void } {
    return {
      listening: false,
      listen(address) {
        log.push(`listen ${address}`);
        this.listening = listening;
      },
      once: () => undefined,
      close() {
        log.push('closed');
        this.listening = false;
      },
    };
  }

  it('sets the owner for the creation and puts it back, once', () => {
    const log: string[] = [];
    const scope = new WindowsEndpointSecurity(port(log)).createOwnerOnly('\\\\.\\pipe\\x');
    scope.begin();
    scope.end();
    scope.end();
    expect(log).toEqual(['owned', 'restored']);
  });

  // #893: the access list goes on the pipe itself, once `listen` has made it and before the loop can accept a connection.
  it('protects the pipe as soon as listen returns', () => {
    const log: string[] = [];
    listenOwnerOnly(new WindowsEndpointSecurity(port(log)), fakeServer(log, true), '\\\\.\\pipe\\x', () => log.push('served'));
    expect(log).toEqual(['owned', 'listen \\\\.\\pipe\\x', 'protected \\\\.\\pipe\\x']);
  });

  it('protects nothing when listen made no pipe, and leaves the error to the server', () => {
    const log: string[] = [];
    listenOwnerOnly(new WindowsEndpointSecurity(port(log)), fakeServer(log, false), '\\\\.\\pipe\\x', () => log.push('served'));
    expect(log).toEqual(['owned', 'listen \\\\.\\pipe\\x']);
  });

  it('closes a pipe it could not protect instead of serving it', () => {
    const log: string[] = [];
    const security = new WindowsEndpointSecurity(port(log, () => { throw new Error('no WRITE_DAC'); }));
    expect(() => listenOwnerOnly(security, fakeServer(log, true), '\\\\.\\pipe\\x', () => log.push('served'))).toThrow('no WRITE_DAC');
    expect(log).toEqual(['owned', 'listen \\\\.\\pipe\\x', 'protected \\\\.\\pipe\\x', 'closed', 'restored']);
  });

  it('does not call a pipe that stayed busy refused: the confirmation fails to complete instead', async () => {
    const busy: WindowsSecurityPort = { ...INERT, pipeServerIsCurrentUser: () => { throw new PipeBusyError(); } };
    await expect(new WindowsEndpointSecurity(busy).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).rejects.toBeInstanceOf(PipeBusyError);
  });

  it('reports a pipe that does not exist as absent, not refused', async () => {
    const missing: WindowsSecurityPort = { ...INERT, pipeServerIsCurrentUser: () => { throw new EndpointAbsentError(); } };
    await expect(new WindowsEndpointSecurity(missing).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).rejects.toBeInstanceOf(EndpointAbsentError);
  });

  it('does not confirm a peer when the port cannot tell', async () => {
    const failing: WindowsSecurityPort = { ...INERT, pipeServerIsCurrentUser: () => { throw new Error('no access'); } };
    expect(await new WindowsEndpointSecurity(failing).confirmPeerIsCurrentUser('\\\\.\\pipe\\x')).toBe(false);
  });
});
