import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';
import {
  effectiveActivePanelId,
  dropInsertion,
  dropShellOf,
  isWslExecutable,
  firstBinding,
  resolveColour,
  zoomFactor,
  captureDecision,
  captureLogLine,
  shouldSurfaceExit,
  terminalExitNotice,
  shouldNotifyCaptureOutcome,
  panelZoomLevel,
  readTerminalPanelConfig,
  resolveTerminalToggles,
  TERMINAL_PANEL_TOGGLES,
  startFailurePreservesPanelType,
  causeMessage,
  toDisplayPath,
  type FailureCause,
  type Panel,
  type TerminalPanelConfig,
  type TerminalPanelDefaults,
  type TerminalToggleId,
  type Theme,
} from '@throng/core';
import { useWorkspace } from '../state/workspace-store.js';
import { useNotify } from '../common/notification.js';
import { panelFailureText, type PanelFailureCopy } from '../common/notice-text.js';
import { panelSubject, usePanelPlace } from '../common/panel-subject.js';
import { useCopyToClipboard } from '../common/use-copy.js';
import {
  ensureTerminalCommandBridge,
  forgetTerminalCommand,
  peekTerminalMemoryCommand,
  useTerminalMemoryCommand,
} from './command-store.js';
import { peekTerminalCwd, useTerminalCwd } from './cwd-store.js';
import { ensureAppTerminatingBridge, isAppTerminating, onAppCloseCancelled } from './app-terminating.js';
import { setTerminalDebugLogging } from './debug-log.js';
import { copyTerminalText } from './copy-terminal-text.js';
import { reportToLog } from '../diagnostics-log.js';
import { useActiveTheme, useKeybindings, useAppSettings } from '../config/config-store.js';
import { TerminalStatusBar } from './terminal-status-bar.js';
import { useTerminalLinkReadout } from './terminal-link-readout-store.js';
import { LinkTargetPopover } from '../common/link-target-popover.js';
import {
  getTreeDrag,
  clearTreeDrag,
  setTreeDropEffect,
  TREE_DROP_EVENT,
  type TreeDropDetail,
} from '../explorer/tree-drag-store.js';
import { useContextMenu } from '../context-menu-provider.js';
import { terminalContentMenu, type TerminalMenuToggle } from './terminal-content-menu.js';
import { registerTerminalToggles } from './terminal-toggle-registry.js';
import { PanelFailureBanner, bannerRaisedAt } from '../common/panel-failure-banner.js';
import { markTerminalRunning, markTerminalStopped } from '../workspace/subprocess.js';
import { currentPanelTitle } from '../workspace/use-panel-display-names.js';
import {
  useReportPanelFailure,
  useReportSubjectFailure,
} from '../workspace/panel-failure-notice.js';
import { openFileInTab } from '../editor/editor-open.js';
import { positionRevealTarget } from '../editor/reveal-range.js';
import { requestPreviewOpen } from '../preview/open-preview.js';
import {
  linkFailureReport,
  linkRouting,
  osLinkActions,
  type LinkRoutingInputs,
} from '../links/link-actions.js';
import { refusedAsBinaryToOs } from '../links/open-unsupported-in-os.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { openExternalLink } from '../links/link-gesture.js';
import { openFileLinkMenu, openWebLinkMenu } from '../links/file-link-menu.js';
import type { HoveredLink } from './hovered-link.js';
import {
  followTerminalLink,
  terminalLinkBaseDirectory,
  type TerminalLinkDeps,
} from './terminal-link-activation.js';
import { registerPanelFocus, unregisterPanelFocus } from '../workspace/panel-focus.js';
import { clearPanelExit, setPanelExit } from './exit-store.js';
import { useTerminal, type TerminalApi, type TerminalExit } from './use-terminal.js';
import { useAskPaste } from './paste-prompt.js';
import { useTerminalReconnect } from './use-terminal-reconnect.js';
import { followDaemon, useDaemonReconnect } from '../common/daemon-link.js';
import { FindBar } from '../search/find-bar.js';
import { PanelSkeleton, useDelayedFlag } from '../common/loading.js';
import { panelLoaded } from '../state/project-load-store.js';
import { terminalKeyCommand, terminalReservesKeydown } from '../search/search-actions.js';
import { isFindShowingOn, openFind, updateCount } from '../search/search-store.js';
import { registerPanelTitleExtras } from '../workspace/panel-title-extras.js';
import type { SearchCount } from '../search/search-model.js';
import './terminal.css';

/**
 * The last path segment — the folder's own name (029 FR-017).
 *
 * Notices and panel messages name their subject in PROSE, never by leaning on a path the reader has
 * to parse. `node:path` is not available in the renderer, and this only ever runs on a path throng
 * itself recorded, so a split on both separators is enough.
 */
function lastSegment(absPath: string): string {
  const parts = absPath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? absPath;
}

/** Build the xterm theme from the active throng terminal colour tokens (FR-030). */
function buildXtermTheme(theme: Theme): Record<string, string> {
  const c = theme.colours;
  return {
    background: c.terminalBg ?? '#0c0f16',
    foreground: c.terminalFg ?? '#d6deea',
    cursor: c.terminalCursor ?? '#6aa3ff',
    selectionBackground: c.terminalSelection ?? '#2a3a57',
  };
}

/** Resolve the themeable terminal font from the terminal typography role (FR-074).
 *  Terminals ARE app-stylable — xterm renders to canvas from these options. */
function terminalFont(theme: Theme): { family: string; size: number } {
  const role = theme.typography?.terminal;
  return {
    family: role?.family && role.family.trim().length > 0 ? role.family : "Consolas, 'Courier New', monospace",
    size: role?.sizePx ?? 14,
  };
}

/**
 * The inline terminal view for a confirmed Terminal Panel (005 / FR-014). Mounts
 * xterm.js (via {@link useTerminal}) bound to the daemon session keyed by the
 * Panel id, themed by the active theme. When the session ends — a clean/unexpected
 * exit or a launch failure — it records the exit info and reverts the Panel to the
 * type-selection form (FR-017/019/020). The session is registered as a running
 * subprocess so Destroy confirmations and `terminal.kill` work (FR-018).
 */
