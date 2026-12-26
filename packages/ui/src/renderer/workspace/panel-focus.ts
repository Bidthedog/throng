/**
 * Imperative panel-focus registry (012, US3 fix). Each panel VIEW that owns a real
 * input surface (a terminal's xterm textarea, an editor's CodeMirror view) registers
 * a focus callback keyed by its panel id. When keyboard move-focus changes the active
 * panel, the dispatcher calls {@link focusPanel} so DOM focus (and the caret / input
 * routing) actually follows the active-panel indicator — not just the highlight.
 *
 * Module-level (not React state) so it is reachable from the global keydown handler
 * without threading refs through the tree. Callbacks are removed on unmount.
 *
 * 046 FR-125: EVERY panel type registers one. A body made of ordinary controls (the untyped panel's
 * type form, Find in Files) does it through {@link usePanelFocusTarget}; a new panel type is not done
 * until it registers either way.
 */
import { useCallback, useEffect, useRef, type FocusEvent, type RefCallback } from 'react';
import { logExpected } from '@throng/core';
import { focusPanelModal } from '../common/modal-store.js';
import { holdFocus } from './focus-hold.js';

const registry = new Map<string, () => void>();

/**
 * A focus asked for BEFORE its panel finished mounting (issue 144).
 *
 * A project switch swaps the whole workspace layout, and the new active tab's editor mounts only
 * AFTER an async `client.load()` round-trip — so a focus requested the instant the switch settles
 * finds no callback yet. Rather than race that mount, the request is parked here and honoured the
 * moment the panel registers (see {@link registerPanelFocus}). Panel ids are unique, so a parked
 * request can only ever be satisfied by the exact panel it named. Null when nothing is pending.
 *
 * ══ ONE SLOT, LAST REQUEST WINS — a decision, not an oversight ══
 *
 * There is exactly one pending id, so a second {@link requestPanelFocus} DISCARDS the first. That is
 * the correct semantic rather than a limitation to grow out of: focus is singular, so two parked
 * requests could only ever mean two panels fighting for one caret, and the later request is the more
 * recent statement of what the user is doing. The discarded one is not "lost work" — the panel it
 * named simply mounts without taking focus, which is what an unfocused panel does anyway.
 *
 * What this does NOT excuse is a registration made before the panel can act on it: `registerPanelFocus`
 * consumes the slot whether or not the callback can deliver, so a view must register only once its
 * input surface is live. `terminal-panel.tsx` documents what that costs to get wrong.
 */
let pendingFocusPanelId: string | null = null;

/**
 * A HOLD on delivering parked focus (046 FR-125 against rename-on-create). While held, a
 * {@link requestPanelFocus} only parks and a registering panel does not take the parked focus.
 *
 * A new tab opens with its name box focused, and the same click makes the new tab active, which
 * `PanelFocusSync` answers by asking for focus in its panel. Delivered, that takes the caret out of the
 * name box, which commits and closes it on blur. So the New Tab control holds delivery for as long as
 * the box is open and releases it when the box closes. By then the strip has put focus on the new tab's
 * chip, so the parked request is dropped; it lands only where nothing holds focus.
 */
let focusHeld = false;

/** Hold parked-focus delivery (see {@link focusHeld}). Pair with {@link releasePanelFocus}. */
export function holdPanelFocus(): void {
  focusHeld = true;
}

/**
 * End the hold and deliver the parked request, if any — but only when focus is not already somewhere
 * the user put it: a name box closed by clicking elsewhere leaves focus on what was clicked, and that
 * click is the more recent statement of where the user is.
 */
export function releasePanelFocus(): void {
  if (!focusHeld) return;
  focusHeld = false;
  const pending = pendingFocusPanelId;
  if (pending === null) return;
  const active = typeof document === 'undefined' ? null : document.activeElement;
  if (active !== null && active !== document.body) {
    pendingFocusPanelId = null;
    return;
  }
  if (focusPanel(pending)) pendingFocusPanelId = null;
}

/** Register (or replace) the focus callback for a panel view. */
export function registerPanelFocus(panelId: string, focus: () => void): void {
  registry.set(panelId, focus);
  // Honour a focus requested while this panel was still mounting (issue 144) — the project-switch
  // case, where the request beats the deferred editor mount. Clear it so it fires exactly once.
  if (pendingFocusPanelId === panelId && !focusHeld) {
    pendingFocusPanelId = null;
    try {
      focus();
    } catch (error) {
      /* view may already be tearing down — a missed focus is non-fatal */
      logExpected('panel-focus: honour a pending focus', 'the panel\'s view may already be tearing down as it registers; a missed focus is non-fatal', error);
    }
  }
}

