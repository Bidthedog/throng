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
    if (rest.length === 0) panelModals.delete(panelId);
    else panelModals.set(panelId, rest);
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

/** Test-only: forget every host and modal, and lift any inert this store set. */
export function __resetModalStoreForTests(): void {
  hosts.clear();
  panelModals.clear();
  appModals = 0;
  applyAppInert();
  emit();
}
