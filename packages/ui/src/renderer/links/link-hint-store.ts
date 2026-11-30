import { useSyncExternalStore } from 'react';
import { LINK_HINT_MS } from '@throng/core';
import type { AnchorRect } from '../common/clamp-to-viewport.js';
import { claimHoverPopup } from '../common/hover-popup.js';

/**
 * 045 FR-165, FR-166 (round four) — the ONE link hint in the whole app.
 *
 * A module-level singleton, not React state owned by any one panel: FR-166 requires at most one hint
 * to exist across every panel and window, and the cheapest way to guarantee that is for there to be
 * exactly one place a hint can live. `showLinkHint` REPLACES whatever is up — a second hint is never
 * additive, it is the first hint's replacement (FR-166's "at most one").
 *
 * `hideLinkHint` is idempotent and safe to call from anywhere (a global keydown/blur listener, a
 * surface's own Ctrl+click handler) without either caller having to know whether a hint is actually
 * showing.
 */
export interface LinkHintRequest {
  /** FR-168's words — the caller (terminal/editor/preview) has already worded it. */
  readonly text: string;
  /** FR-165b: the link's own bottom-right corner — its last row's, for a link spanning several. */
  readonly anchor: AnchorRect;
  /**
   * The panel that raised it (review round four, terminal I4).
   *
   * A hint describes a link in a particular panel, and a panel can be destroyed inside the 2.5 s the
   * hint lives — `Ctrl+W` on a terminal a moment after a plain click left the hint floating over
   * whatever replaced it, still naming the dead terminal's link. There is still only ONE hint in the
   * app (FR-166): this is not a second store keyed by panel, it is the one hint knowing whose it is,
   * so a panel closing can hide its OWN and never somebody else's.
   */
  readonly owner?: string;
  /**
   * #755 — the link's full target, which the link popover shows ("Visit <target>") while the follow modifier is
   * held, exactly as it does over a hovered link. Absent: the modifier hides the hint, as before.
   */
  readonly held?: string;
}

let current: LinkHintRequest | null = null;
const listeners = new Set<() => void>();
let hideTimer: ReturnType<typeof setTimeout> | undefined;
/** The hint's hold on the one hover popup slot (`hover-popup.ts`): a title tooltip shown after it hides it. */
let releaseSlot: (() => void) | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The hint up now, or `null`: what `useLinkHint` reads, for a caller outside React. */
export function linkHintNow(): LinkHintRequest | null {
  return current;
}

function getSnapshot(): LinkHintRequest | null {
  return current;
}

/** FR-165 / FR-166 — show the hint, replacing any hint already up. Hides after `ms` (FR-165d). */
export function showLinkHint(request: LinkHintRequest, ms: number = LINK_HINT_MS): void {
  if (hideTimer !== undefined) clearTimeout(hideTimer);
  releaseSlot ??= claimHoverPopup(() => {
    releaseSlot = null;
    hideLinkHint();
  });
  current = request;
  notify();
  hideTimer = setTimeout(hideLinkHint, ms);
}

/** FR-165d — hide at once. Idempotent: a caller never needs to know whether one is showing. */
export function hideLinkHint(): void {
  if (hideTimer !== undefined) {
    clearTimeout(hideTimer);
    hideTimer = undefined;
  }
  releaseSlot?.();
  releaseSlot = null;
  if (current === null) return;
  current = null;
  notify();
}

/**
 * FR-165d — hide the hint only if `owner` raised it. A panel's disposal calls this; a hint with no
 * owner, or another panel's, is left alone, because a destroy is not a reason to take away a hint
 * describing a link that is still on screen.
 */
export function hideLinkHintFor(owner: string): void {
  if (current === null || current.owner !== owner) return;
  hideLinkHint();
}

/**
 * FR-165d — what hides the hint, on `win`: a wheel, a scrolling key, a scroll made while a pointer is down (a
 * scrollbar drag, never a terminal's own output), and the window losing focus. The follow modifier hides a hint with
 * no `held` target; over one with a target it shows that target instead (#755, the link popover in
 * `common/title-tooltips.tsx`). Returns the uninstall.
 */
export function installLinkHintDismissals(win: Window): () => void {
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End']);
  const onKeyDown = (e: KeyboardEvent): void => {
    if (SCROLL_KEYS.has(e.key)) hideLinkHint();
    else if ((e.key === 'Control' || e.key === 'Meta') && current?.held === undefined) hideLinkHint();
  };
  const onWheel = (): void => hideLinkHint();
  // FR-165d's scrollbar case. `pointerDown` is the whole of what tells a drag from output.
  let pointerDown = false;
  const onPointerDown = (): void => {
    pointerDown = true;
  };
  const onPointerUp = (): void => {
    pointerDown = false;
  };
  const onScroll = (): void => {
    if (pointerDown) hideLinkHint();
  };
  win.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('wheel', onWheel, { capture: true, passive: true });
  win.addEventListener('pointerdown', onPointerDown, true);
  win.addEventListener('pointerup', onPointerUp, true);
  win.addEventListener('pointercancel', onPointerUp, true);
  win.addEventListener('scroll', onScroll, { capture: true, passive: true });
  win.addEventListener('blur', hideLinkHint);
  return () => {
    win.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('wheel', onWheel, true);
    win.removeEventListener('pointerdown', onPointerDown, true);
    win.removeEventListener('pointerup', onPointerUp, true);
    win.removeEventListener('pointercancel', onPointerUp, true);
    win.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('blur', hideLinkHint);
  };
}

/** The hint's live state, for the one link popover (`common/title-tooltips.tsx` `TitleTooltipHost`). */
export function useLinkHint(): LinkHintRequest | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/** A point-in-time read without subscribing — for a caller (a test) that is not a render. */
export function peekLinkHint(): LinkHintRequest | null {
  return current;
}
