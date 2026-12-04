/**
 * Where each Find in Files panel was opened from, and the way back there (083 FR-018, Phase 2a).
 *
 * Find in Files is a panel. Opening it makes it the active panel, so `focus.workspace` lands in Find in Files
 * itself and cannot be the way back. `openFindInFiles` records the panel that was active before it, and Escape in
 * the panel's inputs calls {@link returnFromFindInFiles}.
 *
 * The move itself needs the workspace store, which the panel does not hold (see `FindInFilesPanelProps`), so
 * `FindInFilesChrome` registers it, as it registers the result opener.
 *
 * A plain non-reactive module store, like `last-active-find-in-files.ts`: read once, on Escape.
 */

interface Origin {
  tabId: string;
  panelId: string;
}

/** Moves focus to `panelId` in `tabId`. Returns false when that panel no longer exists. */
export type FindInFilesReturner = (tabId: string, panelId: string) => boolean;

const origins = new Map<string, Origin>();
let returner: FindInFilesReturner | null = null;

/** Record that `findPanelId` was opened from `fromPanelId`. Opening it from itself keeps the earlier origin. */
export function recordFindInFilesOrigin(findPanelId: string, tabId: string, fromPanelId: string | null): void {
  if (fromPanelId === null || fromPanelId === findPanelId) return;
  origins.set(findPanelId, { tabId, panelId: fromPanelId });
}

export function registerFindInFilesReturner(fn: FindInFilesReturner | null): void {
  returner = fn;
}

/** Take the caret back to where `findPanelId` was opened from. False when there is nowhere to go. */
export function returnFromFindInFiles(findPanelId: string): boolean {
  const origin = origins.get(findPanelId);
  if (origin === undefined || returner === null) return false;
  if (returner(origin.tabId, origin.panelId)) return true;
  origins.delete(findPanelId); // the origin panel has gone; never aim at it again
  return false;
}

/** The panel is gone. Forget its origin, and every origin that named it. */
export function forgetFindInFilesOrigin(panelId: string): void {
  origins.delete(panelId);
  for (const [findId, origin] of origins) {
    if (origin.panelId === panelId) origins.delete(findId);
  }
}

/** Test seam. Never called by application code. */
export function __resetFindInFilesOrigins(): void {
  origins.clear();
}
