import { useEffect, useRef, type ReactElement } from 'react';
import {
  PREVIEW_KIND,
  collectPanels,
  effectiveActivePanelId,
  previewProviderIdOf,
  type Panel,
  type PreviewPanelConfig,
} from '@throng/core';
import { resolveScoped } from '../keybindings/scope.js';
import { useWorkspace } from '../state/workspace-store.js';
import { useProjects } from '../state/projects-store.js';
import { useAppSettings, useKeybindings } from '../config/config-store.js';
import { getActivePane } from '../workspace/active-pane.js';
import { getEditorActions } from './editor-actions.js';
import { saveAllEditors } from './editor-save-all.js';
import { printEditorPanel } from './editor-print.js';
import { usePrintFailureNotice } from '../print/print-failure.js';
import { useSaveAllNotice } from './save-all-notice.js';
import { EditorOpenListener } from './editor-open.js';
import { UnsavedOpenDialog } from './unsaved-open-dialog.js';
import { DirtyCloseDialog } from './dirty-close-dialog.js';
import { EditorNoticeDialog } from './editor-notice-dialog.js';
import { MissingFileWatcher } from './missing-file-watcher.js';
import { MovedPathSync } from './moved-path-sync.js';
import { MovedOutLayoutSync } from './moved-out-layout-sync.js';
import { EditorTitlePublisher } from './editor-title-publisher.js';
import { PendingChord } from './pending-chord.js';
import { PreviewCommands } from '../preview/preview-commands.js';
import { PreviewProviderSync } from '../preview/preview-provider-sync.js';
import { PreviewPathSync } from '../preview/preview-path-sync.js';
import { HistoryMirrorSync } from '../navigation/history-mirror-sync.js';
import { resolveKeydown } from '../config/chord-key.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { getPreviewState } from '../preview/preview-store.js';
import { panelModalOpen } from '../common/modal-store.js';

/**
 * Editor window chrome (006): the editor keybindings (Ctrl+S / Ctrl+Shift+S,
 * active-pane gated) plus the open-from-tree listener and the editor dialogs
 * (unsaved-open, dirty-destroy, notice). Mounted in BOTH the main window and every
 * sub-workspace window so a sub-workspace-owned editor can be saved and destroyed
 * there too (FR-077). Must live inside the window's WorkspaceProvider + providers.
 */
export function EditorChrome({ isSubWorkspace = false }: { isSubWorkspace?: boolean }): ReactElement {
  return (
    <>
      <EditorKeybindings isSubWorkspace={isSubWorkspace} />
      <EditorOpenListener />
      <MissingFileWatcher />
      {/* Every editor panel in this window follows its file into the persisted layout — including
          the ones in background tabs, which are not mounted to hear it themselves (FR-008). */}
      <MovedPathSync />
      {/* 050 FR-035 — the moved-out flag for every editor and preview this window's layout holds, mounted or not. */}
      <MovedOutLayoutSync />
      {/* 044 US7 — main's navigation histories into this window's store and layout, and a preview's shown
          file into its persisted config: both for every panel the layout holds, mounted or not. */}
      <HistoryMirrorSync />
      <PreviewPathSync />
      {/* 044 FR-005/FR-010/FR-014 — the preview command, main's place/focus messages and the open set,
          in THIS window; and FR-031 — every editor's displayed name, for the previews titled after it. */}
      <PreviewCommands />
      {/* 044 FR-063/FR-064 — a provider turned off closes THIS window's previews of it. */}
      <PreviewProviderSync isSubWorkspace={isSubWorkspace} />
      <EditorTitlePublisher />
      {/* 046 FR-092 — the pending indication for a two-stroke chord, portalled into the waiting editor. */}
      <PendingChord />
      <UnsavedOpenDialog />
      <DirtyCloseDialog />
      <EditorNoticeDialog />
    </>
  );
}