/** Remove a panel's focus callback (call on unmount). Idempotent. */
export function unregisterPanelFocus(panelId: string): void {
  registry.delete(panelId);
}

/**
 * Move focus into a panel NOW if it is mounted, else the instant it mounts (issue 144).
 *
 * Used on a tab/project SWITCH: the settled active panel must take the caret even though a project
 * switch defers its editor's mount behind an async layout load, and even though the click that
 * triggered the switch left DOM focus on the (focusable) project button in the sidebar. A one-shot
 * `view.focus()` fired inside the async mount is lost in that churn; parking the request until the
 * panel registers is what makes it stick.
 */
/**
 * Until this time, the next panel focus request lands on the panel's frame, selected, rather than in its content: a
 * file opened with Enter (the File Explorer, Quick Open) leaves the user one Enter away from the content, as the
 * workspace body's stop does.
 */
let frameFocusUntil = 0;
const FRAME_FOCUS_WINDOW_MS = 3000;

/** The next panel focus request, within a few seconds, selects the panel's frame instead of focusing its content. */
export function preferPanelFrameFocus(): void {
  frameFocusUntil = Date.now() + FRAME_FOCUS_WINDOW_MS;
  // The user moving on with the pointer before the open lands (or an open that asks for no focus) ends it.
  document.addEventListener('pointerdown', () => {
    frameFocusUntil = 0;
  }, { capture: true, once: true });
}

/**
 * Focus `panelId`'s frame and hold it there while the panel mounts (an editor restoring its caret, a terminal
 * attaching), over the next frames: a panel created for the file has no frame yet.
 */
/**
 * A panel closed while focus was in it (its ✕ from the keyboard, the destroy chord) takes the focused control with it,
 * and focus fell to the page: nothing hands it on, since the panel-focus sync acts on a tab switch only. Once the
 * panel's frame has gone, the panel left active is selected in Workspace Mode, as a removed row hands focus to the row
 * in its place. Stops if focus has gone somewhere else by then (a dialog, the user moving on).
 */
