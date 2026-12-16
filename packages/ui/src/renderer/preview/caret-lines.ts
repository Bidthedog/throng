/**
 * The caret keys across lines of text laid out piece by piece (MT-11 feedback): a PDF's text layer is one absolutely
 * positioned span per run of text, over the page's canvas, with a positioned `<br>` between lines. The engine's own
 * caret has no line boxes to move through there. Measured in the built app: Right at a line's end and Left at its start
 * stopped between the span and the `<br>`, a place with no box, so no caret was drawn and a second press was needed;
 * Up and Down never reached another line's text at all, only those boxless places between the elements.
 *
 * So, while a caret is in such text, these keys are taken here: Right at a line's end goes to the next line's start
 * and Left at a line's start to the previous line's end; Up and Down go to the next or previous line, at the caret's
 * place across. Shift extends the selection as the engine's own keys do. Text laid out in lines (a Markdown or HTML
 * preview) is left to the engine.
 *
 * Lines are taken page by page (`[data-pdf-page]`, in page number order), each page's in its text order, never by
 * nearness alone: in Two Pages or Pages Side by Side the nearest line can be on the page beside the caret's, and Up and
 * Down went back and forth between the two (measured on a six-page PDF: p1, p2, p1, p2, p3). Past a page's last line
 * Down goes to the next page's first, and past its first Up to the previous page's last.
 */

/** A text run laid out on its own: its element is absolutely positioned. */
function positioned(text: Text): boolean {
  const el = text.parentElement;
  const view = text.ownerDocument.defaultView;
  return el !== null && view !== null && view.getComputedStyle(el).position === 'absolute';
}

