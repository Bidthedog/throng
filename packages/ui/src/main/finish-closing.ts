import { logCaught } from '@throng/core';
import { inPlaceWritesEnded } from './atomic-file-replace.js';
import type { ShutdownDriver, ShutdownStep } from './shutdown-driver.js';

/** How long closing waits for the last edits' recovery snapshots to reach the disk. */
export const RECOVERY_FLUSH_LIMIT_MS = 5000;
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
 * The last step: what is still on its way to the disk. A drive that has stopped answering never ends a write in place, and
 * the driver's limit on any step is what ends the wait for one.
 */
const savesStep = (deps: FinishClosingDeps): ShutdownStep => ({
  id: 'saves',
  summary: 'Finishing your saves',
  expectedMs: 100,
  run: async () => {
    // Together: when a write in place never ends, the snapshot is the only copy of that document.
    const [flushed] = await Promise.all([
      endedWithin(RECOVERY_FLUSH_LIMIT_MS, 'recovery snapshots', deps.flushRecovery()),
      (deps.savesEnded ?? inPlaceWritesEnded)(),
    ]);
    if (!flushed) deps.log(`app-close: recovery snapshots abandoned after ${RECOVERY_FLUSH_LIMIT_MS} ms`);
  },
});

/**
 * Runs a shutdown's steps and closes throng, unless Cancel takes it back while a step runs (#933). Nothing else may keep it
 * open: each wait has a limit, and a close that has not ended the process by {@link EXIT_LIMIT_MS} (a window that refused
 * it, a window that hung) is ended outright. By then everything is saved.
 */
export async function finishClosing(
  driver: ShutdownDriver,
  steps: readonly ShutdownStep[],
  deps: FinishClosingDeps,
  delayMs: number,
): Promise<'closing' | 'cancelled'> {
  if ((await driver.run([...steps, savesStep(deps)])) === 'cancelled') return 'cancelled';
  driver.pointOfNoReturn();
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
  return 'closing';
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
