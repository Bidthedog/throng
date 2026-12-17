import { KNOWN_FILE_EXTENSIONS, type Span } from '@throng/core';

/**
 * A terminal's LOGICAL lines — the rows a soft wrap split, joined back into the one line the program
 * printed (045 FR-130 – FR-132, #326; data-model §14.1), and since FR-188b (#526) the rows a program
 * broke itself at the right edge (`continuation`). Offsets map to cells through `columns`/`widths`
 * (FR-188a), never by assuming one text unit per cell.
 *
 * Shared by the two readers of terminal text for links: the provider (`file-link-provider.ts`), which
 * reads the line under the pointer, and the view pass (`link-view-marks.ts`), which reads every line in
 * view. One reading, so a link cannot span different cells for the hover and for the mark at rest.
 */

/** The slice of an xterm buffer cell this reads. */
export interface LogicalLineSourceCell {
  getChars(): string;
  /** 2 for a wide character, 0 for the second cell of one, 1 otherwise. */
  getWidth(): number;
}

/** The slice of an xterm buffer line this reads. */
export interface LogicalLineSourceRow {
  translateToString(trimRight?: boolean): string;
  /** True on a row that CONTINUES the one above it — a soft wrap, never a real newline (FR-132). */
  readonly isWrapped?: boolean;
  /**
   * The row's width in cells, and its cells (#526). A real xterm row has both; a row without them is
   * read by `translateToString` alone, one text unit per cell.
   */
  readonly length?: number;
  getCell?(x: number): LogicalLineSourceCell | undefined;
}

/** The slice of an xterm buffer this reads. */
export interface LogicalLineSource {
  getLine(index: number): LogicalLineSourceRow | undefined;
}

/** One logical line: its text, and where each of its rows starts in that text. */
export interface LogicalLine {
  readonly text: string;
  /** 1-based buffer line of the first row. */
  readonly firstY: number;
  /** Offset into `text` at which each row starts. */
  readonly rowStarts: readonly number[];
  /**
   * #526: the 0-based column each offset of `text` is drawn at, and how many cells it covers. A wide
   * character is one unit and two cells; an emoji outside the BMP is two units and one cell — so an
   * offset is not a column, and every range is read through these. Absent for a source without cells,
   * where an offset into a row IS its column.
   */
  readonly columns?: readonly number[];
  readonly widths?: readonly number[];
}

/** One row's text, and the column and width of each of its text units. */
interface RowText {
  readonly text: string;
  readonly columns: number[];
  readonly widths: number[];
}

/**
 * A row read cell by cell, exactly as `translateToString` reads it — the second cell of a wide
 * character contributes nothing, an empty cell a space — but remembering where each unit is drawn.
 *
 * `dropUnwritten` cuts the cells after the last one anything was written to (#442). A row a soft wrap
 * continues was written to its last column, so empty cells at its end are ones a resize added: xterm
 * does not reflow the row the cursor is on when the terminal widens, and reading them as spaces split
 * a wrapped link in two. A space the program wrote is a written cell and stays.
 */
function rowText(row: LogicalLineSourceRow, trimRight: boolean, dropUnwritten = false): RowText | null {
  if (row.getCell === undefined || row.length === undefined) return null;
  let text = '';
  const columns: number[] = [];
  const widths: number[] = [];
  /** The end of the last written unit. */
  let writtenEnd = 0;
  for (let x = 0; x < row.length; x += 1) {
    const cell = row.getCell(x);
    if (cell === undefined) break;
    const width = cell.getWidth();
    if (width === 0) continue;
    const written = cell.getChars();
    const chars = written || ' ';
    if (written.length > 0) writtenEnd = text.length + chars.length;
    for (let i = 0; i < chars.length; i += 1) {
      columns.push(x);
      widths.push(width);
    }
    text += chars;
  }
  if (dropUnwritten) {
    text = text.slice(0, writtenEnd);
    columns.length = writtenEnd;
    widths.length = writtenEnd;
  }
  if (trimRight) {
    let end = text.length;
    while (end > 0 && /\s/.test(text[end - 1] as string)) end -= 1;
    text = text.slice(0, end);
    columns.length = end;
    widths.length = end;
  }
  return { text, columns, widths };
}

