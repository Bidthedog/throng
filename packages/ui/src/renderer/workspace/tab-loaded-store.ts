/**
 * Which tabs have not been shown since their project was loaded (#905).
 *
 * A tab's panels mount when it is first shown, so these are the tabs whose contents are not loaded yet; the tab strip
 * and the tab picker draw their titles in italics. Session-only, never saved with the layout.
 *
 * Kept outside React because a sub-workspace window remounts its whole workspace when another window edits it, and the
 * tabs already shown there must stay shown. A sub-workspace window has its own copy, for its own tabs.
 *
 * Only the tabs a project was loaded WITH can be waiting: one that appears later was created or moved there, so it is
 * never in the set.
 */
import { useSyncExternalStore } from 'react';
import type { WorkspaceLayout } from '@throng/core';

const NONE: ReadonlySet<string> = new Set();

/** By the layout's project (or sub-workspace) id; a new set on every change, so it can be a snapshot. */
const waiting = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();

function publish(): void {
  for (const listener of listeners) listener();
}

/** Record what `layout` shows: its active tab. The first layout seen for a project says which tabs are waiting. */
export function noteShownTabs(layout: WorkspaceLayout): void {
  if (layout.tabs.length === 0) return; // a sub-workspace that could not be read, not one with nothing to wait for
  const shown = layout.activeTabId;
  const held = waiting.get(layout.projectId);
  if (held && !held.has(shown)) return;
  const ids = held ?? layout.tabs.map((t) => t.id);
  waiting.set(layout.projectId, new Set([...ids].filter((id) => id !== shown)));
  publish();
}

/** The project was unloaded: the next time it loads, its tabs start again. */
export function forgetShownTabs(projectId: string): void {
  if (waiting.delete(projectId)) publish();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The ids of the project's tabs that have not been shown since it was loaded. */
export function useUnloadedTabs(projectId: string | undefined): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => (projectId === undefined ? NONE : (waiting.get(projectId) ?? NONE)));
}

/** Tests only: a fresh window. */
export function __resetTabLoadedStore(): void {
  waiting.clear();
  publish();
}
