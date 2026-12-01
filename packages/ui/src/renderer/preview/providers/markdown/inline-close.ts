import type { StateInline } from 'markdown-it';

/**
 * 082 FR-059 — finding where a wikilink or an embed closes without scanning the inline run again for each opener.
 *
 * Both inline rules look for the next `]]` after their own `[[`. Asked of every opener, that search walks to the end of
 * the run each time, so a run of N unclosed openers costs N squared. The answer for one `from` also answers every later
 * `from` up to it, so the last search is remembered per inline run: the work for a run is one pass.
 */
interface Searched {
  readonly from: number;
  readonly close: number;
}

const last = new WeakMap<StateInline, Searched>();

/** The index of the first `]]` at or after `from` in this inline run, or -1. The search stays inside the run. */
export function closeAfter(state: StateInline, from: number): number {
  const known = last.get(state);
  if (known !== undefined && from >= known.from && (known.close === -1 || known.close >= from)) return known.close;
  const found = state.src.indexOf(']]', from);
  const close = found === -1 || found > state.posMax ? -1 : found;
  last.set(state, { from, close });
  return close;
}

/** The text from `from` to the first `|` before `close`, never reading further than `limit` characters of it. */
export function headBefore(state: StateInline, from: number, close: number, limit: number): { text: string; cut: boolean } {
  const end = Math.min(close, from + limit);
  const window = state.src.slice(from, end);
  const pipe = window.indexOf('|');
  if (pipe >= 0) return { text: window.slice(0, pipe), cut: false };
  return { text: window, cut: end < close };
}
