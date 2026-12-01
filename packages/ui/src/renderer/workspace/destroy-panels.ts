/**
 * Destroying several Panels at once (082 FR-113 to FR-123): Destroy Tab, Destroy Other Tabs, the last Tab or last
 * Panel of a sub-workspace, and the sidebar's sub-workspace delete all come through here, so each of them ends
 * what destroying one Panel alone ends, and asks about unsaved work once, first.
 *
 * Where a Panel destroy sits (`panel-placeholder.tsx`) keeps its own flow for the single Panel; the rules it
 * applies per Panel are the ones below, in the same order.
 */
import { collectPanels, findPanelLocations, type Panel, type SubWorkspace, type WorkspaceLayout } from '@throng/core';
import { panelsDestroyed } from '../attention/panels-destroyed.js';
import { disposeEditor } from '../editor/use-editor.js';
import { promptDirtyClose } from '../editor/dirty-close-store.js';
import { anotherPanelShowsFile } from '../editor/document-views.js';
import { getEditorActions } from '../editor/editor-actions.js';
import { getEditorState } from '../editor/editor-state.js';
import { purgePanelHistory } from '../navigation/purge-history.js';
import { releasePreviewView } from '../preview/forget-preview-panel.js';
import { destroyFindInFilesPanel } from '../find-in-files/find-in-files-store.js';
import { destroyPanelSearch } from '../search/search-store.js';
import { clearTerminalViewState } from '../terminal/terminal-view-state.js';
import { panelHasLiveTerminal } from './subprocess.js';

/** Where the destroy runs: the project window, or a sub-workspace window (whose layout carries its own project id). */
export interface DestroyOrigin {
  inSubWorkspace: boolean;
  layoutProjectId: string | undefined;
}

/**
 * Does destroying this Panel here end its session and document? In the project window, always. In a sub-workspace
 * window only for a Panel the sub-workspace owns: a clone of a project Panel just leaves this window, and the
 * project keeps its terminal and its document (FR-116).
 */
export function endsSession(panel: Panel, origin: DestroyOrigin): boolean {
  return !origin.inSubWorkspace || panel.originProjectId === origin.layoutProjectId;
}

/**
 * What a destroy does to the running terminal sessions, in the words the confirmation gives (FR-117): the ones it
 * ends, and the ones that keep running because a project owns them. Empty when no session is running.
 */
export function describeSessionEffect(panels: readonly Panel[], origin: DestroyOrigin): string {
  let ending = 0;
  let staying = 0;
  for (const p of panels) {
    if (!panelHasLiveTerminal(p.id)) continue;
    if (endsSession(p, origin)) ending += 1;
    else staying += 1;
  }
  const parts: string[] = [];
  if (ending > 0) parts.push(`${ending} running terminal${ending === 1 ? '' : 's'} will end.`);
  if (staying > 0) parts.push(`${staying} ${staying === 1 ? 'keeps' : 'keep'} running in its project.`);
  return parts.join(' ');
}

/** Every Panel of the given Tabs' roots, in order. */
export function panelsOf(roots: readonly Parameters<typeof collectPanels>[0][]): Panel[] {
  return roots.flatMap((root) => collectPanels(root));
}

/**
 * Names of the sub-workspaces that also hold one of these Panels (FR-117). Empty inside a sub-workspace window,
 * where a destroy stays local, and when none does.
 */
export function subWorkspaceNamesHolding(
  panels: readonly Panel[],
  subWorkspaces: ReadonlyArray<Pick<SubWorkspace, 'id' | 'name' | 'tabs'>>,
  origin: DestroyOrigin,
): string[] {
  if (origin.inSubWorkspace) return [];
  const ids = new Set<string>();
  for (const p of panels) for (const id of findPanelLocations(subWorkspaces as SubWorkspace[], p.id)) ids.add(id);
  return subWorkspaces.filter((s) => ids.has(s.id)).map((s) => s.name);
}

/** A dirty document this destroy would remove: the Panel showing it, and the name the prompt gives it. */
interface DirtyEntry {
  panelId: string;
  name: string;
  fileKey: string;
}

function dirtyDocumentsRemoved(
  panels: readonly Panel[],
  layout: WorkspaceLayout | null | undefined,
  origin: DestroyOrigin,
): DirtyEntry[] {
  const closing = new Set(panels.map((p) => p.id));
  const seen = new Set<string>();
  const out: DirtyEntry[] = [];
  for (const p of panels) {
    if (p.kind !== 'editor' || !endsSession(p, origin)) continue;
    const st = getEditorState(p.id);
    if (!st?.dirty) continue;
    // A Panel outside this destroy that still shows the document keeps it (FR-119).
    if (anotherPanelShowsFile(layout, closing, st.filePath, 'editor')) continue;
    const key = st.filePath ?? `panel:${p.id}`;
    if (seen.has(key)) continue; // two Panels on one document are one entry
    seen.add(key);
    out.push({ panelId: p.id, name: st.displayName ?? p.title, fileKey: key });
  }
  return out;
}