/**
 * Ctrl+S / Ctrl+Shift+S for editors, gated on a workspace Panel being active.
 *
 * Exported so a component test can mount the real save dispatcher on its own (044 FR-021: the save chord
 * over an active preview must reach nothing) without the rest of the window chrome.
 */
export function EditorKeybindings({ isSubWorkspace }: { isSubWorkspace: boolean }): null {
  const printFailed = usePrintFailureNotice(); // 075 FR-080
  const saveAllLeft = useSaveAllNotice(); // 082 FR-108
  const keybindings = useKeybindings();
  const ws = useWorkspace();
  const { activeProject } = useProjects();
  const settings = useAppSettings();
  const { registry } = usePreviewProviders();
  const ref = useRef({ ws, activeProject, settings, isSubWorkspace, registry });
  ref.current = { ws, activeProject, settings, isSubWorkspace, registry };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // Resolve WITH shift to distinguish Ctrl+S (save) from Ctrl+Shift+S (Save-All).
      const live = ref.current.ws.layout;
      const action = resolveKeydown(e, (ev) =>
        resolveScoped(
          keybindings,
          ev,
          { tabs: live?.tabs, activeTabId: live?.activeTabId ?? null },
          // Save is deliberately NOT suppressed by a focused find bar: Ctrl+S must save the file
          // you are looking at, wherever the caret happens to be.
          { transientFocus: false },
        ),
      );
      if (action !== 'editor.save' && action !== 'editor.saveAll' && action !== 'editor.saveAs' && action !== 'editor.print') return;
      // Panel-scoped: only when a workspace Panel — not the Files pane — is active.
      if (getActivePane() !== 'workspace') return;
      const { ws: w, activeProject: proj, settings: st, isSubWorkspace: sub, registry: providers } = ref.current;
      // #732 — a panel with a modal open (Go to Line…) takes none of its own commands: Save and Print included.
      if (action !== 'editor.saveAll') {
        const modalTab = w.layout?.tabs.find((t) => t.id === w.layout?.activeTabId);
        if (panelModalOpen(modalTab ? effectiveActivePanelId(modalTab) : null)) {
          e.preventDefault();
          return;
        }
      }
      if (action === 'editor.print') {
        // `editor.print` is scoped to {editor}, so the active panel is an editor; Print Preview opens for it.
        e.preventDefault();
        const printTab = w.layout?.tabs.find((t) => t.id === w.layout?.activeTabId);
        const printPanelId = printTab ? effectiveActivePanelId(printTab) : null;
        if (printPanelId) void printEditorPanel(printPanelId, undefined, printFailed);
        return;
      }
      if (action !== 'editor.saveAll') {
        const layout = w.layout;
        const tab = layout?.tabs.find((t) => t.id === layout.activeTabId);
        const panelId = tab ? effectiveActivePanelId(tab) : null;
        const panel = tab && panelId ? (collectPanels(tab.root) as Panel[]).find((p) => p.id === panelId) : undefined;
        // 073 FR-035 — a preview saves only when its provider is editable (the CSV Preview Editor); any other
        // preview leaves the chord alone, default and all (044 FR-021).
        if (panel?.kind === PREVIEW_KIND) {
          const providerId =
            getPreviewState(panel.id)?.providerId ?? previewProviderIdOf(panel.config as PreviewPanelConfig | undefined, providers);
          if (providerId === undefined || providers.get(providerId)?.editable !== true) return;
        }
        e.preventDefault();
        const actions = panelId ? getEditorActions(panelId) : undefined;
        if (!actions) return;
        if (action === 'editor.saveAs') void actions.saveAs();
        else void actions.save();
        return;
      }
      e.preventDefault();
      void saveAllEditors({
        layout: w.layout ?? null,
        activeProjectId: proj?.id ?? null,
        isSubWorkspace: sub,
        scope: st.editor.saveAllScope,
        report: saveAllLeft,
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keybindings, printFailed, saveAllLeft]);
  return null;
}