/** xterm's 1-based inclusive range. */
export interface CellRange {
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}

/**
 * How far the logical line is followed from the row asked about, each way.
 *
 * A bound, because a single logical line can be enormous — a minified bundle printed in one write
 * wraps into thousands of rows — and a hover must not scan all of it. Two hundred rows is several
 * screens of one line and far past any path or url a person would follow.
 */
export const MAX_WRAPPED_ROWS = 200;

/**
 * The logical line holding 1-based buffer line `y`, or `null` for a row the buffer does not hold or
 * one with nothing on it.
 *
 * Every row but the last is read UNTRIMMED: a wrapped row is full-width by definition, and trimming a
 * trailing space off it would shift every offset after it by one. The last is trimmed, as a single
 * row always was.
 */
export function logicalLineAt(
  buffer: LogicalLineSource,
  y: number,
  knownExtensions: ReadonlySet<string> = KNOWN_FILE_EXTENSIONS,
  widthsAt?: WidthsAt,
  rejoinedAt?: RejoinedAt,
): LogicalLine | null {
  const index = y - 1; // xterm counts buffer lines from 1; the buffer API indexes from 0
  const asked = buffer.getLine(index);
  if (asked === undefined) return null;

  /** How row `r` continues the row above it, or `null` when it starts a line of its own. */
  const joinOf = (r: number): number | null =>
    r <= 0 ? null : continuation(buffer, r, knownExtensions, widthsAt, rejoinedAt);

  let first = index;
  while (first > 0 && index - first < MAX_WRAPPED_ROWS && joinOf(first) !== null) first -= 1;
  let last = index;
  while (last - index < MAX_WRAPPED_ROWS && joinOf(last + 1) !== null) last += 1;

  const rowStarts: number[] = [];
  let text = '';
  const columns: number[] = [];
  const widths: number[] = [];
  let mapped = true;
  for (let row = first; row <= last; row += 1) {
    rowStarts.push(text.length);
    const source = buffer.getLine(row);
    // A row a program's own break follows is trimmed too: after a wider resize it carries blank cells
    // it was never written with, and they would land in the middle of the joined text.
    const trimmed = row === last || (joinOf(row + 1) ?? 0) > 0;
    // A row a soft wrap continues loses only the cells nobody wrote; one followed by a program's break is trimmed.
    const read = source === undefined ? null : rowText(source, trimmed, !trimmed);
    if (read === null) {
      mapped = false;
      text += source?.translateToString(row === last) ?? '';
      continue;
    }
    // A program's own break (#526): the continuation's indent was never part of what it printed.
    const skip = row === first ? 0 : (joinOf(row) ?? 0);
    text += read.text.slice(skip);
    columns.push(...read.columns.slice(skip));
    widths.push(...read.widths.slice(skip));
  }
  if (text.trim().length === 0) return null;
  return mapped
    ? { text, firstY: first + 1, rowStarts, columns, widths }
    : { text, firstY: first + 1, rowStarts };
}

/**
 * Whether `row` continues `above`, and if so how many leading units of `row` to skip: `0` for a soft
 * wrap (FR-130), the indent for a program's own break (#526), `null` for a line of its own.
 *
 * A program's break is joined — superseding FR-132 in part — only on all of these:
 *
 *  - `above` is filled to its LAST column with something other than a space: a program that wraps its
 *    own text (Claude Code) only cuts a word there when the word does not fit. "Its last column" is
 *    the width the row was WRITTEN at (`widthsAt`), so a resize does not undo the join: xterm never
 *    reflows a program's break, and a narrower resize soft-wraps the written row into several, which
 *    are measured together;
 *  - `row` starts at the same indent as `above` (or at the column after `above`'s bullet glyph), that
 *    indent is at least one column, and a non-space follows it;
 *  - `above`'s last word is not complete: it does not end in `,` or `;`, nor in a KNOWN extension once
 *    a trailing position is set aside (unless the edge cut the position itself, `:12` + `0`);
 *  - a row up to `NEAR_EDGE_CELLS` short of its width (Claude Code's input box breaks there) joins only
 *    a break INSIDE a path: its last word has a separator, and with the next row's first word it ends
 *    in a known extension or a separator.
 *
 * Both rows must be read cell by cell; a source without cells only ever soft-wraps.
 *
 * A row xterm wrapped and a program then redrew in place (`rejoinedAt`, `trackRedrawnWraps`) is a soft wrap again,
 * when it is not a program's break and the row above ran to its last column, now or at the width it was written at
 * (`ranToTheEdge`).
 */
