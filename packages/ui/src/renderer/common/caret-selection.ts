/**
 * Caret Selection Mode (083 slice 1 MT-11), the keyboard's fifth mode, one below Panel Body Mode: a caret the keys move
 * through a panel's text, Shift with them selecting. A preview's caret browsing (`preview/caret-browsing.ts`) and a
 * terminal's Select Text (`terminal/selection-mode.ts`) are its two forms, both entered with Ctrl+Shift+M (macOS
 * Shift+Cmd+M) and both left with Esc, back into Panel Body Mode.
 *
 * Each form marks the element its caret lives in for as long as it is on, and says how to leave it. The mode is read
 * from the marks, so `keyboard-mode.ts` and the status bar's pill need know nothing about either form. An HTML
 * preview's caret lives in its frame's document, so the window's own focus is on the frame element: the lookup goes
 * through it.
 */

import { hostTraits, logExpected } from '@throng/core';

/** Marks the element a caret is in while the mode is on. */
export const CARET_SELECTION_ATTR = 'data-caret-selection';

/** Sent on the window when the mode starts or ends: a frame's caret changes no focus the window can see. */
export const CARET_SELECTION_CHANGE = 'throng:caret-selection-change';

const exits = new WeakMap<Element, () => void>();

function announce(el: Element): void {
  const win = el.ownerDocument.defaultView;
  // A frame's document announces on the window that holds the frame, where the pill listens.
  const top = win?.frameElement?.ownerDocument.defaultView ?? win;
  top?.dispatchEvent(new Event(CARET_SELECTION_CHANGE));
}

/**
 * Mark `el` as in Caret Selection Mode; `exit` is how Esc, Select panel or a second press leaves it. Returns what
 * removes the mark, which the form calls whenever it leaves, however it leaves.
 */
export function enterCaretSelection(el: HTMLElement, exit: () => void): () => void {
  el.setAttribute(CARET_SELECTION_ATTR, '');
  exits.set(el, exit);
  announce(el);
  /*
   * MT-11 feedback — a left or middle press anywhere in the panel leaves the mode as Esc does and clears the selection:
   * the pointer has taken over, and a highlight the keyboard made would otherwise stay. Heard on the panel's frame in
   * the capture phase, before anything in the panel can stop it; an HTML page's press arrives there as the
   * `pointerdown` its frame element replays (`frame-input.ts`).
   *
   * The maintainer, on MT-11: "right-click should keep the mode and selection". The press that opens the body menu
   * leaves both alone, since the menu's rows act on them, and its `mousedown` is prevented so the browser moves neither
   * the caret (the root is editable while the mode is on, and Chromium puts the caret at a right-click there) nor
   * focus. A page's own `mousedown` is in its frame's document, so that document is heard too. `contextmenu` is left
   * to run: it opens the menu.
   */
  const doc = el.ownerDocument;
  const frame = doc.defaultView?.frameElement ?? null;
  const host = el.closest('[data-panel-host]') ?? frame?.closest('[data-panel-host]') ?? frame ?? el;
  const onPress = (e: Event): void => {
    if (isContextMenuPress(e as MouseEvent)) return;
    exit();
    doc.getSelection()?.removeAllRanges();
  };
  const keepCaret = (e: Event): void => {
    if (isContextMenuPress(e as MouseEvent)) e.preventDefault();
  };
  const pageDoc = frame === null ? null : doc;
  host.addEventListener('pointerdown', onPress, true);
  host.addEventListener('mousedown', keepCaret, true);
  pageDoc?.addEventListener('mousedown', keepCaret, true);
  // Its own flag, never the mark: a page redrawn in place loses the mark with every other attribute throng gave it.
  let left = false;
  return () => {
    if (left) return;
    left = true;
    host.removeEventListener('pointerdown', onPress, true);
    host.removeEventListener('mousedown', keepCaret, true);
    pageDoc?.removeEventListener('mousedown', keepCaret, true);
    el.removeAttribute(CARET_SELECTION_ATTR);
    exits.delete(el);
    announce(el);
  };
}

/**
 * Whether a press opens the context menu: the right button, or on macOS Ctrl with the primary button, which opens it
 * there. Caret Selection Mode keeps both the mode and the selection for it.
 */
export function isContextMenuPress(e: Pick<MouseEvent, 'button' | 'ctrlKey'>): boolean {
  return e.button === 2 || (e.button === 0 && e.ctrlKey && hostTraits().os === 'macos');
}

/**
 * The mode's copy keys, Ctrl+C and Ctrl+Shift+C, in every form of it (MT-11 feedback). Inside the mode no key reaches
 * a shell or a page, so the terminal's copy chord and the platform's copy key both copy, whichever the hand reaches.
 * macOS's Cmd+C is the platform's copy where the form already answers it.
 */
export function isModeCopyKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean {
  return e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'c';
}

/**
 * Where a copy from the caret in `root` says so (MT-11 feedback): the line box the selection's moving end is on, in the
 * window's coordinates (a frame's page offset by its frame), else `root`'s own box. jsdom draws no text, so there it is
 * always the box.
 */
export function caretCopyAnchor(root: Element): DOMRectReadOnly {
  const doc = root.ownerDocument;
  const frame = doc.defaultView?.frameElement ?? null;
  const offset = frame === null ? { x: 0, y: 0 } : { x: frame.getBoundingClientRect().left, y: frame.getBoundingClientRect().top };
  const shift = (r: DOMRectReadOnly): DOMRectReadOnly => new DOMRect(r.left + offset.x, r.top + offset.y, r.width, r.height);
  const selection = doc.getSelection();
  if (selection !== null && selection.rangeCount > 0 && root.contains(selection.focusNode)) {
    const range = selection.getRangeAt(0);
    const rects = typeof range.getClientRects === 'function' ? [...range.getClientRects()].filter((r) => r.height > 0) : [];
    // A backward selection's moving end is its start.
    const backward = !selection.isCollapsed && range.startContainer === selection.focusNode && range.startOffset === selection.focusOffset;
    const end = backward ? rects[0] : rects.at(-1);
    if (end !== undefined) {
      const x = backward ? end.left : end.right;
      return shift(new DOMRect(x, end.top, 0, end.height));
    }
  }
  return shift(root.getBoundingClientRect());
}

/** The marked element focus at `el` is in, through a same-origin frame's document, or null. */
export function caretSelectionAt(el: Element | null): Element | null {
  // Duck-typed: an element of a frame's document belongs to that frame's realm, not this one's `Element`.
  if (el === null || typeof el.closest !== 'function') return null;
  const own = el.closest(`[${CARET_SELECTION_ATTR}]`);
  if (own !== null) return own;
  if (el instanceof HTMLIFrameElement) {
    const inner = frameFocus(el);
    return caretSelectionAt(inner);
  }
  return null;
}

/** What has focus inside a same-origin frame; null for a cross-origin page, none of throng's. */
function frameFocus(frame: HTMLIFrameElement): Element | null {
  try {
    return frame.contentDocument?.activeElement ?? null;
  } catch (error) {
    logExpected('caret-selection: read the focus inside a frame', 'a cross-origin page refuses its document, and holds no throng mode', error);
    return null;
  }
}

/** Leave the mode focus at `el` is in. Returns whether there was one to leave. */
export function exitCaretSelectionAt(el: Element | null): boolean {
  const marked = caretSelectionAt(el);
  const exit = marked === null ? undefined : exits.get(marked);
  if (exit === undefined) return false;
  exit();
  return true;
}
