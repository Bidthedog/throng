/**
 * The Help window's keyboard, on the toolbar's side (083). The window is two documents: this toolbar (with the title
 * bar) and the guide, which main draws in a view of its own. Tab past this document's last stop goes to the guide's
 * first, Shift+Tab before its first to the guide's last, and the guide hands the keyboard back the same way
 * (`site/assets/site.js`, `main/help-window.ts`). Esc closes the window, as it closes Preferences.
 */

const STOPS = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** This document's Tab stops, in order. */
export function toolbarStops(doc: Document = document): HTMLElement[] {
  return [...doc.querySelectorAll<HTMLElement>(STOPS)].filter((el) => el.tabIndex >= 0 && !el.closest('[inert]'));
}

/** What a key on this document does to the window: hand the keyboard to the guide at an edge, close, or nothing. */
export function helpToolbarKey(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'defaultPrevented'>,
  stops: readonly HTMLElement[],
  active: Element | null,
): { kind: 'guide'; edge: 'first' | 'last' } | { kind: 'close' } | null {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key === 'Escape' && !e.shiftKey) return { kind: 'close' };
  if (e.key !== 'Tab') return null;
  const at = active instanceof HTMLElement ? stops.indexOf(active) : -1;
  if (e.shiftKey) return at <= 0 ? { kind: 'guide', edge: 'last' } : null;
  return at === -1 || at === stops.length - 1 ? { kind: 'guide', edge: 'first' } : null;
}

/** The guide handed the keyboard back: focus this document's first or last stop. */
export function focusToolbarEdge(edge: 'first' | 'last', doc: Document = document): void {
  const stops = toolbarStops(doc);
  (edge === 'last' ? stops[stops.length - 1] : stops[0])?.focus();
}
