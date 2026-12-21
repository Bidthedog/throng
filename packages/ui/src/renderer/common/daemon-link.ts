import { useSyncExternalStore } from 'react';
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
const listeners = new Set<() => void>();
const refusalListeners = new Set<() => void>();

function set(next: DaemonLinkState): void {
  if (next.link === state.link && next.hung === state.hung) return;
  state = next;
  for (const listener of listeners) listener();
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
  if (daemonLinkNow().link !== 'unreachable') return false;
  for (const listener of refusalListeners) listener();
  return true;
}

/** Heard by the daemon status, which flashes and says why once more. */
export function onDaemonRefusal(listener: () => void): () => void {
  refusalListeners.add(listener);
  return () => refusalListeners.delete(listener);
}

/** For tests: put the module back as a fresh window has it. */
export function resetDaemonLinkForTests(next: DaemonLinkState = CONNECTED): void {
  state = next;
  subscribed = false;
  listeners.clear();
  refusalListeners.clear();
}