/** The positioned text runs in `root`, in document order. */
function runs(root: HTMLElement): Text[] {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => ((n.textContent ?? '').length > 0 && positioned(n as Text) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  const out: Text[] = [];
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** The caret's box at `offset` in `text`. */
function caretBox(text: Text, offset: number): DOMRect {
  const range = text.ownerDocument.createRange();
  range.setStart(text, offset);
  range.collapse(true);
  return range.getBoundingClientRect();
}

/** The offset in `text` whose caret stands nearest `x` across. */
function offsetNearest(text: Text, x: number): number {
  let best = 0;
  let distance = Infinity;
  for (let i = 0; i <= text.length; i++) {
    const d = Math.abs(caretBox(text, i).left - x);
    if (d < distance) {
      best = i;
      distance = d;
    }
  }
  return best;
}

/** A PDF's page element: the lines are grouped by it, in its page number's order. */
const PAGE = '[data-pdf-page]';

/** The page `node` is drawn on, or null outside a paged view. */
function pageOf(node: Node): HTMLElement | null {
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest<HTMLElement>(PAGE) ?? null;
}

/** The left edge of the page `node` is drawn on, or 0 outside a paged view. */
const pageLeft = (node: Node): number => pageOf(node)?.getBoundingClientRect().left ?? 0;

const pageNumber = (page: HTMLElement | null): number => (page === null ? 0 : Number(page.dataset.pdfPage) || 0);

/** The runs in page order, each page's own in its text (document) order. */
function inPageOrder(all: readonly Text[]): Text[] {
  return all
    .map((text, i) => ({ text, i, page: pageNumber(pageOf(text)) }))
    .sort((a, b) => a.page - b.page || a.i - b.i)
    .map(({ text }) => text);
}

/**
 * The lines, in page order and each page's text order: consecutive runs on one page whose middles lie within half the
 * shorter run's height of each other share a line. A run with no box (not laid out) is no line's.
 */
function linesOf(ordered: readonly Text[]): Text[][] {
  const lines: Text[][] = [];
  let last: { page: HTMLElement | null; centre: number; height: number } | null = null;
  for (const text of ordered) {
    const box = text.parentElement!.getBoundingClientRect();
    if (box.height <= 0) continue;
    const page = pageOf(text);
    const centre = box.top + box.height / 2;
    const same = last !== null && last.page === page && Math.abs(centre - last.centre) < Math.min(box.height, last.height) / 2;
    if (same) lines[lines.length - 1]!.push(text);
    else lines.push([text]);
    last = { page, centre, height: box.height };
  }
  return lines;
}

/** The run of `line` nearest `x` across. */
function runNearest(line: readonly Text[], x: number): Text {
  const across = (text: Text): number => {
    const box = text.parentElement!.getBoundingClientRect();
    return x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
  };
  return line.reduce((a, b) => (across(b) < across(a) ? b : a));
}

/**
 * The page after (`step` 1) or before `from` when its text is not drawn yet: pages are painted only near the view, and
 * one with no drawing (its canvas emptied) has no lines to go to until it is.
 */
function undrawnNeighbour(root: HTMLElement, from: HTMLElement | null, step: 1 | -1): HTMLElement | null {
  if (from === null) return null;
  const next = root.querySelector<HTMLElement>(`[data-pdf-page="${pageNumber(from) + step}"]`);
  if (next === null) return null;
  const canvas = next.querySelector('canvas');
  return canvas !== null && canvas.width === 0 ? next : null;
}

/**
 * Where Up and Down keep to across, from one vertical move to the next, measured from the left of the caret's page (so a
 * move onto the page beside keeps its place on the page), and where the last one left the caret: a caret moved any
 * other way starts afresh.
 */
export interface CaretGoal {
  x: number | null;
  at: { node: Node; offset: number } | null;
}

/** Handle a caret key in `root` for positioned text. Returns whether the key was taken (and so prevented). */
export function positionedCaretKey(root: HTMLElement, e: KeyboardEvent, goal: CaretGoal): boolean {
  const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
  if (!vertical) goal.x = null;
  if (!vertical && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const selection = root.ownerDocument.getSelection();
  const focus = selection?.focusNode ?? null;
  if (selection === null || !(focus instanceof root.ownerDocument.defaultView!.Text) || !root.contains(focus) || !positioned(focus)) return false;
  const offset = selection.focusOffset;
  if (goal.at === null || goal.at.node !== focus || goal.at.offset !== offset) goal.x = null;
  goal.at = null;
  const all = inPageOrder(runs(root));
  const at = all.indexOf(focus);
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
  let target: { text: Text; offset: number } | null;
  if (e.key === 'ArrowRight') {
    if (offset < focus.length) return false;
    const next = all[at + 1];
    target = next === undefined ? null : { text: next, offset: 0 };
  } else if (e.key === 'ArrowLeft') {
    if (offset > 0) return false;
    const previous = all[at - 1];
    target = previous === undefined ? null : { text: previous, offset: previous.length };
  } else {
    // The page's own lines, then the next or previous page's: never a line of the page beside it in a spread.
    const across = goal.x ?? caretBox(focus, offset).left - pageLeft(focus);
    goal.x = across;
    const lines = linesOf(all);
    const index = lines.findIndex((l) => l.includes(focus));
    const line = index < 0 ? undefined : lines[index + step];
    const x = line === undefined ? 0 : across + pageLeft(line[0]!);
    const run = line === undefined ? null : runNearest(line, x);
    target = run === null ? null : { text: run, offset: offsetNearest(run, x) };
  }
  // Past the page's text, onto a page not drawn yet: it is brought into view to be drawn, and the caret waits for it.
  const page = pageOf(focus);
  const waiting = target === null || pageOf(target.text) !== page ? undrawnNeighbour(root, page, step) : null;
  if (waiting !== null) {
    target = null;
    if (typeof waiting.scrollIntoView === 'function') waiting.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  // Left and Right at the very first or last text are the engine's, which has nowhere to go either.
  if (target === null && !vertical && waiting === null) return false;
  e.preventDefault();
  if (target === null) {
    goal.at = { node: focus, offset };
    return true;
  }
  if (e.shiftKey) selection.extend(target.text, target.offset);
  else selection.collapse(target.text, target.offset);
  if (vertical) goal.at = { node: target.text, offset: target.offset };
  const el = target.text.parentElement;
  if (el !== null && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}
