/**
 * A cell shows one line of its text from the start, so a match further in than the column is wide was outlined nowhere:
 * the reader was told "3 of 8" and shown a cell without the word. The current match's cell shows the text round the match
 * instead: the text scrolls within its cell, whole characters only, and grid.css draws an ellipsis at each end that is
 * cut (`data-text-from-middle`). The browser's own ellipsis is off meanwhile: it lays the cut text out a second time,
 * which doubled the outlines, and it can cover the match. A scroll position, unlike an indent, cannot outlive a text that
 * gets shorter and leave the cell blank.
 */

/** Marks the parent of a text that starts part way in: `start` cut there only, `both` cut at its end too. */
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
  // Everything is measured before the text moves: `span` counts from where it starts now.
  cell.setAttribute(FROM_MIDDLE, 'start');
  const width = text.getBoundingClientRect().width;
  cell.removeAttribute(FROM_MIDDLE);
  const ellipsis = Math.max(0, origin.width - width);
  if (match.end + ellipsis <= origin.width) return null;
  // What shows between two ellipses. A match that does not fit there shows from its start with none after it, which would
  // cover its last letters; nor is there one after the end of the text.
  const room = width - ellipsis;
  const tight = match.end - match.start > room;
  const at = Math.min(tight ? match.start : (match.start + match.end - room) / 2, total - width);
  if (at <= 0) return null;
  // Start on a whole character: the first that begins at or after `at`, at most the match's own.
  let start = match.start;
  for (let i = from - 1; i >= 0; i--) {
    const left = span(i, i + 1).start;
    if (left < at) break;
    start = left;
  }
  const cutAfter = !tight && total - start > width + 0.5;
  let end = Math.min(total, start + width);
  if (cutAfter) {
    // End on a whole character too: the last that ends within the room, at least the match's own.
    end = match.end;
    for (let i = to; i < length; i++) {
      const right = span(i, i + 1).end;
      if (right > start + room) break;
      end = Math.max(end, right);
    }
  }
  cell.setAttribute(FROM_MIDDLE, cutAfter ? 'both' : 'start');
  text.style.width = `${end - start}px`;
  text.scrollLeft = start;
  return () => {
    cell.removeAttribute(FROM_MIDDLE);
    text.style.width = '';
    text.scrollLeft = 0;
  };
}