/**
 * The save, discard or cancel prompt for the whole action (FR-118): every dirty document the destroy would remove,
 * named at once, before any destroy confirmation and whatever the confirmation level is (FR-121). Resolves true
 * when the destroy may go on: nothing was dirty, the user discarded, or every save succeeded. Cancel, a failed
 * save and a cancelled Save As resolve false, and nothing has changed (FR-120).
 */
export async function confirmDirtyDestroy(
  panels: readonly Panel[],
  layout: WorkspaceLayout | null | undefined,
  origin: DestroyOrigin,
  label: string,
): Promise<boolean> {
  const dirty = dirtyDocumentsRemoved(panels, layout, origin);
  if (dirty.length === 0) return true;
  const choice = await promptDirtyClose(
    label,
    dirty.map((d) => d.name),
  );
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  for (const d of dirty) {
    const actions = getEditorActions(d.panelId);
    let ok: boolean;
    if (actions) ok = await actions.saveForClose();
    else {
      // Not mounted (another Tab): main holds the document, so main saves it.
      const result = await window.throng?.editor?.save?.({ panelId: d.panelId });
      ok = (result as { ok?: boolean } | undefined)?.ok === true;
    }
    if (!ok) return false;
  }
  return true;
}

/**
 * Tear down every Panel in `panels` the way destroying that Panel alone does (FR-113): its terminal session ends
 * once, its editor document, preview, history, find state and attention mark are released. In the project window
 * every destroyed Panel is announced, so each sub-workspace holding a clone drops it too, and one left empty is
 * deleted (FR-114, FR-115). The caller removes the Panels from its own layout afterwards.
 */
export function destroyPanels(
  panels: readonly Panel[],
  origin: DestroyOrigin,
  options: { endSessions?: boolean } = {},
): void {
  const ended: string[] = [];
  for (const p of panels) {
    const ends = endsSession(p, origin);
    if (ends) ended.push(p.id);
    // A terminal in a Tab that is not showing has no mounted view, so its kind says it has a session to end.
    if (options.endSessions !== false && ends && (p.kind === 'terminal' || panelHasLiveTerminal(p.id))) {
      void window.throng?.terminal?.kill?.(p.id);
      clearTerminalViewState(p.id); // the session is gone: do not leak its saved scroll or selection
    }
    if (p.kind === 'editor' && ends) disposeEditor(p.id);
    releasePreviewView(p, { inSubWorkspace: origin.inSubWorkspace, layoutProjectId: origin.layoutProjectId });
    if (ends) purgePanelHistory(p);
    destroyPanelSearch(p.id);
    destroyFindInFilesPanel(p.id);
    // The cascade is one-directional: only the project window announces (005 FR-026).
    if (!origin.inSubWorkspace) window.throng?.panel?.notifyDestroyed?.(p.id);
  }
  if (origin.inSubWorkspace) panelsDestroyed(ended);
}

/**
 * The sidebar's sub-workspace delete (FR-118, FR-122): the dirty prompt for the editors the sub-workspace owns.
 *
 * Its window may be open in another renderer, so this window's editor state does not know what is unsaved: main,
 * which holds every document, answers. Same prompt, same outcomes as {@link confirmDirtyDestroy}.
 */
export async function confirmDirtySubWorkspaceDelete(
  owned: readonly Panel[],
  label: string,
  /** The layouts of the panels that stay: the project window's and every other sub-workspace's (FR-119). */
  surviving: ReadonlyArray<WorkspaceLayout | null | undefined> = [],
): Promise<boolean> {
  const editors = new Set(owned.filter((p) => p.kind === 'editor').map((p) => p.id));
  if (editors.size === 0) return true;
  const listed = (await window.throng?.editor?.list?.()) ?? [];
  // A document a panel outside the delete still shows stays open there, so it is not named (FR-119).
  const dirty = listed.filter(
    (e) => e.dirty && editors.has(e.panelId) && !surviving.some((layout) => anotherPanelShowsFile(layout, editors, e.absPath, 'editor')),
  );
  if (dirty.length === 0) return true;
  const baseName = (p: string | null): string => (p === null ? 'Untitled' : (p.split(/[\\/]/).pop() ?? p));
  const choice = await promptDirtyClose(
    label,
    dirty.map((e) => baseName(e.absPath)),
  );
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  for (const e of dirty) {
    const result = await window.throng?.editor?.save?.({ panelId: e.panelId });
    if ((result as { ok?: boolean } | undefined)?.ok !== true) return false;
  }
  return true;
}

/**
 * Release what the sub-workspace's own Panels hold, here and in main, once it is deleted: documents, previews,
 * history, find state and attention marks. The daemon ends their terminal sessions with the delete itself, window
 * open or not, so none is ended from here.
 */
export function releaseSubWorkspacePanels(owned: readonly Panel[], subWorkspaceId: string): void {
  destroyPanels(owned, { inSubWorkspace: true, layoutProjectId: `subworkspace:${subWorkspaceId}` }, { endSessions: false });
}