function continuation(
  buffer: LogicalLineSource,
  r: number,
  knownExtensions: ReadonlySet<string>,
  widthsAt: WidthsAt | undefined,
  rejoinedAt?: RejoinedAt,
): number | null {
  const row = buffer.getLine(r);
  const above = buffer.getLine(r - 1);
  if (above === undefined || row === undefined) return null;
  if (row.isWrapped === true) return 0;
  const broken = programBreak(buffer, r, row, above, knownExtensions, widthsAt, rejoinedAt);
  if (broken !== null) return broken;
  return rejoinedAt?.(r) === true && ranToTheEdge(buffer, r - 1, widthsAt) ? 0 : null;
}

/**
 * Whether the row a program wrote that ends at 0-based buffer row `end` ran to the edge of the terminal it was written
 * in: {@link endsAtTheEdge} now, or measured at the width the row was WRITTEN at (`widthsAt`), as `programBreak` measures.
 *
 * xterm never reflows a row that is not marked wrapped. After a narrower resize, the row is cut into several, the last
 * of them short; after a wider one, the row stops short of the new edge. Either way the row was still written to the
 * edge, and the row redrawn below it still continues it (#442: a command line redrawn, then the panel resized, read
 * `http:/` and `/bbc.co.uk` as two lines).
 */
function ranToTheEdge(buffer: LogicalLineSource, end: number, widthsAt: WidthsAt | undefined): boolean {
  const last = buffer.getLine(end);
  if (last === undefined) return false;
  if (endsAtTheEdge(last)) return true;
  if (widthsAt === undefined) return false;
  // The row as written: `end` and every row above it xterm cut it into.
  let groupStart = end;
  while (groupStart > 0 && end - groupStart < MAX_WRAPPED_ROWS && buffer.getLine(groupStart)?.isWrapped === true) {
    groupStart -= 1;
  }
  let written = 0;
  for (let g = groupStart; g < end; g += 1) {
    const length = buffer.getLine(g)?.length;
    if (length === undefined) return false;
    written += length;
  }
  const extent = writtenExtent(last);
  if (extent === null) return false;
  // The group may hold several rows the terminal wrapped at the written width, each full, so the last ran to the edge
  // when the whole is a multiple of that width.
  return [...widthsAt(groupStart)].some((w) => w > 0 && (written + extent) % w === 0);
}

/** The column after a row's last written cell, or `null` for a row with no cells, nothing written or a frame glyph last. */
function writtenExtent(row: LogicalLineSourceRow): number | null {
  if (row.getCell === undefined || row.length === undefined) return null;
  for (let x = row.length - 1; x >= 0; x -= 1) {
    const cell = row.getCell(x);
    const chars = cell?.getChars() ?? '';
    if (chars.length === 0) continue;
    return FRAME_GLYPH.test(chars) ? null : x + (cell?.getWidth() ?? 1);
  }
  return null;
}

