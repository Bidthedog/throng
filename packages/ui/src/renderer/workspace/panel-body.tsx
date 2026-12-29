import { useCallback, useRef, type ReactElement } from 'react';
import type { Panel } from '@throng/core';
import { useProjects } from '../state/projects-store.js';
import { useWorkspace } from '../state/workspace-store.js';
import { useSubWorkspaceWindow } from './subworkspace-window-context.js';
import { PanelTypeForm } from '../panel-type/panel-type-form.js';
import { TerminalPanel } from '../terminal/terminal-panel.js';
import { DormantTerminal } from '../terminal/dormant-terminal.js';
import { EditorPanel } from '../editor/editor-panel.js';
import { FindInFilesPanel } from '../find-in-files/find-in-files-panel.js';
import { PanelDropTarget, type DropContext } from '../editor/drop-target.js';
import { TreeDropTarget } from '../editor/tree-drop-target.js';
import { openFileInPanel, openFileInTab, previewEditorOpen } from '../editor/editor-open.js';
import { openDroppedFiles } from '../editor/open-dropped-files.js';
import { findEditorPanelByPath } from '../editor/editor-state.js';
import { collectPanels, effectiveActivePanelId, FIND_IN_FILES_KIND, PREVIEW_KIND, previewPathOf, type PreviewPanelConfig } from '@throng/core';
import { openFileInEmptyPanel, previewProjectForDrop } from './open-dropped-file.js';
import { useAppSettings } from '../config/config-store.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { focusPanel } from './panel-focus.js';
import { useMountTurn } from './mount-turns.js';
import { usePanelLoadPart } from '../state/project-load-store.js';
import type { LoadPartKind } from '../state/project-load-model.js';
import { PanelSkeleton } from '../common/loading.js';
import { currentPanelTitle } from './use-panel-display-names.js';
import { PreviewPanel } from '../preview/preview-panel.js';
import { EmptyPreviewPanel } from '../preview/empty-preview-panel.js';
import { releasePreviewView } from '../preview/forget-preview-panel.js';
import { runPreviewEditorRoute } from '../preview/open-in-editor.js';
import { daemonLinkNow, followDaemon } from '../common/daemon-link.js';

/**
 * Panel body dispatcher (005 / FR-001/003/014). Routes a Panel's body by its
 * assigned type, replacing the old inert "Empty Panel" placeholder:
 *
 *  - **untyped** (`kind === undefined`) → the type-selection form (FR-001).
 *  - **`terminal`** → the inline xterm.js terminal view (FR-014).
 *  - **unknown kind** → a neutral placeholder fallback.
 *
 * The header/drag/destroy shell stays in `PanelPlaceholder`; only the body swaps.
 * The project root is the Panel's origin project (works in the main window and in
 * a sub-workspace where a Panel may belong to another project — FR-008).
 */
export function PanelBody(props: PanelBodyProps): ReactElement {
  const { panel, tabId } = props;
  const { layout } = useWorkspace();
  const tab = layout?.tabs.find((t) => t.id === tabId);
  const inUse = tab === undefined || effectiveActivePanelId(tab) === panel.id;
  // A panel that builds a whole view waits its turn among others that do (#922); a form or an empty panel costs nothing.
  const waits = buildsAView(panel) && tab !== undefined && (collectPanels(tab.root) as Panel[]).some((p) => p.id !== panel.id && buildsAView(p));
  usePanelLoadPart(layout?.projectId ?? null, panel.id, loadPartOf(panel));
  const mayMount = useMountTurn(!waits ? 'now' : inUse ? 'first' : 'inTurn', panel.id);
  if (!mayMount) return <PanelSkeleton testId={`panel-waiting-${panel.id}`} />;
  return <MountedPanelBody {...props} />;
}

