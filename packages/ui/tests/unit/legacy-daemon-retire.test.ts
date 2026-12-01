/**
 * 082 FR-026, T244 — after an upgrade, the previous release's daemon may still be listening on the endpoint named from the
 * user name. When that peer is confirmed as this account's, it is retired once; any other is left alone.
 *
 * Layer: unit — real local endpoints with injected names; the process end is injected.
 */
import { createServer, type Server } from 'node:net';
import { rmSync } from 'node:fs';
import { socketDir, socketIn } from '../../../platform-node/tests/support/test-sockets.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IEndpointSecurity } from '@throng/core';
import { DaemonPeerGate } from '../../src/main/daemon-peer-gate.js';
import { retireLegacyDaemon, retireLegacyDaemonOnce } from '../../src/main/daemon-lifecycle.js';

let dir: string;
let server: Server | undefined;
beforeEach(() => {
  dir = socketDir('throng-legacy-');
});
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const security = (confirmed: boolean): IEndpointSecurity => ({
  createOwnerOnly: () => ({ begin: () => undefined, end: () => undefined }),
  confirmPeerIsCurrentUser: async () => confirmed,
});

/** A daemon of the previous release: answers `health.ping` with its pid until it is asked to stop, then closes. */
async function serveOldDaemon(address: string, pid: number): Promise<{ stop: () => Promise<void> }> {
  server = createServer((socket) => {
    socket.setEncoding('utf8');
    socket.on('data', () => socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { status: 'ok', pid, buildId: 'old' } })}\n`));
  });
  await new Promise<void>((resolve) => server!.listen(address, resolve));
  return { stop: () => new Promise<void>((resolve) => server!.close(() => ((server = undefined), resolve()))) };
}

describe('the previous release’s daemon', () => {
  it('is retired when it answers on the old name and is confirmed as this account’s', async () => {
    const address = socketIn(dir, 'old.sock');
    const old = await serveOldDaemon(address, 4242);
    const kill = vi.fn((pid: number) => void old.stop().then(() => pid));
    const retired = await retireLegacyDaemon(
      { pipeName: address, gate: new DaemonPeerGate(security(true), () => address) },
      { kill, log: () => undefined, freeWaitMs: 2000 },
    );
    expect(retired).toBe(true);
    expect(kill).toHaveBeenCalledWith(4242);
  });

  it('is probed once per process: a later start asks nothing (T244 review)', async () => {
    const check = vi.fn(async () => 'absent' as const);
    const endpoint = { pipeName: socketIn(dir, 'once.sock'), gate: { check } };
    await retireLegacyDaemonOnce(endpoint);
    await retireLegacyDaemonOnce(endpoint);
    await retireLegacyDaemonOnce(endpoint);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('is left alone when nothing answers on the old name', async () => {
    const address = socketIn(dir, 'none.sock');
    const kill = vi.fn();
    expect(await retireLegacyDaemon({ pipeName: address, gate: new DaemonPeerGate(security(true), () => address) }, { kill })).toBe(false);
    expect(kill).not.toHaveBeenCalled();
  });

  it('is left alone, and sent nothing, when the peer is not confirmed as this account', async () => {
    const address = socketIn(dir, 'theirs.sock');
    await serveOldDaemon(address, 777);
    const kill = vi.fn();
    const raised = vi.fn();
    expect(await retireLegacyDaemon({ pipeName: address, gate: new DaemonPeerGate(security(false), () => address, undefined, raised) }, { kill })).toBe(false);
    expect(kill).not.toHaveBeenCalled();
  });
});
