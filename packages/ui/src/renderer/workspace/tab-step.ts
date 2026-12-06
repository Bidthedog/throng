/**
 * Next Tab and Previous Tab (083 Phases 2b and 3, decision 2): the one function the `tabs.next` / `tabs.previous`
 * chords and the tab menu's two rows call, so the routes cannot drift apart. It shows the neighbouring tab in strip
 * order, wrapping at the ends, through the same `setActiveTab` a click on that tab makes; where focus goes after a tab
 * switch is the panel-focus sync's (`PanelFocusSync`), as it is for the click.
 */
import { nextInCycle, type WorkspaceLayout } from '@throng/core';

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
  if (target !== ws.layout?.activeTabId) ws.setActiveTab(target);
  return true;
}
