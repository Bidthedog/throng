/**
 * The end of a process one of whose threads waits on a folder that never answers, such as one on a mount whose server
 * has gone. Leaving the ordinary way joins that thread, so throng would stay behind with no window, and a restart would
 * wait for it for ever. Such a process is ended outright, once its shutdown work is done.
 */
export interface HeldProcessDeps {
  /** Whether a thread still waits. */
  isHeld(): boolean;
  /** Start writing what the windows stored; it is written outside this process's own threads. */
  flushStorage(): void;
  log(message: string): void;
  /** Replaced by tests. */
  readonly end?: () => void;
}

/** How long the flush has. Nothing reports its end, and the windows have gone, so nobody waits on this. */
const FLUSH_MS = 300;

/** For Electron's `quit`, its last event: nothing asynchronous started there runs, hence the blocking wait. */
export function endHeldProcess(deps: HeldProcessDeps): void {
  if (!deps.isHeld()) return;
  deps.log('quit: a folder that does not answer holds a thread, so the process is ended outright');
  deps.flushStorage();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, FLUSH_MS);
  (deps.end ?? (() => process.kill(process.pid, 'SIGKILL')))();
}
