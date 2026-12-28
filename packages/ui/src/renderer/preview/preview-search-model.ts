/**
 * The preview's find TEXT MODEL (047, US1, research.md R1).
 *
 * Find in a preview runs over RENDERED text, not markdown source: `**bold**` is found as `bold`
 * (FR-002), because by the time this walk runs the body has already turned it into
 * `<strong>bold</strong>` and the walk only ever sees the plain text inside. A `TreeWalker`-shaped
 * traversal over the body concatenates every text node into one string and records, for every run of
 * characters, which node it came from — so a match found in the concatenated string can be turned back
 * into a `Range` over the real DOM (`locate`).
 *
 * ══ WHAT IS EXCLUDED, AND WHY THIS IS THE ONE PLACE THAT DECIDES ══
 *
 * Two things must never become searchable text: an `aria-hidden` subtree (hidden front matter, and
 * anything else the body marks as not really there), and the fold gutter/toggle controls themselves —
 * their glyph is chrome, not content, and matching "▸" would be absurd. **Collapsed sections are the
 * opposite case and are deliberately NOT excluded**: folding hides a section visually, not from Find
 * (edge case "Find across a fold" — the current match reveals its section through the fold API before
 * scrolling to it, FR-040). A section is ordinary content the reader chose not to look at right now.
 *
 * ══ WHY A STRUCTURAL NODE TYPE, NOT `Node` ══
 *
 * The unit project runs in Node with no DOM (`scroll-anchor.ts`'s precedent, which this follows). The
 * walk is a decision over a node's type, its children and its attributes — those are the inputs, and a
 * real `Element`/`Text` satisfies {@link TextModelNode} unchanged, so production code hands this the
 * real body and a test hands it a plain object tree.
 */
import { Text as CodeMirrorText } from '@codemirror/state';
import { editorMatches, indexFrom, type Match, type MatchModes } from '@throng/core';
import { logExpected } from '@throng/core';
import { MATH_TYPESET_ATTRIBUTE } from './math-host.js';
import { textSourceOf, type TextSource } from './text-source.js';

/** DOM's own node-type constants, restated so this file needs no `Node` global (Node-environment tests). */
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * The minimal shape the walk needs — satisfied unchanged by a real `Element`/`Text` node, and by a
 * plain object in a unit test. `childNodes` is `ArrayLike` (a real `NodeList` is not a JS array).
 */
export interface TextModelNode {
  readonly nodeType: number;
  readonly nodeName?: string;
  readonly nodeValue?: string | null;
  readonly childNodes: ArrayLike<TextModelNode>;
  getAttribute?(name: string): string | null;
  /**
   * 074 FR-086b (R6d) — an `<iframe>`'s document: a same-origin frame's (an HTML Preview's page) is walked as part
   * of the body, so its text is found like any other; a cross-origin frame's reads `null` and is skipped.
   */
  readonly contentDocument?: { readonly body: TextModelNode | null } | null;
  /** The document the node is in: throng's own, or an HTML Preview page's frame. Absent reads as throng's. */
  readonly ownerDocument?: unknown;
}

/** Whether `node` is in throng's own document, where its chrome, diagrams and equations live (074 R6d). */
function inThrongDocument(node: TextModelNode): boolean {
  return node.ownerDocument === undefined || node.ownerDocument === globalThis.document;
}

/** One contiguous run of the model's text that came from a single DOM text node. */
export interface NodeEntry {
  readonly from: number;
  readonly to: number;
  readonly node: TextModelNode;
  readonly source?: undefined;
}

/**
 * #875 — the run of the model's text a registered {@link TextSource} supplied for its root: its non-empty texts in
 * reading order, one line each, so a match cannot span two of them. `starts[k]` is where the k-th of those texts
 * starts in the block, `lengths[k]` its length and `keys[k]` its index in the source.
 */
export interface SourceBlock {
  readonly text: string;
  readonly starts: Int32Array;
  readonly lengths: Int32Array;
  readonly keys: Int32Array;
}

/** The run of the model's text a registered source supplied. */
export interface SourceEntry {
  readonly from: number;
  readonly to: number;
  readonly node?: undefined;
  readonly source: TextSource;
  readonly block: SourceBlock;
  /** The texts the block was joined from: a source whose `texts()` is no longer this array has changed since. */
  readonly basis: readonly string[];
}

