/**
 * F1 (`help.open`) in a window that does not mount the window dispatcher (080 FR-010, US2 AC3):
 * the preferences window, the Resource Monitor and About.
 *
 * The main window and every sub-workspace window get the chord from `keybindings/window-dispatcher.tsx`.
 * These three have no workspace and no dispatcher, so this is the same decision made the same way —
 * the user's LIVE bindings (`useKeybindings`), core's resolver (`resolveAction`), the dispatcher's own
 * key normalisation (`resolveKeydown`) — over the one opener. A window without a terminal has no scope
 * that withholds the key, so it is resolved in the `explorer` scope, the fallback `currentScope` uses
 * when no panel is active (`help.open` is live in every scope but `terminal`).
 */
import { useEffect, useRef } from 'react';
import { resolveAction, startPageUrl } from '@throng/core';
import { resolveKeydown, windowProducedEvent } from '../config/chord-key.js';
import { useKeybindings } from '../config/config-store.js';
import { focusedHelpUrl } from '../common/help-link.js';
import { effectiveHelpBase, openHelp } from './help-opener.js';

/**
 * Whether `e` is the user's live `help.open` chord. A dialog that opens its own section of the guide asks this and
 * leaves the window's start-page route alone (082 FR-014k).
 */
export function isHelpKey(e: KeyboardEvent, keybindings: Parameters<typeof resolveAction>[0]): boolean {
  return resolveKeydown(e, (ev) => resolveAction(keybindings, ev, 'explorer'), windowProducedEvent(e)) === 'help.open';
}

/**
 * `section` is the guide URL F1 opens in a window that has a section of its own (082 FR-162: the same one its (?) opens);
 * without it F1 opens the guide's start page. A function is asked at the key press, for a window whose section depends on
 * what has focus or is under the pointer (Preferences, 082 FR-181, FR-183).
 */
export function useHelpKey(section?: string | (() => string | undefined)): void {
  const keybindings = useKeybindings();
  // Read through a ref so a rebind does not depend on the listener being re-subscribed in time.
  const live = useRef(keybindings);
  live.current = keybindings;
  const sectionRef = useRef(section);
  sectionRef.current = section;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // Someone already took the key: the Key Bindings chord-capture box listens at the window in the
      // capture phase and consumes every key, F1 included — a user binding F1 to something must not
      // also be sent to the browser.
      if (e.defaultPrevented) return;
      const action = resolveKeydown(e, (ev) => resolveAction(live.current, ev, 'explorer'), windowProducedEvent(e));
      if (action !== 'help.open') return;
      e.preventDefault();
      // 082 FR-175: a Preferences control with a (?) of its own opens that (?)'s section.
      const own = sectionRef.current;
      openHelp(focusedHelpUrl(document.activeElement) ?? (typeof own === 'function' ? own() : own) ?? startPageUrl(effectiveHelpBase()));
    };
    // BUBBLE phase on purpose (the dispatcher is capture, to beat a terminal; these windows have none):
    // a consumer that stops the key on its way down, as the capture box does, is never overridden.
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
