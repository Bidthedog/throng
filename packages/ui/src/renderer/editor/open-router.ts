/**
 * The default open action router (044 FR-050 – FR-055, FR-062; research R20;
 * contracts/preview-provider-seam.md §2).
 *
 * ══ WHICH OPENS IT ROUTES ══
 *
 * Exactly two gestures ask "what does opening this file do?": a File Explorer click or Enter
 * (`EditorOpenListener`'s `throng:open-file`) and a Quick Open pick. A default open action of Preview is
 * a REFINEMENT of 006 FR-011/FR-012/FR-013 and 033 FR-009 for those two (FR-052) — the file's preview
 * opens instead of an editor — and nothing else is routed here:
 *
 * - a **Find in Files** result follows the file's default open action too, but through its OWN router in
 *   `find-in-files/find-in-files-chrome.tsx` (054 FR-030, superseding 044 FR-054's "always an editor"): a
 *   preview there reveals the match's block, and falls back to the editor when the rendered text cannot;
 * - **Open In**'s editor targets always open an editor (FR-055): choosing *New Editor* asks for one;
 * - a **drop** is a gesture at a place, and keeps `openFileInPanel`.
 *
 * Those callers keep calling `openFileInTab` directly, so they cannot pick up the refinement by accident.
 *
 * ══ PREVIEW IS THE ONE `preview.open` COMMAND ══
 *
 * FR-053 — a file already open in an editor gets its preview BESIDE that editor, or the preview already
 * open is focused. Both are main's decision (contracts/preview-ipc.md §1), so the router asks the same
 * `preview.open` every other entry point asks (FR-005) and names no requester: main looks the document up
 * rather than trusting a panel id from a click in the tree.
 *
 * ══ THE DECISION IS CORE'S ══
 *
 * `defaultOpenActionFor` answers Editor unless the file's provider is ENABLED and says Preview — so a
 * disabled provider suspends the choice without rewriting it (FR-062), and re-enabling restores it. The
 * registry and settings arrive from the caller, which reads them by injection (FR-070); this module names
 * no provider.
 *
 * ══ WHY THE EDITOR ROUTE IS A PARAMETER ══
 *
 * `editor-open.tsx` hosts the tree's listener and imports this module; importing `openFileInTab` back
 * would make the two a cycle. The caller hands its editor route in — `openFileInTab`, always — which
 * also keeps this file free of the workspace store.
 */
import {
  collectPanels,
  defaultOpenActionFor,
  enabledProviderFor,
  type PreviewPanelConfig,
  type EditorOpenTarget,
  type PreviewProviderRegistry,
  type PreviewSettings,
} from '@throng/core';
import type { WorkspaceContextValue } from '../state/workspace-store.js';
import { isEmptyPreview, requestPreviewOpen } from '../preview/open-preview.js';
import type { RevealTarget } from './reveal-range.js';

/** `openFileInTab`'s shape — the editor route every gesture falls back to. */
export type EditorOpenRoute = (
  ws: WorkspaceContextValue,
  tabId: string,
  absPath: string,
  openTarget: EditorOpenTarget,
  range?: RevealTarget,
  /**
   * 047 FR-083 — `flash` the panel the file lands in: set by the File Explorer routes only.
   * 048 FR-129 — `ownerProjectId`, the project the file belongs to (see `openFileInTab`).
   */
  opts?: { flash?: boolean; ownerProjectId?: string },
) => Promise<boolean>;

export interface OpenRoute {
  registry: PreviewProviderRegistry;
  previews: PreviewSettings;
  /**
   * The real project the file is opened from — the one a preview is asked for. `null` / `undefined` in a
   * window with no owning project (a sub-workspace's own panel): no preview can be asked for there, so
   * the file opens in an editor rather than not at all.
   */
  projectId: string | null | undefined;
  openInEditor: EditorOpenRoute;
  /**
   * 074 FR-018 — Open <files> in: Default OS Program. Hands the file to the operating system's default program
   * through the existing open-in-OS route (067 FR-018), which raises its own one notice on failure. The caller
   * supplies it, as it supplies the editor route, so this module names no link or OS module.
   */
  openInOs(absPath: string): Promise<void>;
}