export type OffsetEntry = NodeEntry | SourceEntry;

/** The rendered text the reader can find, and the map back from a matched offset to its DOM node. */
export interface PreviewTextModel {
  readonly text: string;
  readonly entries: readonly OffsetEntry[];
  /** A source's texts are still being read, so what is here is not the whole of the text. */
  readonly pending?: boolean;
}

function hasClass(node: TextModelNode, name: string): boolean {
  const raw = node.getAttribute?.('class');
  if (raw === null || raw === undefined) return false;
  return raw.split(/\s+/).includes(name);
}

/** Elements whose text content is never drawn as text. */
const NOT_TEXT = new Set(['STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'TITLE']);

/** A same-origin `<iframe>`'s body, or `null` (not a frame, cross-origin, not loaded). */
function frameBody(node: TextModelNode): TextModelNode | null {
  if (node.nodeName?.toUpperCase() !== 'IFRAME') return null;
  try {
    return node.contentDocument?.body ?? null;
  } catch (error) {
    logExpected('preview-search-model: read a frame', 'a browser may throw rather than answer null for a cross-origin frame; there is nothing to read', error);
    return null;
  }
}

/**
 * The default exclusion (R1): the fold gutter/toggle controls (`.preview-fold-toggle`,
 * `.preview-fold-gutter` — `contracts/menus-commands-controls.md` "Gutter controls"), and anything
 * `aria-hidden="true"`.
 */
export function defaultPreviewSearchExclusion(node: TextModelNode): boolean {
  return (
    // 074 R6d — what a page carries but never draws as text (an HTML Preview's page keeps its own `<style>`).
    NOT_TEXT.has(node.nodeName?.toUpperCase() ?? '') ||
    node.getAttribute?.('aria-hidden') === 'true' ||
    // What throng drew, in throng's document only: an HTML Preview page's own element of the same name is the author's.
    (inThrongDocument(node) && isThrongDrawn(node))
  );
}

/** Throng's own chrome, diagrams and equations, by class and attribute. */
function isThrongDrawn(node: TextModelNode): boolean {
  return (
    hasClass(node, 'preview-fold-toggle') ||
    hasClass(node, 'preview-fold-gutter') ||
    // 054 FR-032 — a rendered diagram: its labels are drawing, and its toolbar is chrome.
    hasClass(node, 'preview-diagram-host') ||
    // 075 FR-049 — a typeset equation is drawing too; with Typeset math off it is plain source text, and found.
    (node.getAttribute?.(MATH_TYPESET_ATTRIBUTE) ?? null) !== null
  );
}

/** A source's texts joined one per line, cached by the texts array: a grid of a million cells is joined once per content. */
const blocks = new WeakMap<readonly string[], SourceBlock>();

function blockOf(texts: readonly string[]): SourceBlock {
  const cached = blocks.get(texts);
  if (cached !== undefined) return cached;
  let count = 0;
  for (const t of texts) if (t.length > 0) count += 1;
  const starts = new Int32Array(count);
  const lengths = new Int32Array(count);
  const keys = new Int32Array(count);
  const parts: string[] = [];
  let at = 0;
  let k = 0;
  texts.forEach((t, index) => {
    if (t.length === 0) return;
    starts[k] = at;
    lengths[k] = t.length;
    keys[k] = index;
    parts.push(t);
    at += t.length + 1;
    k += 1;
  });
  const block: SourceBlock = { text: parts.join('\n'), starts, lengths, keys };
  blocks.set(texts, block);
  return block;
}

/**
 * Walk `root`'s text nodes in document order, skipping any element `isExcluded` accepts (and its subtree). An element
 * with a registered text source (#875) contributes the source's texts instead of its children's, set off by line breaks.
 */
export function buildPreviewTextModel(
  root: TextModelNode,
  isExcluded: (node: TextModelNode) => boolean = defaultPreviewSearchExclusion,
): PreviewTextModel {
  let text = '';
  let pending = false;
  const entries: OffsetEntry[] = [];

  const walk = (node: TextModelNode): void => {
    if (node.nodeType === ELEMENT_NODE && isExcluded(node)) return;
    const source = node.nodeType === ELEMENT_NODE ? textSourceOf(node) : undefined;
    if (source !== undefined) {
      if (source.pending?.() === true) pending = true;
      const basis = source.texts();
      const block = blockOf(basis);
      if (block.text.length === 0) return;
      text += '\n';
      entries.push({ from: text.length, to: text.length + block.text.length, source, block, basis });
      text += `${block.text}\n`;
      return;
    }
    if (node.nodeType === TEXT_NODE) {
      const value = node.nodeValue ?? '';
      if (value.length > 0) {
        entries.push({ from: text.length, to: text.length + value.length, node });
        text += value;
      }
      return;
    }
    const inner = node.nodeType === ELEMENT_NODE ? frameBody(node) : null;
    if (inner !== null) {
      walk(inner);
      return;
    }
    for (let i = 0; i < node.childNodes.length; i += 1) walk(node.childNodes[i]!);
  };
  walk(root);

  return pending ? { text, entries, pending } : { text, entries };
}

/**
 * The (node, node-local offset) an absolute model offset falls in, for building a `Range`. Valid one
 * past a node's last character too (a `Range` boundary there is ordinary — the end of a match that
 * lands exactly at a text-node join). `null` past the end of the model.
 */
export function locate(model: PreviewTextModel, offset: number): { node: TextModelNode; offset: number } | null {
  const { entries } = model;
  // Entries are contiguous and ascending, so the owner is found by binary search — a 10,000-line document
  // locates thousands of ranges per frame (049 occurrences), and a scan per range was O(ranges × entries).
  let lo = 0;
  let hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const entry = entries[mid]!;
    // Half-open [from, to) — an offset sitting exactly on a join belongs to the node that STARTS
    // there, not the one that ends there, so a match beginning at a join lands in the right node.
    // The one exception is the model's very last character-past-the-end (locate(model, text.length)),
    // which has no next entry to claim it: the final entry answers for it too.
    const isLast = mid === entries.length - 1;
    if (offset < entry.from) hi = mid - 1;
    else if (offset < entry.to || (isLast && offset === entry.to)) return resolve(entry, offset, false);
    else lo = mid + 1;
  }
  return null;
}

/**
 * Which of a source block's texts `rel` (an offset into the block) falls in, and the offset within it. `end` reads an
 * offset on a text's end as that text's, as a range's end is; otherwise an offset there is in the line break after it.
 */
function textIn(block: SourceBlock, rel: number, end: boolean): { k: number; offset: number } | null {
  const target = end ? rel - 1 : rel;
  let lo = 0;
  let hi = block.starts.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (block.starts[mid]! <= target) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (k < 0) return null;
  const offset = rel - block.starts[k]!;
  const length = block.lengths[k]!;
  if (end ? offset > length : offset >= length) return null;
  return { k, offset };
}

/** The drawn node and node-local offset of `offset` in `entry`; `null` for a source's text the body has not drawn. */
function resolve(entry: OffsetEntry, offset: number, end: boolean): { node: TextModelNode; offset: number } | null {
  if (entry.source === undefined) return { node: entry.node, offset: offset - entry.from };
  const at = textIn(entry.block, offset - entry.from, end);
  if (at === null) return null;
  const index = entry.block.keys[at.k]!;
  if (entry.source.pointAt !== undefined) return entry.source.pointAt(index, at.offset, end);
  const node = entry.source.nodeAt(index);
  return node === null ? null : { node, offset: at.offset };
}

/**
 * #875 — the source text a match starting at `offset` is in, when it is in a source's block: the source, and the
 * text's index in it, and where in that text it starts. Find asks that source to reveal a match the body has not drawn.
 */
export function sourceTextAt(model: PreviewTextModel, offset: number): { source: TextSource; index: number; offset: number } | null {
  for (const entry of model.entries) {
    if (entry.source === undefined || offset < entry.from || offset >= entry.to) continue;
    const at = textIn(entry.block, offset - entry.from, false);
    return at === null ? null : { source: entry.source, index: entry.block.keys[at.k]!, offset: at.offset };
  }
  return null;
}

/** Where the text a new search looks through first starts in the model: at the first source's own start (a grid's selection), else at the beginning. */
function searchStart(model: PreviewTextModel): number {
  for (const entry of model.entries) {
    if (entry.source === undefined) continue;
    const { keys, starts } = entry.block;
    const at = entry.source.startAt();
    if (at <= 0) return 0;
    // `keys` ascends: the first text at or after the start that is not empty.
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keys[mid]! < at) lo = mid + 1;
      else hi = mid;
    }
    return lo === keys.length ? entry.to : entry.from + starts[lo]!;
  }
  return 0;
}

