/**
 * Which modals are open, per panel and per window (maintainer's v1 review, 2026-11-28, #732).
 *
 * Two scopes, one rule each:
 *
 *  - **A panel modal** (Go to Line, Go to Row, Go to Page, Go to Heading, the grid's number prompt, the cell dialog)
 *    disables its own panel and nothing else. The panel's box registers where such a modal is drawn
 *    ({@link registerPanelModalHost}); while one is open the box marks its header, body and zoom badge `inert`, and
 *    the window dispatcher's panel commands do nothing to that panel ({@link panelModalOpen}). Other panels, tabs and
 *    panes stay usable.
 *  - **An app modal** (Quick Open, the tab picker, a confirmation, project settings, Properties, the preferences
 *    window's dialogs) disables the whole window: every element marked `data-modal-inert-root` is made `inert` while
 *    any app modal is open ({@link openAppModal}).
 *
 * Module state, so it is per renderer realm, which is per window: a sub-workspace window has its own copy.
 */
import { useSyncExternalStore } from 'react';

/** The attribute a window shell carries so an app modal can make everything beneath it inert. */
export const MODAL_INERT_ROOT_ATTR = 'data-modal-inert-root';

const listeners = new Set<() => void>();

function emit(): void {
  for (const listen of [...listeners]) listen();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ── Panel scope ─────────────────────────────────────────────────────────────

const hosts = new Map<string, HTMLElement>();
/** Each panel's open modal cards, oldest first. */
const panelModals = new Map<string, Array<() => HTMLElement | null>>();

/** The panel box hands over the element its modals are drawn into (`null` when it unmounts). */
export function registerPanelModalHost(panelId: string, host: HTMLElement | null): void {
  if (host === null) {
    if (!hosts.has(panelId)) return;
    hosts.delete(panelId);
  } else {
    if (hosts.get(panelId) === host) return;
    hosts.set(panelId, host);
  }
  emit();
}

export function panelModalHost(panelId: string): HTMLElement | null {
  return hosts.get(panelId) ?? null;
}

/** Where panel `panelId`'s modals are drawn, re-read when its box mounts or goes. */
export function usePanelModalHost(panelId: string | undefined): HTMLElement | null {
  return useSyncExternalStore(subscribe, () => (panelId === undefined ? null : panelModalHost(panelId)));
}

/**
 * Lift the `inert` a panel's box puts on its header, body and zoom badge while it has a modal, now rather than at its
 * next render. A modal's release comes before its focus return, and the return lands in that body (Go to Line hands
 * the caret back to its editor): left to React, the body is still inert when the return runs, and a browser refuses
 * focus to anything inert (pipeline run 46178381355). The box's render then clears the same attribute.
 */
function liftPanelInert(panelId: string): void {
  const box = hosts.get(panelId)?.closest('[data-panel-host]');
  if (!box) return;
  for (const el of box.querySelectorAll(`[data-panel-modal-inert="${CSS.escape(panelId)}"]`)) el.removeAttribute('inert');
}

/** Record a modal open over panel `panelId`; returns its release (idempotent). */
export function openPanelModal(panelId: string, card: () => HTMLElement | null): () => void {
  const list = panelModals.get(panelId) ?? [];
  panelModals.set(panelId, [...list, card]);
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const rest = (panelModals.get(panelId) ?? []).filter((get) => get !== card);
    if (rest.length === 0) {
      panelModals.delete(panelId);
      liftPanelInert(panelId);
    } else panelModals.set(panelId, rest);
    emit();
  };
}

/** Whether panel `panelId` has a modal open: its header, body and commands are disabled while it does. */
export function panelModalOpen(panelId: string | null | undefined): boolean {
  if (!panelId) return false;
  return (panelModals.get(panelId)?.length ?? 0) > 0;
}

export function usePanelModalOpen(panelId: string): boolean {
  return useSyncExternalStore(subscribe, () => panelModalOpen(panelId));
}

const FOCUSABLE = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Hand the keyboard to panel `panelId`'s open modal, when it has one: a panel coming back to focus while its modal
 * is up returns to the modal, since everything else in it is inert. The modal's own input wins over its ✕.
 */
export function focusPanelModal(panelId: string): boolean {
  const list = panelModals.get(panelId);
  const card = list?.[list.length - 1]?.();
  if (!card || !card.isConnected) return false;
  const remembered = lastFocused.get(card);
  const field = card.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled]), [contenteditable="true"]');
  const target = (remembered?.isConnected ? remembered : null) ?? field ?? card.querySelector<HTMLElement>(FOCUSABLE) ?? card;
  target.focus();
  return true;
}

