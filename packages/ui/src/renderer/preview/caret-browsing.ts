/**
 * Caret browsing in a preview's body (083 slice 1 row 13, decision D2), as Chromium and Firefox offer it on F7: a text
 * caret the arrows move through the document, Shift with them selects, and the copy key copies. Before it, only
 * Select All could select a preview's text from the keyboard.
 *
 * The caret is the engine's own: the content root is made editable, and every edit is refused (`beforeinput`, `drop`,
 * `paste`, `cut`), so the arrows, Home, End and the word and page keys move and select exactly as they do in an editor
 * without a character ever changing. `preview.caretBrowsing` toggles it per panel; the Markdown, PDF and HTML bodies
 * register their root (the HTML page's lives in its frame's document).
 */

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

/** `preview.caretBrowsing`: turn the panel's caret on or off. `false` when the panel offers none (the key is left alone). */
export function toggleCaretBrowsing(panelId: string): boolean {
  const entry = registry.get(panelId);
  if (entry === undefined) return false;
  if (entry.off !== null) {
    entry.off();
    entry.off = null;
    return true;
  }
  const root = entry.root();
  if (root === null) return false;
  entry.off = caretBrowse(root);
  return true;
}

/** Whether the panel's caret is on. */
export function caretBrowsingOn(panelId: string): boolean {
  return registry.get(panelId)?.off != null;
}

const REFUSED = ['beforeinput', 'drop', 'paste', 'cut'] as const;

/** Put a caret in `root` and keep its text unchanged. Returns what turns it off again; the selection is kept. */
export function caretBrowse(root: HTMLElement): () => void {
  const refuse = (e: Event): void => e.preventDefault();
  for (const type of REFUSED) root.addEventListener(type, refuse);
  root.setAttribute('contenteditable', 'true');
  root.spellcheck = false;
  root.setAttribute('aria-readonly', 'true');
  root.setAttribute(CARET_BROWSING_ATTR, '');
  // Focus can move the selection, so the reader's own range inside the body is taken first and put back.
  const selection = root.ownerDocument.getSelection();
  const kept =
    selection !== null && selection.rangeCount > 0 && root.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
  root.focus({ preventScroll: true });
  if (kept !== null && selection !== null) {
    selection.removeAllRanges();
    selection.addRange(kept);
  } else placeCaret(root);
  return () => {
    for (const type of REFUSED) root.removeEventListener(type, refuse);
    root.removeAttribute('contenteditable');
    root.removeAttribute('spellcheck');
    root.removeAttribute('aria-readonly');
    root.removeAttribute(CARET_BROWSING_ATTR);
  };
}

/**
 * Where the caret starts when the reader has selected nothing in the root: the first text shown at its top-left, else
 * the start of the document.
 */
function placeCaret(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const selection = doc.getSelection();
  if (selection === null) return;
  const box = root.getBoundingClientRect();
  const atPoint = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(
    box.left + 8,
    box.top + 8,
  );
  if (atPoint && root.contains(atPoint.startContainer)) {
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
