/**
 * Caret browsing in a preview's body (083 slice 1 row 13, decision D2), as Chromium and Firefox offer it on F7: a text
 * caret the arrows move through the document, Shift with them selects, and the copy key copies. Before it, only
 * Select All could select a preview's text from the keyboard. It is the preview's form of Caret Selection Mode
 * (`common/caret-selection.ts`, MT-11): Ctrl+Shift+M turns it on and off, and Esc turns it off, leaving the reader in
 * Panel Body Mode with the selection kept.
 *
 * The caret is the engine's own: the content root is made editable, and every edit is refused (`beforeinput`, `drop`,
 * `paste`, `cut`), so the arrows, Home, End and the word and page keys move and select exactly as they do in an editor
 * without a character ever changing. It is drawn as the mode's bar (`common/caret-bar.ts`), the engine's own made
 * transparent: a frame's page and a PDF's transparent text layer would otherwise each give it a colour of their own. `preview.caretBrowsing` toggles it per panel; the Markdown, PDF and HTML bodies
 * register their root (the HTML page's lives in its frame's document).
 */

import { selectionCaret, showCaretBar } from '../common/caret-bar.js';
import { enterCaretSelection, isModeCopyKey } from '../common/caret-selection.js';
import { positionedCaretKey, type CaretGoal } from './caret-lines.js';

/** Marks a root while the caret is on: the state a test or a style reads. */
export const CARET_BROWSING_ATTR = 'data-caret-browsing';

interface Registered {
  readonly root: () => HTMLElement | null;
  off: (() => void) | null;
}

const registry = new Map<string, Registered>();

/** A body offers caret browsing on `root`. Returns the unregister, which also turns the caret off. */
export function registerCaretBrowsing(panelId: string, root: () => HTMLElement | null): () => void {
  const entry: Registered = { root, off: null };
  registry.set(panelId, entry);
  return () => {
    entry.off?.();
    entry.off = null;
    if (registry.get(panelId) === entry) registry.delete(panelId);
  };
}

/** A point in the window's coordinates: where the body menu was opened. */
export interface CaretPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * `preview.caretBrowsing`: turn the panel's caret on or off. `false` when the panel offers none (the key is left alone).
 * `at` is where the body menu was opened, which its Enter Caret Selection Mode row passes: the caret starts there when
 * the reader has selected nothing, rather than at the top-left of the view.
 */
export function toggleCaretBrowsing(panelId: string, at?: CaretPoint): boolean {
  const entry = registry.get(panelId);
  if (entry === undefined) return false;
  if (entry.off !== null) {
    entry.off();
    entry.off = null;
    return true;
  }
  const root = entry.root();
  if (root === null) return false;
  const exit = (): void => {
    if (entry.off === null) return;
    entry.off();
    entry.off = null;
  };
  entry.off = caretBrowse(root, exit, at);
  return true;
}

/** Whether the panel's body offers a caret at all: the body menu draws its Caret Selection Mode row only then. */
export function caretBrowsingOffered(panelId: string): boolean {
  return registry.has(panelId);
}

/** Whether the panel's caret is on. */
export function caretBrowsingOn(panelId: string): boolean {
  return registry.get(panelId)?.off != null;
}

const REFUSED = ['beforeinput', 'drop', 'paste', 'cut'] as const;

/**
 * Put a caret in `root` and keep its text unchanged. Returns what turns it off again; the selection is kept. `exit` is
 * how Esc and Select panel leave the mode: the registry's, so its state follows.
 */
