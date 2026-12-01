import { parseOsc52 } from './osc52.js';

/**
 * The two OSC handlers a terminal view registers that have an effect outside the view, each holding still while the
 * terminal's history is being presented (082 FR-055, FR-056). The history is bytes the program emitted earlier; parsing
 * them again to rebuild the screen must not repeat what they did then. A sequence that arrives after the history is live
 * and applies once.
 */

/** OSC 52: a program's clipboard write. Reads and malformed sequences are swallowed, as before. */
export function clipboardOsc(deps: {
  replaying: () => boolean;
  write: (text: string) => void;
}): (payload: string) => boolean {
  return (payload) => {
    if (deps.replaying()) return true; // held in the history: never reaches the clipboard
    const text = parseOsc52(payload);
    if (text === null) return true; // handled: swallow reads/garbage (do not echo)
    deps.write(text);
    return true;
  };
}

/**
 * OSC 9: `9;<path>` is a working directory the shell reports; any other OSC 9 is a notification, left to its own
 * handler (`false`). While the history is presented a report is swallowed: the directory the terminal knows is the newest
 * one, and an older report in the history must not replace it.
 */
export function directoryOsc(deps: {
  replaying: () => boolean;
  accept: (payload: string) => string | 'not-ours' | null;
  report: (directory: string) => void;
}): (payload: string) => boolean {
  return (payload) => {
    const accepted = deps.accept(payload);
    if (accepted === 'not-ours') return false;
    if (deps.replaying()) return true;
    if (accepted !== null) deps.report(accepted);
    return true;
  };
}