export function focusActiveFrameAfterClose(closedPanelId: string): void {
  let tries = 60;
  const step = (): void => {
    tries -= 1;
    // Still drawn: the layout has not caught up with the close yet.
    if (document.querySelector(`[data-panel-host="${CSS.escape(closedPanelId)}"]`) !== null) {
      if (tries > 0) requestAnimationFrame(step);
      return;
    }
    const active = document.activeElement;
    if (active !== null && active !== document.body && active !== document.documentElement) return;
    const frame = document.querySelector<HTMLElement>('[data-panel-host][data-active-frame="true"]');
    const id = frame?.getAttribute('data-panel-host');
    if (id) focusFrameOf(id);
    else if (tries > 0) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Bumped by every focus request: a frame focus still settling stops when the user asks for focus elsewhere. */
let focusGeneration = 0;

function focusFrameOf(panelId: string): void {
  let tries = 30;
  const generation = ++focusGeneration;
  const step = (): void => {
    if (generation !== focusGeneration) return;
    const frame = document.querySelector<HTMLElement>(`[data-panel-host="${CSS.escape(panelId)}"]`);
    if (frame) {
      if (document.activeElement !== frame) frame.focus();
      holdFocus(frame);
    }
    tries -= 1;
    // A few frames past the first focus too: the panel's content may take focus as it mounts.
    if (tries > 0 && (frame === null || tries > 24)) requestAnimationFrame(step);
  };
  step();
}

/**
 * An open that asks for no focus of its own (the File Explorer keeps the keyboard on a click) lands, when Enter asked
 * for it, on the active panel's frame once the open has settled. Does nothing without that request.
 */
export function claimPanelFrameFocus(): void {
  if (Date.now() >= frameFocusUntil) return;
  frameFocusUntil = 0;
  requestAnimationFrame(() => {
    const frame = document.querySelector<HTMLElement>('[data-panel-host][data-active-frame="true"]');
    const id = frame?.getAttribute('data-panel-host');
    if (id) focusFrameOf(id);
  });
}

export function requestPanelFocus(panelId: string): void {
  if (Date.now() < frameFocusUntil) {
    frameFocusUntil = 0;
    pendingFocusPanelId = null;
    focusFrameOf(panelId);
    return;
  }
  focusGeneration += 1;
  pendingFocusPanelId = panelId;
  if (focusHeld) return; // delivered on release (see `focusHeld`)
  if (focusPanel(panelId)) pendingFocusPanelId = null;
}

/**
 * Park focus for the view that is ABOUT to replace this panel's current body, without delivering it to
 * the body registered now (048 FR-132).
 *
 * Confirming a type on the type form swaps the form for the new content under the same panel id. The
 * form is still mounted and registered when Confirm runs, so {@link requestPanelFocus} would hand the
 * caret straight back to the form's own control and spend the request; the new view's registration then
 * finds nothing parked. Dropping the outgoing registration first means the request waits for the
 * incoming one — an editor's CodeMirror view, which (unlike a terminal) does not focus itself on an
 * ordinary mount. The form's own unmount cleanup unregisters the same id again, which is idempotent,
 * and React runs that cleanup before the new view's mount effect registers.
 */
export function requestPanelFocusAfterRetype(panelId: string): void {
  unregisterPanelFocus(panelId);
  requestPanelFocus(panelId);
}

/** Tests only: every registration gone, no focus request left parked, and no hold. */
export function __resetPanelFocus(): void {
  registry.clear();
  pendingFocusPanelId = null;
  focusHeld = false;
}

/** What can take the caret by keyboard: the tabbable controls, in document order. */
const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), ' +
  'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * The focus target of a panel whose body is ordinary DOM controls (046 FR-125, constitution v5.6.0
 * Principle XI "Focus follows the active Panel") — the untyped panel's type form and Find in Files.
 *
 * The editor, terminal and preview register their own input surface; a panel made of plain controls
 * gets the same guarantee from here: a keyboard route that makes it the active panel puts the caret
 * on the control inside it that last held focus while that control is still in the panel, else on its
 * first focusable control. A body with no focusable control at all makes its own container focusable
 * (`tabIndex=-1`) and takes focus there, so no route leaves the caret in the panel it left.
 *
 * Returns the two props for the body's ROOT element: the ref it registers against, and the `onFocus`
 * (React's bubbling focusin) that remembers the last control focused inside it.
 */
export function usePanelFocusTarget(panelId: string): {
  ref: RefCallback<HTMLElement>;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
} {
  const containerRef = useRef<HTMLElement | null>(null);
  const lastRef = useRef<HTMLElement | null>(null);

  const ref = useCallback<RefCallback<HTMLElement>>((el) => {
    containerRef.current = el;
  }, []);

  const onFocus = useCallback((event: FocusEvent<HTMLElement>): void => {
    const container = containerRef.current;
    if (event.target instanceof HTMLElement && event.target !== container) lastRef.current = event.target;
  }, []);

  useEffect(() => {
    registerPanelFocus(panelId, () => {
      const container = containerRef.current;
      if (!container) return;
      const last = lastRef.current;
      if (last && last.isConnected && container.contains(last)) {
        last.focus();
        return;
      }
      // A control the content names as its first stop (the blank form's type picker) before the first in DOM order.
      const first = container.querySelector<HTMLElement>('[data-panel-focus-first]') ?? container.querySelector<HTMLElement>(FOCUSABLE);
      if (first) {
        first.focus();
        return;
      }
      container.tabIndex = -1;
      container.focus();
    });
    return () => unregisterPanelFocus(panelId);
  }, [panelId]);

  return { ref, onFocus };
}

/**
 * Move DOM focus into the panel's input surface, if one is registered. Returns
 * whether a focus callback existed (a plain placeholder panel has none — the caller
 * can then fall back to focusing its container).
 */
export function focusPanel(panelId: string): boolean {
  focusGeneration += 1;
  // #732 — a panel with a modal open is inert but for the modal: coming back to it returns to the modal.
  if (focusPanelModal(panelId)) return true;
  const focus = registry.get(panelId);
  if (!focus) return false;
  try {
    focus();
  } catch (error) {
    /* the view may be tearing down — a missed focus is non-fatal */
    logExpected('panel-focus: focus a panel', 'the panel\'s view may be tearing down when focus is asked of it; a missed focus is non-fatal', error);
  }
  return true;
}
