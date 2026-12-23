import {
  daemonLinkState,
  initialDaemonCalls,
  logExpected,
  nextDaemonCalls,
  type DaemonCallOutcome,
  type DaemonCalls,
  type DaemonLinkState,
  type DaemonStatus,
} from '@throng/core';
import type { DaemonCallObserver } from './daemon-client.js';

/**
 * #860 hand test — how well throng can reach its daemon, told to every window as it changes.
 *
 * Every call `DaemonClient` sends reports here when it goes out and when it ends, so the link is read from the
 * calls the user's own actions make. When nothing has been sent for a while the monitor asks the daemon itself
 * (`heartbeat`), so the status bar is right without the user having to fail an action first; while the daemon cannot
 * be reached it asks more often, so it turns green within a second of the daemon answering again.
 *
 * The rules are `daemonLinkState`'s, in core. This class owns the clock, the heartbeat and the broadcast.
 */
export interface DaemonLinkMonitorOptions {
  /** The daemon process's state, from `DaemonSupervisor`. */
  status: () => DaemonStatus;
  /** Tell every window. */
  broadcast: (state: DaemonLinkState) => void;
  /** Ask the daemon whether it is there. Its own call is heard through `sent`/`settled` like any other. */
  heartbeat: () => Promise<{ pid?: number }>;
  now?: () => number;
  /** How long nothing may be sent before the monitor asks. */
  idleMs?: number;
  /** How often it asks while the daemon cannot be reached. */
  downMs?: number;
  /** How often it looks at calls still waiting, so one that crosses the slow mark shows at once. */
  tickMs?: number;
  log?: (line: string) => void;
}

export class DaemonLinkMonitor implements DaemonCallObserver {
  private calls: DaemonCalls = initialDaemonCalls();
  private nextId = 1;
  private lastActivity: number;
  private asking = false;
  private lastPid: number | null = null;
  private lastStatus: DaemonStatus | null = null;
  private state: DaemonLinkState = { link: 'connected', hung: false };
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly idleMs: number;
  private readonly downMs: number;

  constructor(private readonly opts: DaemonLinkMonitorOptions) {
    this.now = opts.now ?? Date.now;
    this.idleMs = opts.idleMs ?? 2000;
    this.downMs = opts.downMs ?? 750;
    this.lastActivity = this.now();
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.opts.tickMs ?? 250);
    this.timer.unref?.();
    // Ask at once, so the daemon's process id is known before it is ever needed to end a hung one.
    void this.ask();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  current(): DaemonLinkState {
    return this.state;
  }

  /** The daemon's process id as it last answered: what a restart ends when the process is there and not answering. */
  pid(): number | null {
    return this.lastPid;
  }

  sent(): number {
    const id = this.nextId++;
    this.lastActivity = this.now();
    this.calls = nextDaemonCalls(this.calls, { type: 'sent', id, at: this.lastActivity });
    return id;
  }

  settled(id: number, outcome: DaemonCallOutcome): void {
    this.lastActivity = this.now();
    this.calls = nextDaemonCalls(this.calls, { type: 'settled', id, at: this.lastActivity, outcome });
    this.update();
  }

  refuses(): boolean {
    return this.state.link === 'unreachable';
  }

  /** The daemon process changed state (`DaemonSupervisor`). */
  statusChanged(): void {
    const status = this.opts.status();
    // A restart that worked starts the daemon afresh: what the old one failed to answer says nothing about it.
    if (this.lastStatus === 'restarting' && status === 'running') this.calls = initialDaemonCalls();
    // The daemon answering now may be another process than the one that answered before the connection was lost.
    const cameBack = this.lastStatus !== null && this.lastStatus !== 'running' && status === 'running';
    if (cameBack) this.lastPid = null;
    this.lastStatus = status;
    this.update();
    if (cameBack && !this.asking) void this.ask();
  }

  /** Visible for tests: one turn of the clock. */
  tick(): void {
    this.update();
    const quiet = this.now() - this.lastActivity;
    if (!this.asking && quiet >= (this.state.link === 'unreachable' ? this.downMs : this.idleMs)) void this.ask();
  }

  private async ask(): Promise<void> {
    this.asking = true;
    try {
      const { pid } = await this.opts.heartbeat();
      // A restart sends this process a kill, and to a system call 0 or a negative id means a whole group of processes.
      if (pid !== undefined && Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid) this.lastPid = pid;
    } catch (error) {
      logExpected('daemon-link: ask the daemon for its status', 'the failed call has already turned the status red through settled', error);
    } finally {
      this.asking = false;
    }
  }

  private update(): void {
    const next = daemonLinkState(this.opts.status(), this.calls, this.now());
    if (next.link === this.state.link && next.hung === this.state.hung) return;
    this.opts.log?.(`daemon-link: ${this.state.link} → ${next.link}${next.hung ? ' (its process is there and not answering)' : ''}`);
    this.state = next;
    this.opts.broadcast(next);
  }
}
