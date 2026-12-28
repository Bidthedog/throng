import { enterPanel } from './panel-frame.js';
import { enterPanelLevel, isBodyStop, panelBody, panelChrome } from '../common/panel-chrome.js';
import { workspaceArrow, workspaceNavigator } from '../common/keyboard-mode.js';
import { focusActiveFrameAfterClose } from './panel-focus.js';
import { useCallback, useEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { dragFromNonInteractive } from './drag-handle.js';
import { chordTitled } from '../navigation/back-forward-buttons.js';
import {
  canGoBack,
  canGoForward,
  collectPanels,
  countPanels,
  defaultPanelTypeRegistry,
  editorPathParts,
  panelDisplayTitle,
  panelRemovalVerb,
  previewTitleParts,
  previewIconOf,
  previewPanelTypeLabel,
  previewPathOf,
  previewProviderIdOf,
  PREVIEW_KIND,
  toDisplayPath,
  effectiveActivePanelId,
  cellDialogOn,
  panelZoomLevel,
  zoomFactor,
  findPanelLocations,
  firstBinding,
  planConfirmations,
  type Edge,
  type Panel,
  type PreviewPanelConfig,
  isFlowingDocument,
  supportsScrollSync,
  canPrint,
} from '@throng/core';
import { PanelBody } from './panel-body.js';
import { PanelErrorBoundary } from './panel-error-boundary.js';
import { TestPanelThrow } from './test-panel-throw.js';
import { ZoomIndicator, useChangeCue } from './zoom-indicator.js';
import { panelFileActionState, panelHeaderMenu, removalVerbFor } from './panel-header-menu.js';
import { splitMenuItems, splitSubmenu } from './split-menu.js';
import { readPanelTitleExtras } from './panel-title-extras.js';
import { useSplitMode } from './split-mode.js';
import { getMaximiseStack, toggleMaximisePanel, useTabMaximise } from './maximise-store.js';
import { refocusAndHold } from './focus-hold.js';
import { registerPanelDestroy } from './panel-destroy.js';
import { registerPanelFlagToggle } from './panel-flag-registry.js';
import { usePreviewFailure, usePreviewState } from '../preview/preview-store.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { releasePreviewView } from '../preview/forget-preview-panel.js';
import { requestPreviewOpen } from '../preview/open-preview.js';
import { runPreviewEditorRoute } from '../preview/open-in-editor.js';
import { runPreviewRefresh } from '../preview/refresh-preview.js';
import { toggleSyncScroll } from '../preview/sync-scroll-toggle.js';
import { shownPreviewFailure, shownPreviewFailureFacts } from '../preview/preview-notice.js';
import { useEditorPreviewAffordance } from '../editor/editor-preview.js';
import { useWorkspace } from '../state/workspace-store.js';
import { useProjects } from '../state/projects-store.js';
import { useServices } from '../composition-root.js';
import { useConfirm } from '../confirm-dialog.js';
import { panelFailureText } from '../common/notice-text.js';
import { DRAG_NEEDS_DAEMON, NEEDS_DAEMON, refuseWhileDaemonDown } from '../common/daemon-link.js';
import { bannerRaisedAt, retryPanelFailure } from '../common/panel-failure-banner.js';
import { panelSubject, usePanelPlace } from '../common/panel-subject.js';
import { useCopyToClipboard } from '../common/use-copy.js';
import { useContextMenu } from '../context-menu-provider.js';
import { useAppSettings, useKeybindings } from '../config/config-store.js';
import { previewEditorOpen } from '../editor/editor-open.js';
import { requestRedraw } from '../terminal/redraw.js';
import { focusTerminal } from '../terminal/focus-registry.js';
import { focusPanelOnPress } from './press-focus.js';
import { Icon } from '../common/icon.js';
import { IconButton } from '../common/icon-button.js';
import { PanelHeaderMark } from '../attention/holder-marks.js';
import { usePanelMark } from '../attention/use-attention.js';
import { panelsDestroyed } from '../attention/panels-destroyed.js';
import { panelHasLiveTerminal, panelHasRunningSubprocess } from './subprocess.js';
import { useCapabilities } from '../panel-type/use-capabilities.js';
import { useDetach } from './detach-context.js';
import { useSubWorkspaceWindow } from './subworkspace-window-context.js';
import { destroySubWorkspace } from './destroy-sub-workspace.js';
import { edgeDropId, panelDragId, useDragState } from './drag-state.js';
import { getActivePane, setActivePane, useActivePane } from './active-pane.js';
import { passNextActiveFileChange } from '../explorer/follow-pass.js';
import { useWindowFocus } from './use-window-focus.js';
import { usePanelFlash } from './panel-flash.js';
import { useTerminalCommandVersion } from '../terminal/command-store.js';
import { useTerminalCwdVersion } from '../terminal/cwd-store.js';
import { terminalTitleSource, useTerminalTitleContextVersion } from '../terminal/title-context.js';
import { useTerminalTitle } from '../terminal/title-store.js';
import { useEditorFailure } from '../editor/editor-failure.js';
import { useEditorState } from '../editor/editor-state.js';
import { setLastActiveEditor } from '../editor/last-active-editor.js';
import { getEditorActions } from '../editor/editor-actions.js';
import { PanelHeaderSaveIcons } from './panel-header-save-icons.js';
import { PanelHeaderFileIcons } from './panel-header-file-icons.js';
import { headerFolded, useHeaderWidth } from './panel-header-fit.js';
import { foldedHeaderMenu } from './panel-header-fold-menu.js';
import { linkFailureReport, osLinkActions } from '../links/link-actions.js';
import { useReportSubjectFailure } from './panel-failure-notice.js';
import { clearEditorPanelType } from '../editor/clear-editor-panel-type.js';
import { disposeEditor } from '../editor/use-editor.js';
import { destroyPanelSearch } from '../search/search-store.js';
import { printPreviewFromPanel } from '../preview/preview-panel-handles.js';
import { printEditorPanel } from '../editor/editor-print.js';
import { usePrintFailureNotice } from '../print/print-failure.js';
import { destroyFindInFilesPanel } from '../find-in-files/find-in-files-store.js';
import { clearTerminalViewState } from '../terminal/terminal-view-state.js';
import { promptDirtyClose } from '../editor/dirty-close-store.js';
import { anotherPanelShowsFile } from '../editor/document-views.js';
import { revealPanelFile } from './reveal-panel-file.js';
import { revealInFileExplorer } from '../explorer/reveal-in-tree.js';
import { BackForwardButtons } from '../navigation/back-forward-buttons.js';
import { usePanelHistory } from '../navigation/history-store.js';
import { navigatePanelHistory, openPanelHistoryEntry, type HistoryDirection } from '../navigation/navigate-history.js';
import { historyMenu } from '../navigation/history-menu.js';
import { registerPanelModalHost, usePanelModalOpen } from '../common/modal-store.js';
import { purgePanelHistory } from '../navigation/purge-history.js';
import { keepTabInPanel } from '../common/panel-tab-stop.js';

const EDGES: Edge[] = ['top', 'right', 'bottom', 'left'];

function EdgeDropZone({ panelId, edge }: { panelId: string; edge: Edge }): ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: edgeDropId(panelId, edge) });
  return (
    <div
      ref={setNodeRef}
      className={`edge-zone edge-zone--${edge}${isOver ? ' edge-zone--over' : ''}`}
      data-testid={`edge-${edge}-${panelId}`}
      aria-hidden
    />
  );
}

/**
 * An untyped placeholder Panel (FR-015): the atomic, draggable content unit with
 * an empty body. The header is the drag handle (move/split). While another Panel
 * is being dragged, four edge drop-zones appear so a drop produces a split
 * (FR-014/018). Header buttons add a sibling Panel or close this one.
 */
