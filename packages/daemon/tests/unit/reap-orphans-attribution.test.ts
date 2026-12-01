/**
 * 082 FR-019, SC-007 — clean-up of leftovers ends only processes attributable to an earlier throng component of the
 * same account: another application's terminal host and another account's processes are left alone, throng's own end.
 *
 * Layer: unit — the pure selection over a process snapshot and the ledger of shells throng started.
 */
import { describe, expect, it } from 'vitest';
import { findOrphans, type ProcInfo } from '../../src/reap-orphans.js';
import { createRecordingPtyHost, OwnedShellLedger } from '../../src/owned-shell-ledger.js';
import type { IPtyHost, PtyHandle } from '@throng/core';

const proc = (over: Partial<ProcInfo> & Pick<ProcInfo, 'pid'>): ProcInfo => ({
  ppid: 1,
  name: 'conhost.exe',
  createdMs: 1000,
  commandLine: 'conhost.exe --headless --width 80',
  sameAccount: true,
  ...over,
});

const shell = (pid: number, ppid: number, createdMs: number): ProcInfo =>
  proc({ pid, ppid, createdMs, name: 'pwsh.exe', commandLine: 'pwsh.exe' });

describe('which leftover processes are throng’s to end', () => {
  it('ends a terminal host whose shell throng started', () => {
    const host = proc({ pid: 50 });
    const child = shell(60, 50, 1100);
    expect(findOrphans([host, child], 999, [{ pid: 60, at: 1200 }])).toEqual([50]);
  });

  it('ends a terminal host whose shell is its SIBLING, as ConPTY builds them (both children of the dead daemon)', () => {
    const host = proc({ pid: 50, ppid: 7, createdMs: 1000 });
    const sibling = shell(60, 7, 1100);
    expect(findOrphans([host, sibling], 999, [{ pid: 60, at: 1200 }])).toEqual([50]);
  });

  it('leaves a host alone whose parent is shared with a recorded shell that began long before it', () => {
    const host = proc({ pid: 50, ppid: 7, createdMs: 900_000 });
    const sibling = shell(60, 7, 1100);
    expect(findOrphans([host, sibling], 999, [{ pid: 60, at: 1200 }])).toEqual([]);
  });

  it('leaves another application’s terminal host alone', () => {
    const host = proc({ pid: 50 });
    const child = shell(60, 50, 1100);
    expect(findOrphans([host, child], 999, [])).toEqual([]);
  });

  it('does not take a host over because a recorded process number was reused later', () => {
    const host = proc({ pid: 50 });
    const child = shell(60, 50, 900_000);
    expect(findOrphans([host, child], 999, [{ pid: 60, at: 1200 }])).toEqual([]);
  });

  it('leaves another account’s processes alone, even when they look like throng’s', () => {
    const host = proc({ pid: 50, sameAccount: false });
    const child = shell(60, 50, 1100);
    const agent = proc({ pid: 70, name: 'node.exe', commandLine: 'node pty-agent-entry.js', sameAccount: false });
    expect(findOrphans([host, child, agent], 999, [{ pid: 60, at: 1200 }])).toEqual([]);
  });

  it('still ends throng’s own orphaned agent', () => {
    const agent = proc({ pid: 70, name: 'node.exe', commandLine: 'node pty-agent-entry.js' });
    expect(findOrphans([agent], 999, [])).toEqual([70]);
  });
});

describe('the record of shells throng started', () => {
  const handle = (pid: number): PtyHandle => ({ pid }) as PtyHandle;

  it('records a shell when it starts and drops it when it ends', () => {
    let exit: (() => void) | undefined;
    const host = {
      start: () => handle(60),
      onExit: (_h: PtyHandle, cb: () => void) => {
        exit = cb;
        return () => undefined;
      },
    } as unknown as IPtyHost;
    const ledger = new OwnedShellLedger(undefined, () => 5000);
    createRecordingPtyHost(host, ledger).start({} as never);
    expect(ledger.entries()).toEqual([{ pid: 60, at: 5000 }]);
    exit?.();
    expect(ledger.entries()).toEqual([]);
  });

  it('records the shell\u2019s OS pid, not the agent\u2019s own key for it, once the agent reports it', () => {
    let started: ((osPid: number) => void) | undefined;
    let exit: (() => void) | undefined;
    const host = {
      start: () => handle(2), // the agent's key
      onShellStarted: (_h: PtyHandle, cb: (osPid: number) => void) => {
        started = cb;
        return () => undefined;
      },
      onExit: (_h: PtyHandle, cb: () => void) => {
        exit = cb;
        return () => undefined;
      },
    } as unknown as IPtyHost;
    const ledger = new OwnedShellLedger(undefined, () => 5000);
    createRecordingPtyHost(host, ledger).start({} as never);
    expect(ledger.entries()).toEqual([]);
    started?.(4321);
    expect(ledger.entries()).toEqual([{ pid: 4321, at: 5000 }]);
    exit?.();
    expect(ledger.entries()).toEqual([]);
  });

  it('survives a restart of the background component', () => {
    const store = new Map<string, string>();
    const io = { read: () => store.get('f'), write: (text: string) => void store.set('f', text) };
    new OwnedShellLedger(io, () => 7).record(61);
    expect(new OwnedShellLedger(io, () => 8).entries()).toEqual([{ pid: 61, at: 7 }]);
  });
});
