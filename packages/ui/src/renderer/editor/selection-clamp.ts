/**
 * Keep a serialised selection (`EditorSelection.toJSON()`) inside a document of `length` characters.
 *
 * An Undo restores the cursor set recorded before the edit, which can name positions the document no longer
 * has (082 FR-105); dispatching it as it stands throws a range error and leaves the view out of step.
 */
export function clampSelectionJson(json: unknown, length: number): unknown {
  const sel = json as { ranges?: { anchor: number; head: number }[]; main?: number } | null;
  if (!sel || !Array.isArray(sel.ranges)) return json;
  const ranges = sel.ranges.map((r) => ({
    anchor: Math.max(0, Math.min(r.anchor, length)),
    head: Math.max(0, Math.min(r.head, length)),
  }));
  return { ...sel, ranges };
}
