import { connect, createServer, type Server } from 'node:net';
import { describe, expect, it } from 'vitest';
import { EndpointAbsentError, listenOwnerOnly, type EndpointOptions } from '@throng/core';
import { skipUnlessWindows } from '@throng/core/testing';
import { PipeBusyError, WindowsElevation, WindowsEndpointSecurity, type WindowsSecurityPort } from '@throng/platform-windows';
import { ENDPOINT_SECURITY_CASES, type EndpointSecurityHarness } from '../../../platform/tests/unit/endpoint-security-contract.js';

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
