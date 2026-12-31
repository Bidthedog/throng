/**
 * Save-All orchestration for editor panels (006 Phase A, FR-023). Resolves the
 * in-scope editors for `Ctrl+Shift+S` from the current window's layout + editor
 * state using the pure core scope rules, then saves each pathed one via its local
 * action (unpathed editors are skipped — never prompted). Cross-window/sub-ws
 * scope refinements ride the same core resolution.
 */
import {
  collectPanels,
  editorsInScope,
  partitionByPathed,
  type SaveAllScope,
  type ScopeEditor,
  type WorkspaceLayout,
} from '@throng/core';
import { getEditorState } from './editor-state.js';
import { getEditorActions } from './editor-actions.js';

/** What Save All left unsaved, by the name the user knows each editor by (082 FR-108). */
export interface SaveAllLeftover {
  /** Editors it tried and could not save, with the cause main gave. */
  failed: { name: string; reason: string; partWritten?: true }[];
  /** Editors with no file yet, which Save All never prompts for. */
  unpathed: string[];
}

export async function saveAllEditors(params: {
  layout: WorkspaceLayout | null;
  activeProjectId: string | null;
  /** True in a sub-workspace window (its editors are sub-workspace-owned). */
  isSubWorkspace?: boolean;
  scope: SaveAllScope;
  /** Told once, after the save, when any editor in scope was left unsaved. */
  report?: (leftover: SaveAllLeftover) => void;
}): Promise<void> {
  const { layout, activeProjectId, isSubWorkspace, scope, report } = params;
  if (!layout) return;

  const scopeEditors: ScopeEditor[] = [];
  for (const tab of layout.tabs) {
    for (const panel of collectPanels(tab.root)) {
      const st = getEditorState(panel.id);
      if (!st) continue; // not an editor panel
      scopeEditors.push({
        panelId: panel.id,
        tabId: tab.id,
        ownerKind: isSubWorkspace ? 'subworkspace' : 'project',
        ownerProjectId: isSubWorkspace ? undefined : panel.originProjectId,
        pathed: st.filePath !== null,
      });
    }
  }

  const ids = editorsInScope(scope, {
    editors: scopeEditors,
    activeTabId: layout.activeTabId,
    activeProjectId,
  });
  const { pathed } = partitionByPathed(ids, scopeEditors);
  for (const panelId of pathed) {
    const actions = getEditorActions(panelId);
    // 050 FR-036 — Save is unavailable on an editor whose file moved to another project: passed by,
    // like a clean one, and never counted a failure.
    // A REPLACED document (052 FR-012) likewise: its path is another file's, the authority refuses a plain Save.
    const st = getEditorState(panelId);
    if (st?.movedOut || st?.replaced) continue;
    if (actions?.isDirty()) await actions.save();
  }

  /*
   * 082 FR-107, FR-108 — the editors this window holds no view of: a tab that is not showing, another window, a
   * panel Focus Mode hides. Their documents live in main, which saves whatever in scope is still dirty and says what
   * it could not save. Run after the views above, so a keystroke still in flight in one has reached main first.
   */
  // `globalThis.window`: the orchestration is also driven where no window exists (unit tests of the flows around it).
  const result = await globalThis.window?.throng?.editor?.saveAll?.({
    scope,
    activeTabId: layout.activeTabId,
    activeProjectId,
  });
  if (!result || !report) return;
  const nameOf = (panelId: string): string => result.names?.[panelId] ?? 'an editor';
  const failed = result.failed.map((f) => ({ name: nameOf(f.panelId), reason: f.reason, ...(f.partWritten ? { partWritten: f.partWritten } : {}) }));
  const unpathed = result.skippedUnpathed.map(nameOf);
  if (failed.length > 0 || unpathed.length > 0) report({ failed, unpathed });
}