/**
 * Ask for the preview when the default open action says so; `false` when the editor route applies OR
 * when it does but main REFUSES it (044 US4 fix round 1, item 5) — a refusal is not an open, and a
 * caller like Quick Open (FR-061) must not treat it as one.
 */
async function openedAsPreview(
  absPath: string,
  route: OpenRoute,
  opts: { keepFocus?: boolean; target?: EditorOpenTarget } = {},
): Promise<boolean> {
  const { keepFocus = false, target } = opts;
  const action = defaultOpenActionFor(route.registry, route.previews, absPath);
  // 074 FR-018 — no throng panel at all: the OS default program opens it, and that counts as opened.
  if (action === 'os') {
    await route.openInOs(absPath);
    return true;
  }
  if (!route.projectId) return false;
  if (action !== 'preview') return false;
  // 047 FR-081, FR-083 — from File Explorer: the tree keeps the keyboard, and the preview flashes instead.
  return requestPreviewOpen({
    absPath,
    projectId: route.projectId,
    ...(target !== undefined ? { target: { mode: target } } : {}),
    ...(keepFocus ? { keepFocus, flash: true } : {}),
  });
}

/**
 * A File Explorer click or Enter (FR-052, FR-053): the preview, or the active tab's editor route.
 *
 * `true` when something was opened: a preview request counts, since main places or focuses it
 * (a refusal there is main's to report, as for every other `preview.open`).
 */
/**
 * 083 FR-069 — a file activated in File Explorer while the active panel is an empty preview for that file's provider
 * fills that panel. Any other file takes the ordinary route.
 */
async function openedIntoEmptyPreview(ws: WorkspaceContextValue, absPath: string, route: OpenRoute): Promise<boolean> {
  const layout = ws.layout;
  if (!layout || !route.projectId) return false;
  const tab = layout.tabs.find((t) => t.id === layout.activeTabId);
  const active = tab === undefined ? undefined : collectPanels(tab.root).find((p) => p.id === tab.activePanelId);
  if (active === undefined || !isEmptyPreview(active)) return false;
  const providerId = (active.config as PreviewPanelConfig | undefined)?.providerId;
  if (providerId === undefined || enabledProviderFor(route.registry, route.previews, absPath)?.id !== providerId) return false;
  return requestPreviewOpen({
    absPath,
    projectId: route.projectId,
    target: { mode: 'new' },
    intoPanelId: active.id,
    keepFocus: true,
    flash: true,
  });
}

export async function openFromTree(
  ws: WorkspaceContextValue,
  absPath: string,
  openTarget: EditorOpenTarget,
  route: OpenRoute,
  range?: RevealTarget,
): Promise<boolean> {
  // 047 FR-081 — the tree keeps the keyboard, whether the file opens as a preview or in an editor.
  if (await openedIntoEmptyPreview(ws, absPath, route)) return true;
  if (await openedAsPreview(absPath, route, { keepFocus: true })) return true;
  const tabId = ws.layout?.activeTabId;
  if (!tabId) return false;
  return route.openInEditor(ws, tabId, absPath, openTarget, range, { flash: true });
}

/**
 * A Quick Open pick (FR-052; 033 FR-009). Answers whether a file opened, which Quick Open reads to decide
 * whether to remember its query (033 FR-061) — the editor route's own answer passes straight through.
 *
 * `openTarget` is Quick Open's target toggle, and it governs whichever panel the file opens in (#827): the last active
 * editor or a new one, or the last active preview of the file's type or a new one.
 */
export async function openFromQuickOpen(
  ws: WorkspaceContextValue,
  tabId: string,
  absPath: string,
  openTarget: EditorOpenTarget,
  route: OpenRoute,
): Promise<boolean> {
  if (await openedAsPreview(absPath, route, { target: openTarget })) return true;
  // 048 FR-129 — the file is under the root Quick Open listed, and `route.projectId` is that root's
  // project; in a sub-workspace window the editor it creates must be that project's.
  return route.openInEditor(
    ws,
    tabId,
    absPath,
    openTarget,
    undefined,
    route.projectId ? { ownerProjectId: route.projectId } : {},
  );
}