export function caretBrowse(root: HTMLElement, exit?: () => void, at?: CaretPoint): () => void {
  const refuse = (e: Event): void => e.preventDefault();
  for (const type of REFUSED) root.addEventListener(type, refuse);
  let leave = (): void => {};
  let bar: { remove(): void } | null = null;
  const ownCaretColour = root.style.caretColor;
  const goal: CaretGoal = { x: null, at: null };
  /*
   * A page's root is in its frame's document. A menu opened over it takes focus, and closing it focuses the frame
   * element, which gives the frame's window focus but no element in it, so the caret keys moved nothing: the frame's
   * focus puts it back on the root, the selection kept.
   */
  const frame = root.ownerDocument.defaultView?.frameElement ?? null;
  const refocus = (): void => {
    focusKeeping(root);
  };
  frame?.addEventListener('focus', refocus);
  const stop = (): void => {
    for (const type of REFUSED) root.removeEventListener(type, refuse);
    frame?.removeEventListener('focus', refocus);
    root.removeEventListener('keydown', onKey);
    root.removeAttribute('contenteditable');
    root.removeAttribute('spellcheck');
    root.removeAttribute('aria-readonly');
    root.removeAttribute(CARET_BROWSING_ATTR);
    root.style.caretColor = ownCaretColour;
    bar?.remove();
    bar = null;
    leave();
  };
  // Esc puts the caret away and goes no further: the window's step out hears it as used.
  const onKey = (e: KeyboardEvent): void => {
    /*
     * MT-11 feedback — Ctrl+Shift+C, the terminal's copy key, copies as Ctrl+C does: the engine's copy on Ctrl+C
     * raises a `copy` event at the focused root, which the panel routes through its copy format (and an HTML page's
     * frame passes on). The same event, raised here, takes that one route.
     */
    if (isModeCopyKey(e) && e.shiftKey) {
      e.preventDefault();
      root.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true, composed: true }));
      return;
    }
    // A PDF's text is one positioned span per line, which the engine's caret keys cannot cross (`caret-lines.ts`).
    if (positionedCaretKey(root, e, goal)) return;
    if (e.key !== 'Escape' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    (exit ?? stop)();
  };
  root.addEventListener('keydown', onKey);
  root.setAttribute('contenteditable', 'true');
  root.spellcheck = false;
  root.setAttribute('aria-readonly', 'true');
  root.setAttribute(CARET_BROWSING_ATTR, '');
  if (!focusKeeping(root)) placeCaret(root, at);
  root.style.caretColor = 'transparent';
  bar = showCaretBar(root, () => selectionCaret(root));
  leave = enterCaretSelection(root, exit ?? stop);
  return stop;
}

/**
 * Focus `root`, keeping the reader's range inside it: focus can move the selection, so it is taken first and put back.
 * Returns whether there was one to keep.
 */
function focusKeeping(root: HTMLElement): boolean {
  const selection = root.ownerDocument.getSelection();
  const kept =
    selection !== null && selection.rangeCount > 0 && root.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
  // A backward selection keeps its direction: the moving end is where Shift and the arrows go on from.
  const backward = kept !== null && !kept.collapsed && selection?.anchorNode === kept.endContainer && selection.anchorOffset === kept.endOffset;
  root.focus({ preventScroll: true });
  if (kept === null || selection === null) return false;
  selection.removeAllRanges();
  if (backward) selection.setBaseAndExtent(kept.endContainer, kept.endOffset, kept.startContainer, kept.startOffset);
  else selection.addRange(kept);
  return true;
}

/**
 * Where the caret starts when the reader has selected nothing in the root: the text at `at` (where the body menu was
 * opened), else the first text shown at its top-left, else the start of the document.
 */
function placeCaret(root: HTMLElement, at?: CaretPoint): void {
  const doc = root.ownerDocument;
  const selection = doc.getSelection();
  if (selection === null) return;
  const lookup = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint;
  const rangeAt = (x: number, y: number): Range | null => {
    const range = lookup?.call(doc, x, y) ?? null;
    return range !== null && root.contains(range.startContainer) ? range : null;
  };
  const box = root.getBoundingClientRect();
  const inDoc = at === undefined ? null : framePoint(doc, at);
  const atPoint = (inDoc === null ? null : rangeAt(inDoc.x, inDoc.y)) ?? rangeAt(box.left + 8, box.top + 8);
  if (atPoint !== null) {
    selection.removeAllRanges();
    selection.addRange(atPoint);
    return;
  }
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => ((n.textContent ?? '').trim().length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  const first = walker.nextNode();
  const range = doc.createRange();
  if (first !== null) range.setStart(first, 0);
  else range.setStart(root, 0);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * `at`, in the window's coordinates, as `doc` reads it: a frame's page has its own, offset and scaled by its frame (the
 * inverse of `framePointToClient` in the HTML provider's `frame-input.ts`).
 */
function framePoint(doc: Document, at: CaretPoint): CaretPoint {
  const frame = doc.defaultView?.frameElement ?? null;
  if (frame === null) return at;
  const rect = frame.getBoundingClientRect();
  const sx = frame.clientWidth > 0 ? rect.width / frame.clientWidth : 1;
  const sy = frame.clientHeight > 0 ? rect.height / frame.clientHeight : 1;
  return { x: (at.x - rect.left) / sx, y: (at.y - rect.top) / sy };
}