export function PanelPlaceholder({ panel, tabId }: { panel: Panel; tabId: string }): ReactElement {
  const printFailed = usePrintFailureNotice(); // 075 FR-080
  const ws = useWorkspace();
  const { activeProject, projects } = useProjects();
  const confirm = useConfirm();
  const { openMenu, closeMenu, openId } = useContextMenu();
  const addMenuWasOpen = useRef(false);
  /** The opening id of the split menu THIS + last opened — only that one is the + 's to toggle shut (R6). */
  const addMenuOpId = useRef<number | null>(null);
  const settings = useAppSettings();
  const detach = useDetach();
  const subWin = useSubWorkspaceWindow();
  const services = useServices();
  /** Where this panel lives, for any notice raised about it (030 FR-022). */
  const place = usePanelPlace(panel.id);
  const { elevated } = useCapabilities();
  const { draggingPanelId } = useDragState();
  // The live chords, so a rebind moves what the menu SHOWS as well as what the key does.
  const keybindings = useKeybindings();

  // Inside a sub-workspace window, each Panel shows which project it belongs to:
  // its origin project's name + colour, or — for a Panel created in the
  // sub-workspace (no project) — the sub-workspace's own name + colour (FR-005).
  // The active-Panel outline uses the same colour so the dominant context reads
  // per-Panel here (a sub-workspace may mix projects); the main window keeps using
  // the single active project's colour.
  const originProject = subWin ? projects.find((p) => p.id === panel.originProjectId) ?? null : null;
  const ownerLabel = subWin
    ? { name: originProject?.name ?? subWin.name, colour: originProject?.colour ?? subWin.colour }
    : null;
  const activeColour = subWin ? ownerLabel?.colour : activeProject?.colour;
  /*
   * 054 FR-070 – FR-074 — this tab's maximise state. The maximised panel stays exactly where it is in the
   * tree (no re-parenting, so a terminal or editor never remounts); CSS lifts it over the tab body and the
   * others are hidden and `inert`. While anything in the tab is maximised the tab is modal: no drag
   * starts, no drop zone shows, and the + is drawn disabled.
   */
  const maximise = useTabMaximise(tabId);
  const isMaximisedPanel = maximise.maximisedPanelId === panel.id;
  const hiddenByMaximise = maximise.isHidden(panel.id);
  const tabModal = maximise.isMaximised;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: panelDragId(panel.id),
    disabled: tabModal,
  });

  const showZones = !tabModal && draggingPanelId !== null && draggingPanelId !== panel.id;

  // Editor Panels surface a `filename (relative folder)` pill + the shared unsaved
  // dot (006). Non-editor Panels have no editor state, so this stays undefined.
  const editorUi = useEditorState(panel.id);
  /**
   * What an unreadable editor's failure banner is about (030 FR-042c/FR-052).
   *
   * The SAME assembly the banner uses (`editor/editor-failure.ts`), so *Copy details* here and
   * *Copy details* on the banner put identical text on the clipboard. `null` while the panel is
   * fine, which is what the three failure commands below are gated on.
   */
  const editorFailure = useEditorFailure(panel.id);
  const copyToClipboard = useCopyToClipboard();
  // The editor pill's fully-qualified path (or name), per the per-ownership setting
  // (FR-088), with native OS separators (FR-101). Split into a truncatable directory
  // prefix + always-visible name.
  const os = window.throng?.osName ?? 'windows';
  const reportSubject = useReportSubjectFailure();
  const filePill =
    editorUi?.filePath != null
      ? editorPathParts(
          editorUi.filePath,
          editorUi.ownerRoot,
          editorUi.ownerKind,
          editorUi.ownerKind === 'subworkspace'
            ? settings.editor.subWorkspacePathDisplay
            : settings.editor.projectPathDisplay,
          os,
        )
      : null;

  // The Panel is "active" (highlighted) when it is its Tab's effective active
  // Panel (FR-002). Clicking anywhere in the Panel activates it.
  const ownTab = ws.layout?.tabs.find((t) => t.id === tabId);
  const isActive = ownTab ? effectiveActivePanelId(ownTab) === panel.id : false;
  // Two-state focus context (012, FR-002): the active-panel indicator is drawn in
  // the foreground treatment when this window is the foreground OS window, and a
  // dimmed inactive treatment when it is background — it persists in both, never
  // disappearing (SC-001a). Distinct from the OS focus/raise group.
  const windowForeground = useWindowFocus();
  // 047 FR-083 — a file opened from File Explorer landed here: flash the border to say so.
  const flashKey = usePanelFlash(panel.id);
  const inSplitMode = useSplitMode(panel.id);
  // 046 FR-121 (S28) — the treatment (both states) shows only while the WORKSPACE holds the active
  // pane; from the Projects pane or the File Explorer the side pane's own outline is the only active
  // indication. The tab's active panel id is untouched, so every route back lights this same panel.
  // A torn-off window never sets the active pane, so it stays 'workspace' there.
  const workspaceHoldsPane = useActivePane() === 'workspace';
  const showsActive = isActive && workspaceHoldsPane;
  const isActiveDimmed = showsActive && !windowForeground;
  // US10 (#89): a terminal's live window title is one of the values its name can be rendered from.
  const terminalTitle = useTerminalTitle(panel.id);
  // 053 FR-001, FR-013 — and the others: the observed command, the working directory (which the
  // header used to draw as a separate element, 012) and the template with its limits. Subscribed for
  // the re-render only; `terminalTitleSource` below reads the values.
  useTerminalCommandVersion();
  useTerminalCwdVersion();
  useTerminalTitleContextVersion();
  // The file path an editor names itself after: the live editor state when it has registered, and
  // the panel's own `config.filePath` otherwise (#97 follow-up). `setPanelType(editor, …)` writes
  // the path onto the panel synchronously, while `editorUi` registers a beat later when the
  // CodeMirror view mounts — so a freshly opened editor would show its placeholder until that
  // landed. The config also backstops a restored editor whose live state has no path yet (#218).
  const editorFilePath =
    editorUi?.filePath ?? (typeof panel.config?.filePath === 'string' ? panel.config.filePath : null);
  // The name shown in the header and its hover tooltip. The rule lives in core (`panelDisplayTitle`)
  // so it can be asserted without launching the application, and so the header, the tooltip and any
  // future surface that has to name a panel cannot drift apart: the title is always derived — the
  // live/secondary automatic source for the panel's kind (048: panels are not renamable), then the
  // placeholder — which is correct only while the panel is untyped.
  //
  // 031 US4 (N8, T093) — the limit is applied HERE, at the one place every panel-name source is
  // resolved. `panelDisplayTitle` bounds its RESULT, so a live shell title, a flavour
  // label and a file path (there is no user override any more, 048) are all shortened by the same rule.
  // The unbounded form is computed alongside purely to decide whether the ellipsis is drawn; the
  // marker itself is a `::after` (FR-037c), so it never enters the value or anything persisted.
  const maxNameLength = settings.tabs.maxNameLength;
  /*
   * 044 — what a PREVIEW panel mirrors of its run (`preview-store`, fed by main's updates). Read for
   * every panel because hooks cannot be conditional; only a preview ever has an entry, and every use
   * below is gated on the kind as the editor's state is (see the unsaved-dot note).
   */
  const isPreview = panel.kind === PREVIEW_KIND;
  /*
   * *Clear panel type*, as every banner on this panel runs it — the header menu's failure items, and the
   * crash boundary's banner (066 FR-009a, MT-01). One function, so a crashed editor is cleared exactly as
   * an unreadable one is, rather than by a bare `clearPanelType` that leaves its renderer state and
   * navigation history behind.
   */
  const clearThisPanelType = (): void => {
    /*
     * 044 T123 — on a preview: no prompt (a preview owns no document, FR-042), and `preview.destroyed`
     * FIRST when this view ends the preview, so main drops the run and every window hears the file has no
     * preview (FR-012) — then the type is cleared and the panel stays (030 FR-043).
     */
    if (isPreview) {
      releasePreviewView(panel, {
        inSubWorkspace: subWin !== null,
        layoutProjectId: ws.layout?.projectId,
      });
      ws.clearPanelType(panel.id);
      return;
    }
    if (panel.kind === 'editor') {
      void clearEditorPanelType(panel.id, {
        dirty: editorUi?.dirty ?? false,
        name: editorUi?.displayName ?? panel.title,
        // 044 T179 (FR-110) — `killsSession`'s rule, as the preview branch above takes it: a synced
        // project panel keeps its history in the window that still holds it.
        endsPanel: subWin === null || panel.originProjectId === ws.layout?.projectId,
        confirm,
        clearPanelType: ws.clearPanelType,
      });
      return;
    }
    ws.clearPanelType(panel.id);
  };
  const previewUi = usePreviewState(panel.id);
  // A preview failure the banner shows that main's update does not carry (attach, body load). Only a
  // preview ever records one.
  const previewFailure = usePreviewFailure(panel.id);
  /*
   * 044 T123 — the failure the preview's ONE banner slot shows right now: an attach or body failure, or a
   * file notice (FR-026, FR-027), ranked exactly as the panel ranks them (`shownPreviewFailure`). The header
   * menu mirrors THAT banner: its three rows appear while it offers them, and Copy details copies its text.
   */
  const previewBanner = isPreview ? shownPreviewFailure(previewUi, previewFailure) : null;
  // The file the preview shows NOW — a followed link moves it — else the one it was opened on.
  const previewFilePath = isPreview ? (previewUi?.filePath ?? editorFilePath ?? null) : null;
  const { registry: previewRegistry } = usePreviewProviders();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  /*
   * 044 FR-100 — only an editor and a preview have a navigation history. Its mirror (`history-store`, fed by
   * main's broadcast) decides whether Back and Forward are enabled, on the buttons and the menu alike.
   */
  const hasHistory = panel.kind === 'editor' || isPreview;
  const panelHistory = usePanelHistory(panel.id);
  /** The files on one side of this panel's history (#847); no menu at all when that side is empty. */
  const openHistoryList = (dir: HistoryDirection, x: number, y: number): void => {
    const rows = historyMenu(panelHistory, dir, os, (target) => {
      void openPanelHistoryEntry(wsRef.current, panel.id, target);
    });
    if (rows.length > 0) openMenu(x, y, rows);
  };
  // #486 — an editor's or a preview's zoom step shows the new zoom in the panel's top-right corner.
  const zoomLevel = panelZoomLevel(panel);
  const zoomCue = useChangeCue(zoomLevel);
  const showsZoomIndicator = panel.kind === 'editor' || isPreview;
  /**
   * The mouse X-button pressed over THIS panel and not yet released (FR-105, fix round 1 item 5). Cleared by
   * any release anywhere: the window's own `mouseup` listener runs after this panel's handler (React listens
   * at the root, below the window), so a release elsewhere disarms it before a stray release here could fire.
   */
  const xButtonPress = useRef<number | null>(null);
  useEffect(() => {
    if (!hasHistory) return;
    const disarm = (): void => {
      xButtonPress.current = null;
    };
    window.addEventListener('mouseup', disarm);
    return () => window.removeEventListener('mouseup', disarm);
  }, [hasHistory]);
  // FR-031 — a standalone preview names itself after the file the RUN shows (a followed link moves it),
  // falling back to the persisted config inside `panelDisplayTitle`. A PARENTED preview takes its
  // parent editor's displayed name, which main forwards on each update as `parent.title` (published by
  // `EditorTitlePublisher`), so it follows a rename of that editor live.
  const terminalSource = terminalTitleSource(panel);
  /*
   * 054 FR-005 (research R2) — a preview's panel TYPE is its provider's: "Markdown Preview". The run's
   * provider once an update has named it, else the persisted / derived one (`previewProviderIdOf`).
   */
  const previewProvider = isPreview
    ? previewRegistry.get(previewUi?.providerId ?? previewProviderIdOf(panel.config, previewRegistry) ?? '')
    : undefined;
  const previewTypeLabel = previewProvider ? previewPanelTypeLabel(previewProvider) : null;
  const titleSources = {
    terminalTitle,
    editorFilePath,
    ...(terminalSource ? { terminal: terminalSource } : {}),
    ...(isPreview
      ? { previewFilePath: previewUi?.filePath, previewParentTitle: previewUi?.parent?.title, previewTypeLabel }
      : {}),
  };
  /*
   * 044 FR-001/FR-002/FR-004 — an editor's Open Preview affordance, against the editor's OWN project
   * root: a panel whose origin project is not a registered project (a sub-workspace's own) has none,
   * and is offered no preview. Computed for every panel because hooks cannot be conditional; only an
   * editor passes it to the menu.
   */
  const editorProjectRoot = projects.find((p) => p.id === panel.originProjectId)?.rootFolder ?? null;
  const editorPreview = useEditorPreviewAffordance(
    panel.kind === 'editor' ? editorUi?.filePath : null,
    editorProjectRoot,
  );
  /*
   * 067 FR-069c (#785) — a header too narrow for every title action draws none of them, nor the X: one menu button
   * lists them all in the X's place, and the title keeps its share (FR-069b). `panel-header-fit.ts` sets the width.
   */
  const headerFitAnchor = useRef<HTMLSpanElement>(null);
  const hasFileIcons = panel.kind === 'editor' || isPreview;
  const hasSaveIcons = panel.kind === 'editor' || (isPreview && previewUi?.providerId === 'csv');
  const headerFold = headerFolded(useHeaderWidth(headerFitAnchor), {
    fileIcons: hasFileIcons,
    save: hasSaveIcons,
    history: hasHistory,
  });
  const foldMenuWasOpen = useRef(false);
  /** The opening id of the menu THIS menu button last opened, so a second click closes it, as the + does. */
  const foldMenuOpId = useRef<number | null>(null);
  const fullTitle = panelDisplayTitle(panel, titleSources);
  // 054 FR-005a — a preview's title names its file; hovering it shows the file's full path.
  const previewPath = isPreview
    ? (previewUi?.filePath ?? previewPathOf(panel.config as PreviewPanelConfig | undefined))
    : undefined;
  const headerTooltip = previewPath ? toDisplayPath(previewPath, os) : fullTitle;
  const effectiveTitle = panelDisplayTitle(panel, titleSources, maxNameLength);
  const titleTruncated = effectiveTitle !== fullTitle;
  /*
   * FR-032 — a preview's title in its two halves, so the header's truncation marker lands on the NAME
   * (`name… - Markdown Preview`). The generic `--truncated` class draws its `…` after the whole title, which for
   * a preview would read `name - Markdown Preview…` and mark the one half that is never cut.
   */
  const previewTitle = previewTitleParts(panel, titleSources, maxNameLength);

  // Removal verb per ownership + location (011, FR-030/031). The rule itself lives in core
  // (`panelRemovalVerb`) with the reasoning and all four combinations asserted there — it is
  // two booleans in, one of two verbs out, and as a ternary here it could only be read by
  // launching the app and hovering a tooltip. This mirrors the owner-label logic above.
  // 044 FR-033 — a preview is always Closed; `removalVerbFor` is the menu's own rule, so the ✕ and the
  // menu cannot name the same action two ways.
  const panelVerb = removalVerbFor(
    panel,
    panelRemovalVerb({
      inSubWorkspace: subWin !== null,
      hasOriginProject: originProject !== null,
    }),
  );

  // Shared Destroy Panel flow (FR-020/022/023) used by the header ✕ and the
  // context menu. A confirmation is shown only when the Panel hosts a live
  // terminal; a plain/empty Panel is removed immediately.
  const destroyPanel = async (): Promise<void> => {
    // Refused before anything is asked. Asked again once the dialogs are answered (below): a daemon that went while one
    // was open must not cost the panel its text and session when the panel then stays.
    if (refuseWhileDaemonDown()) return;
    // The name every prompt and confirm below gives the panel: what its header shows, never the stored fallback title
    // ("Blank Panel 3"), which the reader cannot find on screen (MT-16 / MT-107 walk-through, 2026-11-21).
    const shownName = fullTitle;
    // Read before any prompt takes focus: a close from inside the panel (its ✕ from the keyboard, the destroy chord)
    // takes the focused control with it, so focus is handed to the panel left active once this one has gone.
    const focusWasHere =
      document.querySelector(`[data-panel-host="${CSS.escape(panel.id)}"]`)?.contains(document.activeElement) === true;
    // #852 — read before any prompt takes focus: is the user somewhere else (the File Explorer, the Projects pane)
    // while this, the active panel, closes? Then the panel the close leaves active is not somewhere they went.
    const closedFromElsewhere = isActive && getActivePane() !== 'workspace';
    // Dirty-editor guard (FR-006a): destroying a Panel with unsaved editor content
    // prompts save/discard/cancel before anything else. Cancel aborts entirely.
    const editorActions = getEditorActions(panel.id);
    // 073 FR-033 — only the LAST panel showing a dirty document asks: an editor and a CSV Preview Editor on one file
    // share its document, so closing either while the other shows it loses nothing (MT-03 walk-through, 2026-11-21).
    const shownFile = isPreview ? previewUi?.filePath : editorUi?.filePath;
    const stillShown = anotherPanelShowsFile(wsRef.current.layout, new Set([panel.id]), shownFile, isPreview ? 'grid' : 'editor');
    if (editorActions?.isDirty() && !stillShown) {
      const name = editorUi?.displayName ?? shownName;
      const choice = await promptDirtyClose(name, editorUi?.filePath ? [name] : [], {
        movedOut: editorUi?.movedOut === true,
      });
      if (choice === 'cancel') return;
      if (choice === 'save') {
        // A moved-out editor cannot Save (050 FR-036): "save" there is Save As, and a cancelled one aborts.
        const ok = await editorActions.saveForClose();
        if (!ok) return; // save failed/cancelled → don't destroy (no silent loss)
      }
    }

    const active = panelHasRunningSubprocess(panel.id);
    const plan = planConfirmations('panel', settings.confirmations, { panelActive: active });

    // Destroy cascade is ONE-directional (clarified 2026-07-01, FR-026): destroying a
    // Panel in the PROJECT removes it from every sub-workspace mirroring it; destroying
    // it inside a SUB-WORKSPACE is LOCAL — it only leaves that sub-workspace, the
    // project (and any other view) keeps its Panel. `subWin` is non-null only in a
    // sub-workspace window, so the cascade + warning apply only in the main window.
    const inSubWorkspace = subWin !== null;
    // Revision (2026-07-02): a local sub-workspace destroy of a CLONED project Panel
    // must NOT kill the shared terminal session — the project keeps the Panel and its
    // live terminal (FR-021); only this window's view goes away. An OWNED
    // sub-workspace Panel (it carries the window's synthetic project id) has no other
    // view, so destroying it does take its session down.
      // NOTE: this uses the synthetic-project-id predicate, whereas the header/menu
    // `panelVerb` (above) keys off `originProject` (found in the projects list). The
    // two agree in every normal case; they can only diverge if a mirrored Panel's
    // backing project is unregistered while its sub-workspace view is still open —
    // an extreme edge with no correctness impact on the session-kill decision here.
    const ownedBySub = inSubWorkspace && panel.originProjectId === ws.layout?.projectId;
    const killsSession = !inSubWorkspace || ownedBySub;
    // The same question for the preview routes (`viewEndsPreview`), which answer it from the PANEL as
    // well as the place: a preview this window opened is its to end whichever project it belongs to.
    const previewPlace = { inSubWorkspace, layoutProjectId: ws.layout?.projectId };
    const activeMessage = killsSession
      ? `Destroy “${shownName}”? Its running terminal will be terminated.`
      : `Destroy “${shownName}”? Its terminal keeps running in the project.`;

    // Closing the LAST Panel of a sub-workspace closes the whole sub-workspace
    // (FR-029): the removePanel op keeps the workspace non-empty, so here the ✕
    // would otherwise no-op. Destroy the sub-workspace instead (with a warning).
    const totalPanels = ws.layout
      ? ws.layout.tabs.reduce((n, t) => n + countPanels(t.root), 0)
      : 0;
    if (subWin !== null && totalPanels <= 1) {
      const ok = await confirm({
        title: 'Destroy sub-workspace',
        message: active ? activeMessage : `Destroy “${shownName}”?`,
        warningMessage: `This is the last panel in “${subWin.name}” — destroying it destroys the sub-workspace (project-owned panels it mirrored are merely closed).`,
        confirmLabel: 'Destroy sub-workspace',
        cancelLabel: 'Cancel',
        danger: true,
      });
      if (!ok || refuseWhileDaemonDown()) return;
      if (killsSession && panelHasLiveTerminal(panel.id)) {
        void window.throng?.terminal?.kill?.(panel.id);
        clearTerminalViewState(panel.id); // the session is gone — don't leak its saved scroll/selection
      }
      // 044 FR-042/FR-110 — this return skips the per-kind cleanup below, so a preview is ended here.
      releasePreviewView(panel, previewPlace);
      // 044 FR-110 (fix round 1, item 7) — and its history, when the sub-workspace owned the panel.
      if (killsSession) purgePanelHistory(panel);
      // 057 FR-007 (#541) — and its mark, when the sub-workspace owned it.
      if (killsSession) panelsDestroyed([panel.id]);
      // 082 FR-122, FR-123 — this return skips the per-kind cleanup below, so what the last panel held goes here:
      // its editor (when the sub-workspace owned it), its find session and its Find in Files results.
      if (panel.kind === 'editor' && killsSession) disposeEditor(panel.id);
      destroyPanelSearch(panel.id);
      destroyFindInFilesPanel(panel.id);
      await destroySubWorkspace(services.subWorkspaces, subWin.id);
      return;
    }
    const subLocations =
      !inSubWorkspace && detach ? findPanelLocations(detach.subWorkspaces, panel.id) : [];
    const subNames = detach
      ? subLocations.map((id) => detach.subWorkspaces.find((s) => s.id === id)?.name ?? id)
      : [];
    const warningMessage =
      subNames.length > 0
        ? `This panel also appears in ${subNames.length} sub-workspace${
            subNames.length === 1 ? '' : 's'
          } (${subNames.join(', ')}). Destroying it removes it from all of them.`
        : undefined;
    const cascades = warningMessage !== undefined;

    // A project-owned Panel closed from a sub-workspace uses "Close" wording; the
    // active-terminal message already reflects that its session keeps running.
    const closeActiveMessage = killsSession
      ? activeMessage
      : `Close “${shownName}”? It leaves this sub-workspace; its terminal keeps running in the project.`;
    if (plan.dialogs > 0 || cascades) {
      const ok = await confirm({
        title: `${panelVerb} Panel`,
        message: active ? (panelVerb === 'Close' ? closeActiveMessage : activeMessage) : `${panelVerb} “${shownName}”?`,
        warningMessage,
        confirmLabel: `${panelVerb} Panel`,
        cancelLabel: 'Cancel',
        danger: true,
      });
      if (!ok) return;
    }
    if (plan.wryFinal) {
      const sure = await confirm({
        title: 'Are you absolutely sure?',
        message: killsSession
          ? `This destroys “${shownName}” and terminates its running terminal.`
          : `This closes “${shownName}” here (its terminal keeps running in the project).`,
        confirmLabel: "Yes, I'm absolutely sure",
        cancelLabel: 'No, I concede',
        danger: true,
      });
      if (!sure) return;
    }
    if (refuseWhileDaemonDown()) return;
    // Destroying a Terminal Panel terminates its live session once (FR-018) — but a
    // LOCAL sub-workspace destroy of a CLONED project Panel leaves the shared session
    // running (only this view detaches, FR-021); `killsSession` captures that.
    if (killsSession && panelHasLiveTerminal(panel.id)) {
      void window.throng?.terminal?.kill?.(panel.id);
    }
    // Tear down the editor document (release the dirty-file lock, drop the recovery
    // temp, free the one-buffer registry) whenever this destroy removes the document
    // for good: from the project, OR a sub-workspace-OWNED editor whose only view is
    // this one (`killsSession`). A LOCAL destroy of a *synced* project editor keeps
    // the document alive in the project, so it must NOT dispose (FR-006a / FR-021).
    if (panel.kind === 'editor' && killsSession) disposeEditor(panel.id);
    /*
     * 044 FR-042 — a preview ends with no prompt and without touching its source document: it owns
     * neither, so there is nothing to ask about (the dirty guard above finds no editor actions for it).
     * Gated on `killsSession`'s rule for the editor's reason — a LOCAL close of a synced project preview
     * inside a sub-workspace leaves the preview alive in the project, and main must keep its run.
     */
    releasePreviewView(panel, previewPlace);
    /*
     * 044 FR-110 — the panel no longer exists, so neither does its history. Under `killsSession`'s rule for
     * the editor's reason: a LOCAL close of a synced project panel leaves the panel — and its one history —
     * alive in the project. A preview's `destroyed` above already purges in main; this is idempotent.
     */
    if (killsSession) purgePanelHistory(panel);
    // The find session goes with the Panel, whatever kind it was and whether or not this destroy
    // killed the underlying session (043 FR-006): the Panel is leaving THIS window's layout, so
    // its bar can never be shown again here. A terminal has no `disposeEditor` to ride on.
    destroyPanelSearch(panel.id);
    /*
     * 043 FR-023 — a Find in Files panel's RESULTS die with the panel, exactly as closing the
     * application discards them. There is no retention store and no eviction policy to reach for:
     * the state is dropped here, so a panel opened afterwards starts with none.
     *
     * Unconditional, and NOT gated on `killsSession`: a sub-workspace view closing takes this
     * window's copy of the results with it, and FR-027 keeps the parent panel — which has its own
     * copy in its own window's store — entirely unaffected.
     *
     * That last claim is only true because MAIN keys a scan run by `(webContentsId, panelId)`. A
     * synced view carries the SAME panel id, so with the id alone as the key this drop would have
     * released the parent window's run — the scan it was watching run.
     */
    destroyFindInFilesPanel(panel.id);
    /*
     * 044 FR-064 — `removePanel` keeps the workspace's LAST panel, which would leave a preview whose run
     * main has just dropped: a preview of nothing. Clearing its type first makes that case an empty
     * panel, the same order `panel-body`'s FR-067 refusal uses; any other close removes it as before.
     */
    if (isPreview) ws.clearPanelType(panel.id);
    /*
     * 002 FR-016a — the workspace's LAST panel is kept (FR-016), so × there would remove nothing and leave the panel's
     * kind over the content just torn down: an editor with no document, a Find in Files panel titled as one. It returns
     * to the blank form instead, which remembers the type it had for the form to offer.
     */
    if (!inSubWorkspace && totalPanels <= 1) ws.clearPanelType(panel.id);
    if (closedFromElsewhere) passNextActiveFileChange();
    ws.removePanel(panel.id);
    if (focusWasHere) focusActiveFrameAfterClose(panel.id);
    // Cascade to the sub-workspaces ONLY when destroying from the project (FR-026).
    // A sub-workspace destroy stays local (no broadcast → the project is untouched).
    if (!inSubWorkspace) window.throng?.panel?.notifyDestroyed?.(panel.id);
    // 057 FR-007 (#541) — a sub-workspace's OWN panel has no cascade to send, but it is gone for good,
    // so its mark goes too. (The project window's destroy above clears the mark in main already.)
    else if (killsSession) panelsDestroyed([panel.id]);
  };
  /*
   * 048 FR-131 — the `panel.destroy` chord reaches THIS flow through the shared opener, never a copy
   * of it. Registered once per panel id; the ref keeps the callback reading this render's state (the
   * flow closes over settings, the layout and the sub-workspace context).
   */
  const destroyRef = useRef(destroyPanel);
  destroyRef.current = destroyPanel;
  useEffect(() => registerPanelDestroy(panel.id, () => void destroyRef.current()), [panel.id]);
  const attentionMark = usePanelMark(panel.id);
  /*
   * 057 FR-125 — the mark's subject is the panel's place, the same three names a toast heads its card with. Main
   * decides whether anything changes (a marked panel stays as it is). The title menu's Flag / Unflag rows and the
   * `panel.toggleFlag` chord run these two.
   */
  const flagThisPanel = (): void => {
    if (refuseWhileDaemonDown()) return; // the daemon keeps the flag
    window.throng?.attention?.flag({
      panelId: panel.id,
      projectId: panel.originProjectId,
      panelTitle: place?.name ?? panel.title,
      tabTitle: place?.tab ?? '',
      projectName: place?.project ?? '',
    });
  };
  const unflagThisPanel = (): void => {
    if (!refuseWhileDaemonDown()) window.throng?.attention?.unflag?.(panel.id);
  };
  // Read through a ref, so the chord acts on the mark and place as they are when it is pressed.
  const toggleFlagRef = useRef<() => void>(() => {});
  toggleFlagRef.current = attentionMark !== null ? unflagThisPanel : flagThisPanel;
  // A blank panel offers no Flag (057 FR-125, amended 2026-11-07), so it registers nothing.
  const flaggable = panel.kind !== undefined;
  useEffect(
    () => (flaggable ? registerPanelFlagToggle(panel.id, () => toggleFlagRef.current()) : undefined),
    [panel.id, flaggable],
  );

  /*
   * The panel's own file: what Find in File Explorer and Open in OS Default Program act on. One pair of handlers
   * for the header menu's rows and the title-bar buttons (081 FR-041). A preview's is the file IT shows; it has
   * no editor state to read (044 T123).
   */
  const ownFilePath = isPreview ? previewFilePath : editorUi?.filePath;
  const fileActionState = panelFileActionState(!!ownFilePath, isPreview);
  const findInFileExplorer = (): void => {
    revealInFileExplorer(ownFilePath);
  };
  // 067 FR-016 — the panel's own file, through the link route's OS default program action: main re-checks the
  // target, and a failure is the one notice a followed link raises.
  const openOwnFileInDefaultProgram = (): void => {
    if (!ownFilePath) return;
    void osLinkActions()
      .openInOsDefaultProgram({
        text: ownFilePath,
        kind: 'exactPath', // #789 — the panel's own file, read as sent
        route: 'explicit',
        panelId: panel.id,
        originProjectId: panel.originProjectId,
      })
      .then((outcome) => {
        if (!outcome.ok) {
          reportSubject(linkFailureReport(outcome, { osName: os, projectId: panel.originProjectId }));
        }
      });
  };

  // #732 — a modal open over this panel (Go to Line, Go to Row…) disables the panel's own header, body and zoom badge:
  // no click, hover, Tab or context menu reaches them until it closes. Other panels are untouched.
  const modalOpen = usePanelModalOpen(panel.id);
  const modalHostRef = useCallback((el: HTMLDivElement | null) => registerPanelModalHost(panel.id, el), [panel.id]);

  return (
    <div
      className={`panel-box${isDragging ? ' panel-box--dragging' : ''}${showsActive ? ' panel-box--active' : ''}${isActiveDimmed ? ' panel-box--active-dimmed' : ''}${isMaximisedPanel ? ' panel-box--maximised' : ''}${hiddenByMaximise ? ' panel-box--maximise-hidden' : ''}`}
      data-testid={`panel-${panel.id}`}
      // FR-118: the header is tinted in the mark's colour while the panel is marked.
      data-attention={attentionMark?.kind}
      data-maximised={isMaximisedPanel ? 'true' : undefined}
      // 054 FR-072, FR-074 — hidden by a maximised target: out of the tab order and every pointer route,
      // never closed or unmounted.
      inert={hiddenByMaximise || maximise.topSection !== null}
      data-panel-id={panel.id}
      /* 046 fix round (IMPORTANT review finding) — a marker ONLY the panel host itself emits, for
         `mouse-zoom.ts`'s `closest()` lookup. `data-panel-id` is also a test hook elsewhere in the
         app (`notification.tsx`'s notice rows, FR-038) — an element that carries it purely to be
         found by a test is not a panel, and a Ctrl+wheel over it must not zoom whatever panel it
         names. Same value, so nothing downstream needs a second read. */
      data-panel-host={panel.id}
      data-active={isActive}
      // The panel's frame: focus on it is Workspace Mode (`common/keyboard-mode.ts`), the panel highlighted as one thing.
      // What is inside it is the panel's own. Enter enters Panel Mode; the arrows and the panel moves go frame to frame.
      data-section-content=""
      data-active-frame={isActive ? 'true' : undefined}
      tabIndex={-1}
      data-active-dimmed={isActiveDimmed}
      data-zoom={panelZoomLevel(panel)}
      onPointerDown={(e) => {
        // #852 — a press on the close button leaves focus where it was, so it activates nothing.
        if (e.target instanceof Element && e.target.closest('[data-panel-close]')) return;
        ws.setActivePanel(tabId, panel.id);
        setActivePane('workspace'); // a workspace Panel is now active (gates Ctrl+S)
        if (panel.kind === 'editor') setLastActiveEditor(tabId, panel.id); // FR-010
        /*
         * 028 (issue 200) — move focus into the terminal NOW, in the pointer-down handler itself.
         *
         * The reported defect is that clicking into an idle terminal and typing immediately loses
         * the first character: the shell receives `it status` for a typed `git status`. Focus used
         * to arrive by two later routes — a mount-time call, and one after the async attach resolves
         * — so a key pressed in the same beat as the click reached document.body instead of xterm's
         * hidden textarea, and was simply gone. Nothing downstream can recover it, because it never
         * became terminal input at all.
         *
         * Pointer-down is the earliest moment the intent is known, and this call is synchronous, so
         * the textarea holds focus before the keydown that follows the click can be dispatched.
         */
        if (panel.kind === 'terminal') focusTerminal(panel.id);
        // MT-08 — any button, and a press a handler prevented (a diagram's middle-button pan), gives the panel focus
        // too, so Ctrl+wheel and every key after it act on the panel now active.
        focusPanelOnPress(e.currentTarget, e.target, panel.id, e.button, e.defaultPrevented);
      }}
      /*
       * 074 FR-083a (2026-11-19) — a press INSIDE a frame (an HTML preview's sandboxed page) never reaches this
       * element's pointer-down: the page is another document. Focus moving into the frame is told as a bubbling
       * `focusin` from the frame element (`providers/html/frame-input.ts`, from the frame document's own focusin), so that activates the panel instead.
       */
      // T11 — Tab and Shift+Tab never move focus out of the panel on their own.
      // Enter on the frame (Workspace Mode) enters Panel Mode, on the body; Enter on the body stop enters Panel Body
      // Mode. In Workspace Mode the plain arrows move the highlight, as the panel moves do.
      onKeyDown={(e) => {
        const plainEnter = e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
        const arrow = workspaceArrow(e);
        if (arrow !== undefined && e.target === e.currentTarget) {
          e.preventDefault();
          workspaceNavigator()?.move(arrow);
          return;
        }
        if (plainEnter && e.target === e.currentTarget) {
          e.preventDefault();
          if (!enterPanelLevel(panel.id)) enterPanel(e.currentTarget, panel.id);
          return;
        }
        if (plainEnter && isBodyStop(e.target as Element)) {
          e.preventDefault();
          enterPanel(e.currentTarget, panel.id);
          return;
        }
        keepTabInPanel(e);
      }}
      onFocus={(e) => {
        if (e.target === e.currentTarget) {
          setActivePane('workspace');
          return;
        }
        if (!(e.target instanceof HTMLIFrameElement)) return;
        ws.setActivePanel(tabId, panel.id);
        setActivePane('workspace');
      }}
      /*
       * 044 FR-105 — the mouse's back (3) and forward (4) buttons over an editor or a preview step THIS panel,
       * the one under the pointer, whichever panel has focus. Default-prevented on both press and release, so
       * nothing else — Chromium's own history navigation included — acts on them. Performed on release, and
       * only when the PRESS was on this panel too (fix round 1, item 5): a press over one panel released over
       * another is a gesture that went nowhere, as a click is. `mouseup` rather than `auxclick`, which needs
       * no press record, because whether Chromium sends `auxclick` for the X-buttons is not something a test
       * here can establish. Any other panel kind leaves the buttons alone, and so does a panel with a modal open (#732).
       */
      onMouseDown={hasHistory && !modalOpen ? (e) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        xButtonPress.current = e.button;
      } : undefined}
      onMouseUp={hasHistory && !modalOpen ? (e) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        const pressedHere = xButtonPress.current === e.button;
        xButtonPress.current = null;
        if (pressedHere) void navigatePanelHistory(wsRef.current, panel.id, e.button === 3 ? 'back' : 'forward');
      } : undefined}
      // The dominant project/owner colour marks the active panel only while the
      // window is foreground (Principle VI); when the window is background the
      // CSS dimmed-inactive token takes over so no runtime colour hides it.
      // 054 FR-078 — and the same colour, as `--panel-border-colour`, for a Focus Mode status strip to paint with.
      style={
        showsActive && windowForeground && activeColour
          ? ({ '--panel-border-colour': activeColour } as CSSProperties)
          : undefined
      }
    >
      <div
        ref={setNodeRef}
        inert={modalOpen || undefined}
        data-panel-modal-inert={panel.id}
        className="panel-box__header"
        data-testid={`panel-handle-${panel.id}`}
        /*
         * 017 / #57 — the TITLE, not a list of instructions.
         *
         * `.panel-box__title` is ellipsized, so hovering the header is the only way to read a long
         * panel name in full — and this tooltip used to spend itself on "Click: Activate · Drag:
         * Move · …", withholding the one thing it existed to give. The interactions remain
         * discoverable from the right-click menu, which is where they belong.
         *
         * The title goes on the HEADER rather than on the inner span: put it on the span and the
         * tooltip would change meaning as the pointer moved two pixels sideways.
         *
         * A preview's is its file's full path instead (054 FR-005a): its title already names the file.
         */
        title={headerTooltip}
        onContextMenu={(e) => {
          e.preventDefault();
          // #847 — Back and Forward list their own side of the history. Any other button has no menu of its own, so a
          // right-click or the menu key on it opens nothing: the title menu is the title bar's, not the button's.
          const button = e.target instanceof Element ? e.target.closest('button') : null;
          const side = button?.dataset.historySide;
          if (side === 'back' || side === 'forward') {
            openHistoryList(side, e.clientX, e.clientY);
            return;
          }
          if (button !== null) return;
          // 054 FR-074 — a maximised tab takes no panel: its row is drawn disabled, as the tab chip's drop is.
          const others = (ws.layout?.tabs ?? [])
            .filter((t) => t.id !== tabId)
            .map((t) => ({ id: t.id, title: t.title, disabled: getMaximiseStack(t.id).length > 0 }));
          // The preview's provider is the component's `previewProvider` (the run's, else the persisted or derived one),
          // resolved once for the title and every row below. The per-panel toggles belong to a run that has named its
          // provider, so they read the run's alone.
          const runProvider = isPreview && previewUi ? previewRegistry.get(previewUi.providerId) : undefined;
          // v1 review (#732) — the rows that moved here from the body menus read the body's state as it is now.
          const extras = readPanelTitleExtras(panel.id);
          const terminalFailure = panel.kind === 'terminal' && extras.terminal?.startFailure === true;
          // 033 US5 (T062) — the items live in `panel-header-menu.ts`, which declares their
          // sections; `ContextMenu` derives the dividers from those. This handler supplies the
          // panel's state and the action bodies that need the confirm dialog, the clipboard and the
          // workspace store, and decides nothing about order or grouping.
          openMenu(
            e.clientX,
            e.clientY,
            panelHeaderMenu({
              panel,
              flagged: attentionMark !== null,
              panelVerb,
              keybindings,
              otherTabs: others,
              editor:
                panel.kind === 'editor'
                  ? // Truthiness, NOT `!= null`. The inline menu this was extracted from wrote
                    // `disabled: !editorUi?.filePath` and gated the two reveal items on the same
                    // test, so an empty string disabled Reload from disk and drew neither reveal
                    // item. `EditorUiState.filePath` is typed `string | null` and nothing narrows
                    // it further, so `''` is a value the type admits even though no path in the
                    // app produces one today — and under `!= null` it would enable Reload and draw
                    // two reveal items for a panel with no file. N6: the extraction alters no
                    // condition.
                    {
                      dirty: editorUi?.dirty ?? false,
                      hasFilePath: !!editorUi?.filePath,
                      movedOut: editorUi?.movedOut === true,
                    }
                  : null,
              // 044 — true while an editor's banner is up, or a preview's banner offering the three commands:
              // an attach or body failure, or an FR-026 file notice. The FR-027 notice (no preview for this
              // file type) offers Close alone — the menu's own Close Panel — so none of the three is added.
              // A terminal's start failure too (v1 review, #732: its three commands moved here from the body menu).
              panelFailure: editorFailure !== null || previewBanner?.offers === 'retry' || terminalFailure,
              // 044 FR-033 — a preview's provider KIND (never its identity) and whether it is parented.
              preview: isPreview
                ? {
                    providerKind: previewProvider?.kind ?? 'text',
                    parented: previewUi?.parent != null,
                    flowingDocument: isFlowingDocument(
                      previewProvider,
                    ),
                    scrollSync: supportsScrollSync(
                      previewProvider,
                    ),
                    ...(runProvider?.cellDialog === true
                      ? {
                          cellDialog: {
                            on: cellDialogOn(
                              (panel.config as PreviewPanelConfig | undefined)?.cellDialog,
                              previewUi ? settings.editor.previews.providers[previewUi.providerId]?.editLongCellsInDialog : undefined,
                            ),
                          },
                        }
                      : {}),
                    // 073 FR-030 — the CSV Preview Editor edits its file: Save and Save As… are drawn.
                    editable: previewProvider?.editable === true,
                    // 075 FR-062 — Print… is drawn disabled for a provider that cannot print.
                    printable: canPrint(
                      previewProvider,
                    ),
                    hasFilePath: !!previewFilePath,
                  }
                : null,
              // 044 FR-002 — an editor's Open Preview, from the same affordance its status-bar button uses.
              ...(panel.kind === 'editor' ? { openPreview: editorPreview } : {}),
              // 044 FR-122b — checked from the setting; WHERE it is drawn follows the affordance above (an
              // editor) or the provider kind (a preview), inside the builder.
              syncScroll: settings.editor.previews.syncScroll,
              showOpenInDefaultProgram: settings.explorer.showOpenInOsDefaultProgram,
              copyPath: extras.copyPath ?? null,
              editorFormat: panel.kind === 'editor' ? (extras.editorFormat ?? null) : null,
              terminalToggles: panel.kind === 'terminal' ? (extras.terminal?.toggles ?? null) : null,
              // 054 FR-071 — the same toggle the header control and `panel.toggleMaximise` run.
              maximise: { maximised: isMaximisedPanel, toggle: () => toggleMaximisePanel(tabId, panel.id) },
              // 044 FR-111 — Back / Forward enabled exactly as the header buttons are, from the mirrored history.
              history: hasHistory && panelHistory ? { canGoBack: canGoBack(panelHistory), canGoForward: canGoForward(panelHistory) } : null,
              detach: detach
                ? {
                    subWorkspaces: detach.subWorkspaces.map((s) => ({
                      id: s.id,
                      name: s.name,
                      alreadyHasPanel: s.tabs.some((t) =>
                        collectPanels(t.root).some((p) => p.id === panel.id),
                      ),
                      tabs: s.tabs.map((t) => ({ id: t.id, title: t.title })),
                    })),
                    detachToNew: () => detach.detachToNew('panel', panel.id),
                    syncToExisting: (subWorkspaceId, targetTabId) =>
                      detach.syncToExisting('panel', panel.id, subWorkspaceId, targetTabId),
                  }
                : null,
              actions: {
                split: (direction) => {
                  ws.splitPanel(tabId, panel.id, direction);
                },
                zoomIn: () => ws.bumpZoom(panel.id, 1),
                zoomOut: () => ws.bumpZoom(panel.id, -1),
                resetZoom: () => ws.resetZoom(panel.id),
                save: () => {
                  void getEditorActions(panel.id)?.save();
                },
                saveAs: () => {
                  void getEditorActions(panel.id)?.saveAs();
                },
                revert: () => {
                  void (async () => {
                    const ok = await confirm({
                      title: 'Revert changes',
                      message: `Discard all unsaved changes to “${editorUi?.displayName ?? panel.title}”? This cannot be undone.`,
                      confirmLabel: 'Revert',
                      cancelLabel: 'Cancel',
                      danger: true,
                    });
                    if (ok) getEditorActions(panel.id)?.revert();
                  })();
                },
                reloadFromDisk: () => {
                  void (async () => {
                    // Unsaved edits are the only copy — a reload discards them, so it asks
                    // first. A clean document has nothing to lose and is not interrupted.
                    if (editorUi?.dirty) {
                      const ok = await confirm({
                        title: 'Reload from disk',
                        message: `Discard unsaved changes to “${editorUi?.displayName ?? panel.title}” and load what is on disk now? This cannot be undone.`,
                        confirmLabel: 'Reload',
                        cancelLabel: 'Cancel',
                        danger: true,
                      });
                      if (!ok) return;
                    }
                    await getEditorActions(panel.id)?.reloadFromDisk();
                  })();
                },
                revealInTree: findInFileExplorer,
                // #273 — the panel's OWN absolute path. See `revealPanelFile` for what this used to
                // do and why a root-relative path was wrong in two directions at once. A preview's is the
                // file it shows, which main's confinement check accepts (menus-and-controls.md §1).
                openInOsExplorer: () => {
                  revealPanelFile(isPreview ? previewFilePath : editorUi?.filePath, window.throng?.files);
                },
                openInDefaultProgram: openOwnFileInDefaultProgram,
                /*
                 * The BANNER'S retry, not a second call to the same operation.
                 *
                 * This used to run `reloadFromDisk()` directly, which is the same re-read and
                 * therefore looked equivalent — but it bypassed the banner's retry state entirely,
                 * so FR-045 ("a failed retry remains and says so") held on the button and nowhere
                 * else. Retrying from the menu left the banner standing in silence.
                 */
                tryAgain: () => {
                  retryPanelFailure(panel.id);
                },
                // 039 FR-024/FR-025 (#293). The SAME action the dormant placeholder's button runs —
                // clearing the flag is what mounts `TerminalPanel`, so both routes go through the
                // one start path rather than the menu having a shortcut of its own.
                reloadTerminal: () => {
                  ws.setPanelDormant(panel.id, false);
                },
                unflag: unflagThisPanel,
                flag: flagThisPanel,
                copyDetails: () => {
                  if (terminalFailure) {
                    extras.terminal?.copyDetails();
                  } else if (editorFailure) {
                    copyToClipboard(panelFailureText({ ...editorFailure, raisedAt: bannerRaisedAt(panel.id) }), editorFailure.subject);
                  } else if (previewBanner) {
                    // 044 — the facts of the preview banner ON SCREEN (a failure's, or a file notice's),
                    // assembled the way that banner assembles them, so the two copies are identical.
                    const subject = panelSubject(place);
                    const facts = shownPreviewFailureFacts(previewBanner, previewUi?.filePath, os);
                    copyToClipboard(panelFailureText({ ...facts, subject, raisedAt: bannerRaisedAt(panel.id) }), subject);
                  }
                },
                // A terminal clears through its own path, which remembers its settings first (029 FR-004a).
                clearPanelType: terminalFailure ? () => extras.terminal?.clearPanelType() : clearThisPanelType,
                redraw: () => requestRedraw(panel.id, 'manual'),
                sendToNewTab: () => ws.addTabFromPanel(panel.id),
                sendToTab: (targetTabId) => ws.movePanelToTab(panel.id, targetTabId),
                // 075 FR-061 — the same handles `preview.print`'s and `editor.print`'s chord dispatches use.
                print: () => {
                  if (panel.kind === 'editor') void printEditorPanel(panel.id, undefined, printFailed);
                  else printPreviewFromPanel(panel.id);
                },
                destroy: () => void destroyPanel(),
                // 044 FR-002, FR-005 — the one `preview.open` command, from this editor.
                openPreview: () => {
                  const filePath = editorUi?.filePath;
                  if (!filePath) return;
                  void requestPreviewOpen({ absPath: filePath, projectId: panel.originProjectId, requesterPanelId: panel.id });
                },
                // 044 FR-111 — the same command the header buttons, the chord and the mouse run, for THIS panel.
                navigateBack: () => {
                  void navigatePanelHistory(wsRef.current, panel.id, 'back');
                },
                navigateForward: () => {
                  void navigatePanelHistory(wsRef.current, panel.id, 'forward');
                },
                // 044 FR-028 — re-read the source now, ignoring the update delay. #849: `preview.refresh` runs the same.
                refreshPreview: () => runPreviewRefresh(panel.id),
                // 044 FR-015b — the SAME function the status bar's button and the body menu's row run; it
                // reads parented-or-standalone from the store when chosen, so both rows reach it.
                openInEditor: () =>
                  runPreviewEditorRoute(panel, () => wsRef.current, previewEditorOpen(() => wsRef.current, settings.editor.openTarget)),
                goToEditor: () => runPreviewEditorRoute(panel, () => wsRef.current),
                // 044 FR-122 — the one command body, from the value this window holds when the menu opened.
                toggleSyncScroll: () => void toggleSyncScroll(settings.editor.previews.syncScroll),
                // 073 FR-036b — the panel's own choice, saved with the panel; a panel that has not chosen reads the setting.
                toggleCellDialog: () => {
                  const provider = previewUi ? previewRegistry.get(previewUi.providerId) : undefined;
                  const held = (panel.config as PreviewPanelConfig | undefined)?.cellDialog;
                  const setting = previewUi ? settings.editor.previews.providers[previewUi.providerId]?.editLongCellsInDialog : undefined;
                  if (provider?.cellDialog === true) wsRef.current.updatePanelConfig(panel.id, { cellDialog: !cellDialogOn(held, setting) });
                },
              },
            }),
          );
        }}
        {...dragFromNonInteractive(listeners)}
        {...attributes}
        // dnd-kit marks a disabled drag `aria-disabled` on the handle — here the whole header — so while a tab
        // is maximised (FR-074 turns the drag off) every control in it, Exit Focus Mode included, read as
        // disabled to assistive tech. The drag being off is not the header being unavailable.
        aria-disabled={undefined}
        // 083 FR-021 — dnd-kit also makes the handle a `role=button` Tab stop. No keyboard drag is wired, so the
        // header did nothing when focused: an invisible stop between the panel's own controls. Its buttons stay stops.
        role={undefined}
        tabIndex={-1}
        // The panel's header is a stop of its own in panel focus: Left and Right move between its buttons, and Tab moves
        // on to the body and the status bar (`common/panel-chrome.ts`).
        {...panelChrome('head', panel.id)}
        {...DRAG_NEEDS_DAEMON}
      >
        {/* Panel-type marker (012): a small themeable icon at the head of the title,
            replacing the former "TERMINAL/EDITOR PANEL" text pill. The type and
            flavour move into its hover title. */}
        {panel.kind
          ? (() => {
              const desc = defaultPanelTypeRegistry.get(panel.kind);
              // 054 FR-005 — a preview's type is its provider's ("Markdown Preview").
              const typeLabel = (isPreview ? previewTypeLabel : null) ?? desc?.label ?? panel.kind;
              if (!desc?.icon) return null;
              // Prefer the captured flavour label; fall back to the flavour id for
              // Panels typed before the label was persisted (back-compat).
              const flavour =
                (typeof panel.config?.flavourLabel === 'string' && panel.config.flavourLabel) ||
                (typeof panel.config?.flavourId === 'string' && panel.config.flavourId) ||
                null;
              return (
                <span
                  className="panel-box__type-icon"
                  data-testid={`panel-kind-${panel.id}`}
                  title={flavour ? `${typeLabel} · ${flavour}` : `Panel type: ${typeLabel}`}
                  aria-label={typeLabel}
                >
                  {/* 074 FR-103 — a preview is headed by its provider's own preview icon. */}
                  <Icon token={isPreview ? previewIconOf(previewProvider) : desc.icon} />
                </span>
              );
            })()
          : null}
        {/* 044 FR-104 — Back / Forward, on editors and previews only (FR-100). 069 FR-065: after the type icon,
            which leads the header, and before the title. */}
        {/* A zero-size anchor, so the header's width can be read from inside it (FR-069c). */}
        <span ref={headerFitAnchor} hidden aria-hidden="true" />
        {hasHistory && !headerFold ? (
          <BackForwardButtons
            panelId={panel.id}
            // The arrows stop their pointer-down (the header is the drag handle), so an open menu, their own list
            // above all, never hears the press that should close it.
            onBack={() => {
              closeMenu();
              void navigatePanelHistory(wsRef.current, panel.id, 'back');
            }}
            onForward={() => {
              closeMenu();
              void navigatePanelHistory(wsRef.current, panel.id, 'forward');
            }}
          />
        ) : null}
        <span
          className={`panel-box__title${titleTruncated && previewTitle === null ? ' panel-box__title--truncated' : ''}${previewTitle !== null ? ' panel-box__title--split' : ''}`}
          data-testid={`panel-title-${panel.id}`}
        >
          {previewTitle !== null ? (
            // 044 FR-032 — the marker on the name half, the suffix whole after it.
            <>
              <span
                className={`panel-box__title-name${previewTitle.nameTruncated ? ' panel-box__title-name--truncated' : ''}`}
              >
                {previewTitle.name}
              </span>
              <span className="panel-box__title-suffix">{previewTitle.suffix}</span>
            </>
          ) : (
            effectiveTitle
          )}
        </span>
        {panel.kind === 'editor' && editorUi ? (
          <span
            className="panel-box__file"
            data-testid={`panel-file-${panel.id}`}
            title={editorUi.filePath ? toDisplayPath(editorUi.filePath, os) : 'Unsaved new document'}
          >
            {filePill && filePill.dir ? (
              // Directory prefix — truncated first when the header is tight, so the
              // file name (and the owner text) always win (FR-085/088).
              <span className="panel-box__file-folder">{filePill.dir}</span>
            ) : null}
            <span className="panel-box__file-name">{filePill ? filePill.name : editorUi.displayName}</span>
          </span>
        ) : null}
        {/* Gated on the panel being an EDITOR, exactly as the file pill above it is.
         *
         * Editor state is keyed by panel id and DELIBERATELY outlives an editor's unmount — a
         * document moved between tabs or windows must not be destroyed by the move (use-editor.ts).
         * So a panel that once held a dirty editor and has since been re-typed still HAS that state,
         * and the dot alone was reading it: a terminal wearing another document's unsaved mark,
         * reporting work the user cannot reach from it and cannot save there. Whether the state
         * survives is the document's business; whether THIS panel displays it is the panel's.
         *
         * 044 FR-040, FR-043 — a PARENTED preview displays its source document's dot too, read from the
         * update main sent (never editor-state, so the document is still counted once). A standalone
         * preview never wears it — unless it holds the document itself (073 FR-033: a CSV Preview Editor's
         * grid document), when the dot is that document's. The editor gate stays spelled out inline, where
         * `unsaved-dot-call-sites.test.ts` reads it. */}
        {(panel.kind === 'editor' && editorUi?.dirty) ||
        (isPreview && (previewUi?.parent != null || previewUi?.ownsDocument === true) && previewUi.dirty) ? (
          <span
            className="throng-unsaved-dot panel-box__unsaved"
            data-testid={`panel-unsaved-${panel.id}`}
            title="Unsaved changes"
            aria-label="Unsaved changes"
          />
        ) : null}
        {/* 057 FR-003 — a marked panel says so in its header, for every panel type; beside the unsaved
            dot, never in place of it (FR-017). */}
        <PanelHeaderMark panelId={panel.id} />
        {panel.kind === 'terminal' && panel.config?.runAsAdmin === true && elevated ? (
          <span className="panel-box__admin" data-testid={`panel-admin-${panel.id}`} title="Running as administrator">
            ADMIN
          </span>
        ) : null}
        {ownerLabel ? (
          <span
            className="panel-box__project"
            data-testid={`panel-project-${panel.id}`}
            style={{ color: ownerLabel.colour }}
            title={`Belongs to ${ownerLabel.name}`}
          >
            {ownerLabel.name}
          </span>
        ) : null}
        <span className="panel-box__actions">
          {/* 081 FR-040 — Open in OS Default Program and Find in File Explorer, then a separator, at the head. */}
          {hasFileIcons && !headerFold ? (
            <PanelHeaderFileIcons
              panelId={panel.id}
              state={fileActionState}
              showOpenInDefaultProgram={settings.explorer.showOpenInOsDefaultProgram}
              onOpenInDefaultProgram={openOwnFileInDefaultProgram}
              onFindInFileExplorer={findInFileExplorer}
            />
          ) : null}
          {/* 067 FR-069 — an editor's Save and Save As, then the separator, before the common icons. */}
          {/* 073 FR-035a — the CSV Preview Editor edits its document, so it carries the same two controls. They
              run the actions its body registers (`getEditorActions`), exactly as an editor's do. The preview
              does not report a moved-out file, so Save stays enabled: main refuses it there. */}
          {hasSaveIcons && !headerFold ? (
            <PanelHeaderSaveIcons
              panelId={panel.id}
              keybindings={keybindings}
              movedOut={panel.kind === 'editor' && editorUi?.movedOut === true}
            />
          ) : null}
          {/*
            Through `IconButton` (#282). Its sibling below already carried an `aria-label`; this one
            did not, and a `title` alone loses the accessible name to the `+` text node — so the two
            controls that sit three lines apart announced as "Destroy panel" and "plus".

            `className=""` is deliberate and is NOT the default left blank. `IconButton` defaults it
            to `icon-button`, a class defined in `preferences.css` — which the main window never
            loads, so the default would resolve to nothing here. That is #276 exactly, and adding a
            fourth instance of it in the commit that removes the other three would be absurd. This
            control needs no class of its own: `.panel-box__actions button` styles it by element.
          */}
          {/*
            048 FR-010/FR-011/FR-012/FR-014 — the + opens the split menu for THIS panel. It first makes
            its own panel active, in its own tab (`tabId`, not the window's active tab), so the chosen
            split applies to the panel whose button was clicked. Nothing is added until an item is
            chosen. A real button, so Enter and Space open it and the menu's arrow keys do the rest.
          */}
          {/*
            054 FR-071 — Maximise / Restore, before the +. The same toggle as the title-menu row and the
            `panel.toggleMaximise` chord; on the maximised panel it is the Restore control (FR-071).
          */}
          {/* 067 FR-069c — on a folded header, Focus Mode, Split and the X go with the rest: the menu button lists them. */}
          {!headerFold ? (
          <IconButton
            token={isMaximisedPanel ? 'panelRestore' : 'panelMaximise'}
            // The live chord in the tooltip, as the Back / Forward buttons show theirs.
            title={chordTitled(isMaximisedPanel ? 'Exit Focus Mode' : 'Enter Focus Mode', firstBinding(keybindings, 'panel.toggleMaximise'))}
            ariaLabel={isMaximisedPanel ? 'Exit Focus Mode' : 'Enter Focus Mode'}
            className=""
            testId={`panel-maximise-${panel.id}`}
            // The box's own pointer-down has already made this panel the active one. Pressed from the keyboard (a click
            // with no pointer detail), focus stays on this button, drawn again in or out of Focus Mode, as the panel remounts.
            onClick={(e) => {
              toggleMaximisePanel(tabId, panel.id);
              if (e.detail === 0) refocusAndHold(`panel-maximise-${panel.id}`);
            }}
          />
          ) : null}
          {!headerFold ? (
          <IconButton
            token="add"
            // 054 FR-074 — drawn disabled, not hidden, while the tab is maximised, and saying why.
            title={tabModal ? 'Restore the panel to add panels' : 'Split panel…'}
            disabled={tabModal}
            className=""
            testId={`panel-add-${panel.id}`}
            dataAttrs={NEEDS_DAEMON}
            ariaHasPopup="menu"
            // The provider closes an open menu on any `pointerdown`, before this click — so a click on
            // the + while its menu is open would close and reopen it. Remember whether one was open when
            // the press began, exactly as the cog does, so the + can close its own menu.
            onPointerDown={() => {
              // Only the menu THIS + opened is its to close: with some other menu open (a File Explorer
              // context menu, say) the provider closes that one on this same press, and the click opens ours.
              addMenuWasOpen.current = openId !== null && openId === addMenuOpId.current;
            }}
            onClick={(e) => {
              const wasOpen = addMenuWasOpen.current;
              addMenuWasOpen.current = false;
              if (wasOpen) return;
              ws.setActivePanel(tabId, panel.id);
              setActivePane('workspace');
              const rect = e.currentTarget.getBoundingClientRect();
              addMenuOpId.current = openMenu(
                rect.left,
                rect.bottom,
                splitMenuItems(panel.id, keybindings, (id, direction) => {
                  ws.splitPanel(tabId, id, direction);
                }),
              );
            }}
          />
          ) : null}
          {!headerFold ? (
          <IconButton
            token="windowClose"
            className=""
            // 054 FR-074 — a maximised tab's panel is not destroyed: drawn disabled, saying why.
            title={tabModal ? `Restore the panel to ${panelVerb.toLowerCase()} it` : `${panelVerb} panel`}
            ariaLabel={`${panelVerb} panel`}
            disabled={tabModal}
            testId={`panel-close-${panel.id}`}
            // #852 — the press changes no focus: the frame's pointer-down passes it by (so the panel is not made active),
            // and the button does not take focus from where it is. It still bubbles, so an open menu closes on it.
            dataAttrs={{ 'data-panel-close': '', ...NEEDS_DAEMON }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void destroyPanel()}
          />
          ) : null}
          {headerFold ? (
            <IconButton
              token="panelActions"
              title="Panel actions"
              className=""
              testId={`panel-actions-${panel.id}`}
              ariaHasPopup="menu"
              // A second click closes the menu this button opened, as the + does (the provider closes it on the press).
              onPointerDown={() => {
                foldMenuWasOpen.current = openId !== null && openId === foldMenuOpId.current;
              }}
              onClick={(e) => {
                const wasOpen = foldMenuWasOpen.current;
                foldMenuWasOpen.current = false;
                if (wasOpen) return;
                ws.setActivePanel(tabId, panel.id);
                setActivePane('workspace');
                const foldButton = e.currentTarget as HTMLElement;
                const rect = foldButton.getBoundingClientRect();
                // Each row runs what its button runs, and is disabled when its button is.
                foldMenuOpId.current = openMenu(
                  rect.left,
                  rect.bottom,
                  foldedHeaderMenu({
                    keybindings,
                    ...(hasHistory
                      ? {
                          history: {
                            canGoBack: panelHistory !== undefined && canGoBack(panelHistory),
                            canGoForward: panelHistory !== undefined && canGoForward(panelHistory),
                            back: () => void navigatePanelHistory(wsRef.current, panel.id, 'back'),
                            forward: () => void navigatePanelHistory(wsRef.current, panel.id, 'forward'),
                            // The list opens as a menu of its own once this one has closed, from the button, which is
                            // then where focus returns.
                            list: (dir) => {
                              setTimeout(() => {
                                foldButton.focus({ preventScroll: true });
                                openHistoryList(dir, rect.left, rect.bottom);
                              }, 0);
                            },
                          },
                        }
                      : {}),
                    ...(hasFileIcons
                      ? {
                          file: {
                            state: fileActionState,
                            showOpenInDefaultProgram: settings.explorer.showOpenInOsDefaultProgram,
                            openInDefaultProgram: openOwnFileInDefaultProgram,
                            findInFileExplorer,
                          },
                        }
                      : {}),
                    ...(hasSaveIcons
                      ? {
                          save: {
                            movedOut: panel.kind === 'editor' && editorUi?.movedOut === true,
                            save: () => void getEditorActions(panel.id)?.save(),
                            saveAs: () => void getEditorActions(panel.id)?.saveAs(),
                          },
                        }
                      : {}),
                    focus: { maximised: isMaximisedPanel, toggle: () => toggleMaximisePanel(tabId, panel.id) },
                    split: splitSubmenu(panel.id, keybindings, (id, direction) => {
                      ws.splitPanel(tabId, id, direction);
                    }),
                    close: {
                      verb: panelVerb,
                      disabled: tabModal,
                      ...(tabModal ? { title: `Restore the panel to ${panelVerb.toLowerCase()} it` } : {}),
                      run: () => void destroyPanel(),
                    },
                  }),
                );
              }}
            />
          ) : null}
        </span>
      </div>
      <div
        className="panel-box__body"
        data-testid={`panel-body-${panel.id}`}
        // The body's Panel Mode stop: Enter here enters Panel Body Mode, the content (`common/keyboard-mode.ts`).
        {...panelBody(panel.id)}
        inert={modalOpen || undefined}
        data-panel-modal-inert={panel.id}
        /*
         * v1 review (#732): an untyped placeholder, or a dormant terminal, has no body menu. Its only row was Split, which
         * is the title menu's (048 FR-015, amended), so a right-click here opens nothing.
         */
      >
        {/* 066 FR-009a — a body that throws while rendering or in an effect is torn down alone: its banner
            replaces it here, and the panels beside it keep going. */}
        <PanelErrorBoundary
          panelId={panel.id}
          subject={panelSubject(place)}
          onClear={clearThisPanelType}
        >
          <TestPanelThrow typed={panel.kind !== undefined} />
          <PanelBody panel={panel} tabId={tabId} onDestroy={() => void destroyPanel()} />
        </PanelErrorBoundary>
      </div>
      {showsZoomIndicator ? (
        <div className="panel-box__zoom-anchor" inert={modalOpen || undefined} data-panel-modal-inert={panel.id}>
          <ZoomIndicator percent={zoomFactor(zoomLevel) * 100} cue={zoomCue} testId={`panel-zoom-indicator-${panel.id}`} />
        </div>
      ) : null}
      {showZones ? (
        <div className="edge-zones">
          {EDGES.map((edge) => (
            <EdgeDropZone key={edge} panelId={panel.id} edge={edge} />
          ))}
        </div>
      ) : null}
      {inSplitMode ? (
        // 048 FR-026 — split mode's pulse: decorative, opacity-only, never in the pointer's way.
        <div className="panel-box__split-mode" data-testid={`panel-split-mode-${panel.id}`} aria-hidden="true" />
      ) : null}
      {/* #732 — where this panel's modals are drawn: inside the box, over its header, body and status bar alone. */}
      <div
        className="panel-box__modal-host"
        data-testid={`panel-modal-host-${panel.id}`}
        ref={modalHostRef}
      />
      {flashKey !== null ? (
        // Keyed per request, so a second flash while one plays restarts the animation.
        <div key={flashKey} className="panel-box__flash" data-testid={`panel-flash-${panel.id}`} aria-hidden="true" />
      ) : null}
    </div>
  );
}