/** {@link continuation}'s join of a program's own break: the indent to skip, or `null`. */
function programBreak(
  buffer: LogicalLineSource,
  r: number,
  row: LogicalLineSourceRow,
  above: LogicalLineSourceRow,
  knownExtensions: ReadonlySet<string>,
  widthsAt: WidthsAt | undefined,
  rejoinedAt: RejoinedAt | undefined,
): number | null {
  const next = rowText(row, false);
  if (next === null || above.length === undefined) return null;

  // The row as written: `r - 1` and every row above it xterm soft-wrapped it into.
  const softWrapped = (g: number): boolean => buffer.getLine(g)?.isWrapped === true || rejoinedAt?.(g) === true;
  let groupStart = r - 1;
  while (groupStart > 0 && r - 1 - groupStart < MAX_WRAPPED_ROWS && softWrapped(groupStart)) {
    groupStart -= 1;
  }
  let text = '';
  let written = 0;
  for (let g = groupStart; g < r; g += 1) {
    const source = buffer.getLine(g);
    // The last row is trimmed: after a wider resize it is padded with blank cells it was never written with.
    const read = source === undefined ? null : rowText(source, g === r - 1);
    if (read === null || source?.length === undefined) return null;
    text += read.text;
    if (g < r - 1) {
      written += source.length;
      continue;
    }
    const end = read.text.length - 1;
    if (end < 0) return null;
    written += (read.columns[end] as number) + (read.widths[end] as number);
  }
  const top = { text };

  const lastAt = top.text.length - 1;
  if (lastAt < 0 || /\s/.test(top.text[lastAt] as string)) return null;
  const widths = widthsAt?.(groupStart) ?? new Set([above.length]);
  const full = widths.has(written);
  if (!full && ![...widths].some((w) => w > written && w - written <= NEAR_EDGE_CELLS)) return null;

  const indent = /^ */.exec(next.text)![0].length;
  if (indent === 0 || indent >= next.text.length || /\s/.test(next.text[indent] as string)) return null;
  const topIndent = /^ */.exec(top.text)![0].length;
  const bullet = /^\S\s+/.exec(top.text)?.[0].length;
  if (indent !== topIndent && indent !== bullet) return null;

  const lastWord = top.text.slice(top.text.lastIndexOf(' ') + 1);
  const firstWord = /^\S+/.exec(next.text.slice(indent))![0];

  // 1. A word ending in sentence punctuation is complete (#526 hand-test: `…txt:2500,` + `reads`).
  if (/[,;]$/.test(lastWord)) return null;
  // …and so is one ending in a known extension once its position is set aside — unless the position
  // itself is what the edge cut (`foo.ts:12` + `0 more` is line 120).
  const positionCut = /:\d+$/.test(lastWord) && /^\d/.test(firstWord);
  if (!positionCut && endsInKnownExtension(lastWord.replace(POSITION_AT_END, ''), knownExtensions)) return null;

  // 2. Short of the edge (Claude Code's input box breaks there): only a break INSIDE a path joins —
  // the row's last word has a separator, and the two words together end the way a path ends.
  if (!full) {
    if (!SEPARATOR.test(lastWord)) return null;
    const together = (lastWord + firstWord).replace(/[,.;:]+$/, '').replace(POSITION_AT_END, '');
    if (!SEPARATOR.test(together.slice(-1)) && !endsInKnownExtension(together, knownExtensions)) return null;
  }
  return indent;
}

/** How far short of its written width a row may end and still be a program's break inside a path. */
const NEAR_EDGE_CELLS = 4;

const SEPARATOR = /[\\/]/;