export function TerminalPanel({
  panel,
  tabId,
  projectRoot,
  rootless = false,
  meta,
}: {
  panel: Panel;
  /** The tab this terminal lives in — needed to tell whether it is the active panel (issue 144). */
  tabId: string;
  projectRoot: string | null;
  /** Sub-workspace-owned Panel: launch at the user's home directory (FR-028). */
  rootless?: boolean;
  meta?: { projectName?: string; tabName?: string; panelName?: string };
}): ReactElement {
  const ws = useWorkspace();
  const { notify } = useNotify();
  /** Where this panel lives, for any notice raised about it (030 FR-022). Pure over the layout. */
  const place = usePanelPlace(panel.id);
  // Whether this terminal is the active panel of the active tab — read through a ref so the terminal's
  // (async) attach focus sees the CURRENT active panel and never steals focus when it isn't (issue 144).
  const activeTab = ws.layout?.tabs.find((t) => t.id === tabId);
  const isActivePanelRef = useRef(false);
  isActivePanelRef.current =
    ws.layout?.activeTabId === tabId && !!activeTab && effectiveActivePanelId(activeTab) === panel.id;
  const theme = useActiveTheme();
  const { openMenu, updateMenu } = useContextMenu();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  // Safety net: never let the loading skeleton stick if the attach signal is missed.
  const giveUpSkeleton = useDelayedFlag(4000);
  // Non-fatal "still starting" state (008 FR-005): set when an attach exceeds its budget,
  // cleared when an attach resolves running. `attempt` is bumped by the retry control to
  // re-run the attach (a reattach, idempotent by session reuse) — never a revert or kill.
  const [stillStarting, setStillStarting] = useState(false);
  /**
   * The terminal could not START, for a reason that is the ENVIRONMENT's and not the panel's
   * (029 FR-004). Non-null keeps the panel a terminal and shows the failure in place; the panel type
   * and every remembered setting survive untouched.
   */
  const [startFailure, setStartFailure] = useState<{ message: string; cause: FailureCause } | null>(null);
  /**
   * The consolidated raise (030 FR-029), held in a ref.
   *
   * `onError` is memoised on `[end, panel.id]` and is handed to `useTerminal` once; depending on the
   * reporter directly would re-arm the attach on every layout change, which is a re-attach for a
   * panel drag.
   */
  const reportPanelFailure = useReportPanelFailure();
  const reportPanelFailureRef = useRef(reportPanelFailure);
  reportPanelFailureRef.current = reportPanelFailure;
  // Read by the title menu's reader (`registerPanelTitleExtras` below), which would otherwise close over a stale
  // value — the menu must offer Retry/Clear based on the state at the moment it OPENS (FR-004d).
  const startFailureRef = useRef(startFailure);
  startFailureRef.current = startFailure;
  // Same reason, and additionally because `clearWithMemory` is declared BELOW the reader:
  // a ref is read when the menu opens, not when the callback was built.
  const clearWithMemoryRef = useRef<() => void>(() => {});
  /*
   * There is deliberately NO ref for the retry. The title menu's row calls `retryPanelFailure(panel.id)`,
   * which runs the MOUNTED BANNER's retry — the one place the retry's in-flight guard and its
   * failure sentence live. A ref straight to `retryStart` is what made the menu bypass both.
   */
  /** …and for *Copy details*, which is assembled below this callback for the same reason (FR-042c). */
  const copyFailureRef = useRef<() => void>(() => {});
  /** 076 FR-005 — the toggles as title-menu items, read when the menu OPENS (they are built further down). */
  const menuTogglesRef = useRef<readonly TerminalMenuToggle[]>([]);
  /**
   * The pending *Try again* (030 FR-045), resolved by whichever of the three attach outcomes lands.
   *
   * The banner has to be told whether the retry WORKED, and the terminal only learns that when the
   * attach resolves — asynchronously, in a callback `useTerminal` holds. So the retry hands out a
   * promise and the attach outcomes settle it: attached → true, failed → false, and "still starting"
   * → false as well, because the terminal is demonstrably not open and a promise nobody ever settles
   * would leave the control disabled for the rest of the panel's life.
   */
  const retryWaiterRef = useRef<((ok: boolean) => void) | null>(null);
  const settleRetry = useCallback((ok: boolean): void => {
    const resolve = retryWaiterRef.current;
    retryWaiterRef.current = null;
    resolve?.(ok);
  }, []);
  /** A remembered directory that had gone; the terminal started at the project root (FR-005b). */
  const [cwdFallback, setCwdFallback] = useState<string | null>(null);
  // Show a themed skeleton over the blank xterm until the session attaches and its
  // scrollback is streamed in, so a switch shows a loading placeholder rather than a
  // blank panel that fills in (issue 132 follow-up).
  const [attached, setAttached] = useState(false);
  // For its project's load: attached, failed (which sets `attached` too), or slow enough to have said so itself.
  useEffect(() => {
    if (attached || stillStarting || giveUpSkeleton) panelLoaded(panel.id);
  }, [attached, stillStarting, giveUpSkeleton, panel.id]);
  const [attempt, setAttempt] = useState(0);
  const config = (panel.config ?? {}) as Partial<TerminalPanelConfig>;
  const appSettings = useAppSettings();
  const terminalSettings = appSettings.terminals;
  // #290/#162 — terminal debug lines follow `diagnostics.logLevel`, in every window a terminal is in.
  const debugLogging = appSettings.diagnostics.logLevel === 'debug';
  useEffect(() => setTerminalDebugLogging(debugLogging), [debugLogging]);
  const showStatusBar = terminalSettings.showStatusBar;
  // #755 — the hovered link's target, written by `use-terminal.ts` on every hover and leave, for the link popup.
  const linkTarget = useTerminalLinkReadout(panel.id);
  const xtermTheme = useMemo(() => buildXtermTheme(theme), [theme]);
  const font = useMemo(() => terminalFont(theme), [theme]);
  // Match highlights are painted by xterm's own decorations, so the colours have to be
  // handed over as values — resolved from the SAME theme tokens the editor's highlights
  // use, so a match looks like a match in either panel type (FR-019).
  const searchDecorations = useMemo(
    () => ({
      matchBackground: resolveColour(theme, 'searchMatch'),
      activeMatchBackground: resolveColour(theme, 'searchMatchCurrent'),
      activeMatchBorder: resolveColour(theme, 'searchMatchCurrentBorder'),
    }),
    [theme],
  );
  /*
   * 045 FR-033 – FR-037 — where a link followed in THIS terminal is allowed to open.
   *
   * The two OS routes are bridge calls and are composed in below `link-actions.ts`; what a panel has
   * to supply is the pair that needs a workspace around them, plus the notice. All three are
   * unreachable from inside `useTerminal`'s mount effect, which is why they arrive as options.
   *
   * FR-055 is NOT enforced here: `performLinkTarget` refuses an editor or a preview for anything
   * outside the owning project once, below every caller, precisely so a call site like this one
   * cannot forget to.
   */
  const editorSettings = useAppSettings().editor;
  const editorSettingsRef = useRef(editorSettings);
  editorSettingsRef.current = editorSettings;
  const openTarget = editorSettings.openTarget;
  const reportSubject = useReportSubjectFailure();
  /** Shared with the start-failure banner below: one reading of the platform per render. */
  const osName = window.throng?.osName ?? 'windows';
  /*
   * 045 FR-051, FR-052, FR-110 — the file's OWN default open action (044's per-provider setting),
   * read AT THE GESTURE. There is no link-level default action any more (FR-112 retired it); the
   * click rule fixes what a click does, and this is the one input it still reads live: whether an
   * in-project file with no position goes to a preview.
   *
   * `linkActions` below is memoised and the mount effect holds it through a ref, so anything read
   * into it is read once per panel and never again. A ref rewritten on every render is what keeps
   * that setting live without putting it in the memo's dependencies — which would rebuild the
   * performers, and through them nothing useful, on every unrelated settings change.
   */
  const previewProviders = usePreviewProviders();
  const routingRef = useRef<LinkRoutingInputs>({
    previewRegistry: previewProviders.registry,
    previewSettings: editorSettings.previews,
  });
  routingRef.current = {
    previewRegistry: previewProviders.registry,
    previewSettings: editorSettings.previews,
  };
  /**
   * FR-142 – FR-144, FR-151 — what this panel's flavour can tell a link about its directory, live for
   * the same reason. Only a user-defined flavour can be WSL: the built-in detection never offers one.
   */
  const userFlavourFile = terminalSettings.flavours.find((f) => f.id === config.flavourId)?.file;
  // 082 FR-048: the quoting a drop takes follows the program the flavour runs, which for a user flavour is its file.
  const dropFlavourKey = useRef('');
  dropFlavourKey.current = userFlavourFile ? (userFlavourFile.split(/[\\/]/).pop() ?? '').replace(/\.exe$/i, '') : (config.flavourId ?? '');
  const linkFlavourRef = useRef({ shellIntegration: false, isWsl: false });
  linkFlavourRef.current = {
    shellIntegration: terminalSettings.shellIntegration,
    isWsl: isWslExecutable(userFlavourFile),
  };
  /** FR-060, live for the same reason — the provider is registered once, against a live shell. */
  const detectFileLinksRef = useRef(editorSettings.links.detectInTerminals);
  detectFileLinksRef.current = editorSettings.links.detectInTerminals;
  /** FR-120 / FR-123 — the existence-check timeout the link provider's held reply waits for. */
  const linkSettingsRef = useRef(editorSettings.links);
  linkSettingsRef.current = editorSettings.links;
  const openUnsupportedInOsRef = useRef(false);
  openUnsupportedInOsRef.current = useAppSettings().explorer.openUnsupportedInOs;
  const linkActions = useMemo<TerminalLinkDeps>(
    () => ({
      ...linkRouting(() => routingRef.current),
      // 067 FR-131 — a file the editor would refuse as binary goes to the OS under `explorer.openUnsupportedInOs`.
      opensInOs: refusedAsBinaryToOs(() => ({
        enabled: openUnsupportedInOsRef.current,
        ws,
        ...(panel.originProjectId ? { ownerProjectId: panel.originProjectId } : {}),
      })),
      openInEditor: (link, position) => {
        const tabId = ws.layout?.activeTabId;
        // FR-033, FR-052 — the position is placed by `positionRevealTarget` once the view holds the
        // text; `openFileInTab` reveals it in the editor that already holds the file too, so a follow
        // into an open tab moves the caret rather than changing nothing (D2).
        if (tabId) {
          void openFileInTab(
            ws,
            tabId,
            link.path,
            openTarget,
            position ? positionRevealTarget(position.line, position.column) : undefined,
          );
        }
      },
      openInPreview: (link) => {
        void requestPreviewOpen({
          absPath: link.path,
          projectId: panel.originProjectId,
          requesterPanelId: panel.id,
        });
      },
      // One condition, one notice, one WORDING — the report is shaped in `link-actions.ts` so the
      // editor's identical failure cannot read differently (FR-036, FR-037; 032's lesson).
      reportFailure: (outcome) => {
        reportSubject(
          linkFailureReport(outcome, {
            projectRoot,
            osName,
            ...(panel.originProjectId ? { projectId: panel.originProjectId } : {}),
          }),
        );
      },
    }),
    [ws, openTarget, panel.originProjectId, panel.id, reportSubject, projectRoot, osName],
  );

  // xterm re-reports the result set as output streams in or the buffer is trimmed, so the
  // bar's count stays true to the live scrollback (FR-012).
  const onSearchCount = useCallback(
    (count: SearchCount) => updateCount(panel.id, count),
    [panel.id],
  );
  // Which keys are throng's rather than the shell's — decided per keypress from the LIVE
  // bindings and the LIVE find state, so rebinding find moves the reservation with it
  // (FR-017), and so keys like Escape reach the program whenever no find bar is up.
  const keybindings = useKeybindings();
  const reserveKey = useCallback(
    (e: KeyboardEvent, programOwnsKeyboard: boolean, kittyNegotiated: boolean) =>
      terminalReservesKeydown(
        keybindings,
        e,
        // THIS panel's bar, not "whichever bar is up" (043 FR-003/FR-004): Escape and F3 are
        // throng's only while this terminal is the one showing a find bar, and the shell's
        // otherwise.
        isFindShowingOn(panel.id),
        programOwnsKeyboard,
        kittyNegotiated,
      ),
    [keybindings, panel.id],
  );
  // 083 re-plan rows 15 and 16: paste and the pager keys, resolved from the LIVE bindings so a rebind moves them.
  const keyCommand = useCallback(
    (e: KeyboardEvent, programOwnsKeyboard: boolean, hasSelection: boolean) =>
      terminalKeyCommand(keybindings, e, programOwnsKeyboard, hasSelection),
    [keybindings],
  );
  // Per-panel TERMINAL zoom (012, FR-012 / per-instance): the effective font size is
  // the themed base size × THIS panel's own zoom factor. The grid is computed from
  // this size (not the app-wide global zoom, which raster-scales the rendered
  // result). Rounded to a whole pixel for crisp glyphs.
  const effectiveFontSize = Math.round(font.size * zoomFactor(panelZoomLevel(panel)));
  const apiRef = useRef<TerminalApi | null>(null);

  /**
   * Open a link from a menu: the Link menu's Open Link and a row of the body menu's Links submenu. A web address goes to
   * the browser through the route a Ctrl+click on it ends in (`openWebLink`), a file through `followTerminalLink`, the
   * function a Ctrl+click on a path calls.
   */
  const openLinkFromMenu = useCallback(
    (link: HoveredLink): void => {
      if (link.kind === 'web') {
        openExternalLink(link.uri, editorSettingsRef.current.links.protocolAllowlist);
        return;
      }
      void followTerminalLink({
        request: link.request,
        ...(link.position === undefined ? {} : { position: link.position }),
        deps: linkActions,
      });
    },
    [linkActions],
  );

  /** The panel's ORDINARY menu — Copy/Paste and the rest. Never carries a link row any more (FR-169). */
  const openContentMenu = useCallback(
    (x: number, y: number, selection: string): void => {
      const links = apiRef.current?.visibleLinks() ?? [];
      // 033 US5 (T063) — the items live in `terminal-content-menu.ts`, which declares their sections;
      // `ContextMenu` derives the dividers from those. Nothing here decides where a divider goes.
      openMenu(
        x,
        y,
        terminalContentMenu({
          selection,
          findChord: firstBinding(keybindings, 'search.find'),
          pasteChord: firstBinding(keybindings, 'terminal.paste'),
          copyChord: firstBinding(keybindings, 'terminal.copy'),
          selectChord: firstBinding(keybindings, 'terminal.selectionMode'),
          links: links.map((l) => l.label),
          // A right-click keeps Select Text on (MT-11), so the menu reads Leave Caret Selection Mode and leaves it.
          selectTextOn: apiRef.current?.selectionModeOn() ?? false,
          actions: {
            // #442 — a row opens its link, as a Ctrl+click on it would; the link's own menu stays a right-click away.
            openLink: (i) => {
              const chosen = links[i];
              if (chosen !== undefined) openLinkFromMenu(chosen.link);
            },
            copySelection: () => void copyTerminalText(panel.id, selection, 'menu'),
            selectText: () => apiRef.current?.startSelectionMode(),
            leaveSelectText: (clear) => apiRef.current?.leaveSelectionMode(clear),
            paste: () => apiRef.current?.paste(),
            // v1 review (#732) — the same store action `search.find` runs.
            find: () => openFind(panel.id, 'terminal'),
          },
        }),
      );
    },
    [openMenu, panel.id, keybindings, openLinkFromMenu],
  );

  /**
   * 045 FR-169 – FR-171, FR-170a – FR-170c — the ONE Link menu, opened AT ONCE over whatever the
   * pointer rests on, and updated in place once main answers (`open-link-or-panel-menu.ts`).
   *
   * A web-class link needs nothing from main — `buildLinkMenu` draws Open Link / Copy Link to
   * Clipboard from its class alone. A file link's `applicable` rows (row 2/3 — in the project by
   * name, not a folder by grammar, a provider by extension) are decided by grammar in
   * `links/file-link-menu.ts` — the editor's menu calls the same function — so the
   * menu never sits empty while main is asked; rows 5/6 wait for main's answer (FR-170c). A folder by
   * grammar (FR-158c/FR-158d) never asks main at all — it opens with its own synthesised resolution.
   */
  const openTerminalLinkMenu = useCallback(
    (x: number, y: number, hovered: HoveredLink): void => {
      if (hovered.kind === 'web') {
        const uri = hovered.uri;
        openWebLinkMenu({
          x,
          y,
          opener: { openMenu },
          // The same route the editor's web links take (FR-104); the OS url opener is the seam 024
          // built its refusal of `file:` into, and the one a file link must never touch.
          openLink: () => openLinkFromMenu(hovered),
          copyLink: () => void window.throng?.terminal?.writeClipboard?.(uri),
        });
        return;
      }

      const { request, position, positionText } = hovered;
      openFileLinkMenu({
        x,
        y,
        opener: { openMenu, updateMenu },
        ws,
        request,
        ...(position === undefined ? {} : { position }),
        ...(positionText === undefined ? {} : { positionText }),
        projectRoot,
        previewRegistry: routingRef.current.previewRegistry,
        previewSettings: routingRef.current.previewSettings,
        // Open Link is the Links submenu's own route, ending in `followTerminalLink` as a Ctrl+click does. No chord:
        // FR-046 binds none in a terminal.
        openLink: () => openLinkFromMenu(hovered),
        deps: { ...linkActions, ...osLinkActions() },
      });
    },
    [openMenu, updateMenu, projectRoot, linkActions, ws, openLinkFromMenu],
  );

  // Right-click → the app's THEMED context menu (the shared ContextMenu), so the
  // terminal's menu matches every other menu in throng rather than the OS-native
  // Electron menu it used to pop (unstyled, ignoring the theme entirely). The two
  // actions are unchanged: Copy writes the xterm selection to the OS clipboard;
  // Paste writes the clipboard into the live shell. Both go through the renderer
  // seams (terminal.writeClipboard / clipboard.paste + terminal.write) that already
  // exist, so no native menu is needed.
  const onContextMenu = useCallback(
    (e: ReactMouseEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      // Capture the selection at open time — the menu items act on what was selected
      // when the user right-clicked.
      const selection = apiRef.current?.getSelection() ?? '';
      const hovered = apiRef.current?.getHoveredLink() ?? null;
      const x = e.clientX;
      const y = e.clientY;

      // 045 FR-169 / FR-171 — over a link with NO selection, the Link menu opens INSTEAD of the
      // ordinary menu; a selection takes priority (024 US7, FR-019d), and away from a link the
      // ordinary menu is unchanged.
      if (selection.length === 0 && hovered !== null) {
        openTerminalLinkMenu(x, y, hovered);
        return;
      }
      openContentMenu(x, y, selection);
    },
    [openContentMenu, openTerminalLinkMenu],
  );

  useEffect(() => {
    markTerminalRunning(panel.id);
    return () => markTerminalStopped(panel.id);
  }, [panel.id]);

  // 024 US2 (#155): drop a file/folder from File Explorer onto this terminal → insert its path(s)
  // at the shell cursor, followed by a trailing space with the cursor left BEFORE it (the ESC[D
  // Left-arrow), and never submit the line (FR-004b). Reachable natively (real drag) and via the
  // throng:tree-drop CustomEvent (the e2e seam, mirroring throng:os-drop).
  const insertDroppedPaths = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      // 082 FR-048 to FR-051: each name reaches the shell as one literal argument in this flavour's own quoting, as one
      // bracketed paste when the program has enabled it. A name no form can carry refuses the whole drop, with one notice.
      const family = dropShellOf(dropFlavourKey.current);
      const result = dropInsertion(paths, family, apiRef.current?.bracketedPaste() ?? false);
      if (!result.ok) {
        notify({
          severity: 'error',
          title: 'Can\u2019t insert into the terminal',
          subject: panelSubject(place),
          // eslint-disable-next-line no-control-regex -- the name is shown, never run: its control characters become visible
          message: `\u201c${result.name.replace(/[\u0000-\u001f\u007f]/g, '\ufffd')}\u201d has a name that cannot be inserted into a terminal, so nothing was inserted.`,
          testId: 'notice-terminal-drop-refused',
        });
        return;
      }
      apiRef.current?.write(result.text);
    },
    [notify, place],
  );
  useEffect(() => {
    const onTreeDrop = (e: Event): void => {
      const detail = (e as CustomEvent<TreeDropDetail>).detail;
      if (detail?.panelId === panel.id) insertDroppedPaths(detail.paths);
    };
    window.addEventListener(TREE_DROP_EVENT, onTreeDrop);
    return () => window.removeEventListener(TREE_DROP_EVENT, onTreeDrop);
  }, [panel.id, insertDroppedPaths]);

  // 025 FR-002d: read through the migrating reader so a Panel persisted before this feature
  // (which spelled it `params`) still launches with its shell arguments intact.
  //
  // 039 FR-005a: the reader also needs the global preferences, because an ABSENT `rememberCommand`
  // or `rememberDirectory` now resolves to them rather than to a hard-coded literal. A Panel that
  // holds an explicit value still wins.
  const panelDefaults: TerminalPanelDefaults = {
    rememberCommand: terminalSettings.defaultRememberCommand,
    rememberDirectory: terminalSettings.defaultRememberDirectory,
    runAsAdmin: terminalSettings.defaultRunAsAdmin,
    // 076 FR-025 — an absent Terminal notifications resolves to its default, read-side, panels saved before 076 included (Q4).
    notifications: terminalSettings.defaultNotifications,
  };
  const rawConfig = readTerminalPanelConfig(config as Record<string, unknown>, panelDefaults);

  /*
   * 076 — the status-bar toggles (FR-001 – FR-008). Each shows the panel's own value, else the preference (FR-003),
   * and a flip writes an EXPLICIT value through `commitPanelConfig`, saved at once (FR-004, research R4). The
   * terminal keeps running: the capture in `end()` and the two persistence effects below read `terminalConfig`,
   * which this render recomputes from the new config, and `useTerminal` holds `onExit` in a ref (FR-011).
   *
   * Refs, not closures: the flip is reached from the status bar, the content menu (built in a memoised callback
   * above) and the command registry, and each must act on the value the panel holds when it runs.
   */
  const toggleValues = resolveTerminalToggles(config as Record<string, unknown>, panelDefaults);
  const toggleStateRef = useRef({ config: config as Record<string, unknown>, values: toggleValues });
  toggleStateRef.current = { config: config as Record<string, unknown>, values: toggleValues };
  const flipToggle = useCallback(
    (id: TerminalToggleId): void => {
      const { config: held, values } = toggleStateRef.current;
      const previous = held[id];
      const next = !values[id];
      void ws.commitPanelConfig(panel.id, { [id]: next }).then((ok) => {
        if (ok) {
          // FR-022 — turning notifications off withdraws this panel's terminal mark, once the daemon holds the value.
          if (id === 'notifications' && !next) window.throng?.attention?.panelIgnored?.(panel.id);
          return;
        }
        // FR-004 — the write failed: show what is stored (absent stays absent), and say so.
        ws.updatePanelConfig(panel.id, { [id]: typeof previous === 'boolean' ? previous : undefined });
        const label = TERMINAL_PANEL_TOGGLES.find((t) => t.id === id)?.label ?? id;
        notify({
          severity: 'error',
          title: 'Setting not saved',
          subject: panelSubject(place),
          message: `“${label}” could not be saved, so it is still ${values[id] ? 'on' : 'off'}.`,
          testId: 'notice-terminal-toggle-failed',
        });
      });
    },
    [ws, panel.id, notify, place],
  );
  // FR-006 — the toggle commands reach this panel's flip through the registry the window dispatcher reads.
  useEffect(() => registerTerminalToggles(panel.id, flipToggle), [panel.id, flipToggle]);
  const statusToggles = TERMINAL_PANEL_TOGGLES.map((t) => ({
    id: t.id,
    label: t.label,
    icon: t.icon,
    on: toggleValues[t.id],
    chord: firstBinding(keybindings, t.command),
    onToggle: () => flipToggle(t.id),
  }));
  menuTogglesRef.current = statusToggles.map((t) => ({ label: t.label, icon: t.icon, on: t.on, chord: t.chord, toggle: t.onToggle }));
  /*
   * v1 review (#732) — the panel's TITLE menu holds the toggles and the start failure's commands; it reads them through
   * this registration when it opens, so the rows state the panel as it is then.
   */
  useEffect(
    () =>
      registerPanelTitleExtras(panel.id, () => ({
        terminal: {
          toggles: menuTogglesRef.current,
          startFailure: startFailureRef.current !== null,
          copyDetails: () => copyFailureRef.current(),
          clearPanelType: () => clearWithMemoryRef.current(),
        },
      })),
    [panel.id],
  );

  // 025 FR-019 — resolve a STRANDED observation during render, before the launch reads it.
  //
  // A panel whose terminal died without ending cleanly (app close with "terminate all", a daemon
  // kill, a crash) still carries its last observation. Resolving that only in an effect would be
  // too late: `useTerminal` below has already launched with the OLD command, so the recovered one
  // would not take effect until the restart AFTER this one — which is exactly the case the user
  // cares about. Doing it here is pure (`captureDecision` takes data and returns data) and makes
  // the very first reopen correct; the effect below only persists what this decided.
  // Read ONCE, at mount. `observedCommand` is rewritten continuously while the terminal runs, so
  // reading it live would treat every ordinary observation as a stranded one — recovering a
  // command from a terminal that never ended, and clearing the observation the moment it appeared.
  // What makes a value "stranded" is that it was already there when this terminal mounted.
  const strandedAtMount = useRef(panel.terminalMemory?.observedCommand);
  const stranded = strandedAtMount.current;
  // A stranded `null` is an observation too (051 FR-046): the terminal was last seen with nothing
  // running — an Unload or a crash ended it at a bare prompt — so its saved command is cleared.
  const recovered =
    stranded === undefined
      ? null
      : captureDecision(rawConfig.rememberCommand, rawConfig.startupCommand, stranded);
  const recoveredValue = recovered?.save === true ? recovered.value : undefined;
  const {
    shellArguments,
    startupCommand: savedStartupCommand,
    rememberCommand,
    rememberDirectory,
  } = rawConfig;
  // Memoised over its primitive parts: `end()` below depends on this, and a fresh object each
  // render would re-create that callback (and everything keyed on it) every time.
  const terminalConfig = useMemo(
    () => ({
      shellArguments,
      startupCommand: recoveredValue ?? savedStartupCommand,
      rememberCommand,
      rememberDirectory,
    }),
    [shellArguments, savedStartupCommand, rememberCommand, rememberDirectory, recoveredValue],
  );

  // 025 FR-025 — and PERSIST what the recovery decided, so the Panel's settings agree with it.
  //
  // Resolving the stranded observation above fixes the LAUNCH, but on its own it leaves the saved
  // Startup Command showing the old value: the promotion used to happen only in `end()`, and on
  // the path that strands an observation in the first place — app close with "terminate all", a
  // daemon kill, a crash — `end()` never runs. So the terminal relaunched with the recovered
  // command while the settings still showed the previous one, and every subsequent restart had to
  // recover it again. FR-025 requires the two to agree: what was captured must be what the Panel
  // shows.
  //
  // Clearing `observedCommand` is part of the same write. It marks the recovery resolved, so the
  // next mount does not treat an already-handled end as a fresh one.
  //
  // Scope, stated plainly: the two-run E2E beside this passes on the ORDERLY end path without this
  // effect, because `end()` promotes there. What this covers is the path `end()` misses entirely —
  // a daemon kill or a crash, where the observation is stranded and only a later mount can resolve
  // it. That has no E2E, so this is reasoned rather than proven.
  const persistedRecovery = useRef(false);
  useEffect(() => {
    if (recoveredValue === undefined) return;
    if (persistedRecovery.current) return; // one write per mount — see the write-loop note above
    persistedRecovery.current = true;
    ws.setTerminalMemory(panel.id, { startupCommand: recoveredValue, observedCommand: undefined });
  }, [panel.id, recoveredValue, ws]);

  // 025 — arm the command bridge as this terminal mounts, and drop whatever the panel's PREVIOUS
  // terminal left behind. Both matter: subscribing lazily at capture time meant the first capture
  // of every session saw nothing, and a retained value from an earlier terminal could be promoted
  // into a later one that never ran it (FR-017).
  useEffect(() => {
    ensureTerminalCommandBridge();
    ensureAppTerminatingBridge();
    forgetTerminalCommand(panel.id);

    // FR-019 / US2 scenario 7 — an abrupt end (app crash, daemon crash, machine restart) never
    // reaches `end()`, so a value persisted only at teardown would be lost exactly when continuous
    // tracking was supposed to save it. A stranded `observedCommand` on mount therefore means the
    // previous terminal died without ending cleanly; resolve it through the ordinary rule now.
    if (recovered !== null) {
      reportToLog('info', 'terminal', captureLogLine(panel.id, recovered));
      ws.setTerminalMemory(panel.id, {
        observedCommand: undefined,
        ...(recovered.save ? { startupCommand: recovered.value } : {}),
      });
    }
    // Only on mount/relaunch: re-running this on every memory write would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel.id, attempt]);

  // Persist the observation as it changes, so it survives a death that never runs `end()`.
  //
  // Both of these effects write ONLY on a genuine change, tracked in a ref.
  //
  // That is not an optimisation, it is what makes them work at all: writing memory changes the
  // layout, which changes the workspace context's identity, which re-runs the effect, which writes
  // again. The write itself is idempotent, so the loop is invisible — but each write reschedules
  // the debounced layout save, so the save is pushed back forever and NOTHING is ever persisted.
  // That is precisely why directory memory appeared to do nothing at all.
  const lastPersistedCommand = useRef<string | null | undefined>(undefined);
  // 068 FR-041: for Claude Code, the command that resumes its session; the title keeps the plain command.
  const observedNow = useTerminalMemoryCommand(panel.id);
  useEffect(() => {
    if (!terminalConfig.rememberCommand) return;
    if (observedNow === undefined) return;
    if (lastPersistedCommand.current === observedNow) return;
    // Closing with Terminate all: throng is ending this terminal's programs, so what the observation sees from now
    // on — "nothing running", once a program is killed before its shell — is throng's doing, not the user's.
    // Saved, it read on the next launch as a command the user stopped (051 FR-046), and the remembered command was
    // lost (MT-11 step 9). The last observation before the close is what the next launch must recover.
    if (isAppTerminating()) return;
    lastPersistedCommand.current = observedNow;
    ws.setTerminalMemory(panel.id, { observedCommand: observedNow });
  }, [panel.id, observedNow, terminalConfig.rememberCommand, ws]);

  // FR-027 — persist the working directory AS IT CHANGES, for the same reason.
  //
  // Writing it only in `end()` made directory memory fail on the path that matters most: on app
  // close with "terminate all", UI-main awaits `terminal.killAll` (which returns when the DAEMON
  // has killed the PTYs) and then drains the windows — the renderer's exit handler frequently
  // never runs in between, so nothing was ever recorded. Persisting continuously removes the
  // ordering dependency entirely, which is also what makes it survive a daemon or machine kill.
  //
  // Not gated on the memory checkbox: directory memory is unconditional (FR-027a).
  const lastPersistedCwd = useRef<string | undefined>(undefined);
  const cwdNow = useTerminalCwd(panel.id);
  useEffect(() => {
    if (!terminalConfig.rememberDirectory) return;
    if (!cwdNow) return;
    if (lastPersistedCwd.current === cwdNow) return; // see the note above — this guard is load-bearing
    lastPersistedCwd.current = cwdNow;
    ws.setTerminalMemory(panel.id, { lastCwd: cwdNow });
  }, [panel.id, cwdNow, terminalConfig.rememberDirectory, ws]);

  const end = useCallback(
    (message: string, code?: number | null, unexpected?: boolean, detail?: string, program?: { id: string; settingKey?: string }) => {
      // A clean exit the user asked for says nothing worth a notice. Typing `exit` and being told
      // "Terminal exited (code 0)" reports back what you just did, and trains people to dismiss
      // notices without reading them — which is exactly when a real failure gets missed.
      //
      // Constitutional Principle III requires surfacing an exit that is UNEXPECTED, with its code.
      // That is untouched: a crash, a non-zero exit, or a launch/attach failure still raises its
      // notice. Only the deliberate, successful case is silent.
      // The rule lives in core so it is testable, and so this cannot silently regress again:
      // the previous attempt gated on `unexpected`, which is set for a typed `exit` too, so it
      // never fired.
      if (!shouldSurfaceExit(code)) clearPanelExit(panel.id);
      else setPanelExit(panel.id, { message, code, unexpected, ...(detail ? { detail } : {}), ...(program ? { program } : {}) });
      markTerminalStopped(panel.id);

      // 025 — the capture point. This runs for EVERY way a terminal ends (user close/kill,
      // panel destroy, project close, "terminate all", the shell exiting on its own), which is
      // exactly the set FR-020 requires, and it happens BEFORE clearPanelType so the config is
      // still readable. `clearPanelType` then preserves `terminalMemory` on the way past.
      const observed = peekTerminalMemoryCommand(panel.id);
      const decision = captureDecision(
        terminalConfig.rememberCommand,
        terminalConfig.startupCommand,
        // `undefined` means nothing was ever observed, which is NOT the same as "idle" — treating
        // it as idle is harmless here (both leave the saved command alone), but conflating them
        // would be wrong if the rule ever changes.
        observed ?? null,
      );
      // 053 — the capture has read it, and nothing runs in this panel any more: its name must not
      // keep naming the command (or its program and architecture) the ended terminal last ran.
      forgetTerminalCommand(panel.id);
      const memory: Record<string, unknown> = {
        flavourId: config.flavourId,
        shellArguments: terminalConfig.shellArguments,
        rememberCommand: terminalConfig.rememberCommand,
        rememberDirectory: terminalConfig.rememberDirectory,
        // 076 FR-020 — the setup form shown next pre-fills Terminal notifications as well (025 FR-007a).
        notifications: rawConfig.notifications,
      };
      // FR-026a: every outcome is logged, including the no-ops, so "it forgot my command" is
      // answerable from the log alone. FR-026d: this is fire-and-forget — nothing here may delay
      // the terminal's teardown.
      reportToLog('info', 'terminal', captureLogLine(panel.id, decision));
      if (shouldNotifyCaptureOutcome(decision)) {
        // FR-026b: the only failure the terminal itself never reports — a command WAS running and
        // could not be stored. Anything the shell already printed on screen is deliberately not
        // repeated here.
        notify({
          severity: 'warning',
          title: 'Command not remembered',
          /*
           * 030 US2 — THE PANEL, not the terminal (FR-022 rather than FR-026).
           *
           * What failed is a write to the PANEL's `terminalMemory`, which is why that memory
           * deliberately outlives the terminal that produced it. Naming the flavour here would mean
           * resolving its label, and the only route to a label from this component is
           * `listFlavours`, which re-detects installed shells on every call — a filesystem probe per
           * terminal panel mount, for a string this notice's own `title` already outranks in the
           * heading and which would therefore only ever reach the log record.
           */
          subject: panelSubject(place),
          // FR-025/FR-034 — "this terminal" named nothing a user could act on, and the subject now
          // says which panel it was. What is left is the fact: a command was running and was lost.
          message:
            'The command that was running could not be saved as the startup command. The previous value is unchanged.',
          testId: 'notice-capture-failed',
        });
      }
      // FR-017 — "left exactly as it was" means the USER'S configured command survives a teardown
      // where nothing was running. Writing it only on a capture would silently drop what they
      // typed the moment they stopped their command, so the configured value is always carried
      // and a capture overwrites it.
      memory.startupCommand = decision.save ? decision.value : terminalConfig.startupCommand;
      // Resolved — clear the raw observation so the next mount does not treat this clean end as a
      // crash and re-apply it.
      memory.observedCommand = undefined;
      // FR-027: the directory is remembered unconditionally — it is independent of the
      // command-memory checkbox, and cannot execute anything.
      const lastCwd = peekTerminalCwd(panel.id);
      if (lastCwd) memory.lastCwd = lastCwd;
      ws.setTerminalMemory(panel.id, memory);

      followDaemon(() => ws.clearPanelType(panel.id)); // revert to the type-selection form (FR-020)
    },
    [panel.id, ws, config.flavourId, terminalConfig, rawConfig.notifications, notify, place],
  );

  // A failure notice arrives AFTER the Panel has reverted to its type-selection form, so there is
  // nothing left on screen tying it to a terminal. With several open, "Terminal exited (code 1)"
  // names no terminal at all — the identity has to travel with the message.
  const endedByShutdown = useRef(false);
  const onExit = useCallback(
    ({ code, unexpected, failure }: TerminalExit) => {
      // Closing with Terminate all (005 US3): throng ended it, and the panel stays a terminal so the
      // next launch starts it fresh — no notice, no revert for the close to persist.
      if (isAppTerminating()) {
        // Remembered, so a Cancel can revert this panel: its terminal is gone and it must not look open (FR-039).
        endedByShutdown.current = true;
        return;
      }
      end(
        terminalExitNotice(
          code,
          {
            projectName: meta?.projectName,
            tabName: meta?.tabName,
            // 048 FR-032 / FR-130 — what the header shows at the moment of the exit (the shell's last
            // window title, else the flavour), never the stored fallback "Blank Panel 3".
            panelName: currentPanelTitle(panel),
            flavourLabel: config.flavourLabel,
          },
          // #555 — the revert throws the terminal's own text away, so the notice says why throng ended it.
          failure?.kind,
        ),
        code,
        unexpected,
        // The raw reason (the launcher's report) — Copy and the log only, never the rendered text (029 FR-018).
        failure?.detail,
      );
    },
    [end, meta, panel, config.flavourLabel],
  );
  // 067 FR-039 — Cancel of the close: a terminal the shutdown had already ended must not stay shown as an open
  // terminal. It goes through the normal `end` path with a clean code, which raises no notice (one condition,
  // one notice: the close's own). An exit that arrives after the cancel is an ordinary exit.
  useEffect(
    () =>
      onAppCloseCancelled(() => {
        if (!endedByShutdown.current) return;
        endedByShutdown.current = false;
        end('', 0, false);
      }),
    [end],
  );
  /**
   * A start failure (029 / #204, FR-001 → FR-003).
   *
   * ══ THE SPLIT ══
   *
   * This used to be `end(message, null, true)` unconditionally — one line, and the whole of #204.
   * `end()` finishes with `clearPanelType`, which strips the panel's `kind` and writes that stripped
   * layout to the store. So a project folder that was briefly renamed away deleted the user's
   * terminal configuration PERMANENTLY: put the folder back, reopen, and the panel is an
   * unconfigured form that never becomes a terminal again.
   *
   * Now the CAUSE decides:
   *
   *   • transient (a folder missing, held, or refused) → keep the panel type, show the failure in
   *     place with Retry and Clear. The configuration survives because nothing was ever wrong with
   *     it — the environment was;
   *   • unsatisfiable or unclassified (a flavour that no longer resolves) → `end()` as before, so
   *     the user can choose again. That arm is deliberately asserted by
   *     `terminal-persistence.e2e.ts:81` and must not change.
   *
   * A failure that ends a RUNNING shell is untouched by this — it arrives via `onExit` (FR-002).
   */
  /**
   * Clear a panel the user no longer wants a terminal in (029 FR-004a) — remembering its settings
   * on the way out.
   *
   * The remembering is not incidental. Before 029, a failed start ran `end()`, which wrote
   * `terminalMemory` and only then cleared the type, so the type-selection form came back
   * PRE-FILLED with the flavour and arguments the user had chosen. Keeping the panel type (FR-001)
   * means `end()` no longer runs on that path — so clearing without this would hand the user an
   * empty form and quietly lose the settings that #204 is about preserving. Measured:
   * `terminalMemory:false` in the layout after the fix, where it had been `true`.
   */
  const clearWithMemory = useCallback(() => {
    ws.setTerminalMemory(panel.id, {
      flavourId: config.flavourId,
      shellArguments: terminalConfig.shellArguments,
      rememberCommand: terminalConfig.rememberCommand,
      rememberDirectory: terminalConfig.rememberDirectory,
      startupCommand: terminalConfig.startupCommand,
    });
    ws.clearPanelType(panel.id);
  }, [ws, panel.id, config.flavourId, terminalConfig]);
  clearWithMemoryRef.current = clearWithMemory;

  const onError = useCallback(
    (message: string, cause?: FailureCause, program?: { id: string; settingKey?: string }) => {
      if (startFailurePreservesPanelType(cause ?? null)) {
        setStartFailure({ message: causeMessage(cause as FailureCause), cause: cause as FailureCause });
        /*
         * 030 US3 (FR-029/FR-038) — AND SAY SO ONCE, FOR THE WHOLE PROJECT.
         *
         * The badge above stays exactly as it is: it is this panel's own statement, and FR-038 says
         * consolidation changes the notice count and nothing else. What it cannot do is tell a user
         * looking at ONE panel that five others are broken too — a project whose root folder went
         * away produces a badge per terminal and, before this, no notice at all, so the user found
         * out by visiting each panel in turn.
         *
         * The cause is passed through rather than re-derived: it is the daemon's, it decided the
         * panel type survives, and it is the key by which the file tree's report of the same absent
         * folder is superseded rather than shown alongside.
         */
        reportPanelFailureRef.current({
          panelId: panel.id,
          message: causeMessage(cause as FailureCause),
          detail: (cause as FailureCause).raw,
          cause: cause as FailureCause,
        });
        setStillStarting(false);
        settleRetry(false); // a retry that landed here did not work (FR-045)
        // Drop the loading skeleton NOW. It renders while `!attached && !giveUpSkeleton`, and
        // `giveUpSkeleton` is a 4000ms delayed flag — a panel that failed to start never attaches,
        // so without this the failure sits under an opaque "loading" cover for four seconds. That is
        // not "presenting the failure in place" (FR-004).
        setAttached(true);
        markTerminalStopped(panel.id);
        return;
      }
      end(message, null, true, undefined, program);
    },
    [end, panel.id, settleRetry],
  );
  const onStillStarting = useCallback(() => {
    setStillStarting(true);
    settleRetry(false); // not open yet — see the note on retryWaiterRef
  }, [settleRetry]);
  const onAttached = useCallback((cwdFallback?: string) => {
    setStillStarting(false);
    setStartFailure(null); // a working attach clears any start failure this panel was showing
    settleRetry(true); // …and it is what a *Try again* was waiting to hear (FR-045)
    /*
     * 029 FR-005b — the terminal started, but NOT where it was asked to.
     *
     * Information, not a failure: the shell is live and nothing was lost, so this never becomes an
     * error notice. But it must not be silent either — a user who left a shell deep in a subtree and
     * finds one at the root, with no explanation, reasonably concludes that remember-my-directory is
     * broken. Naming the folder is the difference between a fallback and a bug.
     */
    setCwdFallback(cwdFallback ?? null);
    setAttached(true); // session live + scrollback replayed — drop the loading skeleton
  }, [settleRetry]);
  const onRetry = useCallback(() => {
    setStillStarting(false);
    // 029 FR-004c: this retries THIS panel and nothing else. No retry-all, and a success here does
    // not cascade into other failed panels — reopening the project is already the bulk path.
    setStartFailure(null);
    setAttempt((n) => n + 1); // re-run the attach effect → reattach (idempotent by reuse)
  }, []);
  /**
   * *Try again* on a START FAILURE — the banner's control and the menu item, one implementation.
   *
   * Differs from {@link onRetry} (the "still starting" badge's retry) in one deliberate way: the
   * start failure is NOT cleared first. 030 FR-045 requires a failed retry to SAY that it failed,
   * and a banner that unmounts the moment the button is pressed cannot report anything about what
   * happened next — it would simply reappear, identical, and the user would be left guessing whether
   * their click did anything at all. So the banner stands, the attach re-runs underneath it, and
   * whichever outcome arrives either clears the condition (and the banner with it) or settles the
   * promise `false` so the banner can say so.
   */
  const retryStart = useCallback((): Promise<boolean> => {
    setStillStarting(false);
    setAttempt((n) => n + 1); // re-run the attach effect → reattach (idempotent by reuse)
    return new Promise<boolean>((resolve) => {
      retryWaiterRef.current?.(false); // a superseded retry is answered, never left hanging
      retryWaiterRef.current = resolve;
    });
  }, []);

  /*
   * 039 US3 (#237) — a terminal that failed because its working directory was unavailable starts
   * itself when that directory comes back.
   *
   * The target is what the terminal ASKED for: its remembered directory when it has one and is set
   * to use it, then the folder it was opened from, then the project root. Watching the resolved
   * fallback would be wrong — 025 FR-030 falls back to the project root when a remembered directory
   * is gone, so a resolved value would point at a directory that never went missing.
   *
   * `retryStart` is deliberately the same callback ↻ Retry uses: FR-041 requires the reconnect to be
   * driven exactly as a start is, and FR-039 requires ↻ to keep working unchanged. One start path,
   * pressed by two things.
   */
  useTerminalReconnect({
    panelId: panel.id,
    projectId: panel.originProjectId,
    target:
      (terminalConfig.rememberDirectory ? panel.terminalMemory?.lastCwd : undefined) ??
      config.startDirectory ??
      projectRoot,
    failure: startFailure?.cause ?? null,
    onRetry: () => {
      void retryStart();
    },
  });

  // A terminal shown while the daemon could not be reached starts, or takes its shell back, once the daemon answers.
  useDaemonReconnect(() => {
    if (startFailureRef.current?.cause.kind === 'daemon-stopped') void retryStart();
  });

  const askPaste = useAskPaste();
  useTerminal({
    panelId: panel.id,
    projectId: panel.originProjectId,
    projectRoot,
    rootless,
    runAsAdmin: config.runAsAdmin === true,
    flavourId: config.flavourId ?? '',
    shellArguments: terminalConfig.shellArguments,
    startupCommand: terminalConfig.startupCommand,
    // 025 FR-028: reopen where this panel was last working, not always at the project root.
    rememberedCwd: terminalConfig.rememberDirectory ? panel.terminalMemory?.lastCwd : undefined,
    // 033 FR-033: the folder this panel was opened from in the tree, persisted on the config so a
    // RESTORED panel restarts there rather than silently sliding back to the project root (B5).
    startDirectory: config.startDirectory,
    container,
    theme: xtermTheme,
    fontFamily: font.family,
    fontSize: effectiveFontSize,
    macOptionIsMeta: appSettings.terminals.macOptionIsMeta,
    // 082 FR-044, FR-046: the multi-line paste prompt, and the setting that turns it off.
    pasteAsk: askPaste,
    shellIntegrationOn: () => linkFlavourRef.current.shellIntegration,
    askBeforeMultiLinePaste: () => appSettings.confirmations.multiLinePaste,
    meta,
    onExit,
    onError,
    onStillStarting,
    onAttached,
    attempt,
    apiRef,
    searchDecorations,
    onSearchCount,
    reserveKey,
    keyCommand,
    // 045 FR-023: the terminal's live working directory, read at hover time rather than captured —
    // a relative path a command printed almost always means the directory that command ran in.
    // FR-142 – FR-144: only where this flavour can REPORT it; otherwise the store holds the stale
    // launch directory, and there is no base directory at all.
    linkBaseDirectory: () =>
      terminalLinkBaseDirectory({
        flavourId: config.flavourId ?? '',
        shellIntegration: linkFlavourRef.current.shellIntegration,
        isWsl: linkFlavourRef.current.isWsl,
        cwd: peekTerminalCwd(panel.id),
      }),
    linkWslFlavour: () => linkFlavourRef.current.isWsl,
    // 045 FR-168: the tooltip's destination is worded from the same open-target preference and live
    // preview routing the follow itself reads, so the terminal's wording never diverges from the editor's.
    linkWording: () => ({
      openTarget,
      previewRegistry: routingRef.current.previewRegistry,
      previewSettings: routingRef.current.previewSettings,
    }),
    linkActions,
    // FR-060 — read through the routing ref, which this render has just refreshed, so the switch
    // applies to the next hover without re-registering the provider against a live shell.
    detectFileLinks: () => detectFileLinksRef.current,
    linkSettings: () => linkSettingsRef.current,
    isActive: () => isActivePanelRef.current,
  });

  /*
   * Register this terminal's focus with the panel-focus registry (012) so keyboard move-focus can
   * route DOM focus into its input surface.
   *
   * ══ TWO THINGS HERE ARE LOAD-BEARING, AND BOTH LOOK LIKE STYLE ══
   *
   * This effect is declared AFTER `useTerminal` and it is gated on `container`. Neither is
   * cosmetic, and getting either wrong makes the registration silently useless — it still
   * registers, `focusPanel` still returns `true`, and the focus still never lands (033 FR-033a).
   *
   *  1. **After `useTerminal`.** Effects run in declaration order, and `apiRef.current` is assigned
   *     inside `useTerminal`'s mount effect (`use-terminal.ts:439-451`). Declared BEFORE it, this
   *     effect hands the registry a callback that reads a null `apiRef` and does nothing.
   *  2. **Gated on `container`.** `container` is `null` on the first render (it arrives via
   *     `ref={setContainer}`), so `useTerminal`'s effect returns early on the first passive flush
   *     and `apiRef` is still null then — declaration order alone would not save it. Registering
   *     only once the container exists means the FIRST registration happens on the flush in which
   *     the terminal was actually built.
   *
   * That matters beyond tidiness because `registerPanelFocus` INVOKES a request parked by
   * `requestPanelFocus` (issue 144) and clears it. A registration made too early spends that
   * one-shot on a callback that cannot deliver — which is exactly how Open In → Terminal's focus
   * fallback (`file-tree.tsx`) was inert.
   */
  useEffect(() => {
    if (!container) return; // no container ⇒ no terminal ⇒ nothing to focus (see 2. above)
    const id = panel.id;
    registerPanelFocus(id, () => apiRef.current?.focus());
    return () => unregisterPanelFocus(id);
  }, [panel.id, container]);

  /*
   * The working directory this terminal could not be opened in (030 FR-040a).
   *
   * The PROJECT ROOT first, because that is "the folder" 029 FR-004 requires a start failure to
   * name and the one whose absence produces this state; a panel with no project root at all (a
   * sub-workspace-owned terminal) falls back to the directory it was last working in. Neither is
   * available for a rootless panel that has never run, and the banner simply omits the line rather
   * than inventing one.
   */
  const startFailurePath = projectRoot ?? panel.terminalMemory?.lastCwd ?? null;
  /**
   * What the banner and the menu's *Copy details* both put on the clipboard (030 FR-042c/FR-052).
   *
   * Assembled ONCE: the banner's control and the menu item are the same command, and building the
   * text twice is how the two come to disagree about a path within a release. `subject` is the
   * PANEL — `Project — Tab — Panel` (FR-022) — rather than the terminal's flavour, because what a
   * reader of a pasted error needs first is which panel on their screen it came from.
   */
  const failureCopy: PanelFailureCopy | null = startFailure
    ? {
        headline: 'This terminal could not be opened',
        subject: panelSubject(place),
        detail: {
          path: startFailurePath ? toDisplayPath(startFailurePath, osName) : undefined,
          // The daemon's OWN words, never rendered (FR-034). For a silenced severity this string
          // exists in exactly two places: the diagnostic log, and whatever Copy puts on the
          // clipboard.
          systemError: startFailure.cause.raw,
        },
      }
    : null;
  const copyToClipboard = useCopyToClipboard();
  copyFailureRef.current = () => {
    if (failureCopy) copyToClipboard(panelFailureText({ ...failureCopy, raisedAt: bannerRaisedAt(panel.id) }), failureCopy.subject);
  };

  return (
    <div className="terminal-panel-wrap" style={{ background: xtermTheme.background }}>
      <div
        className="terminal-panel"
        data-testid={`terminal-${panel.id}`}
        ref={setContainer}
        onContextMenu={onContextMenu}
        // 024 US2: accept a tree drag (its paths are in the shared drag store); a real drop inserts
        // them at the shell cursor. An OS 'Files' drag is not ours — leave it alone.
        onDragOver={(e) => {
          if (getTreeDrag()) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            // State the intent for the window-level re-assert too (see setTreeDropEffect): a
            // terminal takes any tree drag, files and folders alike, as text at the prompt.
            setTreeDropEffect('copy');
          }
        }}
        onDrop={(e) => {
          const drag = getTreeDrag();
          if (!drag) return;
          e.preventDefault();
          insertDroppedPaths(drag.paths);
          clearTreeDrag();
        }}
        style={{ background: xtermTheme.background }}
      />
      {!attached && !giveUpSkeleton && <PanelSkeleton testId={`terminal-skeleton-${panel.id}`} />}
      {/* The one shared find bar (013); renders only while find is open on this panel. */}
      <FindBar panelId={panel.id} />
      {/*
        029 FR-004 — the terminal could not START, and the panel says so IN PLACE rather than
        dissolving into an unconfigured form.

        030 FR-039 — said through the banner EVERY panel type shares. This used to be markup of the
        terminal's own, which the editor's unloadable banner then duplicated in a different shape
        for the same idea. What survives verbatim is everything 029 decided: the two controls, their
        labels (FR-042d), Clear-with-memory's semantics (FR-044), and the folder being named — which
        now reaches the user through the banner's own path line, because per-type wording is confined
        to the headline and "This terminal could not be opened" does not contain it (FR-040a).

        The cause MESSAGE is deliberately not repeated here: the consolidated notice carries the
        cause and the list of panels it defeated (FR-040), and the raw system error is never rendered
        at all (FR-034). 030 US5 gives that error a route the user can take without a notice — the
        banner's own *Copy details*, which is what the pointer sentence now leads with (FR-053).
      */}
      {failureCopy ? (
        <PanelFailureBanner
          panelId={panel.id}
          headline={failureCopy.headline}
          subject={failureCopy.subject}
          detail={failureCopy.detail}
          onRetry={retryStart}
          retryNeedsDaemon
          onCancel={clearWithMemory}
        />
      ) : null}
      {/*
        #779 — the terminal's two other notices draw through the same banner, as rows of the column
        that push the terminal down; they used to float over its top-right corner and hide its output.

        They are still not failures (030 FR-039a): the remembered-cwd fallback reports a SUBSTITUTION
        (the shell is live, and 029 FR-005b wants it informative, dismissible and NOT an error), and
        "still starting" reports PROGRESS on an attach that may yet succeed. So each takes a non-error
        tone and the Decision variant, with no pointer, no Copy details and no Clear panel type. The
        Retry variant does not fit "still starting": it would publish its retry to the panel menu's
        *Try again*, and add Clear panel type and a pointer to a notification nobody raised. Each has
        its own root test id, so neither answers to the start-failure banner's `panel-failure-{id}`.
      */}
      {cwdFallback ? (
        <PanelFailureBanner
          panelId={panel.id}
          testId={`terminal-cwd-fallback-${panel.id}`}
          tone="warning"
          headline={`Started in the project root — "${lastSegment(cwdFallback)}" no longer exists.`}
          subject={panelSubject(place)}
          actions={[{ label: 'Dismiss', type: 'confirm', onClick: () => setCwdFallback(null) }]}
        />
      ) : null}
      {/* Never alongside the failure banner: a retry that overruns its budget would otherwise put a
          second, differently-worded retry control on screen for the same panel. The banner is the
          more specific statement, and it is the one that reports what the retry did. */}
      {stillStarting && !startFailure ? (
        <PanelFailureBanner
          panelId={panel.id}
          testId={`terminal-starting-${panel.id}`}
          tone="info"
          headline="Terminal is still starting…"
          subject={panelSubject(place)}
          actions={[{ label: 'Try again', type: 'confirm', onClick: onRetry, needsDaemon: true }]}
        />
      ) : null}
      {/* #755 — the hovered link's target, bottom-left, above the status bar when it shows. A terminal link takes
          no keyboard focus, so the popup follows the pointer alone. */}
      <LinkTargetPopover panelId={panel.id} hover={linkTarget} statusBar={showStatusBar} />
      {/* 024 US1 (FR-001/001b): the terminal status bar, preference-controlled. The flavour label at the left;
          076's per-panel toggles at the right, each also in the content menu (FR-005). No wrap control (024
          FR-003e stands; 076 dropped #169). */}
      {showStatusBar && (
        <TerminalStatusBar
          panelId={panel.id}
          flavourLabel={config.flavourLabel ?? 'Terminal'}
          toggles={statusToggles}
        />
      )}
    </div>
  );
}
