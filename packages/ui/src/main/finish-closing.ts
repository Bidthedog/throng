import { logCaught } from '@throng/core';

/** How long closing waits for the last edits' recovery snapshots to reach the disk. */
export const RECOVERY_FLUSH_LIMIT_MS = 5000;
/** How long the windows have to close once nothing is left to save. */
export const EXIT_LIMIT_MS = 10_000;

export interface FinishClosingDeps {
  /** Write the recovery snapshots still waiting on their debounce. */
  flushRecovery(): Promise<void>;
  /** Everything is saved and Cancel no longer applies: let the windows close. */
  pointOfNoReturn(): void;
  /** Give up the one-instance lock, so a launch from here on starts its own throng. Limits its own wait. */
  releaseLock(): Promise<void>;
  /** Close throng the ordinary way. */
  close(): void;
  /** End the process now. */
  exit(): void;
  log(message: string): void;
}

/**
 * The end of a shutdown, after its steps (#933). The user chose to close throng, so nothing here may keep it open: each
 * wait has a limit, and a close that has not ended the process by {@link EXIT_LIMIT_MS} (a window that refused it, a
 * window that hung) is ended outright. By then everything is saved.
 */
export async function finishClosing(deps: FinishClosingDeps, delayMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flushed = await Promise.race([
    deps.flushRecovery().then(
      () => true,
      (error: unknown) => {
        logCaught('shutdown: recovery snapshots', error);
        return true;
      },
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), RECOVERY_FLUSH_LIMIT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (!flushed) deps.log(`app-close: recovery snapshots abandoned after ${RECOVERY_FLUSH_LIMIT_MS} ms`);
  deps.pointOfNoReturn();
  await deps.releaseLock();
  deps.log('app-close: saved and released, closing');
  setTimeout(() => {
    setTimeout(() => {
      deps.log(`app-close: still open ${EXIT_LIMIT_MS} ms after closing, ending the process`);
      deps.exit();
    }, EXIT_LIMIT_MS);
    try {
      deps.close();
    } catch (error) {
      logCaught('shutdown: close', error); // the limit above still ends the process
    }
  }, delayMs);
}
