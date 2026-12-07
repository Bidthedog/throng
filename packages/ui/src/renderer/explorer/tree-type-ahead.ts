/**
 * The File Explorer's type-ahead: typed characters move the highlight to the first visible row whose name starts with
 * them (083 re-plan row 22).
 *
 * react-arborist has its own, and it breaks two ways. It adds every key it does not handle to the term, so a lone
 * Shift makes the term "Shift" and nothing matches until it times out. And it compares the term as typed against the
 * lower-cased name, so a capital never matches (an "A" also falls into its create-folder branch). The tree's capture
 * handler runs this one instead and keeps printable keys from reaching react-arborist's.
 */

/** How long a pause starts a new term, as react-arborist's own. */
export const TYPE_AHEAD_RESET_MS = 600;

/** Keys react-arborist keeps for itself: Space toggles a folder, `*` opens a row's siblings. */
const ARBORIST_KEYS = new Set([' ', '*']);

/**
 * The character a keydown adds to the term, lower-cased, or `null` for a key the type-ahead leaves alone: a lone
 * modifier or any other named key, a chord with Ctrl, Alt or Meta, and the keys react-arborist handles itself.
 */
export function typeAheadChar(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  // A named key ("Shift", "Control", "F2", "Dead") is longer than one character; a typed one is a single code point.
  if ([...e.key].length !== 1) return null;
  if (ARBORIST_KEYS.has(e.key)) return null;
  return e.key.toLowerCase();
}

/** The term being typed, cleared after a pause. One per tree. */
export class TypeAheadTerm {
  private term = '';
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Adds a character and returns the whole term. */
  add(ch: string): string {
    if (this.timer !== null) clearTimeout(this.timer);
    this.term += ch;
    this.timer = setTimeout(() => {
      this.term = '';
      this.timer = null;
    }, TYPE_AHEAD_RESET_MS);
    return this.term;
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.term = '';
  }
}

/** The first row whose name starts with `term`, compared case-insensitively. */
export function findTypeAheadMatch<N extends { data: { name?: unknown } }>(rows: readonly N[], term: string): N | undefined {
  return rows.find((n) => typeof n.data.name === 'string' && n.data.name.toLowerCase().startsWith(term));
}
