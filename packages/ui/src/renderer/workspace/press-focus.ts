/**
 * A press with any mouse button on a panel gives it focus, as well as making it the active panel, so that every
 * action after it (Ctrl+wheel, a zoom chord, a key) lands on that panel.
 *
 * MT-08 (the maintainer, 2026-12-16): a middle-button drag on a diagram made its panel active, but the drag
 * prevents its press (no autoscroll), which in Chromium also cancels the focus the press would move; focus stayed in
 * the panel clicked before, and Ctrl+wheel, which follows focus, zoomed that one. The browser moves no focus for a
 * prevented press, and on a press over content that takes none it sends focus to the page; neither leaves it in the
 * panel the user pressed.
 *
 * So the panel frame's `pointerdown` calls {@link focusPanelOnPress}. A press that cannot move focus itself (any
 * button but the left, or one a handler prevented) moves it now; every press is checked again once the browser's own
 * focus has run, and focus that went to the page, or stayed where it was before the press, is moved into the panel.
 * Focus the press put anywhere else (a menu, a dialog) is left alone.
 */
import { focusPanel } from './panel-focus.js';

/** The nearest element from `target` up to `host` (not including it) that takes focus from a click. */
function focusableAt(host: HTMLElement, target: EventTarget | null): HTMLElement | null {
  let el = target instanceof Element ? target : null;
  while (el !== null && el !== host) {
    if (el instanceof HTMLElement && el.tabIndex >= 0 && !el.hasAttribute('disabled')) return el;
    el = el.parentElement;
  }
  return null;
}

function focusInto(host: HTMLElement, target: EventTarget | null, panelId: string): void {
  if (!host.isConnected) return;
  const own = focusableAt(host, target);
  if (own !== null) {
    own.focus({ preventScroll: true });
    if (host.contains(document.activeElement)) return;
  }
  if (focusPanel(panelId) && host.contains(document.activeElement)) return;
  host.focus({ preventScroll: true });
}

/**
 * Give panel `panelId` (its frame `host`) focus for a press at `target` with mouse button `button`. `prevented`: a
 * handler inside the panel cancelled the press, so the browser moves no focus for it.
 */
export function focusPanelOnPress(host: HTMLElement, target: EventTarget | null, panelId: string, button: number, prevented: boolean): void {
  const before = document.activeElement;
  if (!host.contains(before) && (button !== 0 || prevented)) focusInto(host, target, panelId);
  setTimeout(() => {
    const now = document.activeElement;
    if (host.contains(now)) return;
    if (now === null || now === document.body || now === before) focusInto(host, target, panelId);
  }, 0);
}