/** What this panel is to its project's load: nothing, where it has nothing to load (a form, a dormant terminal, no file). */
export function loadPartOf(panel: Panel): LoadPartKind | null {
  if (panel.kind === 'terminal') return panel.dormant === true ? null : 'terminal';
  if (panel.kind === 'editor') return (panel.config as { filePath?: string } | undefined)?.filePath ? 'editor' : null;
  if (panel.kind === PREVIEW_KIND) return previewPathOf(panel.config as PreviewPanelConfig | undefined) === undefined ? null : 'preview';
  return null;
}

const BUILDS_A_VIEW: ReadonlySet<string> = new Set(['terminal', 'editor', PREVIEW_KIND]);
const buildsAView = (panel: Panel): boolean => BUILDS_A_VIEW.has(panel.kind ?? '');

interface PanelBodyProps {
  panel: Panel;
  tabId: string;
  /**
   * The header's Close / Destroy Panel flow, for a body control that ends the panel (044 FR-027).
   * Required, so no body can end its panel by a route that skips that flow's cleanup.
   */
  onDestroy: () => void;
}

function MountedPanelBody({ panel, tabId, onDestroy }: PanelBodyProps): ReactElement {
  const { projects, activeProject, loading } = useProjects();
  const ws = useWorkspace();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  // 075 FR-093b — "Open files in", for a preview's Open in Editor.
  const openTarget = useAppSettings().editor.openTarget;
  const { layout } = ws;
  const subWin = useSubWorkspaceWindow();
  const hasOrigin = typeof panel.originProjectId === 'string' && panel.originProjectId.length > 0;
  const originProject = projects.find((p) => p.id === panel.originProjectId);
  // FR-001: while the project list is still loading and this panel's origin project has
  // not yet appeared, the panel's OWNERSHIP — project vs sub-workspace, and therefore its
  // working directory — is not yet known. Establishing a session now could connect at the
  // wrong root (or misclassify a mirrored project panel as rootless). Hold a loading state
  // until ownership resolves, then attach.
  const ownershipPending = hasOrigin && originProject === undefined && loading;
  // A Panel created inside a sub-workspace has no owning project (FR-028): its
  // terminal is "rootless" and launches at the user's home directory. Crucially we
  // must NOT fall back to some unrelated active project's root here (that would
  // launch — and lock — the wrong folder). A cloned project Panel keeps its origin.
  const ownedBySub = subWin !== null && originProject === undefined;
  const root = ownedBySub ? null : (originProject?.rootFolder ?? activeProject?.rootFolder ?? null);

  // 018 / US9 — everything main needs to judge a path dropped on this panel. Assembled HERE, once,
  // because this is the one component that knows a panel's ownership. The drop target itself decides
  // nothing (main does); the untyped and editor panels must be judged by exactly the same facts.
  const dropCtx: DropContext = {
    panelId: panel.id,
    tabId,
    projectRoot: root,
    rootless: ownedBySub,
    ownerProjectId: originProject?.id,
    allProjectRoots: projects.map((p) => p.rootFolder),
  };

  if (panel.kind === undefined) {
    return (
      <UntypedPanelBody
        panel={panel}
        dropCtx={dropCtx}
        root={root}
        ownedBySub={ownedBySub}
        owningProjectFor={(absPath) =>
          projects.find(
            (p) =>
              p.rootFolder &&
              absPath.replace(/\\/g, '/').startsWith(p.rootFolder.replace(/\\/g, '/')),
          )?.id ?? null
        }
      />
    );
  }
  if (panel.kind === 'terminal') {
    // FR-001: do not establish a session until ownership is known — show a loading state.
    if (ownershipPending) {
      return (
        <div
          className="panel-box__placeholder"
          data-testid={`terminal-loading-${panel.id}`}
          role="status"
        >
          Resolving project…
        </div>
      );
    }
    /*
     * 039 FR-022/FR-023 (#293) — a dormant Panel renders the placeholder INSTEAD OF the terminal.
     *
     * This branch is where FR-026 (no PTY, no shell, no `conhost`) is satisfied, and it is
     * satisfied by construction rather than by gating: `TerminalPanel` calls `useTerminal()`
     * unconditionally at `terminal-panel.tsx:680`, and React forbids a conditional hook, so the
     * only way to have a terminal Panel that starts nothing is to not mount `TerminalPanel` at all.
     *
     * It sits BEFORE the meta/`TerminalPanel` block for the same reason, and after
     * `ownershipPending` because ownership decides which project's preference applies.
     *
     * Dormancy is a state, not a failure (FR-029) — nothing here touches the notice surfaces.
     */
    if (panel.dormant === true) {
      /*
       * The PANEL, not its title (#294).
       *
       * This passed `panel.title` — the raw stored title — so a dormant terminal showed "Panel 3"
       * while its own header showed the flavour or the shell's window title. `panelDisplayTitle`
       * has been the one rule since #218; the placeholder now resolves through it, which is the
       * same correction `usePanelDisplayNames` made for the tab popover.
       */
      return (
        <DormantTerminal panel={panel} onReload={() => ws.setPanelDormant(panel.id, false)} />
      );
    }
    // Display labels for the app-close warning details (FR-015). A sub-workspace-
    // owned Panel shows the sub-workspace's own name.
    const meta = {
      projectName: originProject?.name ?? (ownedBySub ? subWin?.name : activeProject?.name),
      tabName: layout?.tabs.find((t) => t.id === tabId)?.title,
      // 048 FR-032 — the header's name for the panel, not the stored fallback "Blank Panel 3".
      panelName: currentPanelTitle(panel),
    };
    return (
      <TerminalPanel panel={panel} tabId={tabId} projectRoot={root} rootless={ownedBySub} meta={meta} />
    );
  }
  if (panel.kind === FIND_IN_FILES_KIND) {
    /*
     * 043 US3 (FR-018) — wait for the PROJECT LIST, for the editor branch's reason below.
     *
     * A Find in Files panel searches exactly one project's tree, and while `loading` is true the
     * list is empty, so which tree that is cannot be answered yet. Starting a panel now would give
     * it a null root — a panel with nowhere to search and no way to say so — or, in a
     * sub-workspace, the wrong project's root entirely.
     */
    if (loading) {
      return (
        <div
          className="panel-box__placeholder"
          data-testid={`find-in-files-loading-${panel.id}`}
          role="status"
        >
          Resolving project…
        </div>
      );
    }
    return (
      <FindInFilesPanel
        panel={panel}
        projectRoot={root}
        projectId={originProject?.id ?? activeProject?.id ?? null}
        /*
         * 043 FR-027a (T104) — the panel's QUERY into the layout blob, from the one component that
         * holds the workspace store. `updatePanelConfig` merges and schedules the debounced save,
         * exactly as an editor panel's evolving `filePath` does; results and previews are not in
         * what the panel hands over, which is FR-027b/FR-027c holding by construction.
         */
        onConfigChange={(config) => ws.updatePanelConfig(panel.id, config)}
      />
    );
  }
  if (panel.kind === PREVIEW_KIND && previewPathOf(panel.config as PreviewPanelConfig | undefined) === undefined) {
    // 083 FR-069 — a preview confirmed from the blank form shows no file until one is dropped or opened on it.
    return (
      <EmptyPreviewPanel panel={panel} projectId={originProject?.id ?? activeProject?.id ?? null} dropCtx={dropCtx} />
    );
  }
  if (panel.kind === PREVIEW_KIND) {
    /*
     * 044 — the preview panel (T070). No wait for the project list, unlike the editor below: a preview
     * never judges its own path. It hands main the panel's ORIGIN project id and main resolves the root
     * and decides containment itself (Principle I, contracts/preview-ipc.md §1). `root` reaches the body
     * only as context for resolving what it draws.
     */
    return (
      <PreviewPanel
        panel={panel}
        projectRoot={root}
        // 047 US5 (T057/T058) — the SAME confinement context built above for the editor and untyped
        // panel: one component knows this panel's ownership, and a preview's drop is judged by
        // exactly the same facts (contracts/preview-ipc-047.md §4 step 1 — main's `resolveDrop`).
        dropCtx={dropCtx}
        // FR-067 / FR-064 — main says this preview must not exist here: the panel goes exactly as closing
        // it by hand would. Clearing the type first means the workspace's LAST panel, which `removePanel`
        // keeps, is left as an empty panel rather than as a preview of nothing.
        onRefused={() =>
          followDaemon(() => {
            ws.clearPanelType(panel.id);
            ws.removePanel(panel.id);
          })
        }
        // 030 FR-043 — the banner's Clear panel type: the panel stays. The preview ENDS only where this
        // view is the preview — a project preview synced into a sub-workspace keeps its run for the
        // project window (the `killsSession` rule `destroyPanel` follows).
        onClearType={() => {
          releasePreviewView(panel, { inSubWorkspace: subWin !== null, layoutProjectId: layout?.projectId });
          ws.clearPanelType(panel.id);
        }}
        // 044 FR-027 — the no-provider notice's Close is the header's Close Panel, not a second route.
        onClose={onDestroy}
        // 044 FR-015 — Open in Editor, the one function the header menu runs too. The store
        // is read through a ref when it runs: main's answer arrives renders after the click.
        onEditorRoute={() => runPreviewEditorRoute(panel, () => wsRef.current, previewEditorOpen(() => wsRef.current, openTarget))}
      />
    );
  }
  if (panel.kind === 'editor') {
    // 018 / US9 — do not load a file until the PROJECT LIST is known.
    //
    // The confinement rule is parameterised by which projects exist. While `loading` is true the list
    // is empty, and "outside every project" is vacuously true of every path on the disk — so a
    // sub-workspace panel restoring at startup, holding a path that lives inside a project, would sail
    // straight through the check this story exists to enforce. Nobody has to do anything for this to
    // happen: the panel simply reopens.
    //
    // Terminals already wait for exactly this fact before attaching, for exactly this reason (their
    // working directory depends on it). The editor's file does too — main double-checks against its own
    // daemon-backed list, but a renderer that asks a question it cannot yet frame deserves to wait.
    if (loading) {
      return (
        <div
          className="panel-box__placeholder"
          data-testid={`editor-loading-${panel.id}`}
          role="status"
        >
          Resolving project…
        </div>
      );
    }
    return (
      // 024 US4 follow-up: a file dragged from the tree opens in an EXISTING editor too, not only in
      // an empty panel. The rules are the file's, not the gesture's — `openFileInPanel` still focuses
      // the one editor that already holds the file rather than opening a second view, and still asks
      // before replacing an editor with unsaved work.
      <TreeDropTarget
        panelId={panel.id}
        accepts={(paths, singleFile) => singleFile && paths.length === 1}
        onDrop={(paths) => void openFileInPanel(ws, tabId, panel.id, paths[0])}
      >
        <PanelDropTarget
          ctx={dropCtx}
          // THIS panel — the one the file was dropped on. A drop is a gesture at a PLACE, and routing it
          // to whichever editor happened to be active last ignores the only thing the gesture said.
          onOpen={(absPath) => void openFileInPanel(ws, tabId, panel.id, absPath)}
          // 082 FR-129 — several files dropped together: the first here, each further one in a new editor of its own.
          onDropAll={(absPaths) =>
            void openDroppedFiles(absPaths, {
              first: (absPath) => openFileInPanel(ws, tabId, panel.id, absPath),
              further: async (absPath) => {
                await openFileInTab(ws, tabId, absPath, 'new');
              },
            })
          }
        >
          <EditorPanel
            panel={panel}
            tabId={tabId}
            projectRoot={root}
            rootless={ownedBySub}
            ownerProjectId={originProject?.id}
          />
        </PanelDropTarget>
      </TreeDropTarget>
    );
  }
  return <span className="panel-box__placeholder">Empty Panel</span>;
}

