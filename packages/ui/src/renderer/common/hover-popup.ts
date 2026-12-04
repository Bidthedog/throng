/**
 * One hover popup across throng at a time.
 *
 * A popup raised by the pointer resting on something (a `title` tooltip, the plain-click link hint, a tab's or an
 * explorer row's popover, a status item's popover) claims the slot when it shows. The claim takes the slot from
 * whichever popup held it, and that popup is dismissed at once. Clicking a Markdown link (the link hint) and moving
 * straight onto another link (its title tooltip) used to leave both up.
 *
 * Module state, not React state: the popups live in different trees (the window's title layer, the frame layer of an
 * HTML Preview, React components), and every one of them shares this renderer's module graph.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';

interface Holder {
  readonly token: symbol;
  readonly dismiss: () => void;
}

let holder: Holder | null = null;

/**
 * Take the slot for a popup that is about to show. `dismiss` hides it when another popup takes the slot; it is not
 * called for the claimant's own release. Returns the release, which frees the slot only if this claim still holds it.
 */
export function claimHoverPopup(dismiss: () => void): () => void {
  dismissHolder();
  const token = Symbol('hover-popup');
  holder = { token, dismiss };
  return () => {
    if (holder?.token === token) holder = null;
  };
}

/**
 * A React popover's hold on the slot: claimed while `open`, released when it closes or unmounts. `dismiss` must make
 * `open` false (a suppress or dismissed flag the popover already has), and is read through a ref so a new closure on
 * each render does not re-claim.
 */
export function useHoverPopupSlot(open: boolean, dismiss: () => void): void {
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useEffect(() => {
    if (!open) return undefined;
    return claimHoverPopup(() => dismissRef.current());
  }, [open]);
}

/** Bumped by every {@link dismissHoverPopups}, so the link target popover can drop a hover it was showing. */
let switchGeneration = 0;
const switchListeners = new Set<() => void>();
/** What closes this window's context menu (`context-menu-provider.tsx`), for {@link dismissTransientUi}. */
const menuClosers = new Set<() => void>();

/** Hide the popup holding the slot, if one does. */
function dismissHolder(): void {
  const previous = holder;
  holder = null;
  if (previous !== null) previous.dismiss();
}

/**
 * Hide every transient popup at once (maintainer, 2026-11-30): the hover popup holding the slot, always; with
 * `menus`, the open context menu; with `linkTargets`, the hover each panel's link target popover shows.
 *
 * | Caller | What goes |
 * |---|---|
 * | a context menu opening (`context-menu-provider.tsx`) | the hover popup |
 * | a press anywhere, the window losing focus (`window-popups.tsx`) | the hover popup (a menu closes itself on both) |
 * | a file opening (`editor-open.tsx`, `open-preview.ts`) | the hover popup and the menu |
 * | a project or tab switch (`app.tsx`) | the hover popup, the menu and the link targets |
 */
export function dismissTransientUi(what: { readonly menus?: boolean; readonly linkTargets?: boolean } = {}): void {
  dismissHolder();
  if (what.menus) for (const close of [...menuClosers]) close();
  if (what.linkTargets) {
    switchGeneration += 1;
    for (const listener of switchListeners) listener();
  }
}

/**
 * Hide everything raised over content a project or tab switch replaced: the hover popup, the context menu and each
 * link target popover's hover (`link-target-popover.tsx`). Nothing raised over the old content stays up until its
 * timeout, and nothing new arms over the new content until the pointer really moves (083 FR-019).
 */
export function dismissHoverPopups(): void {
  dismissTransientUi({ menus: true, linkTargets: true });
  pauseHoverPopups();
}

/*
 * ══ PAUSED UNTIL THE POINTER REALLY MOVES (083 FR-019) ══
 *
 * When the content under a still pointer changes (arrowing through the project list, a project switch re-rendering
 * the tab strip and the tree), Chromium sends a pointer event at the SAME screen position, and every hover popup
 * armed from it as if the user had pointed. So a navigation key, or a switch, pauses them all: no popup arms until a
 * pointer event arrives at a DIFFERENT screen position from the last one seen. A lone modifier does not pause them,
 * since the follow modifier over a link swaps its tooltip (#755).
 */
let paused = false;
let lastPointer: { x: number; y: number } | null = null;
const pauseListeners = new Set<() => void>();
const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

function setPaused(next: boolean): void {
  if (paused === next) return;
  paused = next;
  for (const listener of pauseListeners) listener();
}

/** Put away the hover popup showing, and arm none until the pointer really moves. */
export function pauseHoverPopups(): void {
  dismissHolder();
  setPaused(true);
}

/** Lift the pause at once. The pointer's real movement does this in the app; tests reset with it. */
export function resumeHoverPopups(): void {
  setPaused(false);
}

/** Whether hover popups are paused. Checked by every popup before it arms. */
export function hoverPopupsPaused(): boolean {
  return paused;
}

/** {@link hoverPopupsPaused} for a React popover, re-rendering as the pause starts and ends. */
export function useHoverPopupsPaused(): boolean {
  return useSyncExternalStore(
    (listener) => {
      pauseListeners.add(listener);
      return () => {
        pauseListeners.delete(listener);
      };
    },
    () => paused,
  );
}

/**
 * Watch `target` for what pauses hover popups and what resumes them. Installed once per window by
 * `use-hover-suppression.ts`, in the capture phase so it sees a move before any popup does. Returns the uninstaller.
 */
export function installHoverPause(target: Window): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!MODIFIER_KEYS.has(event.key)) pauseHoverPopups();
  };
  const onPointer = (event: PointerEvent): void => {
    const at = { x: event.screenX, y: event.screenY };
    const moved = lastPointer !== null && (lastPointer.x !== at.x || lastPointer.y !== at.y);
    lastPointer = at;
    if (moved) setPaused(false);
  };
  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('pointermove', onPointer, true);
  target.addEventListener('pointerover', onPointer, true);
  return () => {
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('pointermove', onPointer, true);
    target.removeEventListener('pointerover', onPointer, true);
  };
}

/** Register what closes this window's context menu. Returns the unregister. */
export function onDismissMenus(close: () => void): () => void {
  menuClosers.add(close);
  return () => {
    menuClosers.delete(close);
  };
}

/** The count of {@link dismissHoverPopups} calls so far: a new value means "drop what you were showing". */
export function useHoverPopupsDismissed(): number {
  return useSyncExternalStore(
    (listener) => {
      switchListeners.add(listener);
      return () => {
        switchListeners.delete(listener);
      };
    },
    () => switchGeneration,
  );
}

/** Whether a popup holds the slot. Tests only. */
export function hoverPopupHeld(): boolean {
  return holder !== null;
}
