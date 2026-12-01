import { guardEarlyOutput, installEarlyFatalHandlers } from './early-output.js';

/**
 * Imported first by the daemon's entry, so the guard is on the process's output before any other module runs and a
 * module that fails to load cannot write a raw path (082 FR-154). It is the one place that touches the process's
 * streams at import time; `main` hands the install's anonymiser to it when that exists.
 */
export const earlyOutputGuard = guardEarlyOutput({ stderr: process.stderr, stdout: process.stdout });

/** Ends the entry's own crash handling; the daemon calls it once its handlers (which write the crash report) are in place. */
export const endEarlyFatalHandlers = installEarlyFatalHandlers(process);
