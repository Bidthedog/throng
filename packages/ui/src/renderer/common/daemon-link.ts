import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { DaemonLinkState } from '@throng/core';

/**
 * #860 hand test — how well this window's throng can reach its daemon, and the one gate every action that needs the
 * daemon passes.
 *
 * Main reads the link from every call it sends the daemon (`DaemonLinkMonitor`) and pushes it to every window; this
 * module holds the latest value for the window. An action that needs the daemon asks {@link refuseWhileDaemonDown}
 * before it changes anything: while the daemon cannot be reached the action is refused, nothing on screen changes,
 * and the status bar's daemon status flashes with the one notice that says why. Quitting throng never asks.
 */

const CONNECTED: DaemonLinkState = { link: 'connected', hung: false };

let state: DaemonLinkState = CONNECTED;
let subscribed = false;
/** The link has been red since it was last green. */
let wentDown = false;
/** Inside {@link followDaemon}: the change is not the user's, so nothing is refused. */
let following = 0;
const listeners = new Set<() => void>();
const refusalListeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

/**
 * Spread on a control whose action needs the daemon. While the daemon cannot be reached the pointer over it is the
 * not-allowed cursor (`theme.css`), and a press on it, by pointer or keyboard, is refused before the control hears it
 * ({@link refuseMarkedPress}). It works again as soon as the daemon answers.
 */
export const NEEDS_DAEMON: Readonly<Record<string, string>> = { 'data-needs-daemon': '' };

/** `NEEDS_DAEMON` when `needs`, else nothing: for a control only some of whose states need the daemon. */
export function needsDaemonIf(needs: boolean): Readonly<Record<string, string>> {
  return needs ? NEEDS_DAEMON : {};
}

/**
 * Spread on a surface that only DRAGGING needs the daemon for, such as a panel's title bar: the cursor alone. A press
 * still reaches it and the buttons on it, and the drag is refused by `DaemonPointerSensor` (`daemon-drag.ts`).
 */
export const DRAG_NEEDS_DAEMON: Readonly<Record<string, string>> = { 'data-needs-daemon': 'drag' };

/** Marks the window's root while the daemon cannot be reached; `theme.css` keys the not-allowed cursor on it. */
export const DAEMON_DOWN_ATTR = 'data-daemon-down';

function markRoot(): void {
  if (typeof document === 'undefined') return;
  const down = state.link === 'unreachable';
  document.documentElement.toggleAttribute(DAEMON_DOWN_ATTR, down);
  // The gate is there only while the daemon is not, so nothing is left to undo when it answers.
  window.removeEventListener('click', refuseMarkedPress, true);
  if (down) window.addEventListener('click', refuseMarkedPress, true);
}

/**
 * The one gate over every marked control. A key press on a button arrives as a click too, so this covers both. Text
 * fields inside a marked row (a name box) stay usable: what they save is refused where it is saved.
 */
function refuseMarkedPress(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const marked = target?.closest('[data-needs-daemon]:not([data-needs-daemon="drag"])');
  if (!marked || target?.closest('input, textarea, select')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  refuseWhileDaemonDown();
}

function set(next: DaemonLinkState): void {
  if (next.link === state.link && next.hung === state.hung) return;
  // Back only once green: yellow after red is a restart still under way, and a read sent then meets no daemon.
  if (next.link === 'unreachable') wentDown = true;
  const cameBack = wentDown && next.link === 'connected';
  if (cameBack) wentDown = false;
  state = next;
  markRoot();
  for (const listener of listeners) listener();
  if (cameBack) for (const listener of reconnectListeners) listener();
}

function ensureSubscribed(): void {
  if (subscribed) return;
  const api = window.throng?.daemon;
  if (!api?.onLink) return;
  subscribed = true;
  void api.link?.().then(set);
  api.onLink(set);
}

/** The link now. */
export function daemonLinkNow(): DaemonLinkState {
  ensureSubscribed();
  return state;
}

/** The link, re-rendering as it changes. */
export function useDaemonLink(): DaemonLinkState {
  return useSyncExternalStore(
    (listener) => {
      ensureSubscribed();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    daemonLinkNow,
  );
}

/**
 * Refuse an action that needs the daemon while it cannot be reached. Returns `true` when refused: the caller then does
 * nothing at all. Every daemon-dependent route calls this first, so none of them changes what is on screen and then
 * fails.
 */
export function refuseWhileDaemonDown(): boolean {
  if (following > 0) return false;
  if (daemonLinkNow().link !== 'unreachable') return false;
  for (const listener of refusalListeners) listener();
  return true;
}

/**
 * Make a change that something else has already decided: a terminal's process ended, a panel was destroyed or typed in
 * another window, a preview type was switched off. Each is told to this window once, so refusing it would leave the
 * window showing what is gone, and it is applied whatever the link is. The layout is saved when the daemon answers.
 */
export function followDaemon<T>(change: () => T): T {
  following += 1;
  try {
    return change();
  } finally {
    following -= 1;
  }
}

/** Heard by the daemon status, which flashes and says why once more. */
export function onDaemonRefusal(listener: () => void): () => void {
  refusalListeners.add(listener);
  return () => refusalListeners.delete(listener);
}

/**
 * Heard each time the daemon answers again after it could not be reached. Whatever this window read from the daemon
 * while it was down (projects, categories, sub-workspaces, a project's layout) is read again here, so a window started
 * with the daemon stopped shows the stored state once the daemon is back.
 */
export function onDaemonReconnect(listener: () => void): () => void {
  ensureSubscribed();
  reconnectListeners.add(listener);
  return () => reconnectListeners.delete(listener);
}

/** {@link onDaemonReconnect} for a component: `reload` runs each time the daemon answers again. */
export function useDaemonReconnect(reload: () => void): void {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => onDaemonReconnect(() => latest.current()), []);
}

/** For tests: put the module back as a fresh window has it. */
export function resetDaemonLinkForTests(next: DaemonLinkState = CONNECTED): void {
  state = next;
  wentDown = next.link === 'unreachable';
  following = 0;
  subscribed = false;
  markRoot();
  listeners.clear();
  refusalListeners.clear();
  reconnectListeners.clear();
}

/** For tests: deliver a link as main would push it. */
export function setDaemonLinkForTests(next: DaemonLinkState): void {
  set(next);
}