/** A position suffix at the end of a word, as `detect.ts` reads one. */
const POSITION_AT_END = /(?::\d+(?::\d+|[-–]\d+)?|\(\d+,\d+\)|#L\d+(?:-L?\d+)?)$/;

function endsInKnownExtension(word: string, knownExtensions: ReadonlySet<string>): boolean {
  const last = word.split(/[\\/]/).pop() ?? '';
  const dot = last.lastIndexOf('.');
  return dot > 0 && knownExtensions.has(last.slice(dot + 1).toLowerCase());
}

/** The widths (in cells) a 0-based buffer row may have been written at. */
export type WidthsAt = (row: number) => ReadonlySet<number>;

/** The slice of an xterm Terminal `trackWrittenWidths` reads. */
export interface WidthSource {
  readonly cols: number;
  onResize(listener: (size: { cols: number; rows: number }) => void): { dispose(): void };
  registerMarker(cursorYOffset?: number): { readonly line: number; readonly isDisposed: boolean; dispose(): void } | undefined;
}

/** How many resizes are remembered; older rows than that are judged by the widths still known. */
const MAX_REMEMBERED_RESIZES = 32;

/**
 * #526 — the width each row was WRITTEN at, so a program's own break is still recognised after a
 * resize (`continuation`). On every resize a marker is dropped at the cursor's row: every row at or
 * above it may have been written at the width before the resize. xterm moves markers with reflow and
 * scrollback trimming, so the boundary stays on the right row.
 *
 * A row's candidates are the current width and the width before every resize at or below it — a
 * program that redraws after a resize (Claude Code's live region) writes at the new width.
 */
export function trackWrittenWidths(term: WidthSource): { readonly widthsAt: WidthsAt; dispose(): void } {
  let cols = term.cols;
  const resizes: { readonly marker: NonNullable<ReturnType<WidthSource['registerMarker']>>; readonly cols: number }[] = [];
  const sub = term.onResize((size) => {
    const marker = term.registerMarker(0);
    if (marker !== undefined && size.cols !== cols) {
      resizes.push({ marker, cols });
      if (resizes.length > MAX_REMEMBERED_RESIZES) resizes.shift()?.marker.dispose();
    } else {
      marker?.dispose();
    }
    cols = size.cols;
  });
  return {
    widthsAt: (row) => {
      const out = new Set<number>([term.cols]);
      for (const r of resizes) if (!r.marker.isDisposed && r.marker.line >= row) out.add(r.cols);
      return out;
    },
    dispose: () => {
      sub.dispose();
      for (const r of resizes) r.marker.dispose();
      resizes.length = 0;
    },
  };
}

/** Whether 0-based buffer row `row` is one xterm had wrapped before a program redrew it in place. */
export type RejoinedAt = (row: number) => boolean;

/** The slice of an xterm buffer `trackRedrawnWraps` reads. */
export interface RedrawSourceBuffer extends LogicalLineSource {
  readonly type: 'normal' | 'alternate';
  readonly baseY: number;
  readonly cursorY: number;
}

/** The slice of an xterm Terminal `trackRedrawnWraps` reads. */
export interface RedrawSource {
  readonly buffer: { readonly active: RedrawSourceBuffer };
  onLineFeed(listener: () => void): { dispose(): void };
  registerMarker(cursorYOffset?: number): { readonly line: number; readonly isDisposed: boolean; dispose(): void } | undefined;
  readonly parser: {
    registerCsiHandler(id: { final: string }, callback: (params: (number | number[])[]) => boolean): { dispose(): void };
  };
}

/** How many redrawn rows are remembered; the oldest is forgotten first. */
const MAX_REJOINED_ROWS = 512;

/** A box-drawing or block glyph: a frame a full-screen program draws to the edge, never part of a word. */
const FRAME_GLYPH = /[─-▟]/;

/**
 * Whether a row's last cell holds something written, other than a frame glyph: the row runs to the terminal's edge,
 * as one the terminal wrapped does.
 */
function endsAtTheEdge(row: LogicalLineSourceRow): boolean {
  if (row.getCell === undefined || row.length === undefined || row.length === 0) return false;
  let last = row.getCell(row.length - 1);
  // The second cell of a wide character is empty; the character is in the cell before it.
  if (last?.getWidth() === 0) last = row.getCell(row.length - 2);
  const chars = last?.getChars() ?? '';
  return chars.length > 0 && !FRAME_GLYPH.test(chars);
}

/**
 * #442 — the rows xterm wrapped that a program has since redrawn in place.
 *
 * bash lets the terminal wrap a long command line, then redraws it in place after an edit, stepping from row to row
 * with a carriage return and a line feed. xterm clears a row's wrap flag on every line feed into it, so the line looks
 * the same and is read as separate lines. A line feed into a row that already holds text, below a row that runs to
 * the edge, is that redraw: such a row is marked, and the marker moves with the row as the buffer scrolls. A line feed
 * that opens a new row (output, or the screen scrolling) finds it empty and marks nothing, and so does one into a row
 * holding only spaces, which xterm counts as written.
 *
 * Only the normal buffer is tracked; a clear of the whole screen (`CSI 2 J`, `CSI 3 J`) forgets every mark.
 */
export function trackRedrawnWraps(term: RedrawSource): { readonly rejoinedAt: RejoinedAt; dispose(): void } {
  const marks: { readonly line: number; readonly isDisposed: boolean; dispose(): void }[] = [];
  const forget = (): void => {
    for (const m of marks) m.dispose();
    marks.length = 0;
  };
  const feed = term.onLineFeed(() => {
    const buffer = term.buffer.active;
    if (buffer.type !== 'normal') return;
    const y = buffer.baseY + buffer.cursorY;
    const row = buffer.getLine(y);
    const above = buffer.getLine(y - 1);
    if (row === undefined || above === undefined || row.isWrapped === true) return;
    // Text, not a space alone: readline writes a space past a command line that fills its row, so the terminal wraps,
    // and Enter's line feed enters that row before the output is written over it.
    if (!/\S/.test(row.translateToString(true)) || !endsAtTheEdge(above)) return;
    for (let i = marks.length - 1; i >= 0; i -= 1) if (marks[i]!.isDisposed) marks.splice(i, 1);
    if (marks.some((m) => m.line === y)) return;
    const marker = term.registerMarker(0);
    if (marker === undefined) return;
    marks.push(marker);
    if (marks.length > MAX_REJOINED_ROWS) marks.shift()?.dispose();
  });
  const clear = term.parser.registerCsiHandler({ final: 'J' }, (params) => {
    const mode = params[0];
    if (mode === 2 || mode === 3) forget();
    return false;
  });
  return {
    rejoinedAt: (row) =>
      term.buffer.active.type === 'normal' && marks.some((m) => !m.isDisposed && m.line === row),
    dispose: () => {
      feed.dispose();
      clear.dispose();
      forget();
    },
  };
}

/**
 * Every logical line with a row in `top..bottom` (1-based, inclusive), each once and in order. A line
 * wrapped across the viewport's edge is read whole, so a link half in view is still one link.
 */
export function logicalLinesBetween(
  buffer: LogicalLineSource,
  top: number,
  bottom: number,
  knownExtensions: ReadonlySet<string> = KNOWN_FILE_EXTENSIONS,
  widthsAt?: WidthsAt,
  rejoinedAt?: RejoinedAt,
): LogicalLine[] {
  const lines: LogicalLine[] = [];
  let y = Math.max(1, top);
  while (y <= bottom) {
    const line = logicalLineAt(buffer, y, knownExtensions, widthsAt, rejoinedAt);
    if (line === null) {
      y += 1;
      continue;
    }
    lines.push(line);
    // Past the line's last row — never back to a row already read, whatever the wrap bound did.
    y = Math.max(y + 1, line.firstY + line.rowStarts.length);
  }
  return lines;
}

/** xterm's 1-based cell for a 0-based offset into a logical line. */
export function cellAt(line: LogicalLine, offset: number): { x: number; y: number } {
  let row = 0;
  while (row + 1 < line.rowStarts.length && (line.rowStarts[row + 1] as number) <= offset) row += 1;
  const column = line.columns?.[offset];
  const x = column === undefined ? offset - (line.rowStarts[row] as number) : column;
  return { x: x + 1, y: line.firstY + row };
}

/**
 * xterm's range is 1-based and INCLUSIVE at both ends; a span is 0-based and half-open. The end is the
 * LAST cell the span's last unit covers, so a wide character ending a span is covered whole.
 */
export function rangeOf(line: LogicalLine, span: Span): CellRange {
  const end = cellAt(line, span.end - 1);
  const width = line.widths?.[span.end - 1] ?? 1;
  return { start: cellAt(line, span.start), end: { x: end.x + width - 1, y: end.y } };
}
