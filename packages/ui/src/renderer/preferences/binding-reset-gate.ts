/**
 * Which key-binding edits wait for a Reset to be on screen (082 FR-137).
 *
 * A Reset runs in main and reaches this window a moment later. An edit to the same binding made in between would be
 * built on chords that no longer exist, so it is held. It is held for the actions being reset and no others: an edit
 * to another action cannot be built on a stale copy of this one's chords, and the patch it sends names only itself.
 */
const ALL = '*';
const held = new Map<string, number>();

/** Hold edits to `action`, or to every action with `'*'`. Returns the release; call it once the reset has been shown. */
export function holdBindingEdits(action: string | typeof ALL): () => void {
  held.set(action, (held.get(action) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (held.get(action) ?? 1) - 1;
    if (left <= 0) held.delete(action);
    else held.set(action, left);
  };
}

/** Is an edit to `action` waiting for a Reset to be shown? */
export function bindingEditsHeld(action: string): boolean {
  return held.has(ALL) || held.has(action);
}

export const ALL_BINDINGS = ALL;
