/**
 * #860 hand test — the daemon link monitor: what it tells the windows, when it asks the daemon itself, and that it
 * refuses calls only while the daemon cannot be reached.
 */
import { describe, expect, it } from 'vitest';
import type { DaemonLinkState, DaemonStatus } from '@throng/core';
import { DaemonLinkMonitor } from '../../src/main/daemon-link-monitor.js';

function rig(status: DaemonStatus = 'running') {
  let now = 0;
  const told: DaemonLinkState[] = [];
  const asked: number[] = [];
  let answer: 'answered' | 'failed' = 'answered';
  let pid = 42;
  const monitor: DaemonLinkMonitor = new DaemonLinkMonitor({
    status: () => status,
    broadcast: (s) => told.push(s),
    heartbeat: async () => {
      asked.push(now);
      const id = monitor.sent();
      monitor.settled(id, answer);
      return answer === 'answered' ? { pid } : {};
    },
    now: () => now,
    idleMs: 2000,
    downMs: 750,
  });
  return {
    monitor,
    told,
    asked,
    at: (t: number) => (now = t),
    answer: (a: 'answered' | 'failed') => (answer = a),
    answersWithPid: (p: number) => (pid = p),
    setStatus: (s: DaemonStatus) => (status = s),
  };
}

describe('daemon link monitor', () => {
  it('turns yellow while a call waits past the slow mark, then green when the next answers quickly', () => {
    const r = rig();
    const id = r.monitor.sent();
    r.at(1200);
    r.monitor.tick();
    expect(r.told.at(-1)?.link).toBe('degraded');
    r.monitor.settled(id, 'answered');
    const quick = r.monitor.sent();
    r.at(1210);
    r.monitor.settled(quick, 'answered');
    expect(r.told.at(-1)?.link).toBe('connected');
  });

  it('turns red on a failed call, refuses calls, and calls a running process hung', () => {
    const r = rig();
    const id = r.monitor.sent();
    r.at(2000);
    r.monitor.settled(id, 'failed');
    expect(r.told.at(-1)).toEqual({ link: 'unreachable', hung: true });
    expect(r.monitor.refuses()).toBe(true);
  });

  it('asks the daemon after a quiet spell, sooner while it is red, and goes green when it answers', async () => {
    const r = rig();
    r.at(1999);
    r.monitor.tick();
    expect(r.asked).toEqual([]);
    r.at(2000);
    r.answer('failed');
    r.monitor.tick();
    await Promise.resolve();
    expect(r.asked).toEqual([2000]);
    expect(r.monitor.current().link).toBe('unreachable');
    r.at(2749);
    r.monitor.tick();
    expect(r.asked).toHaveLength(1);
    r.at(2750);
    r.answer('answered');
    r.monitor.tick();
    await Promise.resolve();
    expect(r.asked).toEqual([2000, 2750]);
    expect(r.monitor.current().link).toBe('connected');
    expect(r.monitor.refuses()).toBe(false);
    expect(r.monitor.pid()).toBe(42);
  });

  it.each([0, -1, 1.5, Number.NaN, process.pid])('keeps no process id a restart must not end: %s', async (pid) => {
    const r = rig();
    r.answersWithPid(pid);
    r.at(2000);
    r.monitor.tick();
    await Promise.resolve();
    expect(r.asked).toHaveLength(1);
    expect(r.monitor.pid()).toBeNull();
  });

  it('forgets the old daemon’s process id once a restart has started a new one', async () => {
    const r = rig();
    r.at(2000);
    r.monitor.tick();
    await Promise.resolve();
    expect(r.monitor.pid()).toBe(42);
    r.setStatus('restarting');
    r.monitor.statusChanged();
    expect(r.monitor.pid()).toBe(42);
    r.setStatus('running');
    r.monitor.statusChanged();
    expect(r.monitor.pid()).toBeNull();
  });

  it('follows the daemon process when it stops', () => {
    const r = rig();
    r.setStatus('stopped');
    r.monitor.statusChanged();
    expect(r.told.at(-1)).toEqual({ link: 'unreachable', hung: false });
  });

  it('tells the windows only when the link changes', () => {
    const r = rig();
    const a = r.monitor.sent();
    r.monitor.settled(a, 'answered');
    const b = r.monitor.sent();
    r.monitor.settled(b, 'answered');
    expect(r.told).toEqual([]);
  });
});
