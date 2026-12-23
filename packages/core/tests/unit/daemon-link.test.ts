/**
 * #860 hand test — the daemon link (green, yellow, red) read from the daemon's process state and its calls.
 */
import { describe, expect, it } from 'vitest';
import { DAEMON_SLOW_MS, daemonLink, daemonLinkState, initialDaemonCalls, nextDaemonCalls, type DaemonCalls } from '../../src/index.js';

const sent = (c: DaemonCalls, id: number, at: number): DaemonCalls => nextDaemonCalls(c, { type: 'sent', id, at });
const answered = (c: DaemonCalls, id: number, at: number): DaemonCalls =>
  nextDaemonCalls(c, { type: 'settled', id, at, outcome: 'answered' });
const failed = (c: DaemonCalls, id: number, at: number): DaemonCalls =>
  nextDaemonCalls(c, { type: 'settled', id, at, outcome: 'failed' });

describe('daemon link', () => {
  it('is connected with no calls, and with quick answers', () => {
    expect(daemonLink('running', initialDaemonCalls(), 0)).toBe('connected');
    const c = answered(sent(initialDaemonCalls(), 1, 0), 1, 5);
    expect(daemonLink('running', c, 10)).toBe('connected');
  });

  it('is degraded while a call waits past the slow mark, and connected again once it answers quickly', () => {
    const waiting = sent(initialDaemonCalls(), 1, 0);
    expect(daemonLink('running', waiting, DAEMON_SLOW_MS)).toBe('connected');
    expect(daemonLink('running', waiting, DAEMON_SLOW_MS + 1)).toBe('degraded');
    const slowAnswer = answered(waiting, 1, DAEMON_SLOW_MS + 300);
    expect(daemonLink('running', slowAnswer, DAEMON_SLOW_MS + 300)).toBe('degraded');
    const quick = answered(sent(slowAnswer, 2, 5000), 2, 5010);
    expect(daemonLink('running', quick, 5010)).toBe('connected');
  });

  it('is unreachable after a failed call, until any answer comes back', () => {
    const down = failed(sent(initialDaemonCalls(), 1, 0), 1, 2000);
    expect(daemonLink('running', down, 2000)).toBe('unreachable');
    const back = answered(sent(down, 2, 3000), 2, 4500);
    expect(daemonLink('running', back, 4500)).toBe('degraded');
  });

  it('is only degraded after a call that timed out and is about to be sent again', () => {
    const late = nextDaemonCalls(sent(initialDaemonCalls(), 1, 0), { type: 'settled', id: 1, at: 2000, outcome: 'late' });
    expect(daemonLink('running', late, 2000)).toBe('degraded');
    const again = nextDaemonCalls(sent(late, 2, 2000), { type: 'settled', id: 2, at: 4000, outcome: 'failed' });
    expect(daemonLink('running', again, 4000)).toBe('unreachable');
  });

  it('follows the daemon process: stopped is red, reconnecting and restarting are yellow', () => {
    const c = initialDaemonCalls();
    expect(daemonLink('stopped', c, 0)).toBe('unreachable');
    expect(daemonLink('reconnecting', c, 0)).toBe('degraded');
    expect(daemonLink('restarting', c, 0)).toBe('degraded');
  });

  it('calls a running daemon that fails its calls hung, and a stopped one not', () => {
    const down = failed(sent(initialDaemonCalls(), 1, 0), 1, 2000);
    expect(daemonLinkState('running', down, 2000)).toEqual({ link: 'unreachable', hung: true });
    expect(daemonLinkState('stopped', down, 2000)).toEqual({ link: 'unreachable', hung: false });
  });
});
