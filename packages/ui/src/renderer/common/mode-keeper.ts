/**
 * Only Esc, Select panel or a click elsewhere takes the keyboard out of its mode. A re-render that removes the focused
 * element (a Markdown task box toggled with Space, a header button redrawn, a list re-keyed) would otherwise drop
 * focus to the page, which is App Mode.
 *
 * So the element focus was last on is remembered, and when a DOM change removes it while focus has fallen to the page,
 * focus goes to its replacement: the element in the same panel with the same tag and the same identity (a task box's
 * source line, an id, a test id). With none, focus stays in the same mode in the same panel: the content in Panel Body
 * Mode, the body stop in Panel Mode, the frame in Workspace Mode. A panel that went with the element (closed, or its
 * tab switched away) is left alone, as is focus the user has already moved.
 */
import { bodyStop, focusBodyStop, panelFrameOf } from './panel-chrome.js';
import { keyboardModeOf, panelOf, type KeyboardMode } from './keyboard-mode.js';
import { enterPanel } from '../workspace/panel-frame.js';

/** The attributes that say which element a re-render drew in another's place, most specific first. */
const IDENTITY = ['data-task-line', 'id', 'data-testid', 'aria-label'] as const;

interface Lost {
  readonly el: HTMLElement;
  readonly mode: KeyboardMode;
  readonly panelId: string;
  readonly part: string | null;
}

function replacementOf(lost: Lost, frame: HTMLElement): HTMLElement | null {
  const scope = (lost.part !== null ? frame.querySelector<HTMLElement>(`[data-panel-chrome="${lost.part}"]`) : null) ?? frame;
  for (const attr of IDENTITY) {
    const value = lost.el.getAttribute(attr);
    if (value === null) continue;
    const match = scope.querySelector<HTMLElement>(`${lost.el.tagName.toLowerCase()}[${attr}="${CSS.escape(value)}"]`);
    if (match) return match;
  }
  return null;
}

/** How long after a fallback a replacement drawn in a later step still takes focus from it. */
const LATE_REPLACEMENT_MS = 1500;

function focusReplacement(lost: Lost, frame: HTMLElement): boolean {
  const replacement = replacementOf(lost, frame);
  if (!replacement) return false;
  replacement.focus({ preventScroll: true });
  return frame.ownerDocument.activeElement === replacement;
}

/** Keeps the mode; true when focus went to the replacement, false when it fell back to the panel's own surface. */
function keepMode(lost: Lost, frame: HTMLElement): boolean {
  if (focusReplacement(lost, frame)) return true;
  const doc = frame.ownerDocument;
  // A caret lost to a re-render is not put back: its mode is the panel's content again.
  if (lost.mode === 'panelBody' || lost.mode === 'caretSelection') enterPanel(frame, lost.panelId);
  else if (lost.mode === 'panel') {
    const body = bodyStop(lost.panelId, doc);
    if (body) focusBodyStop(body);
  } else if (lost.mode === 'workspace') frame.focus({ preventScroll: true });
  return false;
}

export function installModeKeeper(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  let last: Lost | null = null;
  // A fallback taken before the re-render drew the replacement: the replacement takes focus when it arrives, while
  // focus is still on the fallback.
  let late: { lost: Lost; fallback: Element | null; until: number } | null = null;
  const onFocusIn = (e: FocusEvent): void => {
    const el = e.target instanceof HTMLElement ? e.target : null;
    const panelId = panelOf(el);
    const mode = keyboardModeOf(el);
    last =
      el !== null && panelId !== null && mode !== 'app'
        ? { el, mode, panelId, part: el.closest('[data-panel-chrome]')?.getAttribute('data-panel-chrome') ?? null }
        : null;
  };
  const observer = new MutationObserver(() => {
    if (late !== null) {
      const frame = panelFrameOf(late.lost.panelId, doc);
      if (Date.now() > late.until || doc.activeElement !== late.fallback || frame === null) late = null;
      else if (focusReplacement(late.lost, frame)) late = null;
    }
    if (last === null || last.el.isConnected) return;
    const lost = last;
    last = null;
    // Focus the user moved (or that a surface took on purpose) is theirs: only a drop to the page is kept.
    if (doc.activeElement !== null && doc.activeElement !== doc.body) return;
    const frame = panelFrameOf(lost.panelId, doc);
    if (frame && !keepMode(lost, frame)) late = { lost, fallback: doc.activeElement, until: Date.now() + LATE_REPLACEMENT_MS };
  });
  root.addEventListener('focusin', onFocusIn);
  observer.observe(root, { childList: true, subtree: true });
  return () => {
    root.removeEventListener('focusin', onFocusIn);
    observer.disconnect();
  };
}