/**
 * The match a new search shows first: the first in what is selected, else the first from the selection's start on, round
 * to the first of all when nothing follows it; -1 with no match.
 */
export function firstMatch(model: PreviewTextModel, matches: Match[]): number {
  const first = indexFrom(matches, searchStart(model));
  const entry = model.entries.find((e) => e.source !== undefined);
  if (first < 0 || entry?.source?.selected === undefined) return first;
  const { source, block, from, to } = entry;
  // Both the matches and the block's texts ascend, so one pass over each finds the text every match is in.
  let k = 0;
  for (let i = first; i < matches.length && matches[i]!.from < to; i++) {
    const rel = matches[i]!.from - from;
    if (rel < 0) continue;
    while (k + 1 < block.starts.length && block.starts[k + 1]! <= rel) k += 1;
    if (source.selected!(block.keys[k]!)) return i;
  }
  return first;
}

/** The first index in `matches` (sorted by `from`) whose `from` is at or after `offset`. */
function firstFromAt(matches: readonly Match[], offset: number): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (matches[mid]!.from < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * #875 — the indices, ascending, of the matches that can have a range now: every match outside a source's block, and
 * each match in a source text the body has drawn. A grid's block can hold millions of matches while it draws a few
 * hundred cells, and Find repaints on every redraw, so a repaint looks up the drawn texts' matches rather than trying
 * every match in the file.
 */
export function paintableMatches(model: PreviewTextModel, matches: readonly Match[]): number[] {
  const out: number[] = [];
  let next = 0;
  for (const entry of model.entries) {
    if (entry.source === undefined) continue;
    const blockStart = firstFromAt(matches, entry.from);
    for (let i = next; i < blockStart; i++) out.push(i);
    next = firstFromAt(matches, entry.to);
    const { keys, starts, lengths } = entry.block;
    for (const index of entry.source.drawn()) {
      // `keys` ascends, so the drawn text's place in the block is a binary search away.
      let lo = 0;
      let hi = keys.length - 1;
      let k = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const key = keys[mid]!;
        if (key === index) {
          k = mid;
          break;
        }
        if (key < index) lo = mid + 1;
        else hi = mid - 1;
      }
      if (k < 0) continue;
      const from = entry.from + starts[k]!;
      const to = from + lengths[k]!;
      for (let i = firstFromAt(matches, from); i < matches.length && matches[i]!.from < to; i++) out.push(i);
    }
  }
  for (let i = next; i < matches.length; i++) out.push(i);
  return out.sort((a, b) => a - b);
}

