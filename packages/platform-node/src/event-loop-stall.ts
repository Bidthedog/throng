/**
 * #860 — a line in the log whenever this process's event loop was held up.
 *
 * Every daemon call waits on one thread at each end. When either is blocked (a commit waiting for a busy disk, a
 * synchronous read, the machine itself stalled), calls time out and nothing in either log said why: the reported
 * case had a timed-out category change and an empty `daemon.log`. A timer that should fire every `intervalMs` and
 * fires late measures exactly how long the loop could not run, so the log shows the stall, in which process, and
 * when.
 *
 * Unref'd, so it never keeps a process alive. One timer and a clock read per interval.
 */
export interface EventLoopStallOptions {
  /** Where the line goes. */
  readonly warn: (message: string) => void;
  /** A delay below this is ordinary scheduling noise and is not reported. */
  readonly thresholdMs?: number;
  readonly intervalMs?: number;
  readonly now?: () => number;
  readonly setInterval?: (run: () => void, ms: number) => { unref?: () => unknown };
}

export const EVENT_LOOP_STALL_THRESHOLD_MS = 1_000;
const INTERVAL_MS = 500;

export function watchEventLoopStalls(options: EventLoopStallOptions): void {
  const threshold = options.thresholdMs ?? EVENT_LOOP_STALL_THRESHOLD_MS;
  const interval = options.intervalMs ?? INTERVAL_MS;
  const now = options.now ?? (() => performance.now());
  const every = options.setInterval ?? ((run, ms) => setInterval(run, ms));
  let last = now();
  const timer = every(() => {
    const at = now();
    const late = at - last - interval;
    last = at;
    if (late >= threshold) options.warn(`event loop was blocked for ${(late / 1000).toFixed(1)} s`);
  }, interval);
  timer.unref?.();
}
