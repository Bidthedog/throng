import 'reflect-metadata';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, dirname, extname } from 'node:path';
import * as fsPromises from 'node:fs/promises';
import { readFile, stat as statAsync } from 'node:fs/promises';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  app,
  BrowserWindow,
  nativeImage,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  protocol,
  screen,
  session,
  shell,
  webContents,
  type WebContents,
} from 'electron';
import {
  DEFAULT_APP_SETTINGS,
  backupName,
  classifySeededFolder,
  ICON_SET_UPGRADE_VERSION,
  ICON_SETS_README,
  instanceLockName,
  logCaught,
  logExpected,
  parseKeybindings,
  hostTraits,
  programDisabledReason,
  programPlatformOf,
  parseSettingsGuarded,
  // 033 FR-069a — the index is keyed by root, the daemon keys projects by id; this is what makes
  // the two line up (no two projects may share a root, so the map is total).
  normaliseForCompare,
  type LogLevel,
  resolveColour,
  themeBootstrap,
  type AppSettings,
  ZOOM_STEP,
  ZOOM_MIN_LEVEL,
  ZOOM_MAX_LEVEL,
  type IConfigSettings,
  type IConfigStore,
  type IFileWatcher,
  type IFontEnumeration,
  type ShutdownView,
  type IUiSettings,
  type ShippedDefaults,
  type Keybindings,
  type Theme,
  NOT_A_MISSING_FILE,
  SHIPPED_PREVIEW_PROVIDERS,
  binaryProviderClaims,
  parseLaunchFolder,
  providersTurnedOff,
  validateIconSetName,
  websiteRootFor,
  DeferredProgramResolver,
  resolveIpcAddress,
} from '@throng/core';
import type {
  DifferentCopyNotice,
  InstalledVersionNotice,
  IClipboard,
  IFileAttributes,
  IFileManagerRegistration,
  IFileAccessInfo,
  IOsPropertiesDialog,
  ExecutableRule,
  IHostLocality,
  IExecutableProbe,
  IFileSystem,
  IgnoreOracle,
  IForegroundHandoff,
  IOsFileManager,
  ISystemNotifier,
  ITaskbarBadge,
  FocusReport,
  IPathForms,
  IRefusedUriSchemes,
  IShellIntegration,
} from '@throng/core';
import { bindExternalPrograms, createUiContainer, legacyPipeName, uiDefaultPipeName, UI_TYPES } from './composition-root.js';
import {
  DIFFERENT_COPY_NOTICE_CHANNEL,
  DIFFERENT_COPY_READY_CHANNEL,
  INSTALLED_VERSION_NOTICE_CHANNEL,
  INSTALLED_VERSION_READY_CHANNEL,
  INSTALLED_VERSION_RESTART_CHANNEL,
} from './instance-notice-channels.js';
import { createInstalledVersionMonitor } from './installed-version-monitor.js';
import { restartIntoInstalledCopy } from './restart-installed-copy.js';
import { appIcon, APP_ICON_PNG } from './app-icon.js';
import { startOsDrag } from './os-drag.js';
import { makeRealFileKey } from './real-file-key.js';
import { registerLinkUriIpc, registerOpenExternalIpc } from './external-url.js';
import { notifySettingsSubscribers, type SettingsSubscriber } from './settings-subscribers.js';
import { createInAppMoveCallbacks } from './in-app-moves.js';
import { ShippedDefaultsService } from './shipped-defaults-service.js';
import { broadcastToWindows, senderWebContentsId } from './broadcast.js';
import {
  readConfigOnce,
  readConfigPayload,
  settingsToAdopt,
  startConfigWatcher,
  type ConfigPayload,
  type ConfigWatchPolicy,
} from './config-watcher.js';
import { registerConfigWriteIpc, registerConfigManagementIpc, writeConfigPatch } from './config-write-ipc.js';
import { writeOrKeepInMemory } from './external-programs-service.js';
import { registerExternalProgramsIpc } from './external-programs-ipc.js';
import { fileRememberedViews } from './remembered-views-store.js';
import { fileSeenRecord } from './external-programs-seen.js';
import { FileConfigStore } from './config-store.js';
import { openLogsFolder } from './open-logs.js';
import { FontCache } from './font-cache.js';
import { IconSetService } from './icon-set-service.js';
import { IconSetUpgrade } from './icon-set-upgrade.js';
import { ICON_SETS_CHANNELS, registerIconSetsIpc } from './icon-sets-ipc.js';
import { registerWindowControlsIpc, wireWindowMaximizeEvents } from './window-controls-ipc.js';
import { denyRendererWindows } from './window-open-guard.js';
import { installNavigationGuards, installRendererRequestFilter } from './renderer-request-filter.js';
import { createFrameSources, registerFrameSourcesIpc } from './frame-sources.js';
import { createPreviewProtocolHandler, PREVIEW_SCHEME, readPreviewSource } from './preview-protocol.js';
import { PreviewService } from './preview-service.js';
import { previewPurgePredicate, purgeUnloadedPreviews } from './preview-purge.js';
import { heldRecords, walkMovedLayouts } from './moved-layout-walk.js';
import { createPreviewPush, registerPreviewIpc } from './preview-ipc.js';
import { TaskToggleService } from './task-toggle-service.js';
import { CsvGridService } from './csv-grid-service.js';
import { NavigationHistoryService } from './navigation-history-service.js';
import { createHistoryPush, registerNavigationHistoryIpc } from './navigation-history-ipc.js';
import { PanelStateHandoff } from './panel-state-handoff.js';
import { registerPanelStateIpc } from './panel-state-handoff-ipc.js';
import { openInEditorOrPreview } from './open-document-check.js';
// `isPreferencesOpen` is deliberately no longer imported here: its only two uses in this file were
// the app-modal `setEnabled(false)` calls that 021 FR-042 superseded (#263). The LAYERING those
// calls were accidentally providing is now handled app-level inside `preferences-window.ts`.
import { openPreferences, isPreferencesTab, releasePreferencesForShutdown, type PreferencesWindowDeps } from './preferences-window.js';
import { routeProgramDialogToPreferences } from './program-dialog-route.js';
import { buildAppMenu } from './app-menu.js';
import { appMenuRebuilder } from './app-menu-template.js';
import { monitorWindowChrome, routeMonitorMinimise, secondaryWindowChrome } from './window-chrome.js';
import { openAbout, type AboutWindowDeps } from './about-window.js';
import { opensDialogsInWindow } from './in-window-dialogs.js';
import { createDialogRouter } from './in-window-route.js';
import { createInstanceGuard } from './instance-guard.js';
import { DaemonPeerGate, endpointPresence } from './daemon-peer-gate.js';
import { readUiSettings } from './ui-settings.js';
import { installCrashHandlers, startUiDiagnostics, watchWindowHealth } from './diagnostics.js';
import { forwardRendererConsole, registerDiagnosticsLogIpc } from './diagnostics-ipc.js';
import { testPanelThrowEnabled } from './test-panel-throw-seam.js';
import { linkPromptDisabledByHarness } from './link-prompt-seam.js';
import { HELP_SCHEME } from './help-protocol.js';
import { closeHelpWindow, coverHelpGuide, openHelpWindow, type HelpWindowDeps } from './help-window.js';
import { withExternalLinkPrompt } from './external-link-prompt.js';
import { CONSENT_KINDS, askConsent, askToOpenLink, focusLinkPrompt, registerLinkPromptIpc, type LinkPromptDeps } from './link-prompt.js';
import { registerNoticeLogIpc } from './notice-log.js';
import { registerRendererDebugLogIpc } from './renderer-debug-log.js';
import {
  copyExecPath,
  hasUserDataDirSwitch,
  configRootFor,
  instanceDatabasePath,
} from './instance-paths.js';
import { checkoutOfDaemonEntry, createProgramsPush, ensureDaemon, pingDaemon, pushExternalPrograms, resolveDaemonNodeExe } from './daemon-lifecycle.js';
import { frozenDaemonPid, systemFrozenDaemonChecks } from './frozen-daemon.js';
import { fork, spawn } from 'node:child_process';
import { watchChild, watchEventLoopStalls } from '@throng/platform-node';
import { isDevToolsToggle } from './devtools-toggle.js';
import { createMacLifecycle } from './mac-lifecycle.js';
import { openFileHandler } from './open-file.js';
import { refusalPresentation } from './startup-refusal.js';
import { createCommandLineInstallController, createOutcomeRelay, registerCommandLineIpc } from './command-line-install-ipc.js';
import type { DaemonRoster, RosterUiProcess } from '@throng/ipc-contract';
import { RESOURCES_ROSTER_METHOD } from '@throng/ipc-contract';
import { ResourceMonitorHost } from './resource-monitor-host.js';
import { registerResourcesIpc, type ResourcesIpcSurface } from './resources-ipc.js';
import { MONITOR_MIN_SIZE, ResourceMonitorWindow } from './resource-monitor-window.js';
import { wireFloatingLayering, yieldFloatingWindows } from './floating-window-layering.js';
import { retargetThemesIconSet } from './icon-set-themes.js';
import type { DaemonClient } from './daemon-client.js';
import { ElectronDisplayInfo } from './electron-display-info.js';
import { loadWindowState, saveWindowState } from './window-state.js';
import { wireSessionEnd } from './session-end.js';
import { registerGhostIpc, setGhostTheme, disposeGhost } from './ghost-window.js';
import { revealWhenPainted } from './reveal-when-painted.js';
import { loadFirstDocument } from './first-load.js';
import { WindowManager } from './window-manager.js';
import { pickFolder } from './pick-folder.js';
import { FileLinkResolver } from './file-link-resolver.js';
import { registerLinkIpc } from './link-ipc.js';
import { openSubWorkspace, type OpenSubWorkspaceOutcome } from './subworkspace-open.js';
import { NodeFileWatcher } from './node-file-watcher.js';
import { SharedFileWatcher } from './shared-file-watcher.js';
import { changedExclusions, projectWatchLeavesOut, withSearchNeeds } from './project-watch-exclusion.js';
import { TerminalReconnect } from './terminal-reconnect.js';
import { reconnectWatcher } from './reconnect-watcher.js';
import { createAppShellIntegration } from './electron-shell-integration.js';
import { FilesService } from './files-service.js';
import { FileClipboardService } from './file-clipboard.js';
import { finishClosing } from './finish-closing.js';
import { ShutdownDriver, type ShutdownStep } from './shutdown-driver.js';
import { endTerminalsThrough, terminateSteps } from './terminate-steps.js';
import { FormHistoryService } from './form-history-service.js';
import { NotificationStore } from './notification-store.js';
import { createNotificationsEvents, registerNotificationsIpc } from './notifications-ipc.js';
import { PropertiesService } from './properties-service.js';
import { PropertiesListeners } from './properties-listeners.js';
import { onWillQuit } from './exit-flush.js';
import { endHeldProcess } from './end-held-process.js';
import { FirstProjectList } from './first-project-list.js';
import { OpenFolderQueue } from './open-folder-queue.js';
import { TransferService } from './transfer-service.js';
import { createTransferPush, registerTransferIpc } from './transfer-ipc.js';
import { TransferQuitGate } from './transfer-quit-gate.js';
import { resolveThrongHolder } from './throng-holder.js';
import { PanelIdentityRegistry } from './panel-identity.js';
import { ExplorerWatcher } from './explorer-watcher.js';
import { registerFilesIpc } from './files-ipc.js';
import { ProjectFileIndexService } from './project-file-index.js';
import { pushFileIndexUpdate, registerFileIndexIpc } from './file-index-ipc.js';
import { FileSearchService } from './file-search-service.js';
import { pushFileSearchUpdate, registerFileSearchIpc } from './file-search-ipc.js';
import { ReplaceCommitService } from './replace-commit-service.js';
import { EditorService } from './editor-service.js';
import { EditorRecovery } from './editor-recovery.js';
import { EditorCoordinator, type DocumentLifecycleListener } from './editor-coordinator.js';
import { registerEditorIpc } from './editor-ipc.js';
import { registerClipboardIpc } from './clipboard-ipc.js';
import { ElectronPrintEngine } from './electron-print-engine.js';
import { PrintController } from './print-controller.js';
import { registerPrintIpc } from './print-ipc.js';
import { openPrintPreviewWindow } from './print-preview-window.js';
import { PrintPreviewPlacement, PrintPreviewPlacementFile } from './print-preview-placement.js';
import { aboveThrong } from './os-dialog-above.js';
import { OsFileDialogs } from './os-file-dialogs.js';
import { keepAbsoluteSearchPath } from './session-path.js';
import { PrintSettingsStore } from './print-settings-store.js';
import type { ClipboardService } from './clipboard-service.js';
import { startPlatform } from '@throng/platform';
import { createShellDetectionService } from './shell-detection-service.js';
import { DaemonEvents } from './daemon-events.js';
import { raiseWindow } from './window-raise.js';
import { AttentionService, type AttentionWindows } from './attention-service.js';
import { NoticeOs } from './notice-os.js';
import { DaemonSupervisor } from './daemon-supervisor.js';
import { DaemonLinkMonitor } from './daemon-link-monitor.js';
import { registerTerminalIpc } from './terminal-ipc.js';
import { TerminalOutputRoutes } from './terminal-output-routes.js';
import { invokeDaemon } from './daemon-invoke.js';

function resolveFromHere(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

/**
 * The daemon's stamped build id (020, FR-006) — the SAME `dist/BUILD_ID` file the
 * daemon-staleness check reads (daemon-lifecycle). Shown in the About dialog beside
 * the product version so two builds of one version stay distinguishable. Returns
 * 'unknown' when the build was not stamped (a partial tsc-only build).
 */
function readBuildId(buildIdPath: string): string {
  try {
    return readFileSync(buildIdPath, 'utf8').trim() || 'unknown';
  } catch (error) {
    logExpected('main: read build id', 'a partial tsc-only build is not stamped; About shows unknown', error);
    return 'unknown';
  }
}

/**
 * The full AGPL-3.0 licence text for the About dialog (020, FR-003a) — read from the
 * repo-root `LICENSE` in dev, and from the packaged copy at run time. The candidates
 * are tried in order; the licence is never pasted into source. Falls back to a
 * pointer at the canonical URL if no copy is found.
 */
function readLicenseText(candidates: string[]): string {
  for (const path of candidates) {
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      logExpected('main: read licence text', 'only one of the dev and packaged licence locations exists; the next is tried', error);
    }
  }
  return 'Licence text unavailable in this build. See https://www.gnu.org/licenses/agpl-3.0.html';
}

/**
 * The single authoritative product version + author for the About dialog (020, FR-001/003).
 *
 * NOT `app.getVersion()`: running unpackaged (`electron packages/ui/dist/main/main.js`) that
 * returns Electron's OWN version (e.g. 43.0.0), not the product's. The product version lives in
 * exactly one place — the ROOT `package.json` `version` — which electron-builder also injects as
 * the packaged app's manifest, so reading it directly is correct in dev AND when packaged. The
 * copyright holder is that manifest's `author` (kept in one place, not hardcoded in the renderer).
 */
function readProductInfo(candidates: string[]): {
  version: string;
  author: string;
  repoUrl: string;
} {
  for (const path of candidates) {
    try {
      const pkg = JSON.parse(readFileSync(path, 'utf8')) as {
        version?: string;
        author?: unknown;
        repository?: string | { url?: string };
      };
      const author =
        typeof pkg.author === 'string'
          ? pkg.author
          : ((pkg.author as { name?: string } | undefined)?.name ?? '');
      // Canonical https repo URL from package.json `repository` (git+https://x.git -> https://x).
      const rawRepo = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository?.url ?? '');
      const repoUrl = rawRepo
        .replace(/^git\+/, '')
        .replace(/^git:\/\//, 'https://')
        .replace(/\.git$/, '')
        .replace(/#.*$/, '');
      if (pkg.version) return { version: pkg.version, author, repoUrl };
    } catch (error) {
      logExpected('main: read product info', 'only one of the dev and packaged manifest locations exists; the next is tried', error);
    }
  }
  return { version: '0.0.0', author: '', repoUrl: '' };
}

/** One shipped third-party dependency in the About dialog's licence list (020, FR-003a). */
interface ThirdPartyLicence {
  name: string;
  version: string;
  license: string;
  licenseUrl: string;
  projectUrl: string;
  /** The full licence text, for packages vendored rather than installed from npm (069 FR-022). */
  licenseText?: string;
}

/**
 * The third-party licence manifest shown in the About dialog (020, FR-003a) — generated at build
 * time by scripts/generate-licenses.mjs from the shipped runtime dependencies. Read from the UI's
 * built output (dev and packaged). Missing → an empty list rather than a crash.
 */
function readThirdPartyLicences(candidates: string[]): ThirdPartyLicence[] {
  for (const path of candidates) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as ThirdPartyLicence[];
    } catch (error) {
      logExpected('main: read third-party licences', 'only one of the dev and packaged manifest locations exists; the next is tried', error);
    }
  }
  return [];
}

/**
 * First run = the settings document doesn't exist yet. Used to choose between
 * seeding the whole user configuration from the shipped-defaults record (010) and
 * running the startup upgrade against an existing configuration.
 */
async function isFirstRun(store: IConfigStore): Promise<boolean> {
  try {
    await readFile(store.pathOf({ kind: 'settings' }), 'utf8');
    return false;
  } catch (error) {
    logExpected('main: probe first run', 'on first run the settings document does not exist yet', error);
    return true;
  }
}

// Zoom is handled in-process because removing the native menu (below) also
// removed its zoomIn/zoomOut/resetZoom accelerators. setZoomLevel is the single
// source of truth so keyboard, mouse wheel, and middle-click all stay in sync.
// The step and bounds come from the shared @throng/core zoom range (012, DRY) so
// the app-wide global zoom and the per-panel-type zoom behave identically.
function zoomBy(webContents: WebContents, steps: number): void {
  const next = webContents.getZoomLevel() + steps * ZOOM_STEP;
  webContents.setZoomLevel(Math.min(Math.max(next, ZOOM_MIN_LEVEL), ZOOM_MAX_LEVEL));
}

function resetZoom(webContents: WebContents): void {
  webContents.setZoomLevel(0);
}

// Keyboard accelerators (zoom / fullscreen) are resolved in the RENDERER against
// the user's keybindings document (so edits to keybindings.json apply live + across
// sessions, and the keys are real DOM events). The renderer forwards the resulting
// action here over IPC; acting on the sending frame's webContents/window keeps each
// window independent.
// Ctrl+wheel / Ctrl+middle-click zoom the PANEL under the pointer instead (FR-106) and
// never reach this IPC — that dispatch is entirely renderer-side (`workspace/mouse-zoom.ts`).
//
// 046 iterate round 1 (FR-107) added a `throng:zoomLevel` handler here for the cog menu's Zoom
// row's disabled states. 046 iterate round 2 (FR-113) removed that row — its only caller — so the
// handler is removed with it rather than left registered with nothing to invoke it.
function registerZoomIpc(): void {
  ipcMain.on('throng:zoomBy', (event, steps: number) => {
    if (typeof steps === 'number' && Number.isFinite(steps)) {
      zoomBy(event.sender, steps);
    }
  });
  ipcMain.on('throng:zoomReset', (event) => {
    resetZoom(event.sender);
  });
  ipcMain.on('throng:fullscreenToggle', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) window.setFullScreen(!window.isFullScreen());
  });
}

// Floor: both side panes auto-collapse to their rails (32 each) when the window is
// too narrow for them, so the hard minimum only needs the two rails + the workspace
// minimum (480). Works comfortably at half a 1920 screen (one pane stays expanded).
const MIN_WIDTH = 600;
// Tall enough that the left pane's three panels (Projects 120 + Sub-workspaces 160
// + Terminals 160 mins) always fit above the status bar without any going below
// its minimum.
const MIN_HEIGHT = 560;

/** Compute the initial window options from saved geometry (clamped to a visible
 *  display, FR-028/047) or the configured defaults. */
function initialWindowOptions(
  settings: IUiSettings,
  displayInfo: ElectronDisplayInfo,
  statePath: string,
): Electron.BrowserWindowConstructorOptions {
  const saved = loadWindowState(statePath);
  if (saved) {
    const bounds = displayInfo.clampToVisible({
      x: saved.x,
      y: saved.y,
      width: Math.max(saved.width, MIN_WIDTH),
      height: Math.max(saved.height, MIN_HEIGHT),
    }, { minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT });
    return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
  }
  // First run (no saved geometry): centre on the PRIMARY display so the window is
  // never placed on a secondary/absent monitor where the user can't find it
  // (multi-monitor "the app does nothing" fix).
  const centred = displayInfo.centerOnPrimary(settings.window.width, settings.window.height);
  return { x: centred.x, y: centred.y, width: centred.width, height: centred.height };
}

