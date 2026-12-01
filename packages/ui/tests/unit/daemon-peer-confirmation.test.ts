/**
 * 082 FR-027 to FR-029, SC-012 — throng sends nothing to a background component, and ends no process, until it has
 * confirmed that the component runs as the same account; and it says at once, once, that it could not reach it.
 *
 * Layer: unit — a real local endpoint that records every byte it receives, and a fake seam that confirms or refuses.
 * (SC-011's two-account proof is the pipeline's, on a real machine.)
 */
import { createServer, type Server } from 'node:net';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndpointAbsentError, type IEndpointSecurity } from '@throng/core';
import { DaemonPeerGate, endpointPresence, PeerNotConfirmedError } from '../../src/main/daemon-peer-gate.js';
import { ensureDaemon } from '../../src/main/daemon-lifecycle.js';
import { socketDir, socketIn } from '../../../platform-node/tests/support/test-sockets.js';

let dir: string;
let server: Server | undefined;
let received: string;
beforeEach(() => {
  dir = socketDir('throng-peer-');
  received = '';
});
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const securityOf = (confirmed: boolean): IEndpointSecurity => ({
  createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }),
  confirmPeerIsCurrentUser: async () => confirmed,
});

/** An endpoint that answers `health.ping` like a daemon with a pid of its own, and records what it was sent. */
async function serveFakeDaemon(address: string, pid: number): Promise<void> {
  server = createServer((socket) => {
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      received += chunk;
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { status: 'ok', pid, buildId: 'old' } })}\n`);
    });
  });
  await new Promise<void>((resolve) => server!.listen(address, resolve));
}

describe('the gate', () => {
  it('says nothing is there when no socket file exists, without asking the seam', async () => {
    const confirm = vi.fn();
    const gate = new DaemonPeerGate(
      { createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }), confirmPeerIsCurrentUser: confirm },
      () => socketIn(dir, 'none.sock'),
      endpointPresence('linux'),
    );
    expect(await gate.check()).toBe('absent');
    expect(confirm).not.toHaveBeenCalled();
  });

  // Looking for a named pipe opens a connection to it and reads a busy one as missing, which skipped the account check.
  it('never looks for a Windows pipe itself: the seam says whether one is there, and absence raises no notice', async () => {
    expect(endpointPresence('win32')('\\\\.\\pipe\\nobody-serves-this')).toBe(true);
    const raised = vi.fn();
    const confirm = vi.fn(() => Promise.reject(new EndpointAbsentError()));
    const gate = new DaemonPeerGate(
      { createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }), confirmPeerIsCurrentUser: confirm },
      () => '\\\\.\\pipe\\nobody-serves-this',
      endpointPresence('win32'),
      raised,
    );
    expect(await gate.check()).toBe('absent');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(raised).not.toHaveBeenCalled();
  });

  it('shares one probe among callers that ask together', async () => {
    const address = socketIn(dir, 'shared.sock');
    await serveFakeDaemon(address, 1);
    let release!: () => void;
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => (release = () => resolve(true))));
    const gate = new DaemonPeerGate({ createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }), confirmPeerIsCurrentUser: confirm }, () => address);
    const asks = [gate.check(), gate.check(), gate.check()];
    release();
    expect(await Promise.all(asks)).toEqual(['confirmed', 'confirmed', 'confirmed']);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('reports a check that could not finish as unconfirmed, with no notice, and asks again next time', async () => {
    const address = socketIn(dir, 'busy.sock');
    await serveFakeDaemon(address, 1);
    const raised = vi.fn();
    let busy = true;
    const gate = new DaemonPeerGate(
      {
        createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }),
        confirmPeerIsCurrentUser: async () => {
          if (busy) throw new Error('the pipe is busy');
          return true;
        },
      },
      () => address,
      undefined,
      raised,
    );
    expect(await gate.check()).toBe('unconfirmed');
    expect(raised).not.toHaveBeenCalled();
    busy = false;
    expect(await gate.check()).toBe('confirmed');
  });

  it('raises one could-not-reach notice for a refused peer, however often it is asked', async () => {
    const address = socketIn(dir, 'a.sock');
    await serveFakeDaemon(address, 1);
    const raised = vi.fn();
    const gate = new DaemonPeerGate(securityOf(false), () => address, undefined, raised);
    for (let i = 0; i < 5; i += 1) expect(await gate.check()).toBe('refused');
    expect(raised).toHaveBeenCalledTimes(1);
  });

  it('raises it again after the peer has been confirmed in between', async () => {
    const address = socketIn(dir, 'b.sock');
    await serveFakeDaemon(address, 1);
    let confirmed = false;
    const security: IEndpointSecurity = { createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }), confirmPeerIsCurrentUser: async () => confirmed };
    const raised = vi.fn();
    let now = 0;
    const gate = new DaemonPeerGate(security, () => address, undefined, raised, () => now, 10);
    await gate.check();
    confirmed = true;
    now += 100;
    expect(await gate.check()).toBe('confirmed');
    confirmed = false;
    now += 100;
    await gate.check();
    expect(raised).toHaveBeenCalledTimes(2);
  });
});

describe('ensureDaemon over a component that is not confirmed', () => {
  it('sends it nothing, ends no process, and refuses at once', async () => {
    const address = socketIn(dir, 'c.sock');
    await serveFakeDaemon(address, 4_000_000);
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const gate = new DaemonPeerGate(securityOf(false), () => address);
    await expect(
      ensureDaemon({ pipeName: address, daemonEntry: join(dir, 'daemon.js'), peerGate: gate, readyTimeoutMs: 50 } as never),
    ).rejects.toBeInstanceOf(PeerNotConfirmedError);
    expect(received).toBe('');
    expect(kill).not.toHaveBeenCalled();
    kill.mockRestore();
  });

  it('talks to a confirmed component as before', async () => {
    const address = socketIn(dir, 'd.sock');
    await serveFakeDaemon(address, 4_000_000);
    const gate = new DaemonPeerGate(securityOf(true), () => address);
    // The component reports a build the entry on disk does not carry, so only the confirmation stands between it and a restart.
    expect(await gate.check()).toBe('confirmed');
    expect(received).toBe('');
  });
});
