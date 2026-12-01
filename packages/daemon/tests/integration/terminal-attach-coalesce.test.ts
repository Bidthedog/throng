/**
 * 082 FR-037, SC-017 — overlapping start requests for one panel produce exactly one shell with every requester attached to
 * it, including a retry that arrives while the first still waits for the project folder; the folder lock is taken once.
 *
 * Layer: integration — the real service, router and lock manager over a fake terminal host; the overlap is only
 * observable through the whole attach path, with the lock held back so the requests genuinely overlap.
 */
import { describe, expect, it } from 'vitest';
import type { IPtyHost, PtyExit, PtyHandle, PtyStartOptions } from '@throng/core';
import { RpcRouter } from '../../src/rpc-router.js';
import { TerminalEvents } from '../../src/terminal-events.js';
import { TerminalLockManager } from '../../src/terminal-lock-manager.js';
import { TerminalService } from '../../src/terminal-service.js';

class FakePtyHost implements IPtyHost {
  readonly started: PtyStartOptions[] = [];
  private nextPid = 1000;
  start(opts: PtyStartOptions): PtyHandle {
    this.started.push(opts);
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
  onExit(_h: PtyHandle, _cb: (e: PtyExit) => void): () => void {
    return () => {};
  }
  async probeChildPids(): Promise<number[]> {
    return [];
  }
}

function setup() {
  const host = new FakePtyHost();
  let acquires = 0;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const lock = {
    acquire: async () => {
      acquires += 1;
      await gate; // the project folder is not available yet
      return { path: 'x' };
    },
    release: async () => {},
  };
  const service = new TerminalService(host, new TerminalEvents(), new TerminalLockManager(lock), { isElevated: () => false });
  const router = new RpcRouter();
  service.register(router);
  let id = 0;
  const attach = (params: object) =>
    router.handle({ jsonrpc: '2.0', id: (id += 1), method: 'terminal.attach', params }) as Promise<{ result?: { status?: string; sessionId?: number } }>;
  return { host, attach, open, acquires: () => acquires };
}

const params = { panelId: 'p1', projectId: 'proj', cols: 80, rows: 24, launch: { file: '/bin/sh', args: [], cwd: '/proj' } };

describe('overlapping attaches for one panel', () => {
  it('give one shell, one folder lock, and the same session to every requester', async () => {
    const { host, attach, open, acquires } = setup();

    const first = attach(params);
    const retry = attach(params); // arrives while the first still waits for the folder
    const third = attach({ ...params, cols: 100 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    open();
    const [a, b, c] = await Promise.all([first, retry, third]);

    expect(host.started).toHaveLength(1);
    expect(acquires()).toBe(1);
    expect(a.result?.status).toBe('running');
    expect(b.result?.sessionId).toBe(a.result?.sessionId);
    expect(c.result?.sessionId).toBe(a.result?.sessionId);
  });

  it('lets a retry start afresh when the first request failed', async () => {
    const host = new FakePtyHost();
    let attempt = 0;
    const lock = {
      acquire: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('folder unavailable');
        return { path: 'x' };
      },
      release: async () => {},
    };
    const service = new TerminalService(host, new TerminalEvents(), new TerminalLockManager(lock), { isElevated: () => false });
    const router = new RpcRouter();
    service.register(router);
    const ask = (id: number) => router.handle({ jsonrpc: '2.0', id, method: 'terminal.attach', params }) as Promise<{ result?: { status?: string }; error?: unknown }>;

    const first = ask(1);
    const retry = ask(2);
    const [a, b] = await Promise.all([first, retry]);
    expect(a.error).toBeDefined();
    expect(b.result?.status).toBe('running');
    expect(host.started).toHaveLength(1);
  });
});