/**
 * {@link locate} for a range's END: an offset on a join belongs to the node that ENDS there. Resolved into the next
 * node, a match ending at the end of a paragraph would end at offset 0 of the next one, and Chromium gives such a
 * range a second client rect — a find frame on the next line's first letter (MT-48, 2026-11-21).
 */
export function locateEnd(model: PreviewTextModel, offset: number): { node: TextModelNode; offset: number } | null {
  const { entries } = model;
  const first = entries[0];
  if (first !== undefined && first.source === undefined && offset === first.from) return { node: first.node, offset: 0 };
  let lo = 0;
  let hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const entry = entries[mid]!;
    // Half-open the other way, (from, to].
    if (offset <= entry.from) hi = mid - 1;
    else if (offset <= entry.to) return resolve(entry, offset, true);
    else lo = mid + 1;
  }
  return null;
}

/** The last text searched and the document it was split into (#875): see {@link findPreviewMatches}. */
let lastDoc: { text: string; doc: CodeMirrorText } | null = null;

/**
 * Every match of `term` in the model's rendered text, through core's `editorMatches` — the SAME
 * matcher the editor uses, so match-case / whole-word behave identically here (FR-001).
 */
export function findPreviewMatches(model: PreviewTextModel, term: string, modes: MatchModes): Match[] {
  if (term.length === 0 || model.text.length === 0) return [];
  // #875 — a grid's text is every cell of its file, and each keystroke in the find box searches that same text again:
  // the document it splits into is kept until the text changes.
  if (lastDoc === null || lastDoc.text !== model.text) lastDoc = { text: model.text, doc: CodeMirrorText.of(model.text.split('\n')) };
  return editorMatches(lastDoc.doc, term, modes);
}
