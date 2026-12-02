/**
 * The data grid's pure fit arithmetic (073 FR-011, FR-012).
 *
 * Both functions take an injected `measure(text) => px`, so they are unit-testable with no canvas; the grid
 * supplies a canvas `measureText` in its own computed font at runtime. Nothing here touches the DOM.
 */

/** A cell's horizontal padding (6 px each side) plus its right border, at zoom 1. */
export const CELL_PADDING_X = 13;
/**
 * #770 — what a fit adds past the measured text: the canvas and the DOM can lay the same text out a fraction of a pixel
 * apart, and a fit that lands short of the DOM's width draws an ellipsis.
 */
export const FIT_SLACK_PX = 1;
/** CSS's default `tab-size`, in spaces: a cell's `white-space: pre` draws a tab to the next stop this far apart. */
const TAB_SIZE = 8;
/** The narrowest and widest a fitted column may be, at zoom 1 (the same limits as a dragged width). */
export const FIT_MIN_WIDTH = 40;
export const FIT_MAX_WIDTH = 2000;

export type MeasureText = (text: string) => number;

export interface FitColumnOptions {
  /** Number of rows to consider (all of them). */
  count: number;
  /** The DISPLAY text of row `i` (what the cell draws). */
  textAt(i: number): string;
  /** The column header's label. */
  header: string;
  /** Pixel width of a text in the grid's font at the current zoom. */
  measure: MeasureText;
  /** Pixel width of the header label in the header's font (bold while its column is active). Default: `measure`. */
  measureHeader?: MeasureText;
  /** Current zoom; the result is expressed at zoom 1. Default 1. */
  zoom?: number;
}

/**
 * #770 — the width `text` takes in a `white-space: pre` cell. A canvas measures a tab as one space, but the cell draws
 * it to the next tab stop, so a value holding a tab measured short and its fitted column cut it with an ellipsis.
 */
export function measureCellText(text: string, measure: MeasureText): number {
  if (!text.includes('\t')) return measure(text);
  const stop = measure(' ') * TAB_SIZE;
  const parts = text.split('\t');
  let x = 0;
  parts.forEach((part, i) => {
    if (part !== '') x += measure(part);
    if (i < parts.length - 1 && stop > 0) x = (Math.floor(x / stop) + 1) * stop;
  });
  return x;
}

/**
 * The width, at zoom 1 and clamped 40–2000, that shows the column's widest value and its header label in full.
 *
 * #770: the cell's padding and border are CSS pixels that do not scale with the zoom, so they are added before the zoom
 * is divided out; and the width rounds up, since a column half a pixel short of its text draws an ellipsis.
 */
export function fitColumnWidth(opts: FitColumnOptions): number {
  const { count, textAt, header, measure } = opts;
  const zoom = opts.zoom !== undefined && opts.zoom > 0 ? opts.zoom : 1;
  let widest = header === '' ? 0 : measureCellText(header, opts.measureHeader ?? measure);
  for (let i = 0; i < count; i++) {
    const text = textAt(i);
    if (text === '') continue;
    const w = measureCellText(text, measure);
    if (w > widest) widest = w;
  }
  const width = Math.ceil((widest + CELL_PADDING_X + FIT_SLACK_PX) / zoom);
  return Math.min(FIT_MAX_WIDTH, Math.max(FIT_MIN_WIDTH, width));
}

/**
 * How many lines `text` takes when wrapped to `maxWidth` px, line breaks honoured, never more than `cap` (default: no cap, 073 FR-013).
 * Greedy wrap at spaces; a word wider than the column is broken across lines.
 */
export function wrappedLineCount(
  text: string,
  maxWidth: number,
  measure: MeasureText,
  cap: number = Number.POSITIVE_INFINITY,
): number {
  const width = Math.max(1, maxWidth);
  let lines = 0;
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    lines += paragraphLines(paragraph, width, measure, cap - lines);
    if (lines >= cap) return cap;
  }
  return Math.max(1, lines);
}

function paragraphLines(paragraph: string, width: number, measure: MeasureText, room: number): number {
  if (paragraph === '' || measure(paragraph) <= width) return 1;
  let lines = 1;
  let current = '';
  for (const word of paragraph.split(' ')) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (measure(candidate) <= width) {
      current = candidate;
      continue;
    }
    if (current !== '') {
      lines++;
      if (lines >= room) return room;
    }
    // The word starts a fresh line; break it by character when it is wider than the column.
    current = '';
    for (const ch of word) {
      const next = current + ch;
      if (current !== '' && measure(next) > width) {
        lines++;
        if (lines >= room) return room;
        current = ch;
      } else {
        current = next;
      }
    }
  }
  return lines;
}