async function createMainWindow(
  settings: IUiSettings,
  displayInfo: ElectronDisplayInfo,
  statePath: string,
  backgroundColor: string,
  shellIntegration: IShellIntegration,
): Promise<BrowserWindow> {
  const saved = loadWindowState(statePath);
  const window = new BrowserWindow({
    ...initialWindowOptions(settings, displayInfo, statePath),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    // Suffix-form brand (US9/FR-033). The renderer overwrites this with the live
    // `<project · context> — throng` once mounted; this is only the pre-content title.
    title: 'No project — throng',
    icon: appIcon(),
    // The saved theme's app background, so the window never flashes a hardcoded
    // dark before the themed content paints (issue 132).
    backgroundColor,
    // Create HIDDEN and reveal only once the renderer has painted its first (already-themed) frame
    // — see `revealWhenPainted`. Without this a frameless window on Windows shows an EMPTY BLACK frame
    // before any paint, on every theme: the whole-window flash of issue 132 that the token paint and
    // colour-scheme work could not touch (the content was themed; the WINDOW was visible before it had
    // painted anything at all).
    show: false,
    // The application draws its own full-width title bar + window controls (007,
    // FR-001/002); there is no OS-drawn title bar in addition.
    ...platform.windowChrome(), // 070 FR-026: frameless, or macOS's hidden title bar with its lights
    webPreferences: {
      preload: resolveFromHere('../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  wireWindowMaximizeEvents(window);
  /*
   * DevTools, in a DEV instance only (028 follow-up).
   *
   * throng draws its own title bar, so there is no View menu and no F12 — which left a developer
   * running from source with no way to inspect the renderer at all. That turned every diagnostic
   * question into "paste this into DevTools" / "I can't", and a defect that reproduces only on one
   * machine cannot be diagnosed without reading state on that machine.
   *
   * Guarded by `isDevInstance`, so a packaged build is unchanged.
   */
  if (isDevInstance) {
    window.webContents.on('before-input-event', (event, input) => {
      // F12, or the primary modifier + Shift + I: Cmd on macOS (070 research R21).
      if (!isDevToolsToggle(input, hostTraits().os)) return;
      event.preventDefault();
      if (window.webContents.isDevToolsOpened()) window.webContents.closeDevTools();
      else window.webContents.openDevTools({ mode: 'detach' });
    });
  }
  denyRendererWindows(window.webContents, shellIntegration); // 024 US7: no in-app browser windows (FR-019b)
  /*
   * NOTHING IS DISABLED HERE (#263).
   *
   * This used to read `if (isPreferencesOpen()) window.setEnabled(false)` — 007's app-modality,
   * applied to windows born while Preferences happened to be open. Spec 021 FR-042 reversed that:
   * "The Preferences window MUST be non-modal: opening it MUST NOT disable any other window…
   * (Supersedes the app-modal setEnabled(false) behaviour of 007 FR-013/FR-014.)"
   *
   * `preferences-window.ts` was updated and says so; these creation paths were missed. The result
   * was an app that was non-modal for every window that already existed and app-modal for every
   * window created afterwards — so a sub-workspace opened while Preferences was up painted and
   * accepted nothing.
   *
   * There is deliberately no re-enable to pair with this. The disable was never half of an
   * open/close pairing, which is why closing Preferences left such a window permanently dead
   * (#263's "bug 2"). A window that is never disabled needs nothing to undo it.
   */
  if (saved?.maximized) window.maximize();
  revealWhenPainted(window);

  // Persist window geometry on close so size + position are restored (FR-047).
  window.on('close', () => {
    const bounds = window.getNormalBounds();
    saveWindowState(statePath, { ...bounds, maximized: window.isMaximized() });
  });

  await loadFirstDocument(window.webContents, () =>
    window.loadFile(resolveFromHere('../renderer/index.html'), { query: rendererQuery() }),
  );
  return window;
}

/**
 * Extra query values every window's renderer receives, currently only a test seam.
 *
 * `THRONG_AUTOSAVE_DEBOUNCE_MS` overrides the renderer's layout-autosave debounce. It exists for
 * ONE test — `terminate-all-drain`'s C6 case (#245) — and it is the difference between that test
 * measuring the drain and merely timing the machine.
 *
 * C6 asserts that closing the main window drains a sub-workspace's PENDING layout write. That is
 * only a claim about the drain if the child has not already saved the write by itself, and the
 * child's own 400ms debounce is racing the close. The test used to prove non-vacuity by asserting
 * the child window died within 400 wall-clock milliseconds — which fails on a busy machine while
 * the product is perfectly healthy (measured at 948ms and 543ms), and which cannot tell a slow box
 * from a broken drain.
 *
 * Setting the debounce far beyond any teardown makes it STRUCTURALLY impossible for the child to
 * have saved by itself, so the guard stops being a measurement and becomes a fact. It also makes
 * the test strictly stronger: with nothing able to self-save, the drain is the only thing that can
 * produce the write at all.
 *
 * The renderer reads this from the URL because that is already how it receives per-window identity
 * (`?sw=<id>`), and env-gated seams of exactly this shape already ship — `THRONG_ATTACH_TIMEOUT_MS`
 * and `THRONG_ATTACH_DELAY_MS` do the same job for the attach path. Unset in every real run, where
 * the renderer falls back to its own default.
 */
function rendererQuery(): Record<string, string> {
  const autosaveMs = process.env.THRONG_AUTOSAVE_DEBOUNCE_MS;
  return { ...(autosaveMs ? { autosaveMs } : {}), ...toastQuery() };
}

/**
 * 068 research D11 — the E2E harness's toast duration (`THRONG_E2E_TOAST_MS`), passed to every window
 * as `?toastMs=`. Only the harness sets it, so a real run gets `{}` and the user's setting governs.
 */
function toastQuery(): Record<string, string> {
  const toastMs = process.env.THRONG_E2E_TOAST_MS;
  const toastHold = process.env.THRONG_E2E_TOAST_HOLD;
  return { ...(toastMs ? { toastMs } : {}), ...(toastHold === 'off' ? { toastHold } : {}) };
}

/**
 * The query only the Preferences window receives (056 FR-016, research R10).
 *
 * Preferences sections start folded for a real user. `THRONG_PREFS_SECTIONS_OPEN=1` opens them, as before
 * FR-016, so the ~20 E2E specs that drive rows inside sections need no edit apiece; the harness sets it and
 * nothing else does, so a real run gets `{}`. It is a separate function from {@link rendererQuery} on
 * purpose: that one feeds EVERY window, and the main window and sub-workspaces have no fold state to seed.
 * Main reads the environment here and nowhere else (Principle X); the renderer sees only `foldDefault`.
 */
function prefsQuery(): Record<string, string> {
  return { ...(process.env.THRONG_PREFS_SECTIONS_OPEN === '1' ? { foldDefault: 'open' } : {}), ...toastQuery() };
}

/**
 * Create a detached sub-workspace window (US7 / FR-013, Constitution XI). The
 * sub-workspace id is carried in the loaded URL's query (`?sw=<id>`); the renderer
 * reads it and mounts the sub-workspace variant (reusing the workspace renderer).
 * Per-window bounds persistence + off-display clamp land in a later slice (T079);
 * for now it opens at a sensible default size.
 */
interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function createSubWorkspaceWindow(
  id: string,
  backgroundColor: string,
  shellIntegration: IShellIntegration,
  bounds?: WindowBounds,
): BrowserWindow {
  const window = new BrowserWindow({
    ...(bounds ?? { width: 900, height: 640 }),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: 'Sub-workspace — throng',
    icon: appIcon(),
    // The saved theme's app background — no dark flash before the content paints (issue 132).
    backgroundColor,
    // Hidden until painted, so it never flashes an empty black frame on open (issue 132).
    show: false,
    // Sub-workspace windows share the custom title bar (007, FR-007) — no OS frame.
    ...platform.windowChrome(), // 070 FR-026: frameless, or macOS's hidden title bar with its lights
    webPreferences: {
      preload: resolveFromHere('../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  wireWindowMaximizeEvents(window);
  denyRendererWindows(window.webContents, shellIntegration); // 024 US7: no in-app browser windows (FR-019b)
  // No `setEnabled(false)` here either — same reason as the main window path above (#263).
  // 021 FR-042 supersedes 007's app-modality, and a sub-workspace is exactly the window the old
  // behaviour stranded.
  //
  // Layering is NOT wired here. It is app-level, inside `preferences-window.ts`: a per-window hook
  // would have to be remembered for every window kind added later, which is precisely the omission
  // that produced #263.
  revealWhenPainted(window);
  void window.loadFile(resolveFromHere('../renderer/index.html'), {
    query: { sw: id, ...rendererQuery() },
  });
  return window;
}

// Name the app "throng" BEFORE any getPath('userData') / single-instance call, so
// Electron's per-user data (recovery temps, window state) lives in %APPDATA%\throng
// — alongside the daemon's throng.db — instead of the dev-default %APPDATA%\Electron.
app.setName('throng');
// 057 FR-039: Windows shows a toast and a taskbar overlay only for an app with an identity, and
// without one the toast is attributed to Electron (or dropped). Set before any notification.
// The identity is Windows' own idea (062).
if (process.platform === 'win32') app.setAppUserModelId('com.throng.throng');

/*
 * The `throng-preview:` scheme (044, contracts/preview-ipc.md §4) — registered at MODULE TOP LEVEL
 * because Electron accepts `registerSchemesAsPrivileged` only before `app.ready`, and only once. It
 * is handled with `protocol.handle` inside `whenReady` below.
 *
 * Each privilege is a choice, not a copy of a sample:
 *
 * - `standard: true` — parse its URLs like `https:` (host, path, relative resolution, dot segments
 *   collapsed), so `asset` and `source` are hosts and a path cannot smuggle a second authority in.
 * - `secure: true` — a secure context, so an image served from it in the renderer's `file:` page is
 *   never treated as mixed content.
 * - `supportFetchAPI: false` — no `fetch()` of preview bytes from a document. `<img>` is the only
 *   consumer the asset route has, and the CSP names it only under `img-src`.
 * - `corsEnabled: false` — no cross-origin reads of these responses from script.
 * - `stream: true` — the source route can hand a binary provider's media to a streaming element.
 * - NO `bypassCSP` — the renderer's CSP must still govern this scheme; that is Layer 3's whole point.
 */
protocol.registerSchemesAsPrivileged([
  {
    scheme: PREVIEW_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false, stream: true },
  },
  // 080 FR-049, FR-050 — the guide shipped with the app, read-only, handled only on the Help window's own session
  // (`help-window.ts`). `supportFetchAPI` because the guide's search (Pagefind) fetches its index and WebAssembly;
  // no `bypassCSP`: every response carries the guide's own policy, which allows nothing remote.
  {
    scheme: HELP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true },
  },
]);

/*
 * 044 — every renderer document refuses to navigate away from itself (contracts/security-policy.md,
 * "Navigation guard"). Installed ONCE, here, on `web-contents-created` rather than at each window's
 * creation site, so a window kind added later cannot miss it (the omission #263 was). Module top level
 * because the listener must exist before the first window does.
 */
installNavigationGuards(app);

/**
 * 062: the platform comes first, because everything below reads a path, a pipe or a folder through it.
 * An unsupported platform throws here, with its name, rather than running on another platform's rules (FR-050).
 */
const programs = new DeferredProgramResolver();
const platform = startPlatform(process.platform, programs);
/** Before anything opens an item with the OS. */
const sessionPath = keepAbsoluteSearchPath(process.env, process.platform);
const startupRefusal = platform.startupRefusal();
if (startupRefusal !== null) {
  // FR-019. Normally the preflight says this first: Electron itself aborts as root before any of this runs.
  // 070 FR-007: a refusal raised through the package check's test seam is logged, not shown in a modal nobody answers.
  if (refusalPresentation(process.env) === 'dialog') dialog.showErrorBox('throng', startupRefusal);
  else console.error(`[throng-ui] startup refused: ${startupRefusal}`);
  app.exit(1);
}

/**
 * userData is the platform's data folder, which is not always Electron's default: on Linux that default is
 * `~/.config`, and the database belongs in `~/.local/share` (062 FR-013).
 *
 * Dev-instance isolation: an UNPACKAGED run develops throng while a PACKAGED throng is
 * installed and in daily use on the same account, so it keeps its own userData, config root,
 * database and daemon pipe (see `instance-paths.ts` for why the pipe matters most).
 *
 * This runs BEFORE the single-instance lock — which Electron keys to the userData directory —
 * so the two instances neither block nor adopt each other. A launch that supplied its own
 * `--user-data-dir` (the E2E harness) is left exactly as it asked.
 */
const isDevInstance = !app.isPackaged;
if (!hasUserDataDirSwitch(process.argv)) {
  const userData = platform.userDirectories().dataDir(isDevInstance);
  platform.userDirectories().prepare(userData);
  app.setPath('userData', userData);
}

/**
 * Durable diagnostics (#123), started BEFORE anything else can fail.
 *
 * Everything below this line — the container, the daemon, the window — can throw, and until now a
 * throw at any of those points on an installed build produced silence: no console to print to, no
 * crash report, nothing in the machine's event log (Electron's own Crashpad suppresses that). This
 * is deliberately the earliest thing that happens after the data directory is known, so the log
 * exists before there is anything worth writing to it.
 *
 * The level starts at the shipped default and is raised or lowered once settings have been read
 * (below): configuration cannot be consulted before the store exists, and a startup failure BEFORE
 * that point is exactly the failure we most need recorded.
 */
/**
 * The configured log level, read straight from the settings document.
 *
 * The config STORE is built inside `whenReady`, long after the first thing worth logging; and the
 * daemon is spawned before it too. Reading the one field synchronously here means the earliest
 * startup line — and the daemon's very first line — already honour what the user asked for, rather
 * than logging at the default until the store catches up. Best-effort by construction: a missing or
 * malformed file simply yields the default, which is what the store would have produced anyway.
 */
function configuredDiagnostics(): AppSettings['diagnostics'] {
  try {
    const root = configRootFor(platform.userDirectories(), isDevInstance, process.env);
    const raw = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as unknown;
    // Guarded (031, #227): this runs before the config store exists, so it corrects IN MEMORY and
    // writes nothing. A hand-set 0 KB rotation cap would otherwise rotate the log on every line,
    // for the whole of startup — the earliest window, and the one hardest to diagnose afterwards.
    return parseSettingsGuarded(raw).value.diagnostics;
  } catch (error) {
    logExpected('main: read startup diagnostics settings', 'settings.json is absent on first run and may be malformed by hand; defaults apply', error);
    return DEFAULT_APP_SETTINGS.diagnostics;
  }
}
const startupDiagnostics = configuredDiagnostics();

/**
 * 062 FR-028: what reads this switch later agrees with the backend `npm run start:ui` chose on the real command line,
 * since Chromium chooses before this file runs. So this cannot wait for the config store. A missing or malformed file
 * yields the default, which is what the store would have produced anyway.
 */
function configuredNativeWayland(): boolean {
  try {
    const root = configRootFor(platform.userDirectories(), isDevInstance, process.env);
    return parseSettingsGuarded(JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as unknown).value.window
      .nativeWayland;
  } catch (error) {
    logExpected('main: read native Wayland setting', 'settings.json is absent on first run and may be malformed by hand; the default applies', error);
    return DEFAULT_APP_SETTINGS.window.nativeWayland;
  }
}
for (const [name, value] of platform.displaySwitches(configuredNativeWayland())) {
  app.commandLine.appendSwitch(name, value);
}
const startupLogLevel: LogLevel = startupDiagnostics.logLevel;

/*
 * A `.asar` in a project is a file like any other. throng ships unpacked (`asar: false`), so Electron's archive
 * handling in `fs` only ever meets the user's files, and its `statSync` answers `null` for one it cannot open. Node's
 * recursive watcher on Linux reads that as a stat, in a callback nothing here can catch, and UI main crashed.
 */
process.noAsar = true;

/** The product version (020 FR-001) — for the startup log, and the instance guard's launch message. */
const startupVersion = readProductInfo([
  resolveFromHere('../../../../package.json'),
  join(app.getAppPath(), 'package.json'),
]).version;

// 070 R5: macOS keeps logs in ~/Library/Logs, where Console.app finds them. A launch that chose its own
// --user-data-dir (the E2E harness) keeps them inside it, as everywhere else.
const platformLogDir = hasUserDataDirSwitch(process.argv) ? undefined : platform.userDirectories().logDir?.(isDevInstance);
const diagnostics = startUiDiagnostics({
  level: startupLogLevel,
  retention: {
    maxFileBytes: startupDiagnostics.maxFileBytes,
    keepDays: startupDiagnostics.keepDays,
    maxTotalBytes: startupDiagnostics.maxTotalBytes,
  },
  userDataDir: app.getPath('userData'),
  ...(platformLogDir ? { logDir: platformLogDir } : {}),
  version: startupVersion,
  buildId: readBuildId(resolveFromHere('../../../daemon/dist/BUILD_ID')),
});
diagnostics.log.attachConsole();
diagnostics.log.info(
  `throng starting — pid ${process.pid}, packaged=${app.isPackaged}, data=${app.getPath('userData')}`,
);
installCrashHandlers(diagnostics, app);
// #860: a blocked main loop makes daemon calls time out too; the log says when and for how long.
watchEventLoopStalls({ warn: (message) => diagnostics.log.warn(message) });
// 066 FR-005 — every window, whoever opens it: its hangs, preload and first-load failures are fatal
// records, and its console reaches main.log as component `renderer` (the backstop, research R1).
app.on('browser-window-created', (_event, win) => {
  watchWindowHealth(diagnostics, win, `#${win.id}`);
  forwardRendererConsole(diagnostics, win.webContents);
});
// 066 T026 — the dev seam that makes every panel body throw; inert in a packaged build.
const testPanelThrow = testPanelThrowEnabled(process.env, app.isPackaged);
// A clean quit is recorded too, and that is the point: without it a log that simply STOPS is
// ambiguous — the user closed the app, or it vanished. One line tells the two apart.
app.on('before-quit', () => diagnostics.log.info('throng quitting (requested)'));
process.on('exit', () => diagnostics.log.close());

/**
 * The windows that can answer the shutdown drain (019 FR-010, issue #86) — by webContents id.
 *
 * A renderer announces itself the instant it registers the drain handler, at its entry point.
 * REGISTERED AT MODULE SCOPE, and this is load-bearing rather than tidy: a listener installed
 * next to the drain itself is installed AFTER `createMainWindow`, and the main window's
 * announcement — sent while that very `await` is loading its renderer — arrives before anyone
 * is listening and is dropped forever. Measured: the main window then answered no drain at all,
 * and the layout tests this feature exists for went red while every other window stayed green.
 * The listener must exist before a window can, and only module scope guarantees that.
 */
const drainableWindows = new Set<number>();
ipcMain.on('throng:appClose:drainReady', (event) => {
  const contents = event.sender;
  if (drainableWindows.has(contents.id)) return; // a reload re-announces; one entry, one cleanup
  drainableWindows.add(contents.id);
  contents.once('destroyed', () => drainableWindows.delete(contents.id));
});

/**
 * The main window, once it exists — where a launch of another copy is reported (058 FR-018). Set
 * after `createMainWindow`; until then a second launch has nothing to bring forward.
 */
let instanceMainWindow: BrowserWindow | undefined;

/**
 * The different-copy notice's delivery (058 FR-018, D5a). The main window's renderer announces when
 * it is listening (`DIFFERENT_COPY_READY_CHANNEL`); a launch that arrives before that — during
 * startup, or across a reload — is held and delivered on the announcement, rather than sent into a
 * window that would drop it. Only the latest is held: the notice shows one launched copy, the last.
 * Registered at module scope for the reason `drainReady` is, above.
 */
let differentCopyListener: WebContents | undefined;
let pendingDifferentCopy: DifferentCopyNotice | undefined;
ipcMain.on(DIFFERENT_COPY_READY_CHANNEL, (event) => {
  const contents = event.sender;
  differentCopyListener = contents;
  contents.once('destroyed', () => {
    if (differentCopyListener === contents) differentCopyListener = undefined;
  });
  if (pendingDifferentCopy) {
    contents.send(DIFFERENT_COPY_NOTICE_CHANNEL, pendingDifferentCopy);
    pendingDifferentCopy = undefined;
  }
});
function showDifferentCopyNotice(notice: DifferentCopyNotice): void {
  if (differentCopyListener && !differentCopyListener.isDestroyed()) {
    differentCopyListener.send(DIFFERENT_COPY_NOTICE_CHANNEL, notice);
  } else {
    pendingDifferentCopy = notice;
  }
}

/**
 * 063 FR-010 — the package on disk against this running copy, delivered as the different-copy notice is: held until
 * the main window says it is listening. Asked on focus, which is when the user is looking, and once a minute for a
 * window left in view. Registered at module scope for the reason the different-copy listener is.
 */
const installedVersion = platform.installedVersion(process.execPath);
let installedVersionListener: WebContents | undefined;
let pendingInstalledVersion: InstalledVersionNotice | undefined;
const installedVersionMonitor = createInstalledVersionMonitor({
  runningVersion: startupVersion,
  probe: installedVersion,
  show: (notice) => {
    if (installedVersionListener && !installedVersionListener.isDestroyed()) {
      installedVersionListener.send(INSTALLED_VERSION_NOTICE_CHANNEL, notice);
    } else {
      pendingInstalledVersion = notice;
    }
  },
});
ipcMain.on(INSTALLED_VERSION_READY_CHANNEL, (event) => {
  const contents = event.sender;
  installedVersionListener = contents;
  contents.once('destroyed', () => {
    if (installedVersionListener === contents) installedVersionListener = undefined;
  });
  if (pendingInstalledVersion) {
    contents.send(INSTALLED_VERSION_NOTICE_CHANNEL, pendingInstalledVersion);
    pendingInstalledVersion = undefined;
  }
  installedVersionMonitor.check();
});
ipcMain.on(INSTALLED_VERSION_RESTART_CHANNEL, () => {
  const copy = installedVersion.installed();
  if (!copy) return;
  restartIntoInstalledCopy(copy, {
    platform: process.platform,
    pid: process.pid,
    env: process.env,
    sessionPath,
    relaunch: (launcher) => app.relaunch({ execPath: launcher, args: [] }),
    quit: () => app.quit(),
    spawnDetached: (file, args) => {
      const child = spawn(file, [...args], { detached: true, stdio: 'ignore', env: { ...process.env, ...sessionPath } });
      watchChild(child, {
        name: 'installed-version restart',
        longLived: false,
        log: (level, message) => diagnostics.log.log(level, message),
      });
      return child;
    },
    log: (line) => diagnostics.log.warn(line),
    programs: (id) => programs.resolve(id),
  });
});
app.on('browser-window-focus', () => installedVersionMonitor.check());
setInterval(() => installedVersionMonitor.check(), 60_000).unref();

/** Bring the main window forward for a second launch: restore, onto a visible display, show, focus. */
/**
 * End a daemon whose process is there and does not answer (#860 hand test), and wait until it has gone, so the daemon
 * started next finds its endpoint free. A stopped process does not see a polite signal until it runs again, so it is
 * killed outright. Waits at most two seconds; the restart reports it if the endpoint is still held.
 */
async function endHungDaemon(pid: number): Promise<void> {
  try {
    process.kill(pid, 'SIGKILL');
    console.warn(`daemon-link: ended daemon ${String(pid)}, which was not answering, to restart it`);
  } catch (error) {
    logExpected('daemon-link: end the daemon that was not answering', 'it had already gone', error);
    return;
  }
  for (let waited = 0; waited < 2000; waited += 50) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      logExpected('daemon-link: wait for the ended daemon to go', 'it has gone, which is what this waits for', error);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function bringMainWindowForward(): void {
  const existing =
    instanceMainWindow && !instanceMainWindow.isDestroyed() ? instanceMainWindow : BrowserWindow.getAllWindows()[0];
  if (!existing) return;
  // Recover a window the user "lost" — e.g. left on a now-disconnected monitor: move it onto a
  // visible display before focusing, so a second launch un-hides it rather than silently doing nothing.
  // The same raise an attention notification's click uses (057, window-raise.ts).
  raiseWindow(existing, new ElectronDisplayInfo(() => screen.getAllDisplays()), { minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT });
}

/*
 * One running throng per user (058 FR-018, FR-018b; contracts/instance-lock.md). A second launch —
 * of this copy or any other, whatever switches it carries — brings this window forward and exits,
 * rather than starting a rival instance that would fracture project/terminal ownership.
 *
 * Here, after the dev-userData redirection (the guard's primary path takes Electron's lock, which is
 * keyed to userData) and before `app.whenReady()`. The lock is derived from the daemon's namespace,
 * so a dev build or a test run — each in its own namespace — never meets the installed copy's lock
 * (FR-018a). Top-level await: the pipe's `listen` is asynchronous, and nothing below may run in a
 * launch that is about to quit.
 */
/** This instance's UI settings — resolved ONCE: the lock below and the container share its `pipeName`. */
const instanceUiSettings = readUiSettings(process.env, uiDefaultPipeName(isDevInstance));
/** 067 FR-022: the folder this launch names, resolved against this process's own shell (FR-023). */
const launchFolder = parseLaunchFolder(process.argv, process.cwd(), app.isPackaged);
/** The window folder requests go to; module scope because the queue exists before any window does. */
let openFolderWindow: BrowserWindow | null = null;
async function describeOpenFolderPath(absPath: string): Promise<'folder' | 'file' | 'missing'> {
  try {
    return (await statAsync(absPath)).isDirectory() ? 'folder' : 'file';
  } catch (error) {
    logExpected('main: describe a folder opened from outside', 'a path that does not exist is reported to the user by name', error);
    return 'missing';
  }
}
/** Folders asked for from outside throng; delivered once the main window's renderer is ready (research D6). */
const openFolderRequests = new OpenFolderQueue((absPath) => {
  void describeOpenFolderPath(absPath).then((kind) =>
    openFolderWindow?.webContents.send('throng:openFolder:request', { absPath, kind }),
  );
});
if (launchFolder) openFolderRequests.push(launchFolder);
ipcMain.on('throng:openFolder:ready', () => openFolderRequests.ready());
/*
 * 070 FR-024 (research R19): a folder dropped on the Dock icon or opened with Finder's Open With. Registered here,
 * before `ready`, because the event that launched throng arrives before it. macOS only emits it; elsewhere it is inert.
 */
app.on(
  'open-file',
  openFileHandler({
    kindOf: (absPath) => {
      try {
        return statSync(absPath).isDirectory() ? 'folder' : 'file';
      } catch (error) {
        logExpected('main: open-file', 'a path macOS hands over can be gone by now; it is reported as missing', error);
        return 'missing';
      }
    },
    push: (absPath) => openFolderRequests.push(absPath),
    bringForward: () => bringMainWindowForward(),
  }),
);

const instanceGuard = createInstanceGuard({
  // 082 FR-026, FR-027: the lock endpoint is owner-only, and a holder that is not this account's is sent nothing.
  security: platform.endpointSecurity(),
  lockName: instanceLockName(instanceUiSettings.pipeName),
  // The portable build's execPath is a per-launch temp folder; this names the user's copy (review A3).
  self: { execPath: copyExecPath(process.execPath, process.env), version: startupVersion },
  folder: launchFolder,
  legacyLock: {
    request: () => app.requestSingleInstanceLock(),
    onSecondInstance: (listener) => app.on('second-instance', (_event, argv) => listener(argv)),
  },
  bringForward: (launch) => {
    bringMainWindowForward();
    if (launch.folder) openFolderRequests.push(launch.folder);
  },
  showDifferentCopyNotice,
  log: (message) => diagnostics.log.info(message),
});
const instanceRole = await instanceGuard.acquire();
const isPrimaryInstance = instanceRole === 'primary';
if (instanceRole === 'yields-to-legacy') {
  diagnostics.log.info('an older throng is already running for this user; it brings itself forward');
  app.quit();
} else if (instanceRole === 'secondary') {
  // The guard has already logged what happened to the launch message, truthfully.
  app.quit();
} else if (instanceRole === 'unreachable') {
  /*
   * Review A1 — the running throng was started as administrator, and a normal launch may not reach
   * it, so nothing came forward. Still no second instance (constitution, Single instance), but the
   * user is told why nothing happened, from this process, before it exits. Says what is wrong and
   * what resolves it — not merely what may not be done.
   */
  void app.whenReady().then(async () => {
    await dialog.showMessageBox({
      type: 'info',
      title: 'throng',
      message: launchFolder ? `throng could not open ${launchFolder}.` : 'throng could not reach its own background component.',
      // 082 FR-029: the condition is that the running throng could not be reached, not a claim about who runs it.
      detail: launchFolder
        ? 'throng could not reach the copy that is already running. Open the folder from that window, or close it and try again.'
        : 'Switch to the running throng window, or close it to open throng from here.',
      buttons: ['OK'],
    });
    app.quit();
  });
}

if (isPrimaryInstance)
  app.whenReady().then(async () => {
  // Clear Electron's auto-generated File/Edit/View bar up front. The real
  // application menu — a single Help → About throng item (020, FR-003) — is built
  // and set below, once its dependencies (the resolved paths + main window) exist.
  Menu.setApplicationMenu(null);

  const container = createUiContainer(instanceUiSettings, programs);
  const settings = container.get<IUiSettings>(UI_TYPES.UiSettings);
  const daemonClient = container.get<DaemonClient>(UI_TYPES.DaemonClient);
  // #932: every reveal, folder, file and save dialog asks this first, so all of them follow one file manager.
  const osFileManager = container.get<IOsFileManager>(UI_TYPES.OsFileManager);
  const fileDialogs = new OsFileDialogs<BrowserWindow>({
    fileManager: osFileManager,
    windowsAreX11: app.commandLine.getSwitchValue('ozone-platform') === 'x11',
    electron: {
      open: (owner, options) =>
        owner ? dialog.showOpenDialog(owner, options as Electron.OpenDialogOptions) : dialog.showOpenDialog(options as Electron.OpenDialogOptions),
      save: (owner, options) =>
        owner ? dialog.showSaveDialog(owner, options as Electron.SaveDialogOptions) : dialog.showSaveDialog(options as Electron.SaveDialogOptions),
    },
  });

  // Say where a dev instance is keeping its data. Silent isolation is worse than none: the
  // whole point is being able to SEE that this run is not touching the installed app's store.
  if (isDevInstance) {
    console.info(
      '[throng-ui] dev instance — data:',
      app.getPath('userData'),
      '| config:',
      container.get<IConfigSettings>(UI_TYPES.ConfigSettings).configRoot,
      '| pipe:',
      settings.pipeName,
    );
  }

  // Persistent detached daemon (US3): connect to a running daemon or spawn one and
  // wait until it is ready — BEFORE the window loads, so the first RPC/terminal
  // call finds it up. Detached + unref'd, it outlives this UI (Principle III: open
  // terminals keep running). A failure here is non-fatal: the app still runs and
  // getDaemonStatus will report unavailable.
  // The product version (020 FR-001): the About dialog shows it, and the daemon's crash report
  // records it (THRONG_VERSION below).
  const productInfo = readProductInfo([
    resolveFromHere('../../../../package.json'),
    join(app.getAppPath(), 'package.json'),
  ]);
  /*
   * HOW THIS APP SPAWNS ITS DAEMON — stated ONCE (029 / Principle X).
   *
   * There are two callers: startup, and the status-bar restart 029 added. The restart began life as
   * a copy of this literal that had quietly lost `logDir` and the whole `env` block, so a daemon the
   * user restarted from the new control came back with `terminals.commandPollMs` silently inert,
   * default log level and rotation, and its diagnostics landing somewhere other than beside the UI's.
   * Nothing reported any of it. One function, so the two can never differ again.
   */
  const peerGate = container.get<DaemonPeerGate>(UI_TYPES.DaemonPeerGate);
  /*
   * #880: an elevated background component serves elevated clients only, and it outlives the elevated throng that
   * started it. A normal launch on Windows that meets one is refused like any other, and only it can be meeting that
   * one, so its notice says what resolves it.
   */
  const unreachable = { elevatedMayHoldIt: process.platform === 'win32' && !platform.elevation().isElevated() };
  // 082 FR-029: one notice, at once, that throng could not reach its own background component.
  peerGate.setOnRefused(() => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:daemon:unreachable', unreachable));
  // 082 FR-029: the state lives here; a window that opens after the refusal asks for it when it subscribes.
  ipcMain.handle('throng:daemon:unreachableNow', () => (peerGate.isRefused() ? unreachable : null));
  // T244: the previous release named its endpoint from the user name; a daemon still on it is retired once, if it is ours.
  const legacyName = legacyPipeName(isDevInstance);
  const legacyEndpoint =
    legacyName === null
      ? undefined
      : { pipeName: legacyName, gate: new DaemonPeerGate(platform.endpointSecurity(), () => resolveIpcAddress(legacyName), endpointPresence(process.platform)) };
  const daemonOptions = (): Parameters<typeof ensureDaemon>[0] => ({
    peerGate,
    ...(legacyEndpoint ? { legacyEndpoint } : {}),
    pipeName: settings.pipeName,
    daemonEntry: resolveFromHere('../../../daemon/dist/main.js'),
    pingTimeoutMs: settings.pingTimeoutMs,
    // Keep the store beside THIS instance's userData (the production layout,
    // `%APPDATA%\throng\throng.db`) rather than leaving the daemon to its own default —
    // that is what stops a dev run from opening the installed app's database.
    // THRONG_DATABASE_PATH still overrides.
    databasePath: instanceDatabasePath(app.getPath('userData'), process.env),
    // FR-025b: if we're elevated but an existing daemon isn't, retire + respawn it
    // elevated (an elevated app spawns an elevated daemon) so terminals can run admin.
    appElevated: platform.elevation().isElevated(),
    // #123 — the daemon logs beside the UI, in the same per-user folder, so "send me your logs"
    // is one folder and not a hunt across two processes that fail for related reasons.
    logDir: diagnostics.logDir,
    // 066 FR-005 — a daemon that dies, even while loading its modules, leaves its record here.
    log: (level, message) => diagnostics.log.log(level, message),
    // 068 FR-034b — daemon-startup.log is a raw redirect; it is anonymised when read back.
    anonymise: (text) => diagnostics.anonymiser.apply(text),
    // The daemon's threshold is injected, never hardcoded (Principle X) — the same value the UI
    // is using, so one setting governs both halves of one application.
    env: {
      ...sessionPath,
      // 025 FR-019c — the daemon reads `terminals.commandPollMs` from the user's settings, so it
      // must be told where the config root actually is. It has no notion of dev-vs-prod, and the
      // config root is NOT beside the database (`%USERPROFILE%\.throng[-dev]` vs `%APPDATA%`),
      // so guessing it in the daemon silently resolved to a file that never exists — which made
      // the setting inert, the exact thing Principle X forbids.
      THRONG_CONFIG_ROOT: container.get<IConfigSettings>(UI_TYPES.ConfigSettings).configRoot,
      THRONG_LOG_LEVEL: startupLogLevel,
      THRONG_LOG_MAX_BYTES: String(startupDiagnostics.maxFileBytes),
      THRONG_LOG_KEEP_DAYS: String(startupDiagnostics.keepDays),
      THRONG_LOG_MAX_TOTAL_BYTES: String(startupDiagnostics.maxTotalBytes),
      // 068 FR-034a — one salt per install, so one value gets one token in every process's log.
      THRONG_LOG_SALT: diagnostics.salt,
      THRONG_VERSION: productInfo.version,
    },
  });

  /*
   * #533 — the other development checkout whose daemon this build is running on, or null.
   *
   * #192 leaves such a daemon alone, which is right, and said nothing, which was not: its older code
   * answered the first new method with "Method not found". Reported to the renderer, which raises one
   * notice and turns the status bar's daemon indicator into the control that replaces it.
   */
  let foreignDaemon: { checkout: string } | null = null;
  const noteDaemonResult = (res: { foreign?: boolean; foreignEntry?: string }): void => {
    const next = res.foreign && res.foreignEntry ? { checkout: checkoutOfDaemonEntry(res.foreignEntry) } : null;
    if (next?.checkout === foreignDaemon?.checkout) return;
    foreignDaemon = next;
    broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:daemon:foreign', foreignDaemon);
  };

  try {
    noteDaemonResult(await ensureDaemon(daemonOptions()));
  } catch (error) {
    console.error('[throng-ui] daemon did not start:', (error as Error).message);
  }

  // Shipped defaults (010): on first run, seed the entire user configuration
  // (settings, keybindings, every built-in theme) plus the version marker from the
  // authoritative record; otherwise run the startup upgrade (add newly-shipped themes,
  // materialise newly-added theme properties, and carry the enumerated guarded value
  // changes) gated on the version marker. A later deletion of a default sticks; only
  // "Restore All Themes" recreates it.
  //
  // That upgrade stopped being purely additive at 043 (R28 / plan D1). It still never
  // overwrites a value the USER set: each guarded rewrite fires only where the on-disk
  // value is still byte-identical to what a named earlier version shipped. The contract,
  // in words, is on `ShippedDefaultsService.upgrade()`.
  const configStore = container.get<IConfigStore>(UI_TYPES.ConfigStore);
  const configSettings = container.get<IConfigSettings>(UI_TYPES.ConfigSettings);
  const fileWatcher = container.get<IFileWatcher>(UI_TYPES.FileWatcher);
  const shipped = container.get<ShippedDefaults>(UI_TYPES.ShippedDefaults);
  const shippedService = container.get<ShippedDefaultsService>(UI_TYPES.ShippedDefaultsService);
  /*
   * 069 FR-019, FR-020 — whether this configuration predates icon sets, read BEFORE the upgrade below moves
   * the marker on. Only such a configuration has old packs for the folder step to back up. A marker that is
   * missing on a configuration that is not new is from before the marker existed, so it predates them too.
   */
  let predatesIconSets = false;
  if (await isFirstRun(configStore)) {
    const seeded = await shippedService.seed();
    if (!seeded.ok)
      console.error('[throng-ui] shipped-defaults seed failed:', seeded.failedPath, seeded.error);
  } else {
    // Defensive: recreate the singleton documents if a user deleted one (sourced
    // from the record), then apply the additive upgrade when the version advanced.
    // The reporting validator (031, FR-013): this is the startup read, so a settings file that
    // was hand-edited out of range between sessions is corrected AND written back here.
    await configStore.read({ kind: 'settings' }, shipped.settings, parseSettingsGuarded);
    await configStore.read({ kind: 'keybindings' }, shipped.keybindings, parseKeybindings);
    const appliedBefore = await shippedService.readAppliedVersion();
    predatesIconSets = appliedBefore === null || appliedBefore < ICON_SET_UPGRADE_VERSION;
    if (appliedBefore !== shipped.version) {
      const upgraded = await shippedService.upgrade();
      if (!upgraded.ok)
        console.error('[throng-ui] shipped-defaults upgrade failed:', upgraded.failedPath, upgraded.error);
    }
  }

  /*
   * The icon-set service must exist BEFORE the first config payload is read: user sets ride that
   * payload with the theme that selects them (017, 069). Nothing is seeded any more.
   */
  /*
   * 069 FR-019, FR-020 — the folder step of the icon set upgrade, BEFORE the service first lists the
   * sets: the old packs become backups and must never be listed as sets. It is idempotent and keeps
   * its own marker (`icon-sets-upgrade.json`); it starts only for a configuration from before icon sets.
   */
  {
    const configRoot = configSettings.configRoot;
    const outcome = await new IconSetUpgrade({
      dir: join(configRoot, 'icon-packs'),
      stateFile: join(configRoot, 'icon-sets-upgrade.json'),
      predatesIconSets,
      fs: fsPromises,
      isUncustomised: (name, files) => classifySeededFolder(name, files) === 'uncustomised',
      backupName,
    })
      .run()
      .catch((error: unknown) => {
        logCaught('main: icon set upgrade', error);
        return { renamed: [], deleted: [], failed: [] };
      });
    if (outcome.renamed.length > 0 || outcome.deleted.length > 0 || outcome.failed.length > 0) {
      console.info(
        `[throng-ui] icon set upgrade: ${outcome.renamed.length} backed up, ${outcome.deleted.length} deleted, ${outcome.failed.length} to retry`,
      );
    }
  }
  const iconSetService = new IconSetService({
    dir: join(configSettings.configRoot, 'icon-packs'),
    fs: fsPromises,
    eol: process.platform === 'win32' ? '\r\n' : '\n',
    readme: ICON_SETS_README,
    // A deleted set or a reset icon goes to the OS trash, where it can be got back (069 FR-043, FR-044).
    trash: (path) => container.get<IFileSystem>(UI_TYPES.FileSystem).trash(path),
  });
  await iconSetService.init();

  // The renderer pulls the current config (settings + theme + keybindings + icon sets) on
  // mount (FR-031); it then receives a fresh payload whenever a config file
  // changes (hot-reload, FR-030/033). The renderer resolves keyboard accelerators
  // from the pushed keybindings.
  ipcMain.handle('throng:config:get', () =>
    readConfigPayload(configStore, () => iconSetService.list()),
  );
  // Cache the parsed settings in UI main so services (e.g. the editor) can read
  // injected config (Principle X) without a renderer round-trip; kept fresh by the
  // config watcher below.
  const initialPayload = await readConfigPayload(configStore, () => iconSetService.list());
  let currentSettings = initialPayload.settings;
  /**
   * Main's own root-keyed view of the daemon's projects (033 FR-069a, plan D3).
   *
   * ONE reader, not two: `registerEditorIpc`'s `listProjects` closure used to make its own
   * `projects.list` call and discard `hiddenPaths` from the result, so the field was already one
   * line away from where it was needed. Both go through here now (Principle VIII).
   *
   * Keyed by the index's own normalised root form. That is legitimate rather than convenient: hidden
   * paths are keyed by project ID and the index by ROOT, and the two line up only because no two
   * projects may share a root — the constraint that makes the id→root map total and unambiguous.
   */
  interface ListedInMain {
    id: string;
    rootFolder: string;
    hiddenPaths: string[];
    /** Find in Files reads it at scan time. */
    searchExcludeGlobs: string[];
    /** The project's own safe HTML preview sources. */
    htmlSafeSources: string[];
  }
  const projectsByRoot = new Map<string, ListedInMain>();
  const firstProjectList = new FirstProjectList();
  // 082 FR-014: the external programs the user confirmed. Nothing starts a program before they have.
  const launchDirectory = process.cwd();
  const programSkips = () => ({
    launchDir: launchDirectory,
    projectRoots: [...projectsByRoot.values()].map((p) => p.rootFolder),
    projectsKnown: firstProjectList.isKnown(),
  });
  const programDetection = platform.programDetection();
  app.on('quit', () =>
    endHeldProcess({
      flushStorage: () => session.defaultSession.flushStorageData(),
      log: (message) => diagnostics.log.info(message),
    }),
  );
  const externalPrograms = bindExternalPrograms(container, {
    platform: programPlatformOf(hostTraits().os),
    readSettings: () => currentSettings.externalPrograms,
    // FR-043: a file that cannot be written (malformed, unreadable) must not trap the dialog; the choices live in memory.
    writeSettings: writeOrKeepInMemory(
      async (next) => {
        const outcome = await writeConfigPatch(configStore, { kind: 'settings' }, [{ path: ['externalPrograms'], value: next }]);
        return outcome.ok ? { ok: true as const } : { ok: false as const, error: String(outcome.error) };
      },
      (next) => {
        currentSettings = { ...currentSettings, externalPrograms: next };
      },
      (message) => logCaught('main: external programs', new Error(message)),
    ),
    detection: programDetection,
    // A search made before the projects are known could offer a program from inside one of them.
    skip: () => (firstProjectList.isKnown() ? programSkips() : null),
    whenSkipKnown: () => firstProjectList.wait(),
    exists: (p) => existsSync(p),
    existsAsync: (p) => statAsync(p).then((s) => s.isFile() || s.isDirectory(), () => false),
    // 082 FR-014l: whether the dialog was seen, kept beside the app's other state, not in the settings.
    seen: fileSeenRecord(join(app.getPath('userData'), 'external-programs-seen.json')),
    onProblem: () => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:externalPrograms:changed', null),
    onCleared: () => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:externalPrograms:changed', null),
  }, programSkips);
  const sendProgramsToDaemon = (): void => {
    void pushExternalPrograms((m, p) => daemonClient.call(m, p), externalPrograms.paths()).catch((error: unknown) =>
      logCaught('main: send external programs', error),
    );
  };
  // 082 FR-178: the view each preview type last had, per user, kept beside the app's other state, not in the settings.
  const rememberedViews = fileRememberedViews(join(app.getPath('userData'), 'remembered-views.json'));
  ipcMain.handle('throng:previewViews:get', () => rememberedViews.get());
  ipcMain.handle('throng:previewViews:set', (_event, providerId: unknown, view: unknown) => rememberedViews.set(providerId, view));
  registerExternalProgramsIpc({
    handle: (channel, handler) => ipcMain.handle(channel, (event, ...args) => handler(event, ...args)),
    service: externalPrograms,
    sendToDaemon: sendProgramsToDaemon,
    broadcastChanged: () => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:externalPrograms:changed', null),
    // FR-014ac: the dialog opened from inside throng is a modal of the Preferences window, not of the main window.
    requestOpen: (programId) => routeProgramDialogToPreferences((settingKey) => dialogRouter.preferences('settings', settingKey), programId),
    homeDirectory: () => app.getPath('home'),
    browse: async (sender, startDirectory) => {
      const owner = BrowserWindow.fromWebContents(sender as Electron.WebContents) ?? undefined;
      const options: Electron.OpenDialogOptions = { properties: ['openFile'], defaultPath: startDirectory };
      const result = await aboveThrong(BrowserWindow.getAllWindows(), () =>
        fileDialogs.open(owner, options),
      );
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  });
  // The daemon starts nothing until it has the map: send it as soon as nothing is left to confirm.
  // Only a success is remembered: a push that failed is logged and the next attach (or the next daemon connection) sends it
  // again, so one refusal never poisons every later attach.
  const programsPush = createProgramsPush({
    whenConfirmed: () => externalPrograms.whenConfirmed(),
    push: () => pushExternalPrograms((m, p) => daemonClient.call(m, p), externalPrograms.paths()),
  });
  const sendPrograms = programsPush.send;
  void sendPrograms();
  // Set once the menu's handlers exist (below); the config broadcast calls it to move Settings…'s chord (070 FR-027).
  let installAppMenu: (keybindings: Keybindings) => void = () => {};
  // 044 Layer 4 (contracts/security-policy.md): installed here, before ANY window exists, so no
  // renderer ever makes a request the filter did not see. The settings getter is read on every request
  // (FR-092); `rendererDir` is the directory every window's `index.html` loads from.
  // 074 FR-072a — each HTML Preview frame's safe sources, registered by its renderer, read by the filter.
  const frameSources = createFrameSources();
  registerFrameSourcesIpc(ipcMain, frameSources);
  installRendererRequestFilter(
    session.defaultSession,
    () => currentSettings,
    SHIPPED_PREVIEW_PROVIDERS,
    resolveFromHere('../renderer'),
    frameSources,
  );
  // The active theme, kept fresh by `broadcast` below. Every window's preload pulls
  // it SYNCHRONOUSLY before first paint and applies it to <html>, so no window or
  // modal ever flashes the default theme before the saved one resolves (issue 132).
  let currentTheme = initialPayload.theme;
  // 070 FR-011 (research R32): every renderer configures its host traits from main's own, asked for synchronously by
  // its preload before any renderer code runs.
  ipcMain.on('throng:host:traits', (event) => {
    event.returnValue = hostTraits();
  });
  ipcMain.on('throng:theme:bootstrap', (event) => {
    // 066 T026: the panel-throw dev seam rides on this one synchronous ask rather than adding its own.
    // 080 FR-009: so does the help base URL override.
    event.returnValue = { ...themeBootstrap(currentTheme), testPanelThrow: testPanelThrow };
  });
  // The window `backgroundColor` shown before the web contents paint must also match
  // the saved theme (not a hardcoded dark), or a light theme flashes dark first.
  const themeBackground = (): string => resolveColour(currentTheme, 'appBg');
  // Keep the OS-level drag ghost (a separate window that can't consume the app's
  // CSS vars) styled from the active theme so it follows the theme instead of
  // staying the default blue (FR-030). Seed it now + refresh on every config change.
  const pushGhostTheme = (theme: Theme): void =>
    setGhostTheme({
      surface: resolveColour(theme, 'surface'),
      surfaceActive: resolveColour(theme, 'surfaceActive'),
      text: resolveColour(theme, 'text'),
      accent: resolveColour(theme, 'accent'),
      border: resolveColour(theme, 'border'),
    });
  pushGhostTheme(initialPayload.theme);
  /**
   * Set once the editor coordinator exists (it is built further down, after the daemon).
   *
   * FR-027c: turning `persistUndoHistory` OFF must purge what is ALREADY on disk. Waiting for the
   * next keystroke to overwrite each snapshot would leave the user's cut text lying there for as
   * long as they left the document alone — and someone who has just turned this off because they cut
   * a secret into a file is the last person who should have to keep typing to make it go away.
   */
  /**
   * Things that need to react to a settings CHANGE, rather than merely read the current settings.
   *
   * The config watcher is started here, but the services that care are built further down (the
   * editor coordinator needs the daemon first), so they subscribe once they exist.
   */
  const onSettingsChanged: SettingsSubscriber[] = [];
  // #123 — the log level is the user's, from here on. It started at the shipped default so that a
  // failure BEFORE the settings store existed was still recorded; now that they have been read, it
  // is theirs, and it follows every later change without a restart (Principle X). A user asked to
  // "turn logging up and try again" must not have to relaunch to do it.
  diagnostics.setLevel(initialPayload.settings.diagnostics.logLevel);
  onSettingsChanged.push((previous, next) => {
    if (previous.diagnostics.logLevel === next.diagnostics.logLevel) return;
    diagnostics.setLevel(next.diagnostics.logLevel);
    diagnostics.log.info(`log level changed to ${next.diagnostics.logLevel}`);
  });
  // 067 FR-061: the New Terminal form's remembered values.
  const formHistory = new FormHistoryService(
    join(app.getPath('userData'), 'terminal-form-history.json'),
    () => currentSettings.terminals.formHistory,
    // Every window — the Preferences window clears, a terminal form in another window offers (FR-064b, FR-066).
    (change) => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:formHistory:changed', change),
  );
  const asFormField = (field: unknown): 'startupCommand' | 'shellArguments' | null =>
    field === 'startupCommand' || field === 'shellArguments' ? field : null;
  // 068 US3: the Notifications panel's store. Declared here so `broadcast` below can reach it; built and
  // wired after `currentMainWindow`, which its events need.
  let notificationStore: NotificationStore | null = null;
  const logFormHistory = (work: Promise<unknown>): void => void work.catch((error: unknown) => logCaught('main: form history', error));
  ipcMain.handle('throng:formHistory:get', (_event, flavourId: unknown) => formHistory.get(String(flavourId)));
  ipcMain.on('throng:formHistory:record', (_event, flavourId: unknown, values: unknown) => {
    const { startupCommand, shellArguments } = (values ?? {}) as { startupCommand?: unknown; shellArguments?: unknown };
    logFormHistory(
      formHistory.record(String(flavourId), {
        ...(typeof startupCommand === 'string' ? { startupCommand } : {}),
        ...(typeof shellArguments === 'string' ? { shellArguments } : {}),
      }),
    );
  });
  ipcMain.on('throng:formHistory:clearField', (_event, flavourId: unknown, field: unknown) => {
    const known = asFormField(field);
    if (known) logFormHistory(formHistory.clearField(String(flavourId), known));
  });
  ipcMain.on('throng:formHistory:removeValue', (_event, flavourId: unknown, field: unknown, value: unknown) => {
    const known = asFormField(field);
    if (known && typeof value === 'string') logFormHistory(formHistory.removeValue(String(flavourId), known, value));
  });
  ipcMain.on('throng:formHistory:clearFlavour', (_event, flavourId: unknown) => logFormHistory(formHistory.clearFlavour(String(flavourId))));
  ipcMain.on('throng:formHistory:clearAll', () => logFormHistory(formHistory.clearAll()));

  const broadcast = (payload: ConfigPayload, read: { settingsUnreadable: boolean }): void => {
    const previous = currentSettings;
    // 070 FR-027: Settings…'s chord follows a rebinding.
    installAppMenu(payload.keybindings);
    // 082 FR-014c: an unreadable settings file stands in as the defaults, which must not unconfirm the external programs.
    currentSettings = settingsToAdopt(previous, payload.settings, read.settingsUnreadable);
    if (JSON.stringify(previous.externalPrograms) !== JSON.stringify(currentSettings.externalPrograms)) {
      sendProgramsToDaemon();
      installAppMenu(payload.keybindings);
      broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:externalPrograms:changed', null);
    }
    if (currentSettings.terminals.formHistory.maxEntries < previous.terminals.formHistory.maxEntries) {
      logFormHistory(formHistory.applyLimit());
    }
    // 068 FR-031e: a lowered panel limit drops the oldest entries now, logging each; FR-031g: a raised one
    // re-arms the limit warning, so any change is handed to the store.
    if (currentSettings.notifications.panelLimit !== previous.notifications.panelLimit && notificationStore) {
      void notificationStore.applyLimit().catch((error: unknown) => logCaught('main: notifications limit', error));
    }
    currentTheme = payload.theme; // keep the pre-paint bootstrap snapshot current (issue 132)
    pushGhostTheme(payload.theme);
    // A window's native `backgroundColor` is fixed at creation, so a live theme switch (dark → light)
    // leaves every OPEN window backed by the old colour — which flashes on the next repaint/reload
    // and behind the web contents. Re-point each window's backing to the new theme's appBg so an
    // already-open window never flashes the previous theme (issue 132).
    const nextBg = themeBackground();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.setBackgroundColor(nextBg);
    }
    // Isolated: one subscriber that throws must not cost the others, or the broadcast below, their turn.
    notifySettingsSubscribers(onSettingsChanged, previous, payload.settings, (message, err) =>
      diagnostics.log.error(`${message} ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`),
    );
    broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:config', payload);
  };
  startConfigWatcher({
    store: configStore,
    watcher: fileWatcher,
    config: configSettings,
    broadcast,
    loadIconSets: () => iconSetService.list(),
    // 032 FR-008: resolved from the container, not written here. A single bad read — the watcher
    // waking mid-write — used to broadcast the shipped defaults and then nothing looked again,
    // stranding every open window on them until something touched the file.
    policy: container.get<ConfigWatchPolicy>(UI_TYPES.ConfigWatchPolicy),
  });

  // Preferences editor (007): the renderer→main config write path. A validated,
  // confined write lands on disk atomically; the watcher above then rebroadcasts
  // `throng:config`, which live-applies the change (immediate-apply, FR-016/042).
  registerConfigWriteIpc(configStore);

  // Themes tab (007): theme-file management + installed-font cache. Font enumeration runs in the BACKGROUND (never awaited on the
  // startup path — SC-010) and writes %APPDATA%\throng\fonts.json; the picker
  // reads that cache (or a curated fallback).
  const fontCache = new FontCache(
    container.get<IFontEnumeration>(UI_TYPES.FontEnumeration),
    app.getPath('userData'),
  );
  fontCache.populateInBackground();
  registerConfigManagementIpc({
    store: configStore as FileConfigStore,
    shippedDefaults: shippedService,
    listFonts: () => fontCache.read(),
  });

  // Custom title bar (007): window min/max/close relays (each targets its sender
  // window) + the cog → preferences entry point. The cog opens the single shared,
  // always-on-top, movable preferences window on the requested tab (FR-002/009/010).
  registerWindowControlsIpc();

  // 030 FR-006 — the renderer's notices reach the diagnostic log, whatever the user chose to see.
  // Wired through `logAlways`, so `diagnostics.logLevel` cannot silently swallow the record of a
  // notice the user asked never to be shown (FR-006b) — which is the only evidence it happened.
  registerNoticeLogIpc(diagnostics, ipcMain);
  // #290/#162 — the renderer's terminal debug lines, written only at `diagnostics.logLevel: debug`.
  registerRendererDebugLogIpc(diagnostics.log, ipcMain, diagnostics.anonymiser);
  // 066 contract *Preload → main* — the renderer's own records: fatal always, the rest by threshold.
  registerDiagnosticsLogIpc(diagnostics, ipcMain);

  /*
   * Nullable ref to the main window, for the Preferences and About windows' parent.
   *
   * Neither may read `const mainWindow` directly. It is declared several hundred lines below in
   * this same startup scope, so until that line runs it sits in its TEMPORAL DEAD ZONE — and
   * touching a `const` in its TDZ throws `ReferenceError` rather than yielding `undefined`. The
   * handlers below are registered and reachable long before then, and an uncaught throw inside an
   * `ipcMain` listener takes the whole main process down: the app dies rather than the menu
   * misbehaving.
   *
   * Measured, not theorised — `theme-flash.e2e.ts` opened preferences from the cog during startup
   * and killed the app with:
   *
   *     ReferenceError: Cannot access 'mainWindow' before initialization
   *         at getMainWindow (main.js:633)
   *         at openPreferences (preferences-window.js:53)
   *
   * A `let … = null` has no dead zone, so reading it early yields `null`, which both windows
   * already handle: they simply open unparented. That is the whole reason this ref exists.
   */
  let mainWindowRef: BrowserWindow | null = null;
  const currentMainWindow = (): BrowserWindow | null =>
    mainWindowRef && !mainWindowRef.isDestroyed() ? mainWindowRef : null;

  // 068 US3 (FR-024 to FR-031g): the Notifications panel's store and its IPC. `changed` reaches every
  // window; `repeat` and `limitReached` only the main window, which flashes an entry and raises the
  // limit warning (contracts/ipc.md).
  const notificationEvents = createNotificationsEvents(
    () => BrowserWindow.getAllWindows(),
    () => currentMainWindow() ?? undefined,
  );
  notificationStore = new NotificationStore(
    join(app.getPath('userData'), 'notifications.json'),
    {
      limit: () => currentSettings.notifications.panelLimit,
      log: (message) => diagnostics.log.warn(message),
      ...notificationEvents,
    },
  );
  registerNotificationsIpc(ipcMain, notificationStore, {
    // 068 FR-030: an entry added from any window but the main one flashes in the main window's panel.
    isMainSender: (event) => (event as { sender?: unknown }).sender === currentMainWindow()?.webContents,
    flash: notificationEvents.repeat,
  });

  /*
   * 069 FR-038, research R7 — the icon set backup notice, delivered as the installed-version notice is:
   * main holds the count until the window reports it is listening, and sends it ONCE. The count is
   * taken at startup, so a dismissed notice is raised again by the next start while any backup remains.
   * With none left, the persisted panel entry of the group goes too, so the panel keeps no stale notice.
   */
  {
    const backupCount = await iconSetService.countBackups();
    if (backupCount === 0) {
      // Off the startup path: nothing waits on it, and on most starts it finds nothing.
      void (async () => {
        const { entries } = await notificationStore.list();
        for (const entry of entries) {
          if (entry.key === 'group:icon-set-backups') await notificationStore.dismiss(entry.id);
        }
      })().catch((error: unknown) => logCaught('main: drop the stale icon set backup notice', error));
    }
    let pendingBackups: { count: number } | undefined = backupCount > 0 ? { count: backupCount } : undefined;
    ipcMain.on(ICON_SETS_CHANNELS.backupsReady, (event) => {
      const contents = event.sender;
      if (pendingBackups && !contents.isDestroyed()) {
        contents.send(ICON_SETS_CHANNELS.backupsPresent, pendingBackups);
        pendingBackups = undefined;
      }
    });
  }

  // The platform seam behind every window's deny-renderer-windows guard (044 FR-091 / R10) and
  // behind file-explorer reveal/open (FR-035) — built early because Preferences, About and the drag
  // ghost all need it below, well before FilesService (which also takes it) is built further down.
  // FR-038 / D4: built by the factory, so an elevated app reveals and opens as the interactive user.
  const baseShellIntegration = createAppShellIntegration(shell, { programs, fileManager: osFileManager });
  // 080 FR-063 — every external link, from every window and route, reaches the OS through `openExternal` on this
  // seam, so wrapping it here once makes each of them ask first while the setting is on. Every consumer below
  // takes the wrapped seam. The prompt is drawn inline in the window the link was followed in (FR-070).
  const linkPromptDeps: LinkPromptDeps = {
    getMainWindow: currentMainWindow,
    cover: coverHelpGuide,
    // Read at click time, by which point `preferencesDeps` below exists.
    openPreferences: (settingKey) => {
      dialogRouter.preferences('settings', settingKey); // 080 FR-064 — the row itself
    },
  };
  registerLinkPromptIpc(ipcMain, linkPromptDeps);
  const shellIntegration = withExternalLinkPrompt(baseShellIntegration, {
    // `THRONG_E2E_LINK_PROMPT=off` is the E2E harness's seam (as `THRONG_E2E_CLIPBOARD` is): its link specs
    // count the opens they make; it also covers the open-in-OS and other-machine prompts. A spec that tests the
    // prompt leaves it unset.
    enabled: () => currentSettings.confirmations.openExternalLink && !linkPromptDisabledByHarness(process.env, app.isPackaged),
    ask: (url) => askToOpenLink(linkPromptDeps, url),
    focusPrompt: focusLinkPrompt,
    // The click on Open is the user's action now, so the foreground hand-on is made again for it (044 FR-119).
    onOpen: () => {
      container.get<IForegroundHandoff>(UI_TYPES.ForegroundHandoff).allow();
    },
  });

  // 069: the icon-set handlers. A change re-reads the config and broadcasts it, because the sets ride
  // that payload and the cached sets changed without any file the config watcher reads changing.
  registerIconSetsIpc(ipcMain, {
    service: iconSetService,
    shell: shellIntegration,
    validateName: (name, existing) => {
      const verdict = validateIconSetName(name, existing);
      return verdict.ok ? verdict : { ok: false, reason: verdict.message };
    },
    onChanged: async () => {
      const { payload, settingsUnreadable } = await readConfigOnce(configStore, () => iconSetService.list());
      broadcast(payload, { settingsUnreadable });
    },
    retargetThemes: (from, to) => retargetThemesIconSet(configStore as FileConfigStore, from, to),
    beforeOpenFolder: yieldFloatingWindows,
  });

  const preferencesDeps: PreferencesWindowDeps = {
    indexHtml: resolveFromHere('../renderer/index.html'),
    preloadPath: resolveFromHere('../preload/preload.cjs'),
    shellIntegration,
    backgroundColor: themeBackground,
    // Resolved lazily at open time, so this yields the current main window (FR-013/013a).
    getMainWindow: currentMainWindow,
    // 070 FR-026: on macOS the lights Preferences does not offer (minimise, full screen) are greyed.
    chrome: () => secondaryWindowChrome(platform.windowChrome(), hostTraits().os, { maximise: true }),
    // The `foldDefault` test seam (056 FR-016); empty in every real run.
    query: prefsQuery(),
  };
  ipcMain.on('throng:preferences:open', (_event, tab: unknown, section?: unknown) => {
    // 068: `section` is a Settings group name to open and scroll to (the limit warning's link).
    dialogRouter.preferences(isPreferencesTab(tab) ? tab : 'settings', typeof section === 'string' ? section : undefined);
  });
  // 082 FR-169: the main window's Preferences panel takes the request main holds for it (it may mount after the push).
  ipcMain.handle('throng:preferences:takePanelRequest', () => dialogRouter.takePreferencesRequest());

  // About throng (020, FR-003/FR-003a): the cog menu's "About throng" item opens the
  // shared app-modal About window. The product version + author are read from the ROOT
  // package.json (the single source, FR-001) — deliberately NOT app.getVersion(), which
  // returns Electron's own version when unpackaged (see readProductInfo); the build id
  // from the daemon's stamped BUILD_ID (FR-006); and the full AGPL-3.0 licence from the
  // bundled LICENSE (FR-003a). None of these is hardcoded in the renderer. `productInfo` is read
  // above, before the daemon is spawned, because the daemon's crash report records the version too.
  // US4 (#139) — the STATIC identity paints the About dialog immediately; the third-party
  // packages list is read separately, on demand, so the dialog never blocks on it.
  const aboutStatic = {
    version: productInfo.version,
    author: productInfo.author,
    repoUrl: productInfo.repoUrl,
    buildId: readBuildId(resolveFromHere('../../../daemon/dist/BUILD_ID')),
    licenseText: readLicenseText([
      resolveFromHere('../../../../LICENSE'),
      join(app.getAppPath(), 'LICENSE'),
      join(process.resourcesPath, 'LICENSE'),
    ]),
  };
  ipcMain.handle('throng:about:get', () => aboutStatic);
  // Read the third-party list lazily and memoise it — this is what the dialog fetches AFTER it has
  // painted (FR-015). Its content is unchanged from before the split (FR-017).
  let thirdPartyCache: ReturnType<typeof readThirdPartyLicences> | null = null;
  ipcMain.handle('throng:about:getThirdParty', () => {
    thirdPartyCache ??= readThirdPartyLicences([
      resolveFromHere('../third-party-licenses.json'),
      join(app.getAppPath(), 'packages/ui/dist/third-party-licenses.json'),
    ]);
    return thirdPartyCache;
  });
  // About and terminal links, and a preview's links, open in the user's default handler through the
  // platform seam (044 FR-091 / R10), not Electron's `shell` directly — each channel behind its own
  // caller's scheme policy (024 FR-019: a terminal opens http(s) only; a preview also mailto:).
  // The handoff (#199) goes with them: after a followed link, the handler's window — not throng's —
  // is what the user should be looking at (044 FR-119).
  registerOpenExternalIpc(
    ipcMain,
    shellIntegration,
    container.get<IForegroundHandoff>(UI_TYPES.ForegroundHandoff),
    (line) => diagnostics.log.info(line),
  );
  // 045 round four (FR-157 – FR-159): a terminal's and an editor's web, loopback and allowlisted
  // protocol links leave by their own channel, behind the link policy — the allowlist read per request
  // from the live settings, the refused set core's half united with the platform's.
  registerLinkUriIpc(
    ipcMain,
    container.get<IRefusedUriSchemes>(UI_TYPES.RefusedUriSchemes),
    () => currentSettings.editor.links.protocolAllowlist,
    shellIntegration,
    container.get<IForegroundHandoff>(UI_TYPES.ForegroundHandoff),
    (line) => diagnostics.log.info(line),
  );
  // The application menu is set NOW (early), but the main window is created further below — so
  // About resolves its parent through the same nullable ref as Preferences, for the same
  // temporal-dead-zone reason documented where that ref is declared. Until the ref is assigned
  // (the moment the main window exists) About opens unparented, which is harmless.
  const aboutDeps: AboutWindowDeps = {
    indexHtml: resolveFromHere('../renderer/index.html'),
    preloadPath: resolveFromHere('../preload/preload.cjs'),
    shellIntegration,
    backgroundColor: themeBackground,
    getMainWindow: currentMainWindow,
    // 070 FR-026: About is close-only, so on macOS only its close light is live.
    chrome: () => secondaryWindowChrome(platform.windowChrome(), hostTraits().os, { maximise: false }),
  };
  /*
   * 082 FR-169, FR-170 — under native Wayland Preferences and About draw inside the main window (Electron 45.5.0 never
   * sends xdg_toplevel.set_parent, so a separate window cannot be kept above throng). Decided once, from what Chromium
   * was actually given; every caller reaches the dialogs through this router.
   */
  const dialogRouter = createDialogRouter({
    inWindow: opensDialogsInWindow({
      platform: process.platform,
      env: process.env,
      ozonePlatform: app.commandLine.getSwitchValue('ozone-platform'),
      ozoneHint: app.commandLine.getSwitchValue('ozone-platform-hint'),
      nativeWaylandSetting: configuredNativeWayland(),
    }),
    mainWindow: currentMainWindow,
    openPreferencesWindow: (tab, section) => openPreferences(tab, preferencesDeps, section),
    openAboutWindow: () => openAbout(aboutDeps),
  });
  // 080 FR-048 — the one Help window: F1, the cog menu's Help and every (?) send a guide URL here.
  const helpDeps: HelpWindowDeps = {
    indexHtml: resolveFromHere('../renderer/index.html'),
    preloadPath: resolveFromHere('../preload/preload.cjs'),
    bundleRoot: resolveFromHere('../help'),
    websiteRoot: websiteRootFor(app.isPackaged), // FR-065
    shellIntegration,
    log: (line) => diagnostics.log.warn(line),
    backgroundColor: themeBackground,
    getMainWindow: currentMainWindow,
    chrome: () => secondaryWindowChrome(platform.windowChrome(), hostTraits().os, { maximise: true }),
  };
  ipcMain.on('throng:help:open', (_event, url: unknown) => {
    openHelpWindow(helpDeps, typeof url === 'string' ? url : undefined);
  });
  /*
   * 070 FR-024a — Install and Uninstall 'throng' command. The seam is unavailable where an installer already puts the
   * command on the PATH (Windows, Linux), so the actions appear only on macOS. Each action comes to one outcome, shown
   * by the main window (`CommandLineNotice`); one found at start waits in the relay until that window listens.
   */
  const commandLineSeam = platform.commandLineInstall({ execPath: process.execPath });
  const commandLineRelay = createOutcomeRelay();
  const commandLine = createCommandLineInstallController({
    seam: commandLineSeam,
    confirmReplace: async ({ linkPath, target }) => {
      const options = {
        type: 'question' as const,
        buttons: ['Replace', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: `Replace the throng command at ${linkPath}?`,
        detail: `It opens ${target}, which is not this copy of throng.`,
      };
      const parent = currentMainWindow();
      const { response } = await aboveThrong(BrowserWindow.getAllWindows(), () =>
        parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options),
      );
      return response === 0;
    },
    report: (outcome) => commandLineRelay.report(outcome),
  });
  registerCommandLineIpc(ipcMain, commandLine, commandLineRelay);
  void commandLine.checkAtStart();
  /*
   * 070 FR-027 — the menu per platform: Help-only on Windows and Linux, the full menu bar on macOS. Settings… shows
   * `app.settings`'s own chord, so it is rebuilt when the key bindings change (a rebinding moves it).
   */
  // Rebuilt only when what it shows changed, not on every config write (an open menu would close under the user).
  const rebuildAppMenu = appMenuRebuilder(({ os, settingsChord, commandLine: canInstall, commandLineReason }) =>
    Menu.setApplicationMenu(
      buildAppMenu(os, {
        onAbout: () => dialogRouter.about(),
        onSettings: () => dialogRouter.preferences('settings'),
        ...(settingsChord === undefined ? {} : { settingsChord }),
        ...(canInstall
          ? {
              commandLine: {
                onInstall: () => void commandLine.install(),
                onUninstall: () => void commandLine.uninstall(),
                // 082 FR-014b1: osascript cannot start, so Install says why and offers the setting.
                ...(commandLineReason == null ? {} : { unavailable: commandLineReason, onShowSetting: () => dialogRouter.preferences('settings', 'externalPrograms.paths') }),
              },
            }
          : {}),
      }),
    ),
  );
  const drawAppMenu = (keybindings: Keybindings, unavailable: ReturnType<typeof externalPrograms.unavailableNow>): void =>
    rebuildAppMenu({
      os: hostTraits().os,
      settingsChord: keybindings.bindings['app.settings']?.[0],
      commandLine: commandLineSeam.available,
      commandLineReason: programDisabledReason(unavailable, 'osascript'),
    });
  // Drawn at once from the last look, then again after looking afresh, so a helper removed at runtime shows its reason.
  installAppMenu = (keybindings: Keybindings): void => {
    drawAppMenu(keybindings, externalPrograms.unavailableNow());
    void externalPrograms.unavailableAfterLooking().then(
      (unavailable) => drawAppMenu(keybindings, unavailable),
      (error: unknown) => logCaught('main: redraw the menu after looking for programs', error),
    );
  };
  installAppMenu(initialPayload.keybindings);
  // The DISCOVERABLE entry point (020, FR-003): the cog menu's "About throng" item.
  // throng draws its own title bar (`frame: false`), so the native application menu
  // above never renders on screen — the cog is where users actually reach About.
  ipcMain.on('throng:about:open', () => dialogRouter.about());
  // #123 — a user must be able to REACH the diagnostics. They will not know the path, and telling
  // them one over a bug report is how "please send your logs" becomes an unanswered question. The
  // folder opens in the OS file manager; nothing is read, uploaded or displayed in throng (the
  // issue rules out an in-app viewer explicitly).
  ipcMain.handle('throng:diagnostics:openLogs', () =>
    openLogsFolder(diagnostics, (p) => shell.openPath(p)),
  );

  // Renderer asks for the daemon health.ping outcome through the preload bridge.
  ipcMain.handle('throng:getDaemonStatus', () => daemonClient.getStatus());

  // Generic JSON-RPC bridge: the renderer calls daemon methods (projects.*,
  // workspace.*) through the preload `invoke`, which routes here. Errors are
  // returned as a tagged envelope so JSON-RPC codes survive the IPC boundary.
  // Durable state lives in the daemon's SQLite store — there is no projects.json
  // snapshot (removed; a real import/export feature will come later).
  ipcMain.handle('throng:rpc', async (_event, method: string, params: unknown) => {
    return invokeDaemon(daemonClient, method, params);
  });

  // Native folder picker for a project's root folder (FR-034). Opens at the
  // caller's requested `defaultPath` when it resolves to a real directory, else at
  // the user's profile/home folder (011, FR-043). Returns the chosen absolute path,
  // or null if the dialog was cancelled.
  ipcMain.handle(
    'throng:pickFolder',
    async (event, opts?: { defaultPath?: string | string[] }): Promise<string | null> => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      return pickFolder(opts?.defaultPath, {
        home: app.getPath('home'),
        existsAsDir: (p) => existsSync(p) && statSync(p).isDirectory(),
        showOpenDialog: (options) =>
          aboveThrong(BrowserWindow.getAllWindows(), () =>
            fileDialogs.open(owner, options),
          ),
      });
    },
  );

  // Native save-location chooser for a new editor document (006, T041). The
  // confinement guard in editor-service still refuses an out-of-tree pick, so this
  // dialog is a convenience, not the security boundary.
  ipcMain.handle(
    'throng:editor:chooseSavePath',
    async (
      event,
      req: { defaultDir?: string; defaultName?: string } | undefined,
    ): Promise<string | null> => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      // Pre-fill the file-name field with the Panel's name for a new document
      // (FR-083), inside the default directory when one is supplied.
      const dir = req?.defaultDir;
      const name = req?.defaultName;
      const defaultPath = dir ? (name ? join(dir, name) : dir) : name;
      const options = { defaultPath };
      const result = await aboveThrong(BrowserWindow.getAllWindows(), () =>
        fileDialogs.save(owner, options),
      );
      return result.canceled || !result.filePath ? null : result.filePath;
    },
  );

  // The renderer sets a workspace-summary window title (FR-040).
  ipcMain.on('throng:setTitle', (event, title: string) => {
    if (typeof title === 'string') {
      BrowserWindow.fromWebContents(event.sender)?.setTitle(title);
    }
  });

  // Mouse-driven zoom (Ctrl+wheel / Ctrl+middle-click) forwarded by the renderer.
  registerZoomIpc();

  // Cursor-following drag ghost as an OS window (FR-001) so it stays visible at
  // and beyond the app's edge.
  registerGhostIpc(shellIntegration);

  // File Explorer tree (004): the renderer (sandboxed) reaches the filesystem
  // only through these `files.*` channels. Recycle-Bin + reveal use Electron's
  // built-in `shell`; confinement to the active project root is enforced by the
  // service on resolved real paths (research D1/D5).
  // 045 (#394): from the container, not from a `new` here. `NodeFileSystem` was one of the named
  // items in 043's recorded Principle IX exception; 045 needs the same filesystem in
  // `FileLinkResolver`, and two `new`s would be two filesystems whose recycle-bin behaviour could
  // drift apart. The construction and its Electron/Windows collaborators moved to
  // `composition-root.ts`, which is the file allowed to know about them.
  const fileSystem = container.get<IFileSystem>(UI_TYPES.FileSystem);
  // shellIntegration is built earlier (before the Preferences/About deps above), which is also
  // early enough for FilesService here.
  // Watch the active project's root and push change signals to every window so
  // the file tree stays live-synced with external + in-app edits (US2).
  /*
   * #272 / #482 — ONE watch per directory for everything that follows project files: the tree, the
   * file index, every open editor and every preview. Each used to construct its own watcher, so the
   * active root was recursively watched three or four times over, each copy debouncing the same
   * events and triggering its own re-read.
   */
  const projectWatcher = new SharedFileWatcher(new NodeFileWatcher(150), undefined, undefined, (dir) => explorerWatcher.makeRoom(dir));
  /*
   * 062 FR-051 — what the project watch may leave out: folders both the tree and Find in Files ignore. Compiled once
   * per root and forgotten whenever an input changes (the settings, a project's hidden set or search list), at which
   * point the watch is re-asked in place. `projectsByRoot` is read at call time, once a window has asked for a root.
   */
  const watchExclusions = new Map<string, (relPath: string) => boolean>();
  /** Find in Files' open runs' needs, wired once the service exists below; until then no run is open. */
  let searchNeedsWatched: (absRoot: string, relPath: string) => boolean = () => false;
  const projectWatchExclusion = (absRoot: string): ((relPath: string) => boolean) => {
    const key = normaliseForCompare(absRoot);
    let compiled = watchExclusions.get(key);
    if (!compiled) {
      const project = projectsByRoot.get(key);
      compiled = projectWatchLeavesOut({
        treeGlobs: currentSettings.explorer.excludeGlobs,
        hiddenPaths: project?.hiddenPaths ?? [],
        searchGlobs: currentSettings.search.inFiles.excludeGlobs,
        projectSearchGlobs: project?.searchExcludeGlobs ?? [],
      });
      watchExclusions.set(key, compiled);
    }
    return withSearchNeeds(compiled, (rel) => searchNeedsWatched(absRoot, rel));
  };
  const folderWatchLimit = platform.folderWatchLimit();
  /** Drops Quick Open's index of a root whose watch is given up; wired once the index exists below. */
  let releaseFileIndex: (root: string) => void = () => undefined;
  const explorerWatcher = new ExplorerWatcher(
    projectWatcher,
    (evt, absRoot, relPaths, active) => {
      // A changed .gitignore re-asks git about every listed entry, not only its own folder's. A report that
      // could not name its paths says the same, since the renderer re-reads everything it holds.
      const ignoreRulesChanged = relPaths === null || relPaths.some((p) => p === '.gitignore' || p.endsWith('/.gitignore'));
      if (active) broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:files:changed', ignoreRulesChanged ? { ...evt, ignoreRulesChanged } : evt);
      /*
       * 043 FR-045d — the SECOND consumer of this ONE watch, and no watcher is added.
       *
       * `throng:files:changed` was already broadcast to every window and had exactly one
       * subscriber (research R6), so per-file staleness costs zero new watches — which is what
       * #272 and #306 are about. The scan service is declared below and this callback only ever
       * runs after startup, so the reference resolves.
       *
       * Fire and forget: the service re-stats the result files it holds under the signalled
       * directory (the signal reports no filename and no kind, so it is a prompt to look rather
       * than an answer), and a watcher callback has nowhere to report a failed stat to.
       */
      //
      // #482 — a report that names its paths re-stats only the results those paths can affect,
      // rather than every result held under the reported directory (the whole set, at the root).
      if (relPaths) void fileSearch.notePathsChanged(absRoot, relPaths);
      else void fileSearch.noteDirectoryChanged(absRoot, evt.relDir);
    },
    // 026 / #186 (FR-010a) — the watch is gone for good. Say so: a tree that has silently stopped
    // updating looks exactly like a project in which nothing is happening, and the user acts on it
    // either way.
    (root, reason) => {
      broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:files:watchFailed', { root, reason });
    },
    projectWatchExclusion,
    {
      // Half of what the user may follow over every program, so a full Projects list leaves the rest of the machine its share.
      inactiveFolders: folderWatchLimit === null ? null : Math.floor(folderWatchLimit / 2),
      onReleased: (root) => releaseFileIndex(root),
    },
  );
  const filesService = new FilesService(fileSystem, shellIntegration, container.get<IgnoreOracle>(UI_TYPES.IgnoreOracle));
  // FR-018 — a raw error that a classified message replaces still reaches the log, so it outlives
  // the notice being dismissed. `diagnostics.log` is the same rotating file the daemon writes to.
  filesService.setDiagnosticLog((message) => diagnostics.log.warn(message));
  // 070 FR-025: a listing macOS withholds is named as that, with where to allow it, not as a permissions failure.
  filesService.setPrivacyProtectedRoots(platform.privacyProtectedRoots(app.getPath('home')));
  registerFilesIpc(filesService, explorerWatcher);
  const fileManagerItem = container.get<IFileManagerRegistration>(UI_TYPES.FileManagerRegistration);
  ipcMain.handle('throng:fileManagerItem:status', () => fileManagerItem.status());
  ipcMain.handle('throng:fileManagerItem:setEnabled', (_event, on: unknown) => fileManagerItem.setEnabled(on === true));
  // 067 US5: the Properties dialog.
  const properties = new PropertiesService(
    container.get<IFileAttributes>(UI_TYPES.FileAttributes),
    container.get<IOsPropertiesDialog>(UI_TYPES.OsPropertiesDialog),
    container.get<IFileAccessInfo>(UI_TYPES.FileAccessInfo),
    () => filesService.activeRoot(),
  );
  // 082 FR-128 — the `destroyed` listener each open holds is dropped when its dialog closes.
  const propertiesListeners = new PropertiesListeners(properties);
  ipcMain.handle('throng:properties:open', async (event, relPaths: unknown) => {
    const paths = Array.isArray(relPaths) ? relPaths.filter((p): p is string => typeof p === 'string') : [];
    const opened = await properties.open(paths, (requestId, tally) => {
      if (!event.sender.isDestroyed()) event.sender.send('throng:properties:tally', { requestId, tally });
    });
    // A window that goes away cannot send its close.
    propertiesListeners.track(event.sender, opened.requestId);
    return opened;
  });
  ipcMain.on('throng:properties:close', (_event, requestId: unknown) => propertiesListeners.release(String(requestId)));
  ipcMain.handle('throng:properties:showOs', (_event, absPath: unknown) => properties.showOsProperties(String(absPath)));
  ipcMain.handle('throng:files:startOsDrag', (event, relPaths: unknown) => {
    if (!Array.isArray(relPaths) || !relPaths.every((p) => typeof p === 'string')) return { started: false };
    return startOsDrag(relPaths as string[], filesService.activeRoot(), (files) =>
      event.sender.startDrag({
        file: files[0]!,
        files,
        icon: nativeImage.createFromPath(APP_ICON_PNG).resize({ width: 32, height: 32 }),
      }),
    );
  });
  // 050 R1 — the application's ONE File Explorer clipboard (FR-001, FR-002), memory only (FR-007).
  // Every window hears each change, so every explorer greys and labels from the same value.
  const fileClipboard = new FileClipboardService(
    (clipboard) => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:fileClipboard:changed', clipboard),
    container.get<IClipboard>(UI_TYPES.Clipboard),
  );
  /*
   * 033 US1 — the project file index that seeds Quick Open (contracts/file-index.md §2).
   *
   * It sits HERE, beside `FilesService` and `ExplorerWatcher`, because this is UI-main's
   * composition root and the only place the index is ever constructed (Principle IX): the
   * filesystem seam, the watcher seam, the live settings and the per-window push are all already
   * in scope, and nothing inside the service reaches for any of them itself.
   *
   * `excludeGlobs` is a FUNCTION over `currentSettings`, not a captured array. `currentSettings`
   * is re-pointed by `broadcast` on every config change, so changing the setting takes effect on
   * the next reconcile with no restart (S10) — the very habit that disqualified the daemon from
   * owning this index (research R1) would otherwise be reproduced here.
   *
   * 033 FR-069a — and the SAME is now true of the project's own hidden set, which is the half the
   * first cut of this feature missed. It is not renderer state: it is `projects.hidden_paths` in the
   * daemon's database (004, migration v6), and it reached the renderer as a field on the
   * `projects.list` DTO while main enforced the globs alone. A file the user chose "Hide in this
   * project" for was therefore absent from the tree and offered by Quick Open — two mechanisms, two
   * answers, which is exactly what FR-006 forbids.
   */
  let attentionOnProjectsListed: ((projectIds: ReadonlySet<string>) => void) | null = null;
  const sameHidden = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  /** Re-list from the daemon; answer with the roots whose hidden set or search list ACTUALLY changed. */
  const refreshProjectsCache = async (): Promise<string[]> => {
    type ListedProject = {
      id: string;
      name?: string;
      rootFolder: string;
      hiddenPaths?: string[];
      searchExcludeGlobs?: string[];
      htmlSafeSources?: string[];
    };
    let projects: ListedProject[];
    try {
      const result = await daemonClient.call<{
        projects: ListedProject[];
      }>('projects.list', {});
      projects = result.projects;
    } catch (error) {
      logCaught('main: refresh project index from daemon', error);
      // The daemon is the authority and it is momentarily unreachable. Keeping the previous cache is
      // the conservative answer: emptying it would silently UNHIDE every hidden file.
      return [];
    }
    const listed = new Map<string, ListedInMain>();
    for (const p of projects) {
      // 068 FR-034a/FR-034c — the log names a project by its internal id, never its root or name.
      diagnostics.anonymiser.register('projectRoot', p.rootFolder, p.id);
      if (p.name) diagnostics.anonymiser.register('projectName', p.name, p.id);
      listed.set(normaliseForCompare(p.rootFolder), {
        id: p.id,
        rootFolder: p.rootFolder,
        hiddenPaths: [...(p.hiddenPaths ?? [])],
        searchExcludeGlobs: [...(p.searchExcludeGlobs ?? [])],
        htmlSafeSources: [...(p.htmlSafeSources ?? [])],
      });
    }
    // #827 — Quick Open leaves out the project's search list too, so a change to it re-walks the root. A project that has
    // been closed still has an index for as long as a window holds it open; its hidden set going away is a change too.
    const changed = changedExclusions(projectsByRoot, listed);
    projectsByRoot.clear();
    for (const [key, project] of listed) projectsByRoot.set(key, project);
    // The windows ask about the programs again when they were told without this list, or a project came or went.
    if (firstProjectList.given(projects.map((p) => p.rootFolder))) broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:externalPrograms:changed', null);
    // The watches re-ask what they may leave out, which costs a question per folder followed, so only for a real change.
    if (changed.length > 0) {
      watchExclusions.clear();
      explorerWatcher.rescope();
    }
    // 050 FR-011 — a project removed or re-rooted empties a clipboard holding its items. Here, inside
    // the refresh, so EVERY caller's fresh list is checked — and only a list the daemon actually gave.
    fileClipboard.retainProjects(new Map(projects.map((p) => [p.id, p.rootFolder])));
    // 057 FR-007 — the same fresh list tells attention which projects are gone. Late-bound: the
    // service is built after this function, and a refresh can run before it exists.
    attentionOnProjectsListed?.(new Set(projects.map((p) => p.id)));
    return changed;
  };
  const projectFileIndex = new ProjectFileIndexService(
    fileSystem,
    projectWatcher,
    () => currentSettings.explorer.excludeGlobs,
    (root) => projectsByRoot.get(normaliseForCompare(root))?.hiddenPaths ?? [],
    // #827 — both Find in Files lists, the global one and the project's own.
    (root) => [
      ...currentSettings.search.inFiles.excludeGlobs,
      ...(projectsByRoot.get(normaliseForCompare(root))?.searchExcludeGlobs ?? []),
    ],
    pushFileIndexUpdate,
    { keeps: (root) => explorerWatcher.keeps(root) },
  );
  releaseFileIndex = (root) => projectFileIndex.release(root);
  registerFileIndexIpc(projectFileIndex);
  /*
   * Fill the cache once at startup, and re-walk whatever the fill changed.
   *
   * The first window can subscribe before this resolves, and a walk that ran with an empty hidden
   * set would then stay wrong until something else happened to signal it — no filesystem event is
   * coming, because nothing on the filesystem changed. So the fill asks for a re-walk of the roots
   * it learned something about, which on a cold start is every project that hides anything.
   */
  const refreshProjects = async (): Promise<void> => {
    for (const root of await refreshProjectsCache()) projectFileIndex.refresh(root);
  };
  void refreshProjects();
  /*
   * 045 (#394) — the ONE file-link authority, and the three channels both surfaces reach it by.
   *
   * It is built HERE rather than in the container because its collaborators are: the project cache
   * above, the shell integration, the preview registry and the live settings are all in this scope
   * already, and nothing inside the resolver reaches for any of them itself. That is 043's recorded
   * continuation, unchanged and unwidened — the container owns the SEAMS (`FileSystem`,
   * `PathForms`, `ExecutableRule`, `ExecutableProbe`), and this file owns the graph built from them.
   *
   * `projectRootFor` is the whole of I2. The renderer names a project ID — `Panel.originProjectId`,
   * which it legitimately owns — and this closure turns it into a root from MAIN's own daemon-fed
   * cache. An id main does not recognise answers `null`, which judges every target outside a
   * project (M3): a lookup that failed cannot prove a file is in scope, and a check that gives up
   * and says yes is not a check. It is the same shape, and the same reasoning, as `authoritative()`
   * in `editor-ipc.ts`.
   */
  const fileLinkResolver = new FileLinkResolver({
    fs: fileSystem,
    pathForms: container.get<IPathForms>(UI_TYPES.PathForms),
    executableRule: container.get<ExecutableRule>(UI_TYPES.ExecutableRule),
    executableProbe: container.get<IExecutableProbe>(UI_TYPES.ExecutableProbe),
    projectRootFor: (originProjectId) =>
      originProjectId === undefined
        ? null
        : ([...projectsByRoot.values()].find((p) => p.id === originProjectId)?.rootFolder ?? null),
    previewRegistry: SHIPPED_PREVIEW_PROVIDERS,
    readPreviewSettings: () => currentSettings.editor.previews,
    // FR-120 / SC-008: read per check, so a changed timeout applies to the next one with no restart.
    readLinkSettings: () => currentSettings.editor.links,
    volumes: platform.volumeRoots(),
    hostLocality: container.get<IHostLocality>(UI_TYPES.HostLocality),
  });
  fileLinkResolver.setShell(shellIntegration);
  registerLinkIpc(ipcMain, fileLinkResolver, {
    consent: {
      enabled: () => currentSettings.confirmations.openFileInOs && !linkPromptDisabledByHarness(process.env, app.isPackaged),
      ask: (item) => askConsent(linkPromptDeps, CONSENT_KINDS.openInOs, item),
    },
    remote: {
      enabled: () => currentSettings.confirmations.openExternalLink && !linkPromptDisabledByHarness(process.env, app.isPackaged),
      ask: (item) => askConsent(linkPromptDeps, CONSENT_KINDS.externalLink, item),
    },
  });
  /*
   * FR-069c's other half: an `explorer.excludeGlobs` change must reach the INDEX, not only the tree.
   *
   * The index reads its globs at walk time (S10), but nothing asked it to walk when they changed —
   * there were exactly two `onSettingsChanged` subscribers and neither was this one — so a quiescent
   * project served the stale candidate set indefinitely while the tree re-filtered immediately
   * (`use-explorer-data.ts`, `globsKey` in its dependency array). One input live and the other stale
   * is precisely the divergence "the same glob list and the same hidden set the tree obeys" denies.
   */
  onSettingsChanged.push((previous, next) => {
    // 062 FR-051 — the project watch leaves out what the tree AND Find in Files ignore, so it follows either list.
    if (
      !sameHidden(previous.explorer.excludeGlobs, next.explorer.excludeGlobs) ||
      !sameHidden(previous.search.inFiles.excludeGlobs, next.search.inFiles.excludeGlobs)
    ) {
      watchExclusions.clear();
      explorerWatcher.rescope();
    }
    // #827 — Quick Open leaves out the Find in Files list too, so a change to either re-walks the index.
    if (
      sameHidden(previous.explorer.excludeGlobs, next.explorer.excludeGlobs) &&
      sameHidden(previous.search.inFiles.excludeGlobs, next.search.inFiles.excludeGlobs)
    ) {
      return;
    }
    projectFileIndex.refresh();
  });
  /*
   * S9 — a window that has gone unsubscribes from EVERY root.
   *
   * Without this the last reference to a root is held by a `webContents` that no longer exists, so
   * its walk, its watch and its 50,000-entry array outlive the window for the life of the app —
   * and the push at the other end is delivered to nothing. `web-contents-created` catches every
   * window (main, sub-workspace, preferences) without each creation site having to remember.
   */
  /*
   * 043 US3 — the Find in Files scan (contracts/file-search-ipc.md, research R2).
   *
   * Beside the file index and for the same reasons: UI main is where a walk belongs, and this is
   * the one place it is ever constructed (Principle IX). Its exclusions are READ AS FUNCTIONS rather
   * than captured, as the index reads its own — but since 060 #532 they are Find in Files' OWN lists
   * (the search exclusion setting and each project's search exclusions), superseding 043 FR-045's
   * "the rules the tree obeys". The tree and search now answer different questions.
   *
   * `editor.maxOpenFileBytes` joins them for the same reason: the scan skips what the EDITOR would
   * refuse to open, at the editor's limit, rather than declaring a second notion of searchable
   * (FR-045e).
   */
  let editorCoordinatorRef: EditorCoordinator | null = null; // set once the coordinator exists, further down
  const fileSearch = new FileSearchService(
    fileSystem,
    // 060 #532 (FR-025) — Find in Files' OWN lists, never the File Explorer's excluded globs or its
    // hidden set: those decide what the tree draws, and search no longer follows them.
    () => currentSettings.search.inFiles.excludeGlobs,
    (root) => projectsByRoot.get(normaliseForCompare(root))?.searchExcludeGlobs ?? [],
    () => currentSettings.editor.maxOpenFileBytes,
    pushFileSearchUpdate,
    () => currentSettings.editor.fallbackEncoding,
    // 082 FR-141 — a file an editor holds open is scanned as its document reads, unsaved changes included.
    (absPath) => {
      const held = editorCoordinatorRef?.isOpen(absPath) ? editorCoordinatorRef.documentFor(absPath) : null;
      return held === null || held === undefined ? null : (editorCoordinatorRef?.getContent(held.panelId)?.text ?? null);
    },
  );
  // 062 FR-051 — an open run with its global exclusion list off keeps the folders it scans watched.
  searchNeedsWatched = (absRoot, relPath) => fileSearch.needsWatched(absRoot, relPath);
  fileSearch.onWatchNeedsChanged(() => explorerWatcher.rescope());
  /*
   * The commit half is registered LOWER DOWN, once the editor coordinator exists (043 T094).
   *
   * Not an ordering accident: a commit's whole reason for living in main is that it must partition
   * open documents from unopened ones and edit the open ones through their authority (research R7),
   * and the coordinator is what owns both. The scan half needs none of that, so it is wired here
   * with the rest of the walk, and the two halves of one channel are registered at the two points
   * their collaborators are ready.
   */
  app.on('web-contents-created', (_event, contents) => {
    contents.once('destroyed', () => projectFileIndex.unsubscribe(contents.id));
  });
  /*
   * A window that has gone takes its panels' scans with it.
   *
   * Separate from the index's teardown above rather than folded into it, because the two answer
   * different questions: the index is REFCOUNTED by root and a second window keeps it alive, while
   * a scan belongs to exactly one panel in exactly one window and has nobody else to serve.
   */
  app.on('web-contents-created', (_event, contents) => {
    contents.once('destroyed', () => fileSearch.release(contents.id));
  });
  app.once('will-quit', () => projectFileIndex.dispose());
  app.once('will-quit', () => fileSearch.dispose());
  /*
   * 029 FR-013 — who is holding a folder a file operation could not touch.
   *
   * The renderer publishes panel id -> title (and the sub-workspace window, when it is not the one
   * reporting); the daemon supplies each live terminal and where its shell is working. Main is the
   * only place both are visible, which is why the join lives here — the daemon knows nothing about
   * panel titles and the renderer knows nothing about working directories.
   */
  const panelIdentities = new PanelIdentityRegistry();
  ipcMain.on(
    'throng:panels:identities',
    (event, list: Array<{ panelId: string; panelTitle: string }>) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) return;
      /*
       * Keyed on the WEBCONTENTS id, not the BrowserWindow id.
       *
       * They are separate id spaces that both read as small integers, and the failure mode if they
       * are mixed is silent: `identities(reportingWindowId)` would compare a webContents id against a
       * window id, they would collide or fail to match by luck, and FR-013a would name the user's own
       * window at them (or stay silent about a different one). The files bridge only ever has
       * `event.sender`, so the webContents id is the one both ends can agree on.
       *
       * The TITLE still comes from the window — a renderer knows its panels and nothing about the
       * others, which is why a flat map filled by whoever published last erased the other window's.
       */
      const senderId = event.sender.id;
      /*
       * `Array.isArray`, not `?? []`. The payload crosses IPC from a sandboxed renderer, so it is
       * INPUT: a number or an object reaches `for (const p of panels)` and throws
       * "panels is not iterable" inside an `ipcMain.on` listener — an uncaught exception in the main
       * process. The per-entry `typeof` checks guard the elements; nothing guarded the container.
       */
      const first = panelIdentities.publish(senderId, window.getTitle(), Array.isArray(list) ? list : []);
      /*
       * The teardown listener is registered ONCE per window, on its first publication.
       *
       * The renderer republishes on every layout change — a panel renamed, moved, added — so
       * registering here unconditionally attaches a new `closed` handler each time. They would all
       * do the same harmless thing, but they accumulate for the lifetime of the window and trip
       * Node's max-listeners warning, which is the sort of leak that gets diagnosed as something
       * else entirely. `publish` reports whether this window was new, so the subscription follows
       * the window rather than the message.
       */
      if (first) window.once('closed', () => panelIdentities.forget(senderId));
    },
  );
  filesService.setHolderResolver(async (absPath, reportingWindowId) => {
    const res = (await daemonClient
      // `refreshCwd` — the poll is a second stale at worst, which is invisible in a panel title and
      // wrong here: it answers "another program" about the user's own terminal. Paid on a failure
      // path only.
      .call('terminal.list', { refreshCwd: true })
      .catch((error: unknown) => {
        logCaught('main: list terminals for holder lookup', error);
        return null;
      })) as { sessions?: Array<{ panelId: string; cwd?: string }> } | null;
    // The reporting window decides whether the holder's window gets NAMED (FR-013a).
    const mine = resolveThrongHolder(
      absPath,
      res?.sessions ?? [],
      panelIdentities.identities(reportingWindowId),
    );
    /*
     * FR-012 / FR-014 — and if it is NOT one of ours, ask the platform.
     *
     * `lookupHolder` answers "not identified" today and is tracked as #210. Calling it anyway is the
     * point: without this line the third-party branch would be unattributed by OMISSION, the seam
     * would have no caller, and whoever implements the Restart Manager lookup would have to find
     * this join and wire it themselves — which is exactly the sort of thing that gets implemented
     * and then quietly never invoked. The answer is identical either way, so nothing changes today
     * except that the code now says what it means.
     */
    return mine ?? (await platform.lookupHolder(absPath));
  });

  // Editor panels (006): UI-main-owned, NOT daemon-backed. File I/O via the same
  // IFileSystem; the app-wide open-document registry, dirty-file lock, recovery
  // temps, and cross-window mirror live in the coordinator; the sandboxed renderer
  // reaches them only through the `editor.*` bridge (peer of `files.*`, no daemon).
  const editorService = new EditorService(fileSystem, () => currentSettings);
  const editorRecovery = new EditorRecovery(join(app.getPath('userData'), 'recovery'));
  /*
   * 044 — `PreviewService` observes the coordinator AND reads from it, so the coordinator's one
   * lifecycle-listener slot is a relay filled the moment the service exists, a few lines below. An
   * event before then finds no preview to tell, which is simply true: none can exist before
   * `registerPreviewIpc` runs.
   */
  let previewService: PreviewService | null = null;
  const previewLifecycle: DocumentLifecycleListener = {
    registered: (absPath, panelId) => previewService?.registered(absPath, panelId),
    unregistered: (absPath, panelId) => previewService?.unregistered(absPath, panelId),
    repointed: (from, to, panelId) => previewService?.repointed(from, to, panelId),
    changed: (panelId) => previewService?.changed(panelId),
    dirtyChanged: (panelId, dirty) => previewService?.dirtyChanged(panelId, dirty),
    gridHeirFor: (panelId) => previewService?.gridHeirFor(panelId),
    handedOver: (from, to) => previewService?.handedOver(from, to),
    linkedChanged: (panelId) => previewService?.linkedChanged(panelId),
  };
  /*
   * 044 US7 — the ONE owner of every editor and preview panel's navigation history (Principle XI,
   * contracts/navigation-history.md §1). Constructed before the coordinator and `PreviewService`, which
   * both record into it; every window mirrors it from the `changed` broadcast. The cap is read live, so
   * a `historySize` change applies to the next append — and to every record at once, below.
   */
  const historyPush = createHistoryPush({ all: () => BrowserWindow.getAllWindows() });
  const historyService = new NavigationHistoryService({
    cap: () => currentSettings.editor.navigation.historySize,
    broadcastChanged: historyPush.broadcastChanged,
  });
  registerNavigationHistoryIpc(ipcMain, historyService);
  // 049 R3 — a panel's state waits here between the window that sends it and the window that receives it.
  const panelStateHandoff = new PanelStateHandoff();
  registerPanelStateIpc(ipcMain, panelStateHandoff);
  onSettingsChanged.push((previous, next) => {
    if (previous.editor.navigation.historySize !== next.editor.navigation.historySize) {
      historyService.applyCap(next.editor.navigation.historySize);
    }
  });
  const editorCoordinator = new EditorCoordinator(editorService, editorRecovery, {
    recoveryDebounceMs: 400,
    autoSaveEnabled: () => currentSettings.editor.autoSave,
    // 082: a network path is its own key, so a dropped share never blocks UI main on realpath.
    fileKey: makeRealFileKey({ volumes: platform.volumeRoots() }),
    // The linked-ancestor walk asks nothing of a network volume (082 FR-099, Principle XII).
    volumes: platform.volumeRoots(),
    documentLifecycle: previewLifecycle,
    history: historyService,
    // FR-027c. Read at write time, from the LIVE settings — turning it off must take effect on the
    // very next snapshot, not on the next restart.
    persistUndoHistory: () => currentSettings.editor.persistUndoHistory,
    // Soft external-change detection (FR-028): a per-doc folder watch so a file
    // edited/deleted outside throng is reconciled (reload if clean, warn if dirty).
    fileWatcher: projectWatcher,
    // Mirror an edit (content + dirty) to every OTHER window (FR-034), like the
    // panel-*-sync broadcasts.
    relaySync: (fromWebContentsId, msg) => {
      broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:editor:sync', msg, fromWebContentsId);
    },
    /*
     * 041 FR-013 (#327) — would opening this be refused, and why?
     *
     * `EditorService.load` already knows: it runs the confinement rule and the binary sniff and
     * returns a reason. So the refusal check is that same load, asked before a panel exists, and
     * the answer is filtered through `NOT_A_MISSING_FILE` — which is what makes a MISSING file come
     * back OPENABLE (FR-015). Its panel is what holds the recovered buffer, so refusing it here
     * would delete 018's recovery path with no failing test anywhere near the editor.
     *
     * Reading the file twice on the accepted path is the cost, and it is the right trade: the
     * alternative is a second refusal rule beside the one `load` already applies, and two rules that
     * must agree about what is openable will eventually disagree.
     */
    refusalFor: async (absPath, ownership) => {
      const result = await editorService.load({
        absPath,
        ownerKind: ownership?.ownerKind ?? 'project',
        ownerRoot: ownership?.ownerRoot ?? null,
        allProjectRoots: ownership?.allProjectRoots ?? [],
      });
      /*
       * #719 — a file a BINARY preview provider claims (a PDF, an image, a spreadsheet) has no editor (044
       * FR-073), so it is refused as binary whatever its bytes decode to, or however large it is: the menus
       * offer it no editor on the same rule (`binaryProviderClaims`), and a refusal as binary is what sends it to
       * the OS under `explorer.openUnsupportedInOs` (067 FR-116, FR-117). A missing file, a folder and an
       * out-of-tree file keep their own reasons below.
       */
      const binaryType = binaryProviderClaims(SHIPPED_PREVIEW_PROVIDERS, absPath);
      if (result.ok) return binaryType ? { reason: 'binary' } : undefined;
      if (!NOT_A_MISSING_FILE.has(result.reason)) return undefined;
      if (binaryType && (result.reason === 'utf32' || result.reason === 'not-decodable' || result.reason === 'too-large')) {
        return { reason: 'binary' };
      }
      /*
       * NEVER INVENT AN `out-of-tree` REFUSAL WITHOUT AN OWNER ROOT.
       *
       * `resolveSaveConfinement` falls back to "must be OUTSIDE every project" when a project-owned
       * document has no `ownerRoot` — so an ordinary in-project file comes back `out-of-tree` the
       * moment the owner is unknown, and refusing on that would stop the user opening a file that is
       * perfectly in scope. It is not hypothetical: the first version of this shipped it, and the E2E
       * suite caught normal opens creating no panel at all.
       *
       * Confinement is still enforced — `load` runs the same rule when the panel opens, with the
       * per-panel ownership it actually has. What is declined here is only the PRE-EMPTIVE refusal,
       * and only for the one reason that depends on knowing the owner.
       */
      const ownerUnknown = (ownership?.ownerKind ?? 'project') === 'project' && !ownership?.ownerRoot;
      if (result.reason === 'out-of-tree' && ownerUnknown) return undefined;
      // 059 FR-053 names the encoding a not-decodable file was read as; 077 FR-014 quotes a too-large file's
      // size and the limit it is over.
      if (result.reason === 'not-decodable') return { reason: result.reason, encoding: result.encoding };
      if (result.reason === 'too-large') return { reason: result.reason, size: result.size, limit: result.limit };
      return { reason: result.reason };
    },
    // Raise the window that already owns an open file and focus its Panel (FR-011a).
    focusEditor: (windowId, panelId) => {
      const win = BrowserWindow.getAllWindows().find((w) => String(w.webContents.id) === windowId);
      if (!win) return;
      if (win.isMinimized()) win.restore();
      win.focus();
      win.webContents.send('throng:editor:focus', { panelId });
    },
  });
  editorCoordinatorRef = editorCoordinator;
  /*
   * 044 — the one authority for open previews (data-model §10), beside the coordinator it observes.
   *
   * It reads a standalone file through `editorService` and its own folder watch — never through the
   * coordinator's load — so a preview never makes a file count as open in an editor (FR-025, SC-006).
   * `settings` is the live getter: the update delay, maximum wait, size limit and provider toggles all
   * apply to the next use. Project roots are main's own, from the daemon cache, never the renderer's.
   */
  // 073 R1 — set just below, once the preview service it reads runs from exists.
  const csvGridRef: { current?: CsvGridService } = {};
  const previews = new PreviewService({
    documents: editorCoordinator,
    reader: editorService,
    fs: fileSystem,
    fileWatcher: projectWatcher,
    settings: () => currentSettings,
    registry: SHIPPED_PREVIEW_PROVIDERS,
    projectRoot: async (projectId) => {
      await refreshProjectsCache();
      return [...projectsByRoot.values()].find((p) => p.id === projectId)?.rootFolder;
    },
    push: createPreviewPush({
      fromId: (id) => webContents.fromId(id),
      all: () => BrowserWindow.getAllWindows(),
    }),
    history: historyService,
    windows: {
      mainWindowId: () => currentMainWindow()?.webContents.id ?? null,
      raise: (id) => {
        const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.id === id);
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.focus();
      },
    },
    // 047 R3, FR-041d (contracts/preview-ipc-047.md §5) — fold-state re-keying on parented/standalone
    // transitions and the per-history-entry snapshot, both owned by the coordinator's ONE fold map.
    foldRekey: {
      reparent: (panelId, key, parented) => editorCoordinator.reparentFold(panelId, key, parented),
      forget: (key) => editorCoordinator.forgetFold(key),
      read: (key) => editorCoordinator.readFold(key),
      restore: (key, state) => editorCoordinator.setFoldState(key, state, -1),
    },
    // 073 — a CSV Preview Editor that closes for good releases its grid document (or hands it to an editor).
    runEnded: (panelId) => csvGridRef.current?.release(panelId),
    // 073 T035 — the run moved off the file its own clean grid document held: release that document (FR-060).
    gridDocumentLeft: (panelId) => csvGridRef.current?.release(panelId),
    // 073 FR-033b — the unsaved-on-open prompt's "Save & open" saves the panel's grid document first.
    saveGridDocument: async (panelId) => (await csvGridRef.current?.save(panelId))?.ok === true,
    // #882 — a CSV Preview Editor that opens brings back the unsaved edits its grid document held at the last stop.
    restoreGridDocument: async (panelId, at) => csvGridRef.current?.restore(panelId, at),
  });
  previewService = previews;
  const csvGrid = new CsvGridService(editorCoordinator, previews);
  csvGridRef.current = csvGrid;
  /*
   * 044 — the `throng-preview:` protocol handler. The project root and document for a request come from the
   * preview run `previews` holds for the panel id in the URL, never from the URL itself. 073 R7, 074 R4: the same
   * handler also answers `preview.readSource`, so a renderer that needs a binary provider's BYTES (a workbook,
   * PDF.js, Copy Image) gets them through exactly the confinement, MIME allowlist and size cap an `<img>` request
   * meets — one code path, no second reader.
   */
  const previewProtocol = createPreviewProtocolHandler({
    fs: fileSystem,
    previews,
    settings: () => currentSettings,
    registry: SHIPPED_PREVIEW_PROVIDERS,
  });
  // 054 US2 — a task checkbox in a preview edits its source through the editor authority (FR-024).
  registerPreviewIpc(
    ipcMain,
    previews,
    new TaskToggleService(
      fileSystem,
      editorCoordinator,
      (panelId) => previews.run(panelId),
      () => currentSettings.editor.fallbackEncoding,
    ),
    { grid: csvGrid, readSource: (panelId, asset) => readPreviewSource(previewProtocol, panelId, asset) },
  );
  // A window that has gone views no preview any more; the runs themselves live until `destroyed`.
  app.on('web-contents-created', (_event, contents) => {
    contents.once('destroyed', () => previews.releaseWindow(contents.id));
  });
  /*
   * 044 — the `throng-preview:` protocol on the default session (registered privileged at module top
   * level). The project root and document for a request come from the preview run `previews` holds
   * for the panel id in the URL, never from the URL itself. Handled here, once the service exists and
   * well before the first window is created below, so no window can load a preview URL unhandled.
   */
  protocol.handle(PREVIEW_SCHEME, previewProtocol);
  /*
   * 043 US4 — the replace commit, and the whole of `throng:fileSearch:*` (T086, T094).
   *
   * Constructed HERE rather than beside the scan service because it needs the coordinator: the
   * open/unopened partition is the registry's answer, and an open file's edit goes through its
   * document authority with no view involved (research R7). `currentSettings` is passed as a
   * function so `search.inFiles.warnIrreversibleCommit` is read at commit time — a safety
   * preference the user turns on mid-session must bind on the very next commit (FR-057c).
   */
  registerFileSearchIpc(
    fileSearch,
    (request) =>
      /*
       * `fileSearch` is handed over for FR-083c and nothing else: a commit tells the scan service
       * which files it wrote, so the panel that just made its list agree with the disk is not then
       * told by its own watch that the list disagrees with it.
       */
      new ReplaceCommitService(
        fileSystem,
        editorCoordinator,
        () => currentSettings,
        fileSearch,
      ).commit(request),
  );

  /**
   * FR-027c: turning `persistUndoHistory` OFF purges what is ALREADY on disk.
   *
   * At the moment it is turned off — not at the next keystroke. Waiting for the next snapshot to
   * overwrite each file would leave the user's cut text lying there for as long as they left the
   * document alone, and someone who has just turned this off because they cut a secret into a file
   * is the last person who should have to keep typing to be rid of it.
   */
  onSettingsChanged.push((previous, next) => {
    if (previous.editor.persistUndoHistory && !next.editor.persistUndoHistory) {
      void editorCoordinator.purgePersistedHistories();
    }
  });
  /**
   * …and again at STARTUP, if the setting is already off.
   *
   * The subscriber above only fires on the true → false TRANSITION, which the app can easily never
   * see: the user turns it off and quits; or edits settings.json while throng is closed; or throng
   * dies before the purge lands. In every one of those cases the histories sitting on disk — holding
   * whatever the user cut out of their files — would survive indefinitely, waiting for the panel to
   * be edited again. A setting that means "do not keep my deleted text on disk" has to be true of
   * the disk as it is found, not only of the moment it was changed.
   */
  if (!currentSettings.editor.persistUndoHistory) {
    void editorCoordinator.purgePersistedHistories();
  }
  registerEditorIpc(editorCoordinator, {
    // MAIN's own view of which projects exist, straight from the daemon that owns them (018 / US9).
    // The renderer no longer supplies the roots that parameterise its own confinement check — it asks
    // about a file, and main decides against facts the renderer cannot author.
    //
    // 033 FR-069a — through the SAME cache the file index reads, rather than a second
    // `projects.list` call whose `hiddenPaths` this one used to discard (VIII). Still a fresh list
    // on every call: this parameterises a confinement check, so it answers from the daemon and not
    // from whatever was true last time a window happened to poke it.
    listProjects: async () => {
      await refreshProjectsCache();
      return [...projectsByRoot.values()].map((p) => ({ id: p.id, rootFolder: p.rootFolder }));
    },
    // 047 R3 (contracts/preview-ipc-047.md §5) — resolves a PREVIEW panelId's fold key; an editor
    // panelId is resolved by the coordinator itself and never reaches this.
    previewFold: previews,
  });
  // The OS clipboard, behind the seam (016, FR-013a) — one app-global record of what throng last
  // copied and what SHAPE it was, so a block cut in one window pastes as a block in another.
  registerClipboardIpc(container.get<ClipboardService>(UI_TYPES.ClipboardService));
  /*
   * 075 — Print Preview. One controller for the app (the window is single, FR-071); its print host runs in a
   * session of its own whose only routes are the printable document, the bundled assets and the preview's own
   * images (the app's own `throng-preview:` handler, `previewProtocol`), plus the remote images the preview had shown.
   */
  {
    const rendererRoot = pathToFileURL(resolveFromHere('../renderer/')).href;
    // Built now, at start: its host documents' folder is swept of what a crashed session left (print-host-files.ts).
    const printEngine = new ElectronPrintEngine({
      dir: join(app.getPath('userData'), 'print-jobs', 'hosts'),
      isBundledAsset: (url) => url.startsWith(rendererRoot),
      registerPreviewRoute: (printSession) => printSession.protocol.handle(PREVIEW_SCHEME, previewProtocol),
    });
    app.on('will-quit', () => printEngine.closeAll());
    const printPlacement = new PrintPreviewPlacement();
    const printPlacementFile = new PrintPreviewPlacementFile(join(app.getPath('userData'), 'print-preview-window.json'));
    void printPlacementFile.read().then((raw) => printPlacement.restore(raw));
    const printController = new PrintController({
      engine: printEngine,
      store: new PrintSettingsStore(join(app.getPath('userData'), 'print-settings.json')),
      // The last Print Preview's size and maximised state, kept between sessions (maintainer, 2026-11-22).
      openWindow: (parent, jobId) =>
        openPrintPreviewWindow(parent, jobId, {
          indexHtml: resolveFromHere('../renderer/index.html'),
          preloadPath: resolveFromHere('../preload/preload.cjs'),
          shellIntegration,
          backgroundColor: themeBackground,
          chrome: () => secondaryWindowChrome(platform.windowChrome(), hostTraits().os, { maximise: true }),
          emulateModal: hostTraits().os === 'linux',
          placement: printPlacement,
          onPlacement: () => void printPlacementFile.write(printPlacement.snapshot()),
        }),
      // 075 FR-082 — Save as PDF: the OS's Save dialog over Print Preview, and the window that asked told where it went.
      chooseSavePath: async (window, defaultPath) => {
        // Parented to Print Preview, which stands down from on top while it is open (maintainer, 2026-11-22).
        const native = window.nativeWindow;
        const owner = native instanceof BrowserWindow && !native.isDestroyed() ? native : undefined;
        const options = { defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
        const answer = await aboveThrong(BrowserWindow.getAllWindows(), () =>
          fileDialogs.save(owner, options),
        );
        if (answer.canceled || !answer.filePath) return null;
        return extname(answer.filePath) === '' ? `${answer.filePath}.pdf` : answer.filePath;
      },
      onSaved: (parent, path) => {
        if (parent instanceof BrowserWindow && !parent.isDestroyed()) parent.webContents.send('throng:print:saved', { path });
      },
    });
    registerPrintIpc(printController, shellIntegration);
  }
  // Deleting a file that is open in an editor marks that editor dirty (FR-099): the
  // buffer survives so the user can save it back (re-creating the file) or discard.
  // 050 FR-009 — and a deleted pending item leaves the File Explorer clipboard.
  filesService.setOnDeleted((absPaths) => {
    editorCoordinator.markDeleted(absPaths);
    fileClipboard.dropDeleted(absPaths);
  });
  // #273 — what confines `revealDocument`, since a rootless sub-workspace panel has no root to be
  // confined by: a path may be revealed exactly while some Panel, in some window, is showing it —
  // an editor OR a preview (044 FR-033: a standalone preview shows a file no editor has open).
  filesService.setOpenDocumentCheck(openInEditorOrPreview(editorCoordinator, previews));
  // #681 — the project list's Open in OS Explorer names a project by id. Main's own view of the
  // daemon's projects answers it; a miss re-lists once (a project created since the last refresh).
  const rootOfProject = (projectId: string): string | null =>
    [...projectsByRoot.values()].find((p) => p.id === projectId)?.rootFolder ?? null;
  filesService.setProjectRootResolver(async (projectId) => {
    const cached = rootOfProject(projectId);
    if (cached !== null) return cached;
    await refreshProjectsCache();
    return rootOfProject(projectId);
  });
  // 024 US3 (#85): the inverse — undoing a delete lets a stranded editor become clean again.
  filesService.setOnRestored((absPaths) => void editorCoordinator.markRestored(absPaths));
  // Moving one that is open re-points it instead (019, #87): the move is BRACKETED — announced
  // before the first `fs.move` and again after the last — so the folder watch can never read the
  // file's absence as a deletion and dirty a buffer nobody edited.
  //
  // 044 FR-013c — a standalone preview follows the same bracket. Each setter holds ONE callback, so
  // each is set once, here, with every consumer in order (contracts/preview-ipc.md §3): the
  // coordinator first, so a parented preview has already followed its document through `repointed`
  // by the time `previews.moved` looks.
  //
  // 044 US7 (T155, FR-109) — the second callback then rewrites EVERY history once (never from
  // `markMoved`, which would do it twice) and tells every window, so each rewrites `config.history` and
  // a preview's `config.filePath` for panels its layout holds, mounted or not.
  const inAppMoves = createInAppMoveCallbacks({
    coordinator: editorCoordinator,
    previews,
    history: historyService,
    broadcastFilesMoved: (moves) => historyPush.broadcastFilesMoved(moves),
    clipboard: fileClipboard,
    // 050 R19, 052 FR-001 (R1, R2) — every in-app move, whatever route it took, rewrites the layouts no window
    // holds, so a project or sub-workspace shown later (or after a restart) has its panels' new paths and
    // `movedOut` flags. The held records are the windows' own (`MovedPathSync` & co.), on preview-purge's O6.
    layouts: {
      followMoves: (moves) => {
        void walkMovedLayouts(
          {
            call: <T>(method: string, params: unknown) => daemonClient.call<T>(method, params),
            held: async () => {
              const { projects } = await daemonClient.call<{ projects: Array<{ id: string; isActive?: boolean }> }>(
                'projects.list',
                {},
              );
              return heldRecords(projects, windowManager.childIds());
            },
            notifySubWorkspaceChanged: (id) =>
              broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:subworkspace:changed:push', id),
          },
          moves,
        ).catch((error: unknown) => {
          // Best-effort (FR-009): a layout the walk could not rewrite keeps its old path; the move stands.
          diagnostics.log.warn(
            `[files] rewriting unheld layouts after a move failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      },
    },
  });
  filesService.setOnMoveStarted(inAppMoves.started);
  filesService.setOnMoved(inAppMoves.moved);

  /*
   * 050 R2 — the transfer engine every paste and drag runs through, and its wire
   * (contracts/transfer-ipc.md). It shares `FilesService`'s queue and move bracket, so a cross-project
   * move reaches the same `inAppMoves` consumers an in-project one does (FR-016), and file operations
   * stay one at a time (FR-019e). Sources may come from ANY project root, so the project list is
   * re-read from the daemon before each job (FR-010).
   */
  const freshProjects = async (): Promise<{ id: string; rootFolder: string }[]> => {
    await refreshProjectsCache();
    return [...projectsByRoot.values()].map((p) => ({ id: p.id, rootFolder: p.rootFolder }));
  };
  const transferPush = createTransferPush((windowId, channel, payload) => {
    const target = webContents.fromId(windowId);
    if (!target || target.isDestroyed()) return false;
    target.send(channel, payload);
    return true;
  });
  const transferService = new TransferService({
    fs: fileSystem,
    files: filesService,
    projects: freshProjects,
    events: transferPush.events,
    clash: transferPush.clash,
    clipboard: fileClipboard,
    // Read live, so a change in Preferences applies to the next clash without a restart (FR-018f).
    replaceMode: () => currentSettings.explorer.replaceMode,
  });
  // 050 R11 (FR-019f) — asked FIRST by the main window's close handler, below. The prompt goes to the
  // main window through the TDZ-safe ref: the window does not exist yet when this is built.
  const transferQuitGate = new TransferQuitGate(transferService, (counts) =>
    currentMainWindow()?.webContents.send('throng:transfer:quitPrompt', counts),
  );
  registerTransferIpc(ipcMain, {
    quitChoice: (choice) => transferQuitGate.choose(choice),
    clipboard: fileClipboard,
    transfer: transferService,
    push: transferPush,
    activeRoot: () => filesService.activeRoot(),
    activeProjectId: async () => {
      const root = filesService.activeRoot();
      if (!root) return null;
      await refreshProjectsCache();
      return projectsByRoot.get(normaliseForCompare(root))?.id ?? null;
    },
  });
  // A window that closes mid-question answers Cancel, and a pending cancel choice Keep finished (R9).
  const watchTransferOwner = (contents: WebContents): void => {
    const id = contents.id;
    contents.once('destroyed', () => {
      transferPush.windowGone(id);
      transferService.ownerGone(id);
    });
  };
  for (const contents of webContents.getAllWebContents()) watchTransferOwner(contents);
  app.on('web-contents-created', (_event, contents) => watchTransferOwner(contents));

  // Terminal flavours (005 Phase B): UI main owns shell detection (inline, like
  // the FS seams above), merging the machine's built-ins with settings.terminals.
  // The sandboxed renderer reaches it only through this channel (no daemon).
  const shellDetectionService = createShellDetectionService({
    detection: platform.shellDetection(),
    configStore,
  });
  ipcMain.handle('throng:terminal:listFlavours', () => shellDetectionService.listFlavours());

  /*
   * 039 US3 (#237) — a terminal whose working directory was unavailable starts itself when the
   * directory comes back.
   *
   * In main because the renderer cannot watch it: `files.*` is confined to the ACTIVE PROJECT ROOT,
   * which is exactly the directory that has gone missing here — so the watch that would report its
   * return is the one that could not be established. `IFileWatcher` is the same seam
   * `EditorCoordinator` uses per document for 027 / #161.
   *
   * It does NOT read through the shared project watcher (#306), which is recursive: what it watches
   * is the nearest existing ancestor of a folder that has gone, and for a missing project root that
   * is the home directory, a mount point or `/` — on Linux a recursive watch walks all of it,
   * synchronously, here. `reconnectWatcher` watches one directory's entries, which is all a
   * returning folder needs; `TerminalReconnect` re-targets when an intermediate folder appears.
   */
  const terminalReconnect = new TerminalReconnect({
    fileWatcher: reconnectWatcher(),
    exists: (p) => {
      try {
        return statSync(p).isDirectory();
      } catch (error) {
        logExpected('main: probe terminal cwd', 'this probes a terminal folder that has gone missing; absence is the answer', error);
        return false;
      }
    },
    parentOf: (p) => {
      const up = dirname(p);
      // `dirname` returns its input at a filesystem root, which would otherwise walk forever.
      return up === p ? null : up;
    },
    // ONE message carrying every released panel, so the renderer cannot accidentally raise a notice
    // per panel (FR-033). Broadcast to every window because a Panel may be torn off into a
    // sub-workspace, and the window that owns it is not necessarily the one that armed the watch.
    notify: (panelIds) => {
      broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:terminal:pathBack', { panelIds });
    },
  });
  app.on('will-quit', () => terminalReconnect.dispose());
  ipcMain.handle(
    'throng:terminal:armReconnect',
    (_e, panelId: string, projectId: string, target: string) => {
      terminalReconnect.arm(panelId, projectId, target);
    },
  );
  ipcMain.handle('throng:terminal:disarmReconnect', (_e, panelId: string) => {
    terminalReconnect.disarm(panelId);
  });
  // The RAW detected built-ins — what this machine HAS, not what it will offer to launch (019,
  // C10). The settings editor's picker is built from this; the panel's Flavour dropdown never is.
  ipcMain.handle('throng:terminal:listDetectedFlavours', () =>
    shellDetectionService.listDetectedFlavours(),
  );

  // Live terminals (005 Phase C): the renderer's terminal.* commands route to the
  // daemon (UI main resolves the launch spec); daemon output/exit notifications
  // arrive over a long-lived events socket and are forwarded to every window.
  const outputRoutes = new TerminalOutputRoutes();
  registerTerminalIpc({
    outputRoutes,
    whenProgramsConfirmed: sendPrograms,
    programs,
    reportCustomProblem: (p) => externalPrograms.reportCustom(p),
    clearCustomProblem: (id) => externalPrograms.clearCustom(id),
    daemonClient,
    shellDetection: shellDetectionService,
    attachTimeoutMs: settings.attachTimeoutMs,
    sessionPath,
    // Through the seam (016, FR-013a) — never Electron's clipboard module directly.
    clipboard: container.get<IClipboard>(UI_TYPES.Clipboard),
    // #199: granted from here because only the foreground owner may hand the foreground on.
    foregroundHandoff: container.get<IForegroundHandoff>(UI_TYPES.ForegroundHandoff),
    // 045 FR-080c: `currentSettings` is the parsed snapshot the config watcher keeps fresh, so the
    // NEXT terminal to attach sees a change and a running one is untouched — which is what the
    // requirement asks for and what a process's fixed environment makes true anyway.
    readTerminalSettings: () => currentSettings.terminals,
  });
  /*
   * 029 / #182 — the daemon supervisor.
   *
   * Fed by the events socket that was already there, whose silent forever-reconnect is exactly why
   * a dead daemon left the application looking alive. Restart is injected rather than imported so
   * the supervisor stays ignorant of daemon lifecycle details.
   */
  const daemonSupervisor = new DaemonSupervisor();
  /*
   * #860 hand test — how well throng can reach the daemon, read from every call sent to it and from a heartbeat when
   * nothing has been sent for a while. While it cannot be reached, `DaemonClient` refuses every call at once.
   */
  const daemonLink = new DaemonLinkMonitor({
    status: () => daemonSupervisor.current().status,
    broadcast: (state) => broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:daemon:link', state),
    heartbeat: async () => {
      const status = await daemonClient.getStatus();
      return status.available ? { pid: status.pid } : {};
    },
    log: (line) => console.info(line),
  });
  daemonClient.observe(daemonLink);
  daemonSupervisor.onChange(() => daemonLink.statusChanged());
  // #533 — set for the one restart that replaces another checkout's daemon, at the user's request.
  let replaceForeignOnRestart = false;
  /*
   * The process of a daemon that is there and does not answer, read when the user asks for the restart: once the
   * restart begins the supervisor says `restarting`, and the link no longer calls it hung.
   */
  let hungPidOnRestart: number | null = null;
  daemonSupervisor.setRestartHandler(async () => {
    // The SAME options the app started with — see `daemonOptions`. A restart that reconfigured the
    // daemon behind the user's back would be a stranger bug than the one the control fixes.
    const replaceForeign = replaceForeignOnRestart;
    replaceForeignOnRestart = false;
    // A daemon whose process is there and does not answer still holds its endpoint, so a new one cannot start until it
    // has gone. The user agreed to end it, and its terminals, before asking for this restart.
    // One this throng never heard answer (an earlier throng left it frozen) is found from the daemon's own record.
    const hungPid =
      hungPidOnRestart ??
      (await frozenDaemonPid(
        settings.pipeName,
        systemFrozenDaemonChecks(instanceDatabasePath(app.getPath('userData'), process.env), platform.orphanProcesses(), () =>
          pingDaemon(settings.pipeName, settings.pingTimeoutMs),
        ),
      ));
    hungPidOnRestart = null;
    if (hungPid !== null) await endHungDaemon(hungPid);
    const res = await ensureDaemon({ ...daemonOptions(), replaceForeign });
    noteDaemonResult(res);
    sendProgramsToDaemon();
    if (res.foreign) return false; // still someone else's: nothing of ours is serving
    return res.spawned || (await pingDaemon(settings.pipeName, settings.pingTimeoutMs));
  });
  ipcMain.handle('throng:daemon:restart', () => {
    hungPidOnRestart = daemonLink.current().hung ? daemonLink.pid() : null;
    return daemonSupervisor.requestRestart();
  });
  ipcMain.handle('throng:daemon:state', () => daemonSupervisor.current());
  ipcMain.handle('throng:daemon:link', () => daemonLink.current());
  // #533 — whose daemon this is, and the user's way to make it this build's. Through the supervisor's
  // restart, so the swap reads as "restarting" rather than as the daemon dying under the user.
  ipcMain.handle('throng:daemon:foreign', () => foreignDaemon);
  ipcMain.handle('throng:daemon:replaceForeign', () => {
    replaceForeignOnRestart = true;
    return daemonSupervisor.requestRestart();
  });
  /*
   * 057 — panel attention marks. Main owns the mark state (contracts/app-attention.md); the renderer
   * never sees the daemon. Built by hand like its neighbours here: its windows port needs the live
   * main window, which does not exist when the container is composed.
   */
  let attentionMainWindow: BrowserWindow | null = null;
  let attentionWindowManager: WindowManager | null = null;
  const attentionWindowOf = (id: number): BrowserWindow | undefined =>
    BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.id === id);
  const pendingBadgeImages = new Map<string, (dataUrl: string | null) => void>();
  const attentionWindows: AttentionWindows = {
      ids: () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).map((w) => w.webContents.id),
      focusedId: () => {
        const focused = BrowserWindow.getFocusedWindow();
        return focused && !focused.isDestroyed() ? focused.webContents.id : null;
      },
      mainId: () =>
        attentionMainWindow && !attentionMainWindow.isDestroyed() ? attentionMainWindow.webContents.id : null,
      // The windows that mount AttentionToasts: main and the sub-workspace windows, never Preferences or About.
      toastHostIds: () => {
        const ids: number[] = [];
        if (attentionMainWindow && !attentionMainWindow.isDestroyed()) ids.push(attentionMainWindow.webContents.id);
        for (const childId of attentionWindowManager?.childIds() ?? []) {
          const child = attentionWindowManager?.getChild(childId) as unknown as BrowserWindow | null | undefined;
          if (child && !child.isDestroyed()) ids.push(child.webContents.id);
        }
        return ids;
      },
      send: (windowId, channel, payload) => {
        const win = attentionWindowOf(windowId);
        if (win && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
      },
      broadcast: (channel, payload) => broadcastToWindows(BrowserWindow.getAllWindows(), channel, payload),
      raise: (windowId) => {
        const win = attentionWindowOf(windowId);
        if (win) raiseWindow(win, new ElectronDisplayInfo(() => screen.getAllDisplays()), { minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT });
      },
      requestBadgeImage: (windowId, req) =>
        new Promise<string | null>((resolve) => {
          const win = attentionWindowOf(windowId);
          if (!win) return resolve(null);
          const requestId = randomUUID();
          const timer = setTimeout(() => {
            pendingBadgeImages.delete(requestId);
            resolve(null);
          }, 2000);
          pendingBadgeImages.set(requestId, (dataUrl) => {
            clearTimeout(timer);
            pendingBadgeImages.delete(requestId);
            resolve(dataUrl);
          });
          win.webContents.send('throng:attention:badgeImage', { requestId, ...req });
        }),
  };
  const attentionService = new AttentionService({
    windows: attentionWindows,
    daemon: { call: <T>(method: string, params: unknown) => daemonClient.call<T>(method, params) },
    notifier: container.get<ISystemNotifier>(UI_TYPES.SystemNotifier),
    badge: container.get<ITaskbarBadge>(UI_TYPES.TaskbarBadge),
    settings: () => currentSettings,
    log: (message, err) => diagnostics.log.warn(`${message} ${err instanceof Error ? err.message : String(err)}`),
  });
  // 057 FR-110: an ordinary notice reaches the OS through the same notifier and window port.
  const noticeOs = new NoticeOs({
    notifier: container.get<ISystemNotifier>(UI_TYPES.SystemNotifier),
    windows: attentionWindows,
    settings: () => currentSettings,
  });
  ipcMain.on('throng:notices:toOs', (_event, payload: unknown) => noticeOs.show(payload));
  attentionOnProjectsListed = (ids) => attentionService.reconcileProjects(ids);
  onSettingsChanged.push((previous, next) => attentionService.onSettingsChanged(previous, next));
  // The renderer cannot know its own webContents id, so the id on a FocusReport is stamped here and
  // whatever the renderer sent is ignored.
  ipcMain.on('throng:attention:focus', (event, payload: unknown) => {
    const r = payload as Partial<FocusReport> | null;
    const windowId = senderWebContentsId(event.sender);
    if (!r || windowId === null || !Array.isArray(r.hostedPanels)) return;
    attentionService.onFocusReport({
      windowId,
      windowFocused: r.windowFocused === true,
      focusedPanelId: typeof r.focusedPanelId === 'string' ? r.focusedPanelId : null,
      hostedPanels: r.hostedPanels,
    });
  });
  // 068 FR-063: a notice's link — usable with no attention mark; answers whether it navigated.
  ipcMain.handle('throng:attention:goToPanel', async (_event, payload: unknown) => {
    const p = payload as { panelId?: unknown; projectId?: unknown } | null;
    if (!p || typeof p.panelId !== 'string') return false;
    return attentionService.goToPanel({
      panelId: p.panelId,
      ...(typeof p.projectId === 'string' && p.projectId !== '' ? { projectId: p.projectId } : {}),
    });
  });
  ipcMain.handle('throng:attention:panelsExist', async (_event, payload: unknown) => {
    const list = (payload as { panels?: unknown } | null)?.panels;
    if (!Array.isArray(list)) return [];
    const refs = list.flatMap((r: unknown) => {
      const p = r as { panelId?: unknown; projectId?: unknown } | null;
      return p && typeof p.panelId === 'string'
        ? [{ panelId: p.panelId, ...(typeof p.projectId === 'string' && p.projectId !== '' ? { projectId: p.projectId } : {}) }]
        : [];
    });
    return [...(await attentionService.existingPanels(refs))];
  });
  ipcMain.on('throng:attention:goTo', (_event, payload: unknown) => {
    const p = payload as { panelId?: unknown } | null;
    if (p && typeof p.panelId === 'string') attentionService.goTo(p.panelId);
  });
  // 057 round 12 (FR-125): the panel menu's Flag.
  ipcMain.on('throng:attention:flag', (_event, payload: unknown) => {
    const p = payload as Record<string, unknown> | null;
    if (!p || typeof p.panelId !== 'string' || typeof p.projectId !== 'string') return;
    const text = (v: unknown): string => (typeof v === 'string' ? v : '');
    attentionService.flag({
      panelId: p.panelId,
      projectId: p.projectId,
      panelTitle: text(p.panelTitle),
      tabTitle: text(p.tabTitle),
      projectName: text(p.projectName),
    });
  });
  // The title menu's Unflag (v1 review): the panel's mark clears.
  ipcMain.on('throng:attention:unflag', (_event, payload: unknown) => {
    const panelId = (payload as { panelId?: unknown } | null)?.panelId;
    if (typeof panelId === 'string') attentionService.unflag(panelId);
  });
  // 057 FR-007 (#541): panels a Tab destroy or a sub-workspace ended — a mark never outlives its panel.
  ipcMain.on('throng:attention:panelsDestroyed', (_event, payload: unknown) => {
    const ids = (payload as { panelIds?: unknown } | null)?.panelIds;
    if (!Array.isArray(ids)) return;
    for (const id of ids) if (typeof id === 'string') attentionService.onPanelDestroyed(id);
  });
  // 076 FR-022: a panel's own toggle turned its notifications off, and its layout save landed — its terminal mark goes now.
  ipcMain.on('throng:attention:panelIgnored', (_event, payload: unknown) => {
    const id = (payload as { panelId?: unknown } | null)?.panelId;
    if (typeof id === 'string') attentionService.panelIgnored(id);
  });
  // T068: a renderer that registers late pulls the set it missed; T069: one that can draw the badge says so.
  ipcMain.handle('throng:attention:getMarks', () => ({ marks: attentionService.currentMarks() }));
  ipcMain.on('throng:attention:badgeReady', () => attentionService.onBadgeAnswererReady());
  ipcMain.on('throng:attention:badgeImage', (_event, payload: unknown) => {
    const p = payload as { requestId?: unknown; dataUrl?: unknown } | null;
    if (!p || typeof p.requestId !== 'string') return;
    pendingBadgeImages.get(p.requestId)?.(typeof p.dataUrl === 'string' ? p.dataUrl : null);
  });
  app.on('browser-window-created', (_event, win) => {
    const id = win.webContents.id;
    // 082 FR-109 — edits still inside the auto-save debounce are written by main: the window's page cannot wait for it.
    win.on('close', () => void editorCoordinator.flushAutoSaveFor(String(id)));
    win.on('closed', () => attentionService.onWindowClosed(id));
    // Window focus is main's to judge: a minimised window's renderer stops reporting (rAF pauses), so
    // its last report would keep a panel "attended" for ever.
    // T068/T069: a window that has just loaded missed every broadcast so far, and can now draw the badge.
    win.webContents.on('did-finish-load', () => {
      attentionService.sendMarksTo(id);
      attentionService.onBadgeAnswererReady();
    });
    const refocus = (): void => attentionService.onWindowFocusChanged();
    win.on('focus', refocus);
    win.on('blur', refocus);
    win.on('minimize', refocus);
    win.on('restore', refocus);
    win.on('hide', refocus);
    win.on('show', refocus);
  });
  const daemonEvents = new DaemonEvents(settings.pipeName, daemonSupervisor, {
    onSignal: (signal) => attentionService.onSignal(signal),
    onConnected: () => {
      // The heartbeat starts once the daemon has first answered, so a launch still starting it is never called unreachable.
      daemonLink.start();
      void attentionService.onDaemonConnected();
      // A daemon that has just come up (or come back) holds no map: send it again.
      programsPush.reset();
      // The one ask at startup got no answer when this component was not there yet.
      void (firstProjectList.isKnown() ? Promise.resolve() : refreshProjects()).then(sendPrograms);
    },
  }, outputRoutes, peerGate, externalPrograms);
  daemonEvents.start();
  /*
   * 057 FR-091 — a mark raised in the last 250 ms is still waiting out the sync debounce when the
   * user quits, and would never reach the daemon ledger. Hold the quit, for at most a second, to send
   * it; the daemon socket is still open here because `daemonEvents.stop()` runs after.
   *
   * Only while a sync is pending, and finished with `app.exit`, not a second `app.quit()`: Electron
   * stays "quitting" after a prevented will-quit, so that call is ignored and the main process lingered
   * with no windows (phase9.e2e.ts FR-047 timed out on every relaunch). Every other will-quit listener
   * has already run by then.
   */
  const stopAttention = (): void => {
    daemonEvents.stop();
    daemonSupervisor.dispose();
    daemonLink.dispose();
    attentionService.dispose();
  };
  app.on('will-quit', (event) => {
    // 082 FR-110 — an edit typed inside the recovery debounce is written before the process goes, on every
    // quit path (the close flow flushes too; this covers the ones that skip it).
    onWillQuit(event, {
      attention: attentionService,
      recovery: editorCoordinator,
      stop: stopAttention,
      exit: (code) => app.exit(code),
      timeoutMs: 1000,
    });
  });

  // Window geometry persistence (FR-047) restored onto a visible display (FR-028).
  const displayInfo = new ElectronDisplayInfo(() => screen.getAllDisplays());
  const statePath = join(app.getPath('userData'), 'window-state.json');

  // The main window plus every detached sub-workspace window form a single
  // focus/raise group; closing the main window closes them all (Constitution XI).
  const windowManager = new WindowManager();
  const mainWindow = await createMainWindow(
    settings,
    displayInfo,
    statePath,
    themeBackground(),
    shellIntegration,
  );
  windowManager.registerMain(mainWindow);
  instanceMainWindow = mainWindow; // a second launch brings THIS window forward (058 FR-018)
  attentionMainWindow = mainWindow;
  attentionWindowManager = windowManager;

  /*
   * 055 — the resource monitor. The collector is a separate Node process (R1), so measuring throng
   * costs none of throng's own event loops; this host only forks it, answers its roster requests and
   * relays. UI roles are re-read when a window or an Electron child comes or goes, never per tick.
   */
  const uiProcesses = (): RosterUiProcess[] => {
    const out: RosterUiProcess[] = [{ pid: process.pid, role: 'main', label: 'Application' }];
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      const pid = win.webContents.getOSProcessId();
      const label = win === mainWindow ? 'Main window' : win.getTitle() || 'Window';
      if (pid > 0) out.push({ pid, role: 'window', label });
    }
    for (const m of app.getAppMetrics()) {
      if (m.type === 'GPU') out.push({ pid: m.pid, role: 'gpu', label: 'GPU' });
      else if (m.type === 'Utility') out.push({ pid: m.pid, role: 'utility', label: m.serviceName ?? m.name ?? 'Utility' });
    }
    return out;
  };
  const { ELECTRON_RUN_AS_NODE: _dropRunAsNode, ...collectorEnv } = process.env;
  // 066 FR-005 / FR-017 — the collector keeps its own session log in the one logs folder, levelled and
  // retained by the same settings as the daemon's (`collector-log.ts` reads these).
  const collectorLogEnv: NodeJS.ProcessEnv = {
    ...collectorEnv,
    THRONG_LOG_DIR: diagnostics.logDir,
    THRONG_LOG_LEVEL: startupLogLevel,
    THRONG_LOG_MAX_BYTES: String(startupDiagnostics.maxFileBytes),
    THRONG_LOG_KEEP_DAYS: String(startupDiagnostics.keepDays),
    THRONG_LOG_MAX_TOTAL_BYTES: String(startupDiagnostics.maxTotalBytes),
    THRONG_LOG_SALT: diagnostics.salt,
  };
  const resourceMonitor = new ResourceMonitorHost({
    collectorEntry: resolveFromHere('../collector/resource-collector-entry.js'),
    nodeExe: resolveDaemonNodeExe(
      undefined,
      (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
      existsSync,
      collectorEnv,
    ),
    // child-exempt: ResourceMonitorHost watches the collector it forks through this seam (watchChild there)
    fork: (entry, execPath) =>
      fork(entry, [], { execPath, env: collectorLogEnv, serialization: 'json', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true }),
    daemonRoster: () => daemonClient.call<DaemonRoster>(RESOURCES_ROSTER_METHOD, {}),
    uiProcesses,
    documentEstimates: () => editorCoordinator.documentEstimates(),
    previewEstimates: () => previews.previewEstimates(),
    settings: () => currentSettings,
    send: (windowId, channel, payload) => {
      const win = BrowserWindow.fromId(windowId);
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    },
    mainWindowId: () => currentMainWindow()?.id ?? null,
    log: (level, message) => diagnostics.log.log(level, message),
    broadcast: (channel, payload) => {
      for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, payload);
    },
  });
  /*
   * 055 R14 — the monitor window: built like Preferences (frameless, movable, parented to the main
   * window, its layering shared), loaded from the same renderer entry with `?monitor`.
   */
  let resourcesIpc: ResourcesIpcSurface | null = null;
  const monitorWindow = new ResourceMonitorWindow({
    createWindow: ({ bounds, parent }) => {
      const win = new BrowserWindow({
        ...bounds,
        minWidth: MONITOR_MIN_SIZE.width,
        minHeight: MONITOR_MIN_SIZE.height,
        // The monitor's Minimise is its own (FR-085): it closes into the status bar. Windows and Linux draw that button
        // and turn the OS minimise off; on macOS the yellow light is it (070 FR-026, routed below).
        ...monitorWindowChrome(platform.windowChrome(), hostTraits().os),
        ...(parent ? { parent: parent as BrowserWindow } : {}),
        movable: true,
        resizable: true,
        title: 'Resource Monitor — throng',
        icon: appIcon(),
        backgroundColor: themeBackground(),
        show: false,
        webPreferences: {
          preload: resolveFromHere('../preload/preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      wireWindowMaximizeEvents(win);
      // 070 FR-026: on macOS the yellow light sends the monitor to the status bar, as the Minimise button does elsewhere.
      routeMonitorMinimise(win, hostTraits().os, (opts) => void monitorWindow.minimise(opts));
      denyRendererWindows(win.webContents, shellIntegration);
      revealWhenPainted(win);
      const unwireLayering = wireFloatingLayering(win);
      win.on('closed', () => {
        unwireLayering();
        const main = currentMainWindow();
        if (main && !main.isDestroyed()) main.focus();
      });
      void win.loadFile(resolveFromHere('../renderer/index.html'), { query: { monitor: '1' } });
      return win;
    },
    mainWindow: () => currentMainWindow() ?? null,
    workAreas: () => screen.getAllDisplays().map((d) => d.workArea),
    statusRect: () => resourcesIpc?.requestStatusRect() ?? Promise.resolve(null),
    schedule: (fn, ms) => void setTimeout(fn, ms),
  });
  resourcesIpc = registerResourcesIpc(ipcMain, {
    host: resourceMonitor,
    windowIdOf: (sender) => BrowserWindow.fromWebContents(sender)?.id ?? null,
    osPidOf: (sender) => sender.getOSProcessId(),
    sendTo: (windowId, channel, payload) => {
      const win = BrowserWindow.fromId(windowId);
      if (!win || win.isDestroyed()) return false;
      // R12: the routed Destroy may confirm in that window, so it comes forward to show it.
      if (win.isMinimized()) win.restore();
      win.focus();
      win.webContents.send(channel, payload);
      return true;
    },
    mainWindowId: () => currentMainWindow()?.id ?? null,
    postToMainWindow: (channel, payload) => {
      const main = currentMainWindow();
      if (!main || main.isDestroyed()) return false;
      main.webContents.send(channel, payload);
      return true;
    },
    monitor: monitorWindow,
  });
  onSettingsChanged.push((previous, next) => {
    if (JSON.stringify(previous.resourceMonitor) !== JSON.stringify(next.resourceMonitor)) resourceMonitor.settingsChanged();
  });
  const watchWindowForResources = (win: BrowserWindow): void => {
    const id = win.id;
    win.on('closed', () => resourceMonitor.windowClosed(id));
  };
  watchWindowForResources(mainWindow);
  app.on('browser-window-created', (_event, win) => {
    resourceMonitor.uiChanged();
    watchWindowForResources(win);
  });
  app.on('child-process-gone', () => resourceMonitor.uiChanged());
  app.on('will-quit', () => resourceMonitor.stop());
  resourceMonitor.start();
  /*
   * 044 FR-063 — a preview provider turned off, MAIN's half (contracts/preview-ipc.md §5).
   *
   * `onSettingsChanged` is a list, so this is one more subscriber and replaces none. The transition is
   * core's `providersTurnedOff` (T014), read here once for main and once per window by
   * `PreviewProviderSync` for the layout that window holds — neither reads the other's half. For the ids
   * it returns, main drops every run (each broadcasts `openChanged { open: false }` as its path empties),
   * and purges the layouts no window holds (O6, `preview-purge.ts`).
   *
   * Registered HERE, once the window manager exists, because the purge asks it which sub-workspaces are
   * held. A settings change before this line has no window and no preview to act on.
   *
   * The request filter's `remoteImages` needs nothing: `installRendererRequestFilter` reads the live
   * settings on every request (FR-092), so a provider turned off stops its remote images at once.
   */
  onSettingsChanged.push((previous, next) => {
    const off = providersTurnedOff(previous.editor.previews, next.editor.previews, SHIPPED_PREVIEW_PROVIDERS);
    if (off.length === 0) return;
    for (const id of off) previews.dropProvider(id);
    void purgeUnloadedPreviews(
      {
        call: <T>(method: string, params: unknown) => daemonClient.call<T>(method, params),
        held: async () => {
          const { projects } = await daemonClient.call<{ projects: Array<{ id: string; isActive?: boolean }> }>(
            'projects.list',
            {},
          );
          return {
            projectIds: new Set(projects.filter((p) => p.isActive === true).map((p) => p.id)),
            subWorkspaceIds: new Set(windowManager.childIds()),
          };
        },
        newPanelId: () => randomUUID(),
        // 044 US4 fix round 1, item 1 — the exact broadcast a hand destroy sends
        // (`destroy-sub-workspace.ts`), so the sidebar's sub-workspace list and an open detach context
        // refresh even though no window made this edit.
        notifySubWorkspaceChanged: (id) =>
          broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:subworkspace:changed:push', id),
      },
      previewPurgePredicate(SHIPPED_PREVIEW_PROVIDERS, off),
    ).catch((error: unknown) => {
      // Best-effort: a record the walk could not rewrite is still filtered on its next restore (FR-067).
      diagnostics.log.warn(`[preview] purging unloaded previews failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  });
  // When the main window is gone, tear down the drag ghost (#110). The ghost is a real
  // BrowserWindow loaded once and only HIDDEN between drags, so after any drag it outlives
  // every real window and — being hidden, not closed — keeps `window-all-closed` from firing,
  // so `app.quit()` (below) is never reached and the process lingers. `will-quit`/`before-quit`
  // cannot host this: they are downstream of the quit that the live ghost prevents. Disposing on
  // the main window's `closed` (its children are closed by the WindowManager on the same event)
  // lets the last window's close actually end the app.
  mainWindow.on('closed', () => {
    disposeGhost();
    closeHelpWindow(); // 080 FR-054 — Help closes with throng
  });
  // Now the main window exists, the About menu can parent to it (see the nullable
  // ref above — set here so a menu click before this point opens About unparented
  // rather than crashing on the not-yet-initialised `const mainWindow`).
  mainWindowRef = mainWindow;
  openFolderWindow = mainWindow;

  // App-close warning with running terminals (FR-015). Intercept the main window
  // close: if the daemon reports running sessions, ask the renderer for the
  // three-choice decision (leave running / terminate all / cancel) and act on it;
  // with none (or the daemon unreachable), close normally.
  let allowClose = false;
  // 067 FR-037: the shutdown in progress, if any, so Cancel can reach it. A fresh one per close.
  let activeShutdown: ShutdownDriver | null = null;
  /*
   * 070 FR-028 (contracts/app-lifecycle-macos.md, research R18): on macOS closing the window hides it and the QUIT runs
   * this shutdown; null everywhere else, where the window close runs it as it always has.
   */
  const macLifecycle = hostTraits().os === 'macos' ? createMacLifecycle() : null;
  /** Set when the system ends the session (082 FR-111); a macOS quit that follows is then let through. */
  let sessionEnd: { ending: () => boolean } | null = null;
  /** A shutdown that will not finish: the app keeps running (and, on macOS, a later quit starts afresh). */
  const shutdownCancelled = (): void => {
    activeShutdown = null;
    macLifecycle?.onShutdownCancelled();
    systemQuit = 'none';
  };
  // The running terminals (with display metadata) for the close warning. Returns
  // null when the query itself fails (daemon hiccup) — the caller then still WARNS
  // rather than silently closing, so a running terminal is never lost to an error.
  interface RunningTerminal {
    panelId: string;
    projectId?: string;
    meta?: { projectName?: string; tabName?: string; panelName?: string; flavourLabel?: string };
  }
  const runningTerminals = async (): Promise<RunningTerminal[] | null> => {
    try {
      const { sessions } = await daemonClient.call<{
        sessions: Array<{ panelId: string; projectId?: string; status: string; meta?: RunningTerminal['meta'] }>;
      }>('terminal.list', {});
      const running = (Array.isArray(sessions) ? sessions : [])
        .filter((s) => s.status === 'running')
        .map((s) => ({ panelId: s.panelId, projectId: s.projectId, meta: s.meta }));
      console.log(`[throng] app-close: ${running.length} running terminal(s)`);
      return running;
    } catch (error) {
      console.error('[throng] app-close: terminal.list failed:', (error as Error).message);
      return null; // unknown → warn to be safe
    }
  };
  // ── The shutdown drain (019 / FR-010, issue #86) ──────────────────────────────────────
  //
  // Ask EVERY window to settle its deferred writes, and AWAIT the acks before allowing the
  // close. The layout blob — split structure AND per-panel zoom — rides a 400ms debounce, and
  // the ordinary close fired on a 250ms timer, so a decision the user had just watched the app
  // accept died with the renderer. Terminate All survived only because its prompt detained the
  // user past the debounce.
  //
  // Correctness must not depend on how long a dialog detains someone, so the close now waits
  // on the ACK, not on a clock. Widening the 250ms timer past the debounce would preserve the
  // bug's shape and merely widen the accident; FR-011 refuses it explicitly.
  //
  // The drain NAMES NO WINDOWS — it asks `getAllWindows()`, exactly as `relaySync` does.
  // Sub-workspace windows carry their own layout writes on the same close-all cascade (C6);
  // the preferences window carries config writes and is Electron-parented rather than in the
  // cascade at all; and the workspace window itself writes config too. Every enumeration
  // anyone attempted omitted one of them, so this asks the list instead of reciting it.
  //
  // What the list is filtered on is CAN THIS WINDOW ANSWER — not what kind of window it is.
  // `getAllWindows()` also returns the drag ghost: a real BrowserWindow with NO PRELOAD,
  // loaded from a `data:` URL and merely HIDDEN on drop, so it lives for the rest of the
  // session. It has no `window.throng`, never registers the drain handler, and can never ack —
  // asking it cost EVERY subsequent close the full budget, and a session containing one drag
  // is the ordinary session. The cure is not a list of window kinds (C23 refuses that: every
  // such list omitted somebody) and not a wider timer (FR-011 refuses that): a window is
  // drained iff its renderer TOLD US it is listening (`drainableWindows`, populated at module
  // scope). A window that has not said so has no drain handler, and therefore no deferred write,
  // to settle — the announcement is sent when the handler is registered, at the renderer's entry
  // point, before React mounts and so before any write can be scheduled. Ordering, not timing.
  const drainAllWindows = async (): Promise<void> => {
    const windows = BrowserWindow.getAllWindows().filter(
      (w) => !w.isDestroyed() && drainableWindows.has(w.webContents.id),
    );
    await Promise.all(
      windows.map(
        (win) =>
          new Promise<void>((resolve) => {
            const requestId = randomUUID();
            let settled = false;
            const done = (why?: string): void => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              ipcMain.removeListener('throng:appClose:drained', onAck);
              // …and the same for the death-watch below, whichever of the two fired first. (It
              // is `once`, so a window that DIED has already dropped it — and its webContents
              // must not be touched afterwards.)
              if (!win.isDestroyed()) win.webContents.removeListener('destroyed', onDestroyed);
              if (why) console.warn(`[throng] app-close: drain ${why}`);
              resolve();
            };
            // Correlated by `requestId`: a stale ack from an earlier drain cannot satisfy
            // this one.
            const onAck = (_event: unknown, req: unknown): void => {
              if ((req as { requestId?: string })?.requestId === requestId) done();
            };
            const onDestroyed = (): void => done();
            // A BACKSTOP, never the mechanism: a wedged or crashed renderer must not hold the
            // app open forever. A lapsed budget logs and closes anyway.
            const timer = setTimeout(
              () => done(`budget lapsed after ${settings.shutdownDrainTimeoutMs}ms — closing anyway`),
              settings.shutdownDrainTimeoutMs,
            );
            ipcMain.on('throng:appClose:drained', onAck);
            // A window that died mid-drain owes nothing: skip it rather than wait out its budget.
            win.webContents.once('destroyed', onDestroyed);
            if (win.isDestroyed()) {
              done();
              return;
            }
            win.webContents.send('throng:appClose:drain', { requestId });
          }),
      ),
    );
  };

  // 067 FR-040 — the steps a shutdown already does, reported one by one.
  const drainStep: ShutdownStep = {
    id: 'drain',
    summary: 'Saving your workspace',
    expectedMs: 300,
    run: () => drainAllWindows(),
  };
  const publishShutdown = (view: ShutdownView): void => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('throng:appClose:progress', view);
  };
  const newShutdownDriver = (): ShutdownDriver =>
    new ShutdownDriver(publishShutdown, () => Date.now(), undefined, (message) => diagnostics.log.info(message));
  /** Run a shutdown, then close, unless Cancel took it back. Past this point Cancel does nothing. */
  const finishShutdown = async (driver: ShutdownDriver, steps: readonly ShutdownStep[], delayMs: number): Promise<void> => {
    const ended = await finishClosing(
      driver,
      steps,
      {
        flushRecovery: () => editorCoordinator.flushRecovery(),
        pointOfNoReturn: () => {
          allowClose = true;
          // 070 FR-028 / #86: drained, so Preferences must not veto the close that ends the app — on macOS
          // that close is `app.quit()`, which any prevented window close aborts.
          releasePreferencesForShutdown();
        },
        // A launch from here on must not be told about this instance (067 edge case: opening a folder while closing).
        releaseLock: () => instanceGuard.release(),
        close: () => {
          // macOS: the quit asked for this shutdown, so finishing it is quitting (the window close alone would only hide).
          if (macLifecycle) {
            macLifecycle.onShutdownFinished();
            app.quit();
            return;
          }
          if (!mainWindow.isDestroyed()) mainWindow.close();
        },
        exit: () => app.exit(0),
        log: (message) => diagnostics.log.info(message),
      },
      delayMs,
    );
    // One that a quit from the system took over from has nothing to take back: that quit is closing throng.
    if (ended === 'closing' || (activeShutdown !== null && activeShutdown !== driver)) return;
    shutdownCancelled();
    broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:appClose:cancelled', null);
  };
  ipcMain.on('throng:appClose:cancel', () => activeShutdown?.cancel());
  /*
   * 070 FR-028 — macOS: a quit (Cmd+Q, the app menu, the Dock, logout) is held and runs the shutdown above through the
   * window's own close, closing progress and the terminals prompt included; its finish quits. A Dock click shows the
   * hidden window again.
   */
  if (macLifecycle) {
    app.on('before-quit', (e) => {
      // A main window already destroyed (the E2E harness's teardown, a crash) has no shutdown left to show: let it go.
      if (mainWindow.isDestroyed()) return;
      // The system is ending the session (082 FR-112): this quit is neither held nor asked about; the save-on-quit runs.
      if (sessionEnd?.ending()) return;
      const decision = macLifecycle.onBeforeQuit();
      if (decision === 'allow') return;
      e.preventDefault();
      if (decision === 'start-shutdown' && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.close();
      }
    });
    app.on('activate', () => {
      if (macLifecycle.onActivate() === 'show' && !mainWindow.isDestroyed()) mainWindow.show();
    });
  }

  // A reloaded or crashed renderer cannot answer a prompt, so it must not leave the window unclosable.
  mainWindow.webContents.on('did-start-loading', () => {
    activeShutdown = null;
    // 070 FR-028: the quit that renderer was prompting for is gone with it, so the next Cmd+Q can start one.
    macLifecycle?.onRendererReloaded();
  });

  /*
   * #699 — a quit from the system. On Windows and Linux the user closes throng by closing its window, so a quit
   * (`before-quit`) arriving while the window is still open came from outside: Electron turns SIGTERM (power-off,
   * logout, `kill`) into one. Nobody is there to answer the running-terminals warning, and the system gives up on
   * throng after a few seconds, so that close saves the workspace and goes, leaving the terminals to the daemon,
   * which gets its own signal. macOS routes every quit through its lifecycle above (070 FR-028).
   */
  let systemQuit: 'none' | 'requested' | 'running' = 'none';
  if (!macLifecycle) {
    app.on('before-quit', () => {
      if (!allowClose && !mainWindow.isDestroyed() && systemQuit === 'none') systemQuit = 'requested';
    });
  }
  const closeForSystemQuit = (): void => {
    systemQuit = 'running';
    diagnostics.log.info('app-close: quit from the system — saving the workspace and closing without asking');
    // A warning already on screen (the user's own close, still unanswered) gives way to this one.
    activeShutdown?.cancel();
    mainWindow.webContents.send('throng:appClose:begin');
    mainWindow.webContents.send('throng:appClose:closing', { message: 'Closing throng…' });
    const driver = newShutdownDriver();
    activeShutdown = driver;
    void finishShutdown(driver, [drainStep], 0);
  };

  /*
   * 082 FR-111, FR-112 — the operating system ending the session (log out, shut down): geometry first, then the
   * same save-on-quit as the system quit above, without a prompt, on each platform's own route.
   */
  sessionEnd = wireSessionEnd({
    os: hostTraits().os,
    window: mainWindow,
    powerMonitor,
    saveGeometry: () => {
      if (!mainWindow.isDestroyed()) saveWindowState(statePath, { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() });
    },
    saveOnQuit: () => {
      if (allowClose || mainWindow.isDestroyed() || systemQuit === 'running') return;
      closeForSystemQuit();
    },
  });

  mainWindow.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    if (systemQuit === 'running') return;
    if (systemQuit === 'requested') {
      closeForSystemQuit();
      return;
    }
    // 070 FR-028: on macOS a close with no quit in progress leaves throng in the Dock, renderer and layout alive.
    if (macLifecycle?.onMainWindowClose() === 'hide') {
      // 080 FR-054 — the window is only hidden, so `closed` never fires: Help, unparented, closes here with it.
      closeHelpWindow();
      mainWindow.hide();
      return;
    }
    // 067 FR-038: one shutdown at a time. A second close (Alt+F4, the taskbar) must not start another, whose driver
    // would take the Cancel while the first one carried on and closed the window.
    if (activeShutdown) return;
    // 050 FR-019f — a paste running or queued is asked about BEFORE anything else. Once the user's
    // answer lets the close go on, it starts again from the top: the gate is idle then, so the
    // ordinary flow below runs, terminals prompt included. Dismissed → the window stays open.
    const pastes = transferService.busy();
    if (pastes.running + pastes.queued > 0) {
      void transferQuitGate.check().then((proceed) => {
        if (proceed && !mainWindow.isDestroyed()) mainWindow.close();
        else if (!proceed) macLifecycle?.onShutdownCancelled();
      });
      return;
    }
    // Immediately show a blocking overlay (spinner + wait cursor) so the click gives
    // instant feedback, THEN resolve into the warning or the closing message once we
    // know whether any terminals are running.
    mainWindow.webContents.send('throng:appClose:begin');
    const driver = newShutdownDriver();
    activeShutdown = driver;
    void (async () => {
      const terminals = await runningTerminals();
      if (terminals && terminals.length === 0) {
        // Definitely nothing to warn about: keep the blocking overlay, then quit.
        mainWindow.webContents.send('throng:appClose:closing', { message: 'Closing throng…' });
        // THE EXIT THAT LOST THE WRITE (#86): no prompt to stall on, so nothing here ever
        // outlived the 400ms debounce. Drain first, and only then allow the close. The 250ms beat
        // REMAINS, and is no longer a correctness device: it lets the overlay paint.
        await finishShutdown(driver, [drainStep], 250);
      } else if (driver.cancelled) {
        shutdownCancelled();
        broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:appClose:cancelled', null);
      } else {
        // Some terminals, or null (query failed → assume terminals may be running).
        mainWindow.webContents.send('throng:appClose:prompt', {
          count: terminals?.length ?? null,
          terminals: terminals ?? [],
        });
      }
    })();
  });
  ipcMain.on('throng:appClose:choice', (_event, choice: unknown) => {
    if (choice !== 'terminate' && choice !== 'leave') {
      shutdownCancelled(); // cancel/unknown → stay open
      return;
    }
    const driver = newShutdownDriver();
    activeShutdown = driver;
    void (async () => {
      const steps: ShutdownStep[] = [];
      if (choice === 'terminate') {
        // 005 US3 — every window first, so each terminal's exit reaches a panel that knows throng
        // ended it: no notice, and no revert for the drain below to persist. Sent before the kill on
        // the same channel order the exits will follow.
        broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:appClose:terminating', null);
        // 051 FR-015a (R8): nothing may be left behind, so an end that fails is forced; each call
        // settles within two end limits, which the 2 s default budget cannot cover. A failed step
        // still allows the close (the driver logs it).
        steps.push(...terminateSteps((await runningTerminals()) ?? [], endTerminalsThrough(daemonClient)));
      }
      // BOTH exits drain — 'terminate' and 'leave' alike. These are the paths that survive
      // by ACCIDENT today, the prompt having detained the user past the debounce, and a fix
      // that drained only the broken exit would leave the two halves disagreeing on how long
      // a dialog must be read for. They agree by construction now.
      steps.push(drainStep);
      await finishShutdown(driver, steps, 0);
    })();
  });

  // Lazy reopen (FR-013): the renderer asks to open a sub-workspace by id. If a
  // window is already open for it, raise + focus it; otherwise restore its saved
  // bounds (clamped onto a visible display, FR-017a / Constitution XI) and open it.
  // 082 FR-124 — the opens still on their way to a window, so a second one made meanwhile finds the first.
  const subWorkspaceOpens = new Map<string, Promise<OpenSubWorkspaceOutcome>>();
  ipcMain.on('throng:subworkspace:open', (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length === 0) return;
    void (async () => {
      const outcome = await openSubWorkspace<BrowserWindow>(id, {
        inFlight: subWorkspaceOpens,
        getChild: (childId) => windowManager.getChild(childId) as BrowserWindow | undefined,

        /*
         * Best-effort, and clamped onto a currently-visible display so a window saved on an
         * unplugged monitor still appears (FR-017a). Resolving `undefined` rather than rejecting is
         * the contract: a sub-workspace that cannot recall where it was must still open.
         */
        loadBounds: async (childId) => {
          try {
            const { subWorkspaces } = await daemonClient.call<{
              subWorkspaces: Array<{ id: string; bounds?: WindowBounds }>;
            }>('workspace.loadSubWorkspaces', {});
            const saved = subWorkspaces.find((s) => s.id === childId)?.bounds;
            if (!saved) return undefined;
            return displayInfo.clampToVisible({
              x: saved.x,
              y: saved.y,
              width: Math.max(saved.width, MIN_WIDTH),
              height: Math.max(saved.height, MIN_HEIGHT),
            }, { minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT });
          } catch (error) {
            logCaught('main: load sub-workspace bounds', error);
            return undefined;
          }
        },

        createWindow: (childId, bounds) =>
          createSubWorkspaceWindow(childId, themeBackground(), shellIntegration, bounds),

        registerChild: (childId, win) => windowManager.registerChild(childId, win),

        // Persist bounds on move/resize (debounced) and on close (FR-017a).
        watchBounds: (childId, win) => {
          let timer: ReturnType<typeof setTimeout> | null = null;
          const persistBounds = (): void => {
            if (win.isDestroyed()) return;
            const b = win.getNormalBounds();
            void daemonClient
              .call('subworkspace.updateBounds', {
                id: childId,
                bounds: { x: b.x, y: b.y, width: b.width, height: b.height },
              })
              .catch((error: unknown) => {
                logCaught('main: persist sub-workspace bounds', error);
              });
          };
          const schedulePersist = (): void => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(persistBounds, 300);
          };
          win.on('move', schedulePersist);
          win.on('resize', schedulePersist);
          win.on('close', () => {
            if (timer) clearTimeout(timer);
            persistBounds();
          });
        },
      });

      /*
       * #287 — a failure the user can see.
       *
       * This handler used to be a floating promise with one `try` in it, so anything else that threw
       * became an unhandled rejection: no window, no error, no notice, and a button that appeared
       * inert. The outcome is a value now, and a failure is broadcast so the sub-workspaces list can
       * say so through the notice surface it already has.
       */
      if (outcome.kind === 'failed') {
        diagnostics.log.error(`[subworkspace] open failed for ${id}: ${outcome.reason}`);
        broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:subworkspace:openFailed', {
          id,
          reason: outcome.reason,
        });
      }
    })();
  });

  // Close a sub-workspace window (e.g. when it is deleted from the list).
  ipcMain.on('throng:subworkspace:close', (_event, id: unknown) => {
    if (typeof id !== 'string') return;
    const child = windowManager.getChild(id);
    if (child && !child.isDestroyed()) child.close();
  });

  // Cross-window content sync: a window edited a sub-workspace's content; tell
  // every OTHER window so an open sub-workspace window re-reads its layout and the
  // main window refreshes its cached sub-workspaces. The sender is excluded — a
  // window applies its own edit locally, so echoing it back would needlessly
  // remount the very window that made the change (and could interrupt an edit).
  ipcMain.on('throng:subworkspace:changed', (event, id: unknown) => {
    if (typeof id !== 'string') return;
    broadcastToWindows(
      BrowserWindow.getAllWindows(),
      'throng:subworkspace:changed:push',
      id,
      senderWebContentsId(event.sender) ?? undefined,
    );
  });

  // Cross-window projects sync: a project was created/renamed/recoloured/deleted in
  // one window; tell every OTHER window so their projects list (and the derived
  // sub-workspace owner labels) refresh live, without a reload.
  ipcMain.on('throng:projects:changed', (event) => {
    broadcastToWindows(
      BrowserWindow.getAllWindows(),
      'throng:projects:changed:push',
      undefined,
      senderWebContentsId(event.sender) ?? undefined,
    );
    /*
     * 033 FR-069a — MAIN listens to its own relay, and that is the whole mechanism (plan D3.6).
     *
     * Nothing pushes to main when `projects.setHidden` lands: the only signal is this
     * renderer→renderer poke, which main was already relaying and otherwise ignoring. So the
     * freshness gap closes with a listener rather than a new IPC channel — and it re-walks only the
     * roots whose hidden set ACTUALLY changed, because this poke also fires for a rename, a colour
     * change and a project being created, none of which the index cares about.
     *
     * The sender is NOT excluded here, unlike the broadcast above: main is not a window, and the
     * window that made the change is exactly the one whose Quick Open must stop offering the file.
     */
    void refreshProjects();
  });

  /*
   * Cross-window Panel identity sync (003): a Panel was RETITLED — throng moved its content-derived name
   * because another panel elsewhere already has it (#184/#218). Tell every OTHER window so the same
   * Panel (by id) shows the new name everywhere it appears.
   *
   * The sender is EXCLUDED: every notifier applies the change to its own layout first and notifies
   * afterwards, so relaying it back would be redundant. 048 (FR-036) removed the sibling channel that
   * carried a USER's rename of a panel — nothing renames a panel any more.
   */
  ipcMain.on('throng:panel:retitle', (event, payload: unknown) => {
    const p = payload as { id?: unknown; title?: unknown } | null;
    if (!p || typeof p.id !== 'string' || typeof p.title !== 'string') return;
    broadcastToWindows(
      BrowserWindow.getAllWindows(),
      'throng:panel:retitled',
      { id: p.id, title: p.title },
      senderWebContentsId(event.sender) ?? undefined,
    );
  });

  // Cross-window Panel destroy cascade (005 FR-026): a Panel was destroyed in one
  // window; tell every window so the same Panel (by id) is removed everywhere it
  // appears — the owning project and every sub-workspace mirroring it.
  ipcMain.on('throng:panel:destroy', (_event, payload: unknown) => {
    const p = payload as { id?: unknown } | null;
    if (!p || typeof p.id !== 'string') return;
    panelStateHandoff.forget(p.id);
    attentionService.onPanelDestroyed(p.id); // 057 FR-007: a mark never outlives its panel
    broadcastToWindows(BrowserWindow.getAllWindows(), 'throng:panel:destroyed', { id: p.id });
  });

  // Cross-window Panel STATE sync (005): a Panel's type-selection form draft, its
  // confirmed type+config changed in one window — relay to every OTHER window so a
  // cloned Panel mirrors it (form + type; selection is window-local).
  ipcMain.on('throng:panel:draft', (event, payload: unknown) => {
    const p = payload as { id?: unknown; draft?: unknown } | null;
    if (!p || typeof p.id !== 'string') return;
    broadcastToWindows(
      BrowserWindow.getAllWindows(),
      'throng:panel:drafted',
      { id: p.id, draft: p.draft },
      senderWebContentsId(event.sender) ?? undefined,
    );
  });
  ipcMain.on('throng:panel:type', (event, payload: unknown) => {
    const p = payload as { id?: unknown; kind?: unknown; config?: unknown } | null;
    if (!p || typeof p.id !== 'string' || typeof p.kind !== 'string') return;
    broadcastToWindows(
      BrowserWindow.getAllWindows(),
      'throng:panel:typed',
      { id: p.id, kind: p.kind, config: p.config },
      senderWebContentsId(event.sender) ?? undefined,
    );
  });
  // NB: no `throng:panel:active` relay — the active/selected Panel is deliberately
  // window-local (revised 2026-07-02: sub-workspace focus is independent).

  // Drag-onto-a-sub-workspace-window (US7): the renderer can't see other OS
  // windows, so on a drop outside its own window it asks which sub-workspace
  // window (if any) is under the cursor. Returns that sub-workspace's id or null.
  ipcMain.handle('throng:subworkspace:atPoint', () => {
    const p = screen.getCursorScreenPoint();
    // Topmost-first so overlapping windows resolve to the one on top.
    for (const id of windowManager.childIdsByFocus()) {
      const child = windowManager.getChild(id);
      if (child && !child.isDestroyed()) {
        const b = (child as BrowserWindow).getBounds();
        if (p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) return id;
      }
    }
    return null;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow(
        settings,
        displayInfo,
        statePath,
        themeBackground(),
        shellIntegration,
      ).then((w) => {
        windowManager.registerMain(w);
        instanceMainWindow = w;
      });
    }
  });
});

// FR-005: closing the UI window shuts the UI down cleanly (no orphaned
// processes in this iteration). The daemon has its own lifecycle.
if (isPrimaryInstance)
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
