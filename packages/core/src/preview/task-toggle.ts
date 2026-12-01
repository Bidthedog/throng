/**
 * 054 US2 — locating the one task-list marker a preview checkbox click toggles (FR-022, FR-023, FR-027,
 * FR-029; contracts/preview-ipc-054.md).
 *
 * Main runs this against the document's CURRENT text: the line the renderer sends is where the item was
 * when the preview drew it, and the item text is the fingerprint that relocates it if the source moved.
 * The result is a one-character replacement, so line endings, encoding and every other byte survive by
 * construction. Pure — no OS/DOM.
 */

const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t';

/**
 * 082 FR-060 — where the list item starts after its indentation and any depth of block quote (`> > `): one pass, no
 * backtracking. This was one pattern with overlapping runs of whitespace, which takes time in the square of a line's
 * whitespace when the line is not a task.
 */
function itemStart(line: string): number {
  let i = 0;
  while (isBlank(line[i])) i++;
  while (line[i] === '>') {
    i++;
    if (isBlank(line[i])) i++;
  }
  while (isBlank(line[i])) i++;
  return i;
}

interface TaskMatch {
  /** Offset of the marker character in the line. */
  markerAt: number;
  marker: string;
  text: string;
}

const isDigit = (char: string | undefined): boolean => char !== undefined && char >= '0' && char <= '9';

/**
 * What follows a list item's indentation and block quote markers: the bullet or number, the box, then the text.
 * `> 1. [x] text`: reads as `1. [x] text`. One pass over the line, no backtracking (082 FR-060, T293): a bullet (`-`, `*`,
 * `+`) or one to nine digits and `.` or `)`, one or more blanks, `[`, a space or x, `]`, then the end of the line or
 * blanks and text. Text holding a Unicode line or paragraph separator is not item text, as the `.` it used to be matched by
 * never took one.
 */
function parseTask(line: string): TaskMatch | null {
  const start = itemStart(line);
  let i = start;
  if (line[i] === '-' || line[i] === '*' || line[i] === '+') i++;
  else {
    const digits = i;
    while (isDigit(line[i]) && i - digits < 10) i++;
    if (i === digits || i - digits > 9 || (line[i] !== '.' && line[i] !== ')')) return null;
    i++;
  }
  if (!isBlank(line[i])) return null;
  while (isBlank(line[i])) i++;
  if (line[i] !== '[') return null;
  const marker = line[i + 1];
  if ((marker !== ' ' && marker !== 'x' && marker !== 'X') || line[i + 2] !== ']') return null;
  const markerAt = i + 1;
  let t = i + 3;
  if (t === line.length) return { markerAt, marker, text: '' };
  if (!isBlank(line[t])) return null;
  while (isBlank(line[t])) t++;
  const text = line.slice(t);
  if (text.includes('\u2028') || text.includes('\u2029')) return null;
  return { markerAt, marker, text };
}

export type TaskToggleLocateRefusal = 'not-found' | 'ambiguous' | 'changed';

/** Where the marker character sits, and what it becomes. */
export interface TaskToggleEdit {
  ok: true;
  /** UTF-16 offset of the marker character in the text. */
  offset: number;
  /** `'x'` to tick, `' '` to untick. */
  insert: 'x' | ' ';
  /** 0-based line the marker was found on. */
  line: number;
}

export type TaskToggleLocation = TaskToggleEdit | { ok: false; reason: TaskToggleLocateRefusal };

/** The trimmed item text of a task line, or `null` when the line is not a task item. */
export function taskItemText(line: string): string | null {
  const match = parseTask(line);
  return match === null ? null : match.text.trim();
}

interface SourceLine {
  text: string;
  start: number;
}

function linesOf(text: string): SourceLine[] {
  const lines: SourceLine[] = [];
  const ending = /\r\n|\n|\r/g;
  let start = 0;
  for (let m = ending.exec(text); m !== null; m = ending.exec(text)) {
    lines.push({ text: text.slice(start, m.index), start });
    start = m.index + m[0].length;
  }
  lines.push({ text: text.slice(start), start });
  return lines;
}

function editAt(line: SourceLine, index: number, expectChecked: boolean): TaskToggleLocation {
  const match = parseTask(line.text) as TaskMatch;
  const checked = match.marker !== ' ';
  if (checked !== expectChecked) return { ok: false, reason: 'changed' };
  return { ok: true, offset: line.start + match.markerAt, insert: checked ? ' ' : 'x', line: index };
}

