/**
 * #875 — a body that draws only part of its text (a virtualised grid draws the cells near its window) tells the
 * preview's find what the rest of its text is.
 *
 * The find text model walks the body's DOM, and a cell the grid has not drawn has no DOM to walk, so a value outside
 * the drawn window was reported absent. A body registers a source for its root element: the model takes the root's
 * text from the source, every text in reading order, and never walks the root's own children (a grid's row numbers
 * and column letters are chrome, not text of the file). A match in a text the body has not drawn has no range until
 * the body draws it: find asks the source to reveal that text, and repaints when the source reports a redraw.
 *
 * Like `node-reveal.ts`, the chrome knows only the registry, never which body registered (no surface names a
 * provider). Structural types, no DOM globals: the model that reads this runs in the unit project's Node environment.
 */
import type { TextModelNode } from './preview-search-model.js';

export interface TextSource {
  /**
   * Every searchable text under the root, in reading order: each exactly as the body draws it when it is on screen,
   * so an offset into a text is an offset into its drawn text node. The same array is returned until the content
   * changes, so a caller may cache what it derives from it by identity.
   */
  texts(): readonly string[];
  /** The drawn text node holding text `index`, or `null` while the body has not drawn it. */
  nodeAt(index: number): TextModelNode | null;
  /**
   * For a body that draws one text in several nodes (a PDF page's runs): the node character `offset` of text `index` is
   * in, and where in that node. `end` reads an offset on a join as the end of the node before it, as a range's end is.
   * Absent, a text is the one node `nodeAt` gives.
   */
  pointAt?(index: number, offset: number, end: boolean): { node: TextModelNode; offset: number } | null;
  /** Whether `texts()` is still being read; the body refreshes find once it is whole. Absent, it always is. */
  pending?(): boolean;
  /**
   * The index of every text the body has drawn now, in any order. Find paints only the matches in these, so a
   * repaint costs what is on screen, not every match in the file.
   */
  drawn(): Iterable<number>;
  /** Bring text `index` into view. The body draws it on its next redraw, which it reports through `onDrawn`. */
  reveal(index: number): void;
  /**
   * For a body whose next redraw may not be the one that draws a revealed text: whether that text is still wanted. It is
   * not once the reader has moved the view themselves. Absent, the next redraw settles the reveal.
   */
  awaitingReveal?(): boolean;
  /**
   * The current match is characters `from` to `to` of text `index`, or `null` for none. A body that can draw a text with
   * part of it cut off shows that part until told of another. Told again on every repaint, so it costs little unchanged.
   */
  showMatch(match: { index: number; from: number; to: number } | null): void;
  /** The index of the text a new search starts at: the first match in it or after it is the first one shown. */
  startAt(): number;
  /**
   * Whether text `index` is in what is selected: a new search shows the first match in a selected text before any other
   * after `startAt`. A selected column's texts are not side by side in reading order. Absent, the start alone decides.
   */
  selected?(index: number): boolean;
  /** Called after each redraw that changes which texts are drawn. Returns the call that removes the listener. */
  onDrawn(listener: () => void): () => void;
}

const sources = new WeakMap<object, TextSource>();

/** Register `source` as the text of everything under `root`. Returns the call that removes it. */
export function registerTextSource(root: object, source: TextSource): () => void {
  sources.set(root, source);
  return () => {
    if (sources.get(root) === source) sources.delete(root);
  };
}

/** The source registered for `node` itself (not an ancestor), if any. */
export function textSourceOf(node: object): TextSource | undefined {
  return sources.get(node);
}
