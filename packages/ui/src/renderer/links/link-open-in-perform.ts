import { collectPanels } from '@throng/core';
import { openFileInPanel, openFileInTab } from '../editor/editor-open.js';
import type { OpenInTarget as ExplorerOpenInTarget } from '../editor/open-in-targets.js';
import type { RevealTarget } from '../editor/reveal-range.js';
import { getEditorState } from '../editor/editor-state.js';
import { isPanelHidden } from '../workspace/maximise-store.js';
import { requestFileInNewTab } from '../workspace/file-in-new-tab.js';
import { linkOpenInEditors, type LinkOpenInTarget, type OpenInEditorRow } from './link-open-in.js';

/**
 * 045 FR-170 row 2 — performing a Link menu's Open In ▸ row, and reading its named rows from the live
 * stores (T277). The pure half is `link-open-in.ts`.
 *
 * Every route goes through the editor's own open functions, never around them: `openFileInTab` and
 * `openFileInPanel` take main's one-buffer decision first (an already-open file is FOCUSED, 006
 * FR-011a), refuse what throng will not open (041 FR-013) and ask before replacing unsaved work — so
 * a link can no more create a second buffer than the explorer can.
 */

type Ws = Parameters<typeof openFileInTab>[0];

/** The named Open In rows for this window, from its layout and the editor store. */
export function currentLinkOpenInEditors(ws: Ws, targetPath?: string | null): OpenInEditorRow[] {
  return linkOpenInEditors(ws.layout, {
    heldPath: (panelId) => getEditorState(panelId)?.filePath,
    hidden: isPanelHidden,
    ...(targetPath ? { targetPath } : {}),
  });
}

/**
 * Open `absPath` where the chosen row says:
 *
 *   - **New Editor** — a new editor panel in the active tab (`openFileInTab`'s `'new'`);
 *   - **Active Editor** — the active tab's last active editor, reused (`'lastActive'`);
 *   - **<editor name>** — INTO that editor panel, whichever tab holds it (`openFileInPanel`). If it has
 *     closed since the menu opened, nothing is opened rather than the file landing somewhere the
 *     user did not name.
 *
 * `range` is the link's position (FR-052), revealed in whichever panel the file lands in.
 */
export async function performLinkOpenIn(
  ws: Ws,
  target: LinkOpenInTarget,
  absPath: string,
  range?: RevealTarget,
): Promise<void> {
  const layout = ws.layout;
  if (!layout) return;
  if (target.kind === 'editor') {
    const tab = layout.tabs.find((t) => collectPanels(t.root).some((p) => p.id === target.editorId));
    if (tab) await openFileInPanel(ws, tab.id, target.editorId, absPath, range);
    return;
  }
  const tabId = layout.activeTabId;
  if (!tabId) return;
  // `current` rides the same one-buffer check as `active`: the editor holding an open file is focused
  // and the range revealed there (060 FR-045), never a second buffer.
  await openFileInTab(ws, tabId, absPath, target.kind === 'new' ? 'new' : 'lastActive', range);
}

/**
 * 081 FR-050 — perform one of the File Explorer's editor targets (`describeOpenInTargets`) from a local
 * link's Open In ▸: the routes `performOpenIn` takes, with the link's position revealed where the file
 * lands and the editor flashed as the File Explorer flashes it (047 FR-083). `performOpenIn` takes only a
 * fixed range; a link's position is a resolver read once the document is in the editor.
 */
export async function performLinkEditorTarget(
  ws: Ws,
  target: ExplorerOpenInTarget,
  absPath: string,
  range?: RevealTarget,
): Promise<void> {
  if (target.kind === 'tab') {
    if (target.tabId) await openFileInTab(ws, target.tabId, absPath, 'lastActive', range, { flash: true });
    return;
  }
  if (target.kind === 'newTab') {
    // The tab strip's own route, the one a file dropped on its + takes.
    requestFileInNewTab(absPath, { view: 'editor', flash: true, ...(range ? { range } : {}) });
    return;
  }
  const tabId = ws.layout?.activeTabId;
  if (!tabId) return;
  await openFileInTab(ws, tabId, absPath, target.kind === 'new' ? 'new' : 'lastActive', range, { flash: true });
}