/**
 * The untyped panel's body — the type-selection form, plus the drop targets that turn it into an
 * editor (024 US4, #114). An OS-file drop is served by {@link PanelDropTarget} (issue #60); a drag
 * from throng's OWN tree is served here: a single file opens (converting a sub-workspace-owned panel
 * to project-owned first, FR-012), while a folder or multi-select is rejected with a "not allowed"
 * cursor (FR-011a), and a file already open elsewhere leaves this panel untyped (no second view,
 * FR-011b). Split into its own component so the tree drop's decisions can be expressed as hooks over
 * this panel's ownership; {@link TreeDropTarget} owns the drag plumbing (shared with editor panels).
 */
function UntypedPanelBody({
  panel,
  dropCtx,
  root,
  ownedBySub,
  owningProjectFor,
}: {
  panel: Panel;
  dropCtx: DropContext;
  root: string | null;
  ownedBySub: boolean;
  owningProjectFor: (absPath: string) => string | null;
}): ReactElement {
  const ws = useWorkspace();
  const previews = useAppSettings().editor.previews;
  const { registry } = usePreviewProviders();

  /*
   * 047 FR-077 (R18) — a file dropped here opens in the view its provider's DEFAULT OPEN ACTION names:
   * a preview into THIS panel, or an editor. The rule is shared with the tab strip's + (050 FR-038),
   * which fills a new tab's empty panel the same way — see `open-dropped-file.ts`.
   */
  const previewProjectFor = useCallback(
    (absPath: string): string | null =>
      previewProjectForDrop(registry, previews, absPath, dropCtx.ownerProjectId, owningProjectFor),
    [dropCtx.ownerProjectId, owningProjectFor, registry, previews],
  );
  const openDropped = useCallback(
    (absPath: string): void => openFileInEmptyPanel(ws, panel.id, absPath, previewProjectFor(absPath)),
    [ws, panel.id, previewProjectFor],
  );

  const acceptTreeDrop = useCallback(
    (paths: string[], singleFile: boolean): void => {
      if (!singleFile || paths.length !== 1) return; // folder / multi-select rejected (FR-011a)
      const absPath = paths[0];
      // Already open elsewhere → reveal + focus THAT panel, leave this one untyped; never a second
      // view (FR-011b, one-document-one-state). Only focus across the same window; a panel in another
      // project's window is not focused across the boundary.
      // A file whose default open action is Preview is not opened as an editor here at all (FR-077), so
      // "already open in an editor elsewhere" says nothing about it: main places or focuses its preview.
      const existing = previewProjectFor(absPath) ? undefined : findEditorPanelByPath(absPath);
      if (existing) {
        const layout = ws.layout;
        const tab = layout?.tabs.find((t) => collectPanels(t.root).some((p) => p.id === existing));
        if (tab) {
          ws.setActiveTab(tab.id);
          ws.setActivePanel(tab.id, existing);
          focusPanel(existing);
          return;
        }
      }
      if (ownedBySub) {
        const owning = owningProjectFor(absPath);
        if (owning) ws.convertPanelToProject(panel.id, owning); // FR-012
      }
      openDropped(absPath);
    },
    [ws, panel.id, ownedBySub, owningProjectFor, previewProjectFor, openDropped],
  );

  return (
    <TreeDropTarget
      panelId={panel.id}
      // The file gives this blank panel a type, which the daemon has to keep.
      accepts={(paths, singleFile) => singleFile && paths.length === 1 && daemonLinkNow().link !== 'unreachable'}
      onDrop={(paths) => acceptTreeDrop(paths, true)}
    >
      <PanelDropTarget ctx={dropCtx} onOpen={openDropped}>
        <PanelTypeForm
          panelId={panel.id}
          projectRoot={root}
          rootless={ownedBySub}
          terminalMemory={panel.terminalMemory}
          formerKind={panel.formerKind}
          formerProviderId={panel.formerProviderId}
        />
      </PanelDropTarget>
    </TreeDropTarget>
  );
}
