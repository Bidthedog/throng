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

/** A panel body's own Tab stops in Panel Body Mode: its content, never a status bar drawn inside it. */
export function bodyTabStops(body: HTMLElement): HTMLElement[] {
  return tabStops(body).filter((el) => el.closest('[data-panel-chrome="status"]') === null);
}

/**
 * Focus a Tab stop. A page's frame (an HTML preview's) is entered at its first stop, or (`last`) its last, as Tab
 * into it from either side enters it: focusing the frame element alone lands on no element of the page.
 */
export function focusTabStop(el: HTMLElement, last: boolean): void {
  const page = el instanceof HTMLIFrameElement ? el.contentDocument : null;
  if (page?.body) {
    const inner = tabStops(page.body);
    const target = last ? inner[inner.length - 1] : inner[0];
    if (target) {
      target.focus();
      return;
    }
  }
  el.focus();
}

/** Compose into a panel root's `onKeyDown`. */
export function keepTabInPanel(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
  const panel = event.currentTarget;
  const from = event.target;
  if (!(from instanceof HTMLElement) || !panel.contains(from)) return;
  // In Panel Body Mode the loop is the body's content alone: never the title bar, nor a status bar drawn inside it.
  const body = from.closest<HTMLElement>('[data-panel-chrome="body"]');
  const inBody = body !== null && body !== from && panel.contains(body) && from.closest('[data-panel-chrome="status"]') === null;
  const root = inBody ? body : panel;
  const stops = inBody ? bodyTabStops(root) : tabStops(root);
  if (stopsBeyond(stops, from, event.shiftKey)) return;
  event.preventDefault();
  const next = event.shiftKey ? stops[stops.length - 1] : stops[0];
  if (next) focusTabStop(next, event.shiftKey);
}
