/**
 * Next Tab and Previous Tab (083 Phases 2b and 3, decision 2): the one function the `tabs.next` / `tabs.previous`
 * chords and the tab menu's two rows call, so the routes cannot drift apart. It shows the neighbouring tab in strip
 * order, wrapping at the ends, through `showTab`, as a click on that tab does.
 */
import { nextInCycle, type WorkspaceLayout } from '@throng/core';
import { holdFocus } from './focus-hold.js';

/** What a step needs from the workspace store. */
export interface TabStepHost {
  readonly layout: WorkspaceLayout | null;
  setActiveTab(tabId: string): void;
}

/** The tab `step` places from `fromTabId` in strip order, wrapping, or null with fewer than two tabs. */
export function adjacentTabId(layout: WorkspaceLayout | null, fromTabId: string | null, step: 1 | -1): string | null {
  if (!layout || layout.tabs.length < 2) return null;
  const from = fromTabId ?? layout.activeTabId;
  const order = layout.tabs.map((t) => t.id);
  if (!order.includes(from)) return null;
  return nextInCycle(order, from, step);
}

/**
 * Show the tab `step` places from `fromTabId` (the active tab when null). Returns whether a tab was shown: false with
 * one tab or none, when there is nowhere to go.
 */
export function stepTab(ws: TabStepHost, fromTabId: string | null, step: 1 | -1): boolean {
  const target = adjacentTabId(ws.layout, fromTabId, step);
  if (target === null) return false;
  showTab(ws, target);
  return true;
}

/**
 * Show `tabId` and leave focus on its chip (083 slice 1 MT-04, superseding #144's click into the panel): every tab switch
 * the user makes, a click, Enter on the chip, Next Tab and Previous Tab by chord or menu, lands in App Mode on the tab,
 * whatever mode it came from. The chip is focused and held before the switch, so the panel-focus sync and a panel
 * restoring its caret as it mounts leave it there, and again over the next frames, past a menu handing focus back.
 */
export function showTab(ws: TabStepHost, tabId: string): void {
  const testId = `tab-${tabId}`;
  const chip = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
  if (chip) {
    chip.focus({ preventScroll: true });
    holdFocus(chip);
  }
  if (tabId !== ws.layout?.activeTabId) ws.setActiveTab(tabId);
  if (chip) keepOnChip(testId, 3);
}

/**
 * Over the next frames, put focus back on the chip a remount or a closing menu took it from. Focus inside the chip (its
 * rename box, opened by the double-click whose first click switched the tab) is left alone. It ends once another tab is
 * showing: a tab made with New tab has its name box focused, and taking focus from the box closes it.
 */
function keepOnChip(testId: string, frames: number): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
    if (el?.dataset.active === 'false') return;
    if (el && !el.contains(document.activeElement)) {
      el.focus({ preventScroll: true });
      holdFocus(el);
    }
    if (frames > 1) keepOnChip(testId, frames - 1);
  });
}
