/**
 * #860 hand test — how well throng can reach its daemon right now, from every call made to it.
 *
 * `DaemonState` (daemon-state.ts) knows whether the daemon's process is there: its events socket closed, or a restart is
 * under way. It cannot see a daemon that is there and not answering (a stalled or stopped process still accepts a
 * connection), and that was what the user met: every action failed one by one, each with its own notice, while nothing
 * said the daemon itself was in trouble. This is the other half, read from the calls themselves: how long each one is
 * taking and how it ended.
 *
 * Pure, like `daemon-state.ts`, so the rules are testable without a socket or a clock.
 */
import type { DaemonStatus } from './daemon-state.js';

/** What the status bar shows: green, yellow, red. */
export type DaemonLink = 'connected' | 'degraded' | 'unreachable';

/**
 * How a call ended. `answered` covers a reply that is an error too: the daemon heard the call and replied, so it is
 * reachable. `failed` is a timeout or a connection that could not be made. `late` is a timeout of a call that is about
 * to be sent once more: the link is slow, and the second try decides whether it is down.
 */
export type DaemonCallOutcome = 'answered' | 'late' | 'failed';

export interface DaemonCalls {
  /** Calls sent and not yet settled, by id, to the time each was sent. */
  readonly inFlight: ReadonlyMap<number, number>;
  /** The last settled call took longer than {@link DAEMON_SLOW_MS}. Cleared by the next quick answer. */
  readonly slow: boolean;
  /** The last settled call failed. Cleared by the next answer of any speed. */
  readonly failed: boolean;
}

export type DaemonCallEvent =
  | { type: 'sent'; id: number; at: number }
  | { type: 'settled'; id: number; at: number; outcome: DaemonCallOutcome };

/**
 * A call still waiting after this long, or one that took this long to answer, makes the link degraded. Well under the
 * 2 s a call may take before it times out, so yellow shows while the call is still waiting, and above the ordinary
 * answer of a few milliseconds, so a busy moment does not flicker it.
 */
export const DAEMON_SLOW_MS = 1000;

export function initialDaemonCalls(): DaemonCalls {
  return { inFlight: new Map(), slow: false, failed: false };
}

export function nextDaemonCalls(calls: DaemonCalls, event: DaemonCallEvent): DaemonCalls {
  if (event.type === 'sent') {
    const inFlight = new Map(calls.inFlight);
    inFlight.set(event.id, event.at);
    return { ...calls, inFlight };
  }
  const sentAt = calls.inFlight.get(event.id);
  const inFlight = new Map(calls.inFlight);
  inFlight.delete(event.id);
  if (event.outcome === 'late') return { ...calls, inFlight, slow: true };
  if (event.outcome === 'failed') return { inFlight, slow: calls.slow, failed: true };
  const took = sentAt === undefined ? 0 : event.at - sentAt;
  return { inFlight, slow: took > DAEMON_SLOW_MS, failed: false };
}

/**
 * The link, from the daemon's process state and its calls. A stopped daemon or a failed call is red; a daemon being
 * restarted, coming back, or answering slowly is yellow; anything else is green.
 */
export function daemonLink(status: DaemonStatus, calls: DaemonCalls, now: number): DaemonLink {
  if (status === 'stopped') return 'unreachable';
  // A restart owns the link until it resolves: the calls that failed before it say nothing about the new daemon.
  if (status === 'restarting') return 'degraded';
  if (calls.failed) return 'unreachable';
  if (status === 'reconnecting' || calls.slow) return 'degraded';
  for (const sentAt of calls.inFlight.values()) if (now - sentAt > DAEMON_SLOW_MS) return 'degraded';
  return 'connected';
}

/** What every window is told: the link, and whether the daemon's process is still there while it does not answer. */
export interface DaemonLinkState {
  link: DaemonLink;
  /**
   * The process is there (its events socket is connected) and calls to it fail. A restart has to end that process
   * first, and with it any terminal it still holds, so the user is asked before it does.
   */
  hung: boolean;
}

export function daemonLinkState(status: DaemonStatus, calls: DaemonCalls, now: number): DaemonLinkState {
  const link = daemonLink(status, calls, now);
  return { link, hung: link === 'unreachable' && status === 'running' };
}
