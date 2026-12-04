/**
 * Tab never takes focus out of a panel or side pane on its own (maintainer's v1 review, 2026-11-27, T11), and wraps
 * at the ends (083 FR-017).
 *
 * The browser moves focus to the next tab stop in document order, which past a panel's last control is the next
 * panel, the tab strip or File Explorer. So a Tab with no tab stop left after it INSIDE the panel goes to the panel's
 * first stop, and a Shift+Tab with none before it goes to the last. One with a stop left is the browser's own move.
 * The left pane is one loop across both its sections: past the last sub-workspace, Tab returns to the project list.
 *
 * Moving BETWEEN panels is the `focus.*` chords' job, never Tab's. A key a surface already handled (the grid,
 * CodeMirror, xterm) arrives default-prevented and is left alone, and so is one from a portal (a dialog drawn at the
 * document's top level): its keydown bubbles through the React tree but its element is not inside the panel.
 */
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const TAB_STOP_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

function tabStops(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TAB_STOP_SELECTOR)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[inert]') && el.getClientRects().length > 0,
  );
}

/** Whether a Tab (`back` false) or Shift+Tab from `from` has a tab stop left inside `root`. */
export function hasTabStopBeyond(root: HTMLElement, from: HTMLElement, back: boolean): boolean {
  return stopsBeyond(tabStops(root), from, back);
}

function stopsBeyond(stops: readonly HTMLElement[], from: HTMLElement, back: boolean): boolean {
  return stops.some((el) => {
    if (el === from) return false;
    const pos = from.compareDocumentPosition(el);
    return (pos & (back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING)) !== 0;
  });
}

/** Compose into a panel root's `onKeyDown`. */
export function keepTabInPanel(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
  const root = event.currentTarget;
  const from = event.target;
  if (!(from instanceof HTMLElement) || !root.contains(from)) return;
  const stops = tabStops(root);
  if (stopsBeyond(stops, from, event.shiftKey)) return;
  event.preventDefault();
  (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
}
