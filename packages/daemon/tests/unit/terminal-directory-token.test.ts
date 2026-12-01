import { describe, it, expect, vi, afterEach } from 'vitest';
import type { IPtyHost, PtyStartOptions, PtyHandle } from '@throng/core';
import { TerminalService } from '../../src/terminal-service.js';
import { TerminalEvents } from '../../src/terminal-events.js';
import { TerminalLockManager } from '../../src/terminal-lock-manager.js';
import { RpcRouter } from '../../src/rpc-router.js';

/**
 * 082 FR-008, review P2 — the directory report token belongs to the running shell, so it lives with the daemon's session:
 * set at spawn, returned on every attach. A UI that restarts and re-attaches gets the token its shell still prints.
 *
 * Layer: unit — the service over a recording pty host.
 */
class RecordingPtyHost implements IPtyHost {
  private nextPid = 1000;
  start(_opts: PtyStartOptions): PtyHandle {
    return { pid: this.nextPid++ };
  }
  write(): void {}
  resize(): void {}
  async end(): Promise<void> {}
  async forceEnd(): Promise<{ survivors: never[] }> {
    return { survivors: [] };
  }
  onData(): () => void {
    return () => {};
  }
  listChildProcesses(): { pid: number; commandLine: string }[] {
    return [];
  }
  onExit(): () => void {
    return () => {};
  }
  async probeChildPids(): Promise<number[]> {
    return [];
  }
}

const noopLock = { acquire: async () => ({ path: 'x' }), release: async () => {} };
const launch = { file: '/bin/sh', args: [], cwd: '/proj' };

function makeAttach() {
  vi.useFakeTimers();
  const service = new TerminalService(new RecordingPtyHost(), new TerminalEvents(), new TerminalLockManager(noopLock), { isElevated: () => false });
  const router = new RpcRouter();
  service.register(router);
  return async (params: Record<string, unknown>): Promise<{ directoryToken?: string }> =>
    ((await router.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'terminal.attach',
      params: { panelId: 'p1', projectId: 'proj', viewId: 'A', cols: 100, rows: 30, launch, ...params },
    })) as { result: { directoryToken?: string } }).result;
}

afterEach(() => vi.useRealTimers());

describe('the directory report token of a session', () => {
  it('is the one the spawn was given, and every later attach is told that one, not its own candidate', async () => {
    const attach = makeAttach();
    expect((await attach({ directoryToken: 'first' })).directoryToken).toBe('first');
    // A restarted UI mints a new candidate; the running shell still prints the old token.
    expect((await attach({ directoryToken: 'second', viewId: 'B' })).directoryToken).toBe('first');
  });
});