/** Which of the task items with `itemText` a drawn `line` is: `index` of `of`, in document order. */
export interface TaskOccurrence {
  index: number;
  of: number;
}

/**
 * 082 FR-067 — the lines the preview never draws as a task: those inside an HTML comment block or a fenced code block.
 * One pass over the lines; a fence closes on its own character at least as long, a comment on the line holding `-->`.
 */
function undrawnLines(lines: readonly SourceLine[]): Set<number> {
  const out = new Set<number>();
  let fence: { char: string; length: number } | null = null;
  let inComment = false;
  lines.forEach((line, i) => {
    const trimmed = line.text.trimStart();
    if (fence !== null) {
      out.add(i);
      const run = /^(\x60{3,}|~{3,})\s*$/.exec(trimmed);
      if (run !== null && run[1]?.[0] === fence.char && run[1].length >= fence.length) fence = null;
      return;
    }
    if (inComment) {
      out.add(i);
      if (trimmed.includes('-->')) inComment = false;
      return;
    }
    const open = /^(`{3,}|~{3,})/.exec(trimmed);
    if (open !== null) {
      fence = { char: (open[1] as string)[0] as string, length: (open[1] as string).length };
      out.add(i);
    } else if (trimmed.startsWith('<!--')) {
      out.add(i);
      inComment = !trimmed.includes('-->');
    }
  });
  return out;
}

/**
 * `drawnLines` (082 FR-067) is the set of lines the preview's own Markdown parse draws as task boxes; when given, it is the
 * whole answer. Without it (an older caller) the comment/fence scan stands in.
 */
function matchesOf(lines: readonly SourceLine[], wanted: string, drawnLines?: ReadonlySet<number>): number[] {
  const out: number[] = [];
  const undrawn = drawnLines === undefined ? undrawnLines(lines) : null;
  lines.forEach((l, i) => {
    const drawn = drawnLines !== undefined ? drawnLines.has(i) : !undrawn!.has(i);
    if (drawn && taskItemText(l.text) === wanted) out.push(i);
  });
  return out;
}

/**
 * The renderer's half of FR-027: in the source it DREW, which occurrence of its text the item at `line`
 * is. `undefined` when that line is not a task item with that text.
 */
export function taskOccurrence(drawn: string, line: number, itemText: string, drawnLines?: ReadonlySet<number>): TaskOccurrence | undefined {
  const matches = matchesOf(linesOf(drawn), itemText.trim(), drawnLines);
  const index = matches.indexOf(line);
  return index < 0 ? undefined : { index, of: matches.length };
}

/**
 * The marker to toggle. A toggle never lands on a different item (FR-027):
 *
 * - text no task item has → `not-found`;
 * - with an OCCURRENCE (what the preview drew: which of how many identical items) — the count must equal the number
 *   of identical items now (FR-067), the single item included: equal, and the clicked occurrence is the item; not
 *   equal, `ambiguous`, because the item named may no longer be the one there, and the line alone cannot say which;
 * - without an occurrence (an older caller): text exactly one item has → that item, wherever it moved; text several
 *   share → the item at `line` if its text matches, else `ambiguous`;
 * - only the lines the preview draws as task boxes count, when `drawnLines` names them; else the scan's own;
 * - an item already in the other state → `changed`.
 */
export function locateTaskToggle(
  text: string,
  line: number,
  expectChecked: boolean,
  itemText: string,
  occurrence?: TaskOccurrence,
  drawnLines?: ReadonlySet<number>,
): TaskToggleLocation {
  const lines = linesOf(text);
  const matches = matchesOf(lines, itemText.trim(), drawnLines);
  if (matches.length === 0) return { ok: false, reason: 'not-found' };
  let index: number | undefined;
  // 082 FR-067: an occurrence names how many identical items the preview DREW; a different count in the source means the
  // item named may not be the one now there, the single match included.
  if (occurrence !== undefined && occurrence.of !== matches.length) index = undefined;
  else if (matches.length === 1) index = matches[0];
  else if (occurrence !== undefined) index = occurrence.of === matches.length ? matches[occurrence.index] : undefined;
  else index = matches.includes(line) ? line : undefined;
  if (index === undefined) return { ok: false, reason: 'ambiguous' };
  return editAt(lines[index] as SourceLine, index, expectChecked);
}

/** `text` with the located marker replaced — the only character that changes. */
export function applyTaskToggle(text: string, edit: TaskToggleEdit): string {
  return text.slice(0, edit.offset) + edit.insert + text.slice(edit.offset + 1);
}
