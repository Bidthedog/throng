import { logCaught } from '@throng/core';
import { inPlaceWritesEnded } from './atomic-file-replace.js';

/** How long closing waits for the last edits' recovery snapshots to reach the disk. */
export const RECOVERY_FLUSH_LIMIT_MS = 5000;
/** How long closing waits for a file that is being written in place. A drive that has stopped answering never ends one. */
export const IN_PLACE_LIMIT_MS = 20_000;
/** How long the windows have to close once nothing is left to save. */
export const EXIT_LIMIT_MS = 10_000;

export interface FinishClosingDeps {
  /** Write the recovery snapshots still waiting on their debounce. */
  flushRecovery(): Promise<void>;
  /** Resolves once no file is being written in place. Replaced by tests. */
  readonly savesEnded?: () => Promise<void>;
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
  // Together: when a write in place never ends, the snapshot is the only copy of that document.
  const [flushed, saved] = await Promise.all([
    endedWithin(RECOVERY_FLUSH_LIMIT_MS, 'recovery snapshots', deps.flushRecovery()),
    endedWithin(IN_PLACE_LIMIT_MS, 'files being saved', (deps.savesEnded ?? inPlaceWritesEnded)()),
  ]);
  if (!flushed) deps.log(`app-close: recovery snapshots abandoned after ${RECOVERY_FLUSH_LIMIT_MS} ms`);
  if (!saved) deps.log(`app-close: a file being saved in place abandoned after ${IN_PLACE_LIMIT_MS} ms`);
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

/** Whether `work` ended, well or not, before the limit. */
async function endedWithin(limitMs: number, what: string, work: Promise<void>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = await Promise.race([
    work.then(
      () => true,
      (error: unknown) => {
        logCaught(`shutdown: ${what}`, error);
        return true;
      },
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), limitMs);
    }),
  ]);
  clearTimeout(timer);
  return ended;
}