/** Where focus last was inside each modal card, so a return lands where the user left off. */
const lastFocused = new WeakMap<HTMLElement, HTMLElement>();

export function noteModalFocus(card: HTMLElement, el: HTMLElement): void {
  lastFocused.set(card, el);
}

// ── App scope ───────────────────────────────────────────────────────────────

let appModals = 0;

function applyAppInert(): void {
  if (typeof document === 'undefined') return;
  for (const root of document.querySelectorAll<HTMLElement>(`[${MODAL_INERT_ROOT_ATTR}]`)) {
    if (appModals > 0) root.setAttribute('inert', '');
    else root.removeAttribute('inert');
  }
}

/** Record an app modal; everything marked {@link MODAL_INERT_ROOT_ATTR} is inert until the last one closes. */
export function openAppModal(): () => void {
  appModals += 1;
  applyAppInert();
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    appModals = Math.max(0, appModals - 1);
    applyAppInert();
    emit();
  };
}

export function appModalOpen(): boolean {
  return appModals > 0;
}

/**
 * Whether an app modal is open, for a surface drawn outside every window shell (the toasts, the context menu): it
 * marks itself `inert` with this, so it is as unreachable beneath an app modal as the shell is, a menu or toast that
 * appears while the modal is up included.
 */
export function useAppModalOpen(): boolean {
  return useSyncExternalStore(subscribe, appModalOpen);
}

// ── Shortcut keys while a modal holds the keyboard ──────────────────────────

/**
 * Keys that are not shortcuts though a modifier is held: text editing and moving through text, which a modal's own
 * fields need. Everything else with Ctrl, Alt or Meta, and every function key, is a shortcut.
 */
const TEXT_KEYS = new Set(['a', 'c', 'v', 'x', 'z', 'y', 'backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end']);

/** Whether `e` is a shortcut keystroke rather than typing, editing or moving through text. */
export function isShortcutKey(e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) return true;
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return false;
  // AltGr reads as Ctrl+Alt on Windows and types a character: that is typing.
  if (e.ctrlKey && e.altKey && !e.metaKey && e.key.length === 1 && e.getModifierState?.('AltGraph')) return false;
  return !(TEXT_KEYS.has(key) && !e.altKey);
}

let keysClaimed = 0;

/**
 * v1 review (2026-11-28) — "when Quick Open is open, global keys (such as Find in Files) should not work … disable
 * any global keyboard shortcut keys until the modal is dealt with". A shortcut keystroke is the modal's while an app
 * modal is open, or when it comes from inside a panel modal: the modal's own handlers still get it (Ctrl+Enter to
 * save, Ctrl+G in Go to Heading), and no window, pane or panel command may act on it. Other panels keep their
 * shortcuts while a panel modal is open.
 *
 * The window's capture-phase command listeners (the window dispatcher) ask this and stand aside; every bubble-phase
 * one is stopped by {@link stopHeldShortcut}, registered when this module loads and so ahead of them all.
 *
 * While a box has claimed the keys ({@link claimModalKeys}) every key is held, shortcut or not: the box reads them
 * all, and the dispatcher's capture listener is registered before the box's, so only this answer keeps it out (083
 * slice 2 feedback: Ctrl+Shift+Alt+Y, pressed to bind it, opened the Resource Monitor).
 */
export function shortcutHeldByModal(e: KeyboardEvent): boolean {
  if (keysClaimed > 0) return true;
  if (!isShortcutKey(e)) return false;
  if (appModalOpen()) return true;
  const target = e.target instanceof Element ? e.target : null;
  return target !== null && target.closest('.throng-modal') !== null;
}

/** The bubble-phase half: once the modal has had the key, nothing else at the window sees it, and it is consumed. */
export function stopHeldShortcut(e: KeyboardEvent): void {
  if (!shortcutHeldByModal(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', stopHeldShortcut);
}

/**
 * For a modal whose job is to read shortcut keys (the Key Bindings capture box): while claimed, every key is held from
 * the window's commands, which leaves the capture box's own window listener in charge of them. Returns the release.
 */
export function claimModalKeys(): () => void {
  keysClaimed += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    keysClaimed = Math.max(0, keysClaimed - 1);
  };
}

/** Test-only: forget every host and modal, and lift any inert this store set. */
export function __resetModalStoreForTests(): void {
  hosts.clear();
  panelModals.clear();
  appModals = 0;
  keysClaimed = 0;
  applyAppInert();
  emit();
}
