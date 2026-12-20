/**
 * A cell shows one line of its text from the start, so a match further in than the column is wide was outlined nowhere:
 * the reader was told "3 of 8" and shown a cell without the word. The current match's cell shows the text round the match
 * instead: it starts part way in (`text-indent`), with an ellipsis before it (grid.css, `data-text-from-middle`) and the
 * cell's ordinary one after it.
 */

/** Marks the parent of a text that starts part way in; grid.css draws the leading ellipsis. */
const FROM_MIDDLE = 'data-text-from-middle';

/**
 * Show characters `from` to `to` of `node`, the one text node of a cell's (or a column label's) text element. A match the
 * cell shows already moves nothing. Returns the call that puts the text back, or `null` when nothing moved.
 */
export function showInCell(node: Node, from: number, to: number): (() => void) | null {
  const text = node.parentElement;
  const cell = text?.parentElement;
  if (!text || !cell) return null;
  const range = node.ownerDocument!.createRange();
  const length = node.textContent?.length ?? 0;
  const origin = text.getBoundingClientRect();
  /** Where characters `a` to `b` lie along the text, from its first. */
  const span = (a: number, b: number): { start: number; end: number } => {
    range.setStart(node, Math.min(a, length));
    range.setEnd(node, Math.min(b, length));
    const box = range.getBoundingClientRect();
    return { start: box.left - origin.left, end: box.right - origin.left };
  };
  const match = span(from, to);
  const total = span(0, length).end;
  if (total <= origin.width + 0.5 || match.end <= match.start) return null;
  // Measured before anything moves: `span` counts from where the text starts now.
  cell.setAttribute(FROM_MIDDLE, '');
  const width = text.getBoundingClientRect().width;
  const ellipsis = Math.max(0, origin.width - width);
  const room = width - ellipsis;
  const undo = (): void => {
    cell.removeAttribute(FROM_MIDDLE);
    text.style.textIndent = '';
    text.style.textOverflow = '';
  };
  // A match wider than the room shows its start, and as much of the rest as there is: an ellipsis after it would cover
  // its last letters. The end of the text needs no ellipsis either.
  const tight = match.end - match.start >= room;
  const centred = tight ? match.start : (match.start + match.end - room) / 2;
  const at = Math.min(centred, total - width);
  if (match.end + ellipsis <= origin.width || at <= 0) {
    undo();
    return null;
  }
  // Start on a whole character: the first that begins at or after `at`, at most the match's own.
  cell.removeAttribute(FROM_MIDDLE);
  let start = match.start;
  for (let i = from - 1; i >= 0; i--) {
    const left = span(i, i + 1).start;
    if (left < at) break;
    start = left;
  }
  cell.setAttribute(FROM_MIDDLE, '');
  text.style.textIndent = `${-start}px`;
  if (tight) text.style.textOverflow = 'clip';
  return undo;
}
