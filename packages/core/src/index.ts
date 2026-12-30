export {
  LINUX_PATH_TRAITS,
  MACOS_PATH_TRAITS,
  WINDOWS_HOST_TRAITS,
  WINDOWS_PATH_TRAITS,
  configureHostTraits,
  hostTraits,
  linuxHostTraits,
  macosHostTraits,
  resolveIpcAddress,
  trashTerm,
} from './platform/host-traits.js';
export type { HostTraits, IpcTraits, PathTraits } from './platform/host-traits.js';
export { WATCH_LIMIT_REASON, watchFailureMessage } from './failure/cause.js';
export type { EndpointOptions, IEndpointSecurity, IRuntimeDir, IOrphanProcesses, IProtectionCopy, ITrashRestore, IUserDirectories, IVolumeRoots, ListeningServer, OrphanCandidate } from './abstractions/platform-seams.js';
export { EndpointAbsentError, listenOwnerOnly } from './abstractions/platform-seams.js';
// Public surface of the platform- and process-agnostic core (Principles II/VIII/X).
// Contains zero OS, Electron, or process-specific calls (verified by the
// structural guard test in tests/unit/no-os-imports.test.ts).
//
// Exports grow per implementation phase; each addition keeps the tree compiling.

export type { IPlatformInfo, OsName } from './abstractions/platform-info.js';
export { osNameFor } from './abstractions/platform-info.js';
// The OS clipboard seam (016, FR-013a) — core reads the live clipboard to decide a paste mode.
export type { FileListSnapshot, IClipboard, IFileListCodec } from './abstractions/clipboard.js';
export { decidePasteSource, type PasteSource } from './explorer/paste-source.js';
export { resolveInboundDragEffect } from './explorer/inbound-drag.js';
export { effectiveSidePanes, type SidePanes } from './workspace/model.js';
export type { FileAttributes, FolderTally, ItemKind, ItemProperties } from './explorer/properties.js';
export type { IFileAttributes } from './abstractions/file-attributes.js';
// 081 US8 — which explorer entries git ignores.
export type { IgnoreOracle } from './abstractions/ignore-oracle.js';
export { NoIgnoreOracle } from './abstractions/ignore-oracle.js';
export type { IOsPropertiesDialog } from './abstractions/os-properties-dialog.js';
export type { IFileAccessInfo } from './abstractions/file-access-info.js';
export { formatFileMode, type FileAccess } from './explorer/properties.js';
export {
  parseFormHistory,
  recordFormValue,
  trimFormHistory,
  type FormHistoryField,
  type FormHistoryFile,
  type FormHistoryLists,
} from './terminal/form-history.js';
export type { FileManagerRegistration, IFileManagerRegistration } from './abstractions/file-manager-registration.js';
export { NoCommandLineInstall } from './abstractions/command-line-install.js';
export type { CommandLineStatus, ICommandLineInstall } from './abstractions/command-line-install.js';
export {
  ShutdownRun,
  shutdownTaskSummary,
  type ShutdownTaskSpec,
  type ShutdownTaskState,
  type ShutdownTaskView,
  type ShutdownView,
} from './workspace/shutdown-run.js';
export { parseLaunchFolder } from './projects/launch-folder.js';
export { decideOpenFolder, type OpenFolderDecision, type OpenFolderPathKind } from './projects/open-folder.js';
export type { ClipboardMode, ClipboardRecord, CursorRange, SelectionShape } from './editor/clipboard-mode.js';
export { clipboardModeFor, pasteModeFor } from './editor/clipboard-mode.js';
export { NOT_A_MISSING_FILE, isMissingReason } from './editor/refusal.js';
// 081 FR-032 — the line a sync-scroll highlight names when the centre line is blank.
export { nonBlankSyncLine, type SyncLineText } from './editor/sync-line.js';
// `cut-line` (016, FR-016a) — what Ctrl+X takes when nothing is selected.
export { cutLine } from './editor/cut-line.js';
export type { CursorSpan, CutLineResult, LineIndex, LineRef } from './editor/cut-line.js';
// Which indentation a document actually uses (016, FR-018) — the file outranks every preference.
export { effectiveIndent, indentUnitOf } from './editor/effective-indent.js';
// The document authority's wire (016, FR-028f) — shared by UI main (the authority) and every
// renderer (the replicas), so neither end owns the contract between them.
export type {
  CanonicalChangeMsg,
  DispatchChangeMsg,
  DocEncoding,
  LineFormat,
  MergeClass,
  ResetDocumentMsg,
  WireLineFormat,
} from './editor/document-sync.js';
export { docEncodingEq, lineFormatEq, toWireLineFormat } from './editor/document-sync.js';
// Each line's ending follows it through an edit (059 FR-061).
export { mapLineEndings } from './editor/line-ending-map.js';
// The undo history, as it survives a crash (016, FR-027a) — bounded, and carried INSIDE the
// recovery snapshot so it can never outlive it.
export { MAX_HISTORY_BYTES, boundHistory } from './editor/undo-persistence.js';
export type { SerialisedHistory, SerialisedUndoEntry } from './editor/undo-persistence.js';
export type { IUserContext, CurrentUser } from './abstractions/user-context.js';
export type {
  IDisplayInfo,
  DisplayBounds,
  DisplayDescriptor,
  WindowBounds,
  WindowSizeLimits,
} from './abstractions/display-info.js';
export { createStaticDisplayInfo, WINDOW_TITLE_BAR_HEIGHT } from './display/static-display-info.js';
export type {
  IPersistenceSettings,
  IDaemonSettings,
  IUiSettings,
  IWorkspaceSettings,
  IConfigSettings,
} from './config/settings.js';
export { defaultPipeName, sanitisePipeToken } from './config/pipe-endpoint.js';
export {
  INSTANCE_LOCK_SUFFIX,
  copyIdentity,
  differentCopyNoticeText,
  formatLaunchMessage,
  instanceLockName,
  isPackagedEntry,
  isSameCopy,
  parseLaunchMessage,
} from './config/instance-identity.js';
export type { CopyIdentity, DifferentCopyNotice, LaunchMessage } from './config/instance-identity.js';
export * from './config/install-in-use.js';
export { ELEVATION_DECLINED_TEXT, MACHINE_SCOPE_CONDITION, transformMsiProject } from './config/msi-project.js';
export type { MsiProjectOptions } from './config/msi-project.js';
export { TERMINAL_END_TIMEOUT_MS } from './config/terminal-limits.js';
export * from './config/external-programs.js';
export { compareVersions, isPlaceholderVersion, matchReleaseVersions } from './config/product-version.js';
export type { ReleaseVersionSources, VersionMatchResult } from './config/product-version.js';
export { evaluatePublishGate } from './config/publish-gate.js';
export type { PublishGateInput, PublishGateResult } from './config/publish-gate.js';
export { decideLiveTerminalHandoff, resolveLiveTerminalChoice } from './config/install-handoff.js';
export type {
  LiveTerminalChoice,
  LiveTerminalHandoffInput,
  LiveTerminalHandoffDecision,
  LiveTerminalChoiceOutcome,
} from './config/install-handoff.js';
export {
  COEXISTENCE_STEPS,
  GATEKEEPER_UNPROVEN_REASON,
  RUNNER_LIMITED_STEPS,
  VERIFICATION_STEPS,
  buildArtifactVerdict,
  buildCoexistenceVerdict,
  buildSetVerdict,
  evaluateVerification,
  firstCoexistenceProblem,
  isCoexistenceVerdictPassing,
  isVerdictPassingForCombinations,
  unprovenGaps,
} from './config/verification-verdict.js';
export type {
  ArtifactVerdict,
  CoexistenceCopy,
  CoexistenceStep,
  CoexistenceVerdict,
  StepOutcome,
  StepResult,
  UnprovenGap,
  VerificationEvaluation,
  VerificationEvidence,
  VerificationStep,
  VerificationVerdict,
} from './config/verification-verdict.js';
export {
  END_STATE_STEPS,
  MACOS_PACKAGE_STEPS,
  MACOS_RUNNER_SLOTS,
  artifactSetForPlatform,
  combinationsOf,
  declareArtifactSet,
  reconcileArtifactSet,
  resolveArtifact,
} from './config/release-artifacts.js';
export type {
  ArtifactPlatform,
  InstallScope,
  MacosRunnerSlot,
  ReconcileResult,
  ReleaseArtifact,
  ReleaseArtifactRole,
  ReleaseArtifactSet,
  VerificationCombination,
} from './config/release-artifacts.js';
export {
  NO_USER_VISIBLE_CHANGES,
  RELEASE_BODY_MAX_LENGTH,
  composeReleaseBody,
  guideLinkRefusals,
  lookupReleaseNotes,
} from './config/release-notes.js';
export type {
  ComposeReleaseBodyInput,
  NotesLookupResult,
  NotesSection,
  ReleaseNotes,
} from './config/release-notes.js';

// User-scoped application configuration (003): abstractions + pure schemas.
export type {
  IConfigStore,
  ConfigDocId,
  ConfigReadOptions,
  WriteOutcome,
  // 031 (#227) — a validator may now report that it CORRECTED the document, which is what lets the
  // store write the correction back without rewriting a file that was already valid.
  ValidatedConfig,
  ConfigValidator,
} from './abstractions/config-store.js';
export type { IFileWatcher, Disposable, RescopableWatch, WatchBatch, WatchOptions } from './abstractions/file-watcher.js';
export { OWN_ENTRIES_ONLY, rescopeWatch } from './abstractions/file-watcher.js';

// File Explorer tree (004): OS seams + pure domain.
export type { IFileSystem, DirEntry } from './abstractions/file-system.js';
export type { IShellIntegration, ShellActionResult } from './abstractions/shell-integration.js';
export type { FileNode, NodeKind, DedupeStyle, DragModifiers, DragEffect, ClickAction, ExpandNode, TargetNode } from './explorer/index.js';

// Path identity (019, FR-007): is this the same file, is this file under that folder — asked of
// paths spelled by different producers (the tree's `/`, `node:path.join`'s `\`). Pure rules.
export {
  normaliseForCompare,
  pathCompareKey,
  pathSegments,
  samePath,
  separatorOf,
  isUnderPath,
  remainderUnder,
  toForwardSlashes,
  trimTrailingSeparators,
} from './fs/path-id.js';
export { toCanonicalPath, isCanonicalPath, type PathSeparator } from './fs/path-canon.js';
export { canonicalisePersistedPaths, previewPathOf } from './workspace/persisted-paths.js';
// 050 R19, FR-035 — a panel config after an in-app move: new paths, and `movedOut` set or cleared.
export { movedPathOf, movedPanelConfig, moveLayoutNode, moveLayoutTabs } from './workspace/moved-paths.js';
export type { MovedPathPair } from './workspace/moved-paths.js';

// Terminal shell detection (005 Phase B): OS seam.
export type { IShellDetection, DetectedShell } from './abstractions/shell-detection.js';
export type { ShellHistorySuppression } from './terminal/shell-history.js';

// Terminal PTY + directory-lock OS seams (005 Phase C).
export type {
  IPtyHost,
  PtyStartOptions,
  PtyHandle,
  PtyRosterEntry,
  PtyExit,
  PtyExitFailure,
  PtyExitFailureKind,
  ChildProcess,
  ProcessSurvivor,
} from './abstractions/pty-host.js';
export type { IDirectoryLock, LockHandle } from './abstractions/directory-lock.js';
export type {
  ClaudeSessionMiss,
  ClaudeSessionProcess,
  IClaudeSessionResolver,
  IProcessIdentity,
} from './abstractions/claude-session.js';


// Elevation OS seam (005 Phase G): report whether a process runs elevated (FR-025).
export type { IElevationState } from './abstractions/elevation.js';

// Process-cwd OS seam (012 revision): read a running process's working directory
// (the daemon polls each terminal's shell pid to show its live cwd in the title).
export type { IProcessCwd } from './abstractions/process-cwd.js';
export type {
  IProcessMetrics,
  ProcessDescription,
  ProcessSnapshot,
  TerminateOutcome,
  TerminateResult,
} from './abstractions/process-metrics.js';
// #199: let a window opened by a terminal command come to the front instead of behind throng.
export type { IForegroundHandoff } from './abstractions/foreground-handoff.js';
export { NoForegroundHandoff, submitsCommand } from './abstractions/foreground-handoff.js';
// #932: the file manager the user chose, where the OS's own reveal and file dialogs do not follow it.
export type { IOsFileManager, OsPickAnswer, OsPickRequest } from './abstractions/os-file-manager.js';
export { NoOsFileManager } from './abstractions/os-file-manager.js';
export {
  NoInstalledVersion,
  installedVersionNotice,
  installedVersionNoticeText,
} from './abstractions/installed-version.js';
export type { IInstalledVersion, InstalledCopy, InstalledVersionNotice } from './abstractions/installed-version.js';

// 057 — panel attention marks: the shared vocabulary and the two OS seams (notifications, taskbar badge).
export type {
  AttentionKind,
  AttentionFlagEntry,
  AttentionFlagRequest,
  AttentionLedgerEntry,
  AttentionProducer,
  AttentionReasonSignal,
  AttentionMark,
  AttentionProducerConfig,
  AttentionReason,
  AttentionSignal,
  AttentionSignalName,
  FocusReport,
  HostedPanel,
} from './attention/attention-types.js';
export { ATTENTION_SIGNAL_NAMES } from './attention/attention-types.js';
export { createAttentionScan, isQueryAnswer, isTerminalReport, sanitiseAttentionText } from './terminal/attention-scan.js';
export type { AttentionHit, AttentionScanner } from './terminal/attention-scan.js';
export {
  MOUSE_MOTION_WINDOW_MS,
  createMouseReportCoalescer,
  isMouseMotionReport,
} from './terminal/mouse-report-coalescer.js';
export type { CoalescerTimers, MouseReportCoalescer } from './terminal/mouse-report-coalescer.js';
export { nextMarkedPanel } from './attention/attention-next.js';
export type { AttentionOrder, AttentionPosition, MarkedPanelTarget } from './attention/attention-next.js';
export { AttentionModel } from './attention/attention-model.js';
export type { AttentionModelOptions } from './attention/attention-model.js';
export {
  badgeSummary,
  categoryCount,
  categoryKind,
  holderCount,
  markCountLabel,
  projectCount,
  holderKind,
  holderLabel,
  kindLabel,
  marksForPanels,
  marksForProject,
  marksForProjects,
  projectKind,
  reasonLabel,
  reasonText,
  describeMark,
  notificationText,
  tooltipLines,
} from './attention/attention-holders.js';
export type { ISystemNotifier } from './abstractions/system-notifier.js';
export { NoSystemNotifier } from './abstractions/system-notifier.js';
export type { ITaskbarBadge } from './abstractions/taskbar-badge.js';
export { NoTaskbarBadge } from './abstractions/taskbar-badge.js';

// De-elevation OS seam (005 Phase G, FR-025c): wrap a launch to run de-elevated.
export type { IDeElevator, DeElevateSpec } from './abstractions/de-elevator.js';
export { passthroughDeElevator } from './abstractions/de-elevator.js';
export {
  toNodes,
  sortNodes,
  joinRel,
  parentRel,
  isExcluded,
  compileExcluder,
  // 033 FR-069a — the per-project hidden set as globs, so ONE excluder answers for both mechanisms.
  hiddenPathGlobs,
  DEFAULT_EXCLUDE_GLOBS,
  walkFiles,
  diffPaths,
  // 033 FR-075 — the renderer's fold of one index push.
  applyIndexUpdate,
  IDLE_FILE_INDEX_VIEW,
  isWithinRoot,
  isDropAllowed,
  isRoot,
  relPathUnderRoot,
  resolveTarget,
  dedupeName,
  nameProblem,
  // 050 R3 — paste/drag planning rules.
  classifyTopLevel,
  clashKind,
  keepBothName,
  newerOf,
  // 050 R16 — where a multi-folder selection lands (FR-033).
  landingPlan,
  // 050 R14 — when a paste's progress shows (FR-031).
  PROGRESS_MIN_BYTES,
  PROGRESS_WORK_MS,
  // 050 R1 — the application clipboard's pure transitions.
  followMoves,
  dropDeleted,
  retainProjects,
  afterRun,
  resolveDragEffect,
  DEFAULT_DRAG_MODIFIERS,
  decideClick,
  pathForms,
  buildTreeDragPayload,
  toAbsPath,
  nextExpandTargets,
  // 033 US4 — Collapse/Expand All Children's pure targets (contracts/explorer-actions.md §B.1).
  descendantOpenFolders,
  immediateChildFolders,
} from './explorer/index.js';
export type { DragModifierKey, DragModifierConfig } from './explorer/index.js';
export type { TopLevelClass, ClashKind, ClashChoice, Landing } from './explorer/index.js';
export type { FileClipboard, ClipboardItem } from './explorer/index.js';
// 050 — the `throng:transfer:*` payloads, shared by main and the renderer (contracts/transfer-ipc.md §2).
export type {
  ClashSide,
  ClashQuestion,
  ClashAnswer,
  TransferJobState,
  TransferProgress,
  TransferFailure,
  TransferResult,
  TransferQuitChoice,
} from './explorer/index.js';
export type { TreeDragPayload, TreeDragInput } from './explorer/index.js';
// 033 US1 — the project file index's pure half (contracts/file-index.md §1).
export type { WalkOptions, FileIndexDelta } from './explorer/index.js';
export type { FileIndexView, FileIndexUpdateView } from './explorer/index.js';
export type {
  AppSettings,
  ConfirmLevel,
  UnloadTerminalAction,
  ProjectsSettings,
  PaneState,
  ExplorerSettings,
  DeleteMode,
  ExplorerSortOrder,
  TerminalSettings,
  TerminalFlavourConfig,
  // 039 FR-020 (#293) — automatic vs manual terminal reload.
  TerminalReloadMode,
  // 057 — attention settings (config boundary).
  AttentionSettings,
  TerminalAttentionSettings,
  TerminalAttentionSignals,
  EditorSettings,
  // 045 FR-050/FR-060 (#394) — the `Editor · Links` block.
  EditorLinkSettings,
  EditorNavigationSettings,
  EditorOpenOnClick,
  EditorOpenTarget,
  SaveAllScopeSetting,
  DefaultLineEnding,
  EditorPathDisplay,
  NewProjectSettings,
  StartingFolderMode,
  // 047 (research R3, data-model.md "Settings") — a Markdown document's fold-state seed.
  MarkdownSectionsOpen,
  // 043 FR-059 — the Find in Files preferences and their three closed value sets.
  SearchSettings,
  FindInFilesSettings,
  FindInFilesOpenTarget,
  FindInFilesTrigger,
  FindInFilesGrouping,
  FindInFilesShowResults,
  // 082 FR-014b — the external programs' stored paths.
  ExternalProgramsSettings,
} from './config/app-settings.js';
export {
  DEFAULT_APP_SETTINGS,
  parseAppSettings,
  // 039 D-4 — the closed value set, shared by the parser and the descriptor so the two cannot drift.
  TERMINAL_RELOAD_MODES,
  // 043 — the same idiom for the three enumerated Find in Files preferences: one statement of each
  // set, read by the parse, by the descriptor's `allowedValues` and by the renderer.
  FIND_IN_FILES_OPEN_TARGETS,
  FIND_IN_FILES_TRIGGERS,
  FIND_IN_FILES_GROUPINGS,
  // 060 FR-043 — and the fourth, Show results.
  FIND_IN_FILES_SHOW_RESULTS,
} from './config/app-settings.js';
// 031 (#227) — the declared-bounds guard, and the guarded read every settings reader should use.
export {
  applyDeclaredBounds,
  type Correction,
  type CorrectionOutcome,
} from './config/bounds-guard.js';
export { parseSettingsGuarded, guardedSettingsValidator } from './config/settings-read.js';
// 032 (#249/#260) — the key-scoped write. A caller says WHAT CHANGED and never assembles a
// document, so it can never assemble a stale one.
export { applyConfigPatch } from './config/config-patch.js';
export type { ConfigChange, PatchError, PatchOutcome } from './config/config-patch.js';
// 032 FR-001a — Revert All reverts the keys it CAPTURED, not the whole settings file, which also
// carries main-window state written while Preferences was open.
export { planRevertAll } from './config/revert-plan.js';
export type { RevertPlan } from './config/revert-plan.js';
// 032 FR-019/FR-019a — what is wrong with a hand-typed settings document, read from the same
// registry the settings FORM reads, so there is no second list of allowed values to keep in step.
export {
  checkSettingsText,
  describeSettingsValidity,
  formatSettingsProblem,
  isSettingsTextValid,
} from './config/settings-validity.js';
export type {
  SettingsCheckContext,
  SettingsProblem,
  SettingsValidity,
} from './config/settings-validity.js';
// 031 US3 — pure tab-strip geometry and the picker's match predicate. Both are DOM-free so the
// renderer holds only the measuring and the drawing.
export { stripCounts, stepTarget, revealTarget, ease } from './workspace/tab-strip.js';
export type { StripMetrics, StripCounts } from './workspace/tab-strip.js';
// 033 US5 — the one section vocabulary every context menu groups by, and the grouping that
// derives its dividers (FR-047 – FR-050; Constitution Principle VI is canonical for the order).
export { MENU_SECTION_ORDER, groupBySection } from './workspace/menu-sections.js';
export type { MenuSection } from './workspace/menu-sections.js';
export { matches, matchSpans, compileQuery } from './picker/match.js';
export type { MatchSpan, CompiledQuery } from './picker/match.js';
// 033 US1 — the picker's file-path ranking, and the cap on how many rows it draws (FR-007a,
// FR-014). Compile the query ONCE per keystroke and hand the compiled form to both.
export { rankFilePath, rankStable, QUICK_OPEN_MAX_ROWS } from './picker/rank.js';
// 031 US4 — grapheme-cluster counting and truncation (FR-033a-c, FR-037a-e).
export { countGraphemes, truncateGraphemes, wasTruncated } from './text/grapheme.js';
// 053 FR-012 — shortening `{command}` and `{path}` in a terminal's name; `{folder}`.
export { shortenEnd, shortenPath, shortenPathStart, lastFolder } from './text/path-shorten.js';
// 031 FR-040 — the persistence half: names are bounded at the layout WRITE boundary, never on read.
export { boundLayoutNames } from './workspace/bound-names.js';
// 031 FR-053a — where a new tab lands. Declared by the OPERATION (see app-settings.ts for why),
// so this is the single export and the setting is typed from it.
export type { NewTabPosition } from './workspace/operations.js';
export type { StartingFolderConfig, StartingFolderContext } from './config/starting-folder.js';
export { resolveStartingFolder, isOverrideResolvable } from './config/starting-folder.js';
// Shared zoom range & mapping (012) — global + per-type zoom use one source.
export {
  ZOOM_STEP,
  ZOOM_MIN_LEVEL,
  ZOOM_MAX_LEVEL,
  clampZoomLevel,
  zoomFactor,
  stepZoomLevel,
} from './config/zoom.js';
export type {
  Keybindings,
  ActionId,
  KeyEvent,
  DispatchScope,
  CommandScopes,
  ChordCollision,
  ColumnSelectModifier,
  PlatformBindings,
  TwoStrokeTerminalViolation,
} from './config/keybindings.js';
export {
  DEFAULT_KEYBINDINGS,
  DEFAULT_BINDING_PLATFORM,
  DESKTOP_RESERVED_CHORDS,
  KEYPAD_REACHABLE_CHORDS,
  LINUX_BINDING_OVERRIDES,
  // 070 FR-029 — macOS's derived table, its overrides and the chords macOS keeps for itself.
  MACOS_BINDING_OVERRIDES,
  MACOS_BINDINGS,
  MACOS_RESERVED_CHORDS,
  ctrlToMeta,
  chordLabel,
  SHIPPED_KEYBINDINGS_BY_PLATFORM,
  COMMAND_SCOPES,
  shippedBindingsFor,
  chordCollisions,
  columnSelectHeld,
  scopeLabel,
  scopeNames,
  scopesIntersect,
  parseKeybindings,
  eventToToken,
  normalizeToken,
  resolveAction,
  firstBinding,
  // 046 iterate round 1 (FR-091, FR-092, FR-105) — two-stroke chord tokens and the same-binding fold.
  isTwoStrokeToken,
  parseTwoStroke,
  isValidTwoStrokeToken,
  isValidTwoStrokeFirstStroke,
  twoStrokeTerminalViolations,
  terminalMultiStrokeAllowed,
  firstStrokeIsReserved,
  WINDOW_MULTI_STROKE_ACTIONS,
  WINDOW_HANDLED_ACTIONS,
  RESERVED_TERMINAL_CHORDS,
  sameBindingToken,
  // 046 iterate round 5 (FR-124) — the `Mods+K1,K2` form: its strokes as written, and its writer.
  splitStrokes,
  formatTwoStroke,
  // 046 iterate round 6 (FR-126) — one to three keys under the held modifiers.
  parseChordStrokes,
  formatChord,
  MAX_CHORD_KEYS,
} from './config/keybindings.js';
// 083 FR-001 — the chord scopes and families.
export { CHORD_SCOPE, CHORD_FAMILY_EXCEPTIONS, FAMILY_OF_SCOPE, fitsFamily } from './config/keybinding-scopes.js';
export type { ChordScope, ChordFamily, ChordFamilyException } from './config/keybinding-scopes.js';
export type { Theme, ThemeFonts, TextCase, TypographyRole, ThemeFontRole, ThemeBootstrap } from './config/theme.js';
export {
  THRONG_THEME,
  OPTIONAL_THEME_COLOUR_TOKENS,
  TOKEN_PARENT,
  resolveColour,
  resolveSplitColour,
  toCssVariables,
  themeBootstrap,
  themeColorScheme,
} from './config/theme.js';
// Themes editor + fonts (007).
export { THEME_METADATA, THEME_AREA_GROUPS, THEME_PROPERTY_VOCABULARY, areaForToken, assertThemeAreaGroups, assertNamingConvention, buildThemeMetadata, descriptorForThemeToken, themeEditableTokens, mechanicalCopy } from './config/theme-metadata.js';
// Hand-written token copy + theme-quality guards (009).
export { THEME_TOKEN_COPY, BANNED_ABBREVIATIONS, containsAbbreviation } from './config/theme-copy.js';
export type { TokenCopy } from './config/theme-copy.js';
export { ICON_KEYS, ICON_KEY_DESCRIPTIONS, isIconKey } from './icons/icon-keys.js';
export type { IconKey } from './icons/icon-keys.js';
export { DEFAULT_ICON_SET, ICON_SETS_README } from './icons/default-icon-set.generated.js';
export { DEFAULT_ICON_SET_NAME, resolveIcon } from './icons/resolve-icon.js';
export type { UserIconSetDto } from './icons/resolve-icon.js';
export { isIconSetBackupName, validateIconSetName } from './icons/icon-set-name.js';
export type { IconSetNameReason, IconSetNameResult } from './icons/icon-set-name.js';
export {
  backupName,
  classifySeededFolder,
  ICON_SET_UPGRADE_VERSION,
  iconSetBackupNoticeText,
  planThemeIconSetUpgrade,
} from './icons/icon-set-upgrade.js';
export type { RetiredThemeKey, SeededFileInfo, SeededFolderVerdict, ThemeIconSetUpgrade } from './icons/icon-set-upgrade.js';
export {
  hexToRgb,
  relativeLuminance,
  contrastRatio,
  readableTextOn,
  rgbToLab,
  ciede2000,
  themePairDistance,
  closestPair,
  assertDistinct,
  DISTINCTNESS_THRESHOLD,
  CLOSEST_LEGITIMATE_PAIR_DELTA,
  WCAG_AA_BODY,
  WCAG_AA_LARGE_UI,
  SYNTAX_TOKENS,
  SYNTAX_BODY_MIN,
  CONTRAST_PAIRINGS,
  contrastPairingsFor,
  measureContrast,
  contrastFailures,
  assertInScopeContrast,
  meetsWcagAa,
  assertSyntaxBodyContrast,
  assertSyntaxSelectionContrast,
  SYNTAX_SELECTION_MIN,
  // Search-match mutual distinctness (043, FR-067).
  MATCH_SURFACE_PAIRS,
  MATCH_DISTINCTNESS_THRESHOLD,
  CLOSEST_MATCH_SURFACE_DELTA,
  measureMatchDistinctness,
  matchDistinctnessFailures,
  closestMatchSurfacePair,
  assertMatchDistinctness,
} from './config/theme-quality.js';
export type {
  Rgb,
  Lab,
  ClosestPair,
  ContrastPairing,
  ContrastResult,
  MatchDistinctnessResult,
  ClosestMatchSurfacePair,
} from './config/theme-quality.js';
export { parseFontStack, serializeFontStack } from './config/font-stack.js';
export { sanitiseSvg } from './config/svg-sanitise.js';
export type { ThemeRenameResult } from './config/theme-ops.js';
export { isValidThemeName, checkRename, activateTheme, cloneTheme, migrateTheme, migrateThemeColours } from './config/theme-ops.js';
export { matchFamilies } from './config/font-typeahead.js';
export type { SearchableField, SearchableDescriptor, SearchRank, RankedEntry } from './config/settings-search.js';
export { searchTokens, fieldHaystack, matchesQuery, filterFields, rankField, compareRank, orderRanked, SPLIT_TIER } from './config/settings-search.js';
export { DEFAULT_THEMES, ALL_DEFAULT_THEMES } from './config/default-themes/index.js';
export type { OnEntrySnapshot, WritePlan, WritePlanEntry } from './config/theme-reset.js';
export {
  revertAll,
} from './config/theme-reset.js';
// Shipped defaults (010): the authoritative immutable/versioned record + pure
// restore/reset/seed/upgrade decision logic. I/O lives in UI-main.
export type {
  ShippedDefaults,
  ThemeUpgradePlan,
  ThemeValueUpgrade,
  SearchMatchColours,
  SettingsLeafUpgrade,
  KeybindingsLeafUpgrade,
} from './config/shipped-defaults.js';
export {
  SHIPPED_DEFAULTS_VERSION,
  // 033 FR-070a — the guarded one-leaf settings migration, and the v4 value it guards on.
  V4_EXCLUDE_GLOBS,
  // 043 R28 — the guarded VALUE rewrite, and the frozen record of what version 6 shipped that it
  // compares an installed file against. Copies, never references: see their doc comments.
  V6_SEARCH_MATCH_COLOURS,
  V19_MOVED_COLOURS,
  V37_MOVED_COLOURS,
  V38_MOVED_COLOURS,
  V39_MOVED_COLOURS,
  V50_MOVED_COLOURS,
  V6_SEARCH_IN_FILES_SETTINGS,
  SEARCH_MATCH_TOKENS,
  planThemeValueUpgrade,
  planSettingsUpgrade,
  applySettingsUpgrade,
  // 046 FR-025 — the keybindings counterpart: the guarded rewrite of `zoom.reset`'s binding, and
  // the frozen record of what version 11 shipped that it compares an installed file against.
  V11_ZOOM_RESET_BINDING,
  planKeybindingsUpgrade,
  applyKeybindingsUpgrade,
  buildShippedDefaults,
  serializeShippedDefaults,
  reservedThemeNames,
  isReservedThemeName,
  ownAtPath,
  resetBindingValue,
  resetSettingValue,
  fillMissingThemeProps,
  completeTheme,
  themeFillSource,
  planThemeUpgrade,
} from './config/shipped-defaults.js';
// The overridden-test (015): is this item still what the app shipped? Decides when a
// per-item reset affordance is shown — the affordance IS the row's "modified" cue.
// Its sibling, the differs-from-entry test, decides when the per-item REVERT affordance is
// shown: same comparison, but against the document the window was opened with (FR-016).
export {
  isSettingOverridden,
  isBindingOverridden,
  isThemeTokenOverridden,
  settingDiffersFromEntry,
  bindingDiffersFromEntry,
  themeTokenDiffersFromEntry,
} from './config/overridden.js';
// Theme-editor model (014): pure row classification + name validation for the restore/create controls.
export type { ThemeRow, ThemeRowKind, ThemeNameValidation } from './config/theme-editor-model.js';
export { classifyThemes, validateThemeName, cloneName } from './config/theme-editor-model.js';
export type { IFontEnumeration } from './abstractions/font-enumeration.js';
// Editor metadata registry (007, FR-025a) — the declarative source the visual
// preference editors render from, plus the completeness/path helpers.
export type {
  ControlKind,
  FieldDescriptor,
  DisplayUnit,
  MapColumn,
  StoredUnit,
  MetadataRegistry,
  RegistryAudit,
} from './config/metadata.js';
export {
  leavesOf,
  // Map-aware leaves (016, F5): a key DECLARED `control: 'map'` is one leaf, not one per entry.
  leavesOfDeclared,
  tokensOf,
  getAtPath,
  setAtPath,
  auditRegistry,
  assertEveryKeyDescribed,
  // Declared clearability (015, FR-016a): what a clear writes, and the guard that stops a
  // `clearable` declaration from lying about whether the field can survive being emptied.
  emptyValueFor,
  isEmptyValue,
  auditClearable,
} from './config/metadata.js';
export {
  SETTINGS_METADATA,
  descriptorsForThisPlatform,
  SETTINGS_INTERNAL_KEYS,
  settingsLeaves,
} from './config/settings-metadata.js';
export { KEYBINDINGS_METADATA } from './config/keybindings-metadata.js';
export type { CaptureEvent } from './config/chord-capture.js';
export {
  captureToken,
  captureTwoStrokeToken,
  captureChordToken,
  isBindableChord,
  isReservedChord,
  RESERVED_CHORDS,
  EXCLUDED_KEYS,
  findConflict,
  isPrefixOfChord,
  applyReplace,
  applyReassign,
  applyAdd,
  applyRemove,
  sameBindingSymbolOfCode,
  tier1PhysicalKey,
  panelPhysicalKey,
  ctrlAltTypes,
  keypadHidesShift,
  keypadNavKey,
} from './config/chord-capture.js';

// Project domain (Principle I).
export type { Project, ProjectInput } from './projects/project.js';
export {
  validateProjectInput,
  isValidHexColour,
  createProject,
  applyProjectUpdate,
  ProjectValidationError,
  ProjectNotFoundError,
  ProjectFolderConflictError,
  normaliseFolder,
  isFolderConflict,
  assertFolderExclusive,
  sanitiseHiddenPaths,
  applyHiddenPaths,
  applySearchExcludeGlobs,
  applyHtmlSafeSources,
  sanitiseSearchExcludeGlobs,
  assertOrderedIds,
} from './projects/project.js';
export { ProjectService } from './projects/project-service.js';
export type { ProjectServiceDeps, DeleteResult } from './projects/project-service.js';
// 046 — project categories and the Projects pane's list model.
export {
  SHIPPED_DEFAULT_CATEGORY_NAME,
  ProjectCategoryError,
  ProjectCategoryService,
} from './projects/categories.js';
export type {
  ProjectCategory,
  DefaultCategorySeed,
  IProjectCategoryStore,
  ProjectCategoryRefusal,
  ProjectCategoryServiceDeps,
} from './projects/categories.js';
export {
  listRows,
  reachableProjectIds,
  stepProject,
  validateCategoryName,
  mergeIntoDefault,
  healCategoryId,
} from './projects/project-list.js';
export type {
  ListRow,
  ListableProject,
  ListableCategory,
  CategoryNameResult,
} from './projects/project-list.js';

// Workspace docking domain (Principle XI). Invariants + operations arrive with US2.
export type {
  Panel,
  PanelKind,
  PanelConfig,
  EditorPanelConfig,
  FindInFilesPanelConfig,
  PreviewPanelConfig,
  PersistedHistory,
  EncodingId,
  CodePageId,
  LineEndingId,
  SplitNode,
  LayoutNode,
  Tab,
  WorkspaceLayout,
  SubWorkspace,
  SubWorkspaceBounds,
} from './workspace/model.js';
export {
  LAYOUT_SCHEMA_VERSION,
  isPanel,
  isSplit,
  isEncodingId,
  isCodePageId,
  CODE_PAGE_IDS,
} from './workspace/model.js';
// Move-focus geometry (012) — directional + cyclic keyboard focus over the tree.
export { panelRects, moveFocus, cycleOrder, nextInCycle } from './workspace/focus-move.js';
export type { Rect, Direction } from './workspace/focus-move.js';

// Editor domain (006): pure encoding/confinement/scope/registry/indicators/overlap
// + the editorPanelType descriptor. UI-main service/renderer consume these.
export {
  EDITOR_KIND,
  editorPanelType,
  type EditorValues,
  type EditorDocument,
  type EditorOwnerKind,
  NEW_DOCUMENT_NAME,
  isPathed,
  type DecodedFile,
  type EncodeOptions,
  type TextFormatVerdict,
  type TextReadResult,
  type TextRefusalReason,
  type Unrepresentable,
  detectTextFormat,
  detectLineEnding,
  misreadSuspect,
  looksMisreadAs,
  codePageName,
  readText,
  decode,
  encode,
  findUnrepresentable,
  encodingLabel,
  lineEndingLabel,
  refusalMessage,
  ENCODING_CHOICES,
  TextRefusedError,
  UnrepresentableTextError,
  newDocumentDefaults,
  type SaveConfinementKind,
  type SaveConfinement,
  isWithinTree,
  isOutsideAllProjects,
  resolveSaveConfinement,
  resolveDrop,
  type DropCandidate,
  type DropDecision,
  type DropRejection,
  type SaveAllScope,
  type ScopeEditor,
  type ScopeContext,
  editorsInScope,
  partitionByPathed,
  type OpenDocEntry,
  type OpenDocRegistry,
  type OpenDecision,
  type RefusalReason,
  createOpenRegistry,
  isOpenAnywhere,
  openOrFocus,
  registerOpen,
  unregisterPath,
  unregisterPanel,
  panelUnsaved,
  tabUnsaved,
  projectUnsaved,
  projectRootWouldContainOpenEditor,
  editorAutoTitle,
  fileNameOf,
  editorPathParts,
  relativeToRoot,
  toDisplayPath,
  type EditorPathParts,
  // Language registry, extension-only detection, bounded indentation inference (016).
  type IndentProfile,
  SHIPPED_INDENT_BY_LANGUAGE,
  type LanguageDescriptor,
  type LanguageResolution,
  type LanguageSource,
  type ResolveLanguageArgs,
  type InferredIndent,
  LANGUAGES,
  PLAIN_TEXT_ID,
  PLAIN_TEXT_NAME,
  languageById,
  languageName,
  isKnownLanguage,
  createFilenameMatcher,
  detectLanguage,
  matchFilename,
  resolveLanguage,
  inferIndent,
  // Rectangular (column) selection (016, US6).
  columnAt,
  isRectangular,
  offsetAt,
  padding,
  rectPaste,
  rowsOf,
  seedFromSelections,
  // 033 US2 — Go To Line's pure half (contracts/navigation-modals.md §5).
  resolveGotoLine,
  // 040 US1 — the editor status bar's counting rules (data-model.md §4).
  caretPosition,
  countCharacters,
  countWords,
  selectedCharacters,
  type CaretPosition,
  type PadStyle,
  type RectPasteChange,
  type RowSpan,
} from './editor/index.js';

// Typed panels (005): the pure panel-type registry + assignment ops, and the
// Terminal panel type. The renderer's type-selection form is generic over these.
export type {
  PanelTypeDescriptor,
  PanelTypeInputSpec,
  PanelTypeContext,
  PanelTypeValues,
  ValidationResult,
  TerminalMemory,
  TerminalPanelDefaults,
  FlavourOption,
  PanelTypeRegistry,
} from './panel-type/index.js';
export {
  createPanelTypeRegistry,
  defaultPanelTypeRegistry,
  setPanelType,
  clearPanelType,
  setTerminalMemory,
  setPanelDormant,
  convertPanelToProject,
  updatePanelConfig,
} from './panel-type/index.js';
export {
  TERMINAL_KIND,
  terminalPanelType,
  type TerminalPanelConfig,
  type TerminalValues,
  mergeFlavours,
  type TerminalFlavour,
  validateFlavourRecord,
  checkFlavourRecord,
  NOT_ABSOLUTE_FILE_MESSAGE,
  DIRECTORY_REPORT_TOKEN_PLACEHOLDER,
  withDirectoryToken,
  type FlavourProblem,
  BUILTIN_FLAVOUR_DEFAULT_SHELL_ARGUMENTS,
  resolveDefaultShellArguments,
  BUILTIN_FLAVOUR_COMMAND_RECIPES,
  COMMAND_PLACEHOLDER,
  expandCommandRecipe,
  isValidCommandRecipe,
  resolveCommandRecipe,
  prepareStartupCommand,
  resolveShellIntegration,
  resolveShellKeys,
  POWERSHELL_KEYS,
  resolveShellIntegrationEnv,
  BASH_PROMPT_COMMAND,
  BASH_ENTER_START_DIR,
  START_DIR_ENV,
  BUILTIN_SHELL_INTEGRATION_ENV,
  flavourReportsDirectory,
  BUILTIN_SHELL_INTEGRATION,
  isWslExecutable,
  THRONG_TEST_SHELL_HISTORY,
  SHELL_HISTORY_OFF_SNIPPET,
  SHELL_HISTORY_OFF_ENV,
  resolveShellHistorySuppression,
  shellHistoryOff,
  readTerminalPanelConfig,
  SHIPPED_TERMINAL_PANEL_DEFAULTS,
  // 039 (#293) — what opening a project does to a terminal Panel.
  terminalReloadAction,
  startsTerminal,
  changesDormancy,
  applyReloadMode,
  // 039 US3 (#237) — terminals reconnect when their working directory returns.
  shouldWatchForRecovery,
  watchTargetFor,
  reconnectsReleasedBy,
  type PendingReconnect,
  type TerminalReloadAction,
  captureDecision,
  claudeResumeCommand,
  resumeShellFor,
  type ResumeShell,
  isClaudeCodeProcess,
  splitWindowsCommandLine,
  commandDisplay,
  foregroundCommand,
  foregroundProcess,
  normaliseCommand,
  isResolvedForm,
  isCapturableCommand,
  shouldSurfaceExit,
  terminalExitNotice,
  terminalExitFailureText,
  shouldNotifyCaptureOutcome,
  captureLogLine,
  resolveStartDirectory,
  fallbackToReport,
  inRootSpelling,
  requestedStartDirectory,
  MAX_CAPTURABLE_COMMAND_LENGTH,
  quoteDropPath,
  formatDroppedPaths,
  formatDroppedPathsFor,
  dropInsertion,
  dropShellOf,
  bracketedPasteOf,
  flavourAcceptsDirectoryReports,
  parseDirectoryReport,
  type DropShell,
  type DropText,
  resolveLaunchSpec,
  tokenizeParams,
  type LaunchSpec,
  type LaunchFlavour,
  isBusy,
  shouldCloseOnOwnerClose,
  attachDecision,
  resolveShellFile,
  type ShellProbe,
  type ShellResolver,
  sanitizeSpawnEnv,
  // 045 FR-080 – FR-080d (#394): what to add to a terminal's environment so programs know throng
  // renders hyperlinks. At most one key, and it is FORCE_HYPERLINK.
  hyperlinkAdvertisementEnv,
  canRunAsAdmin,
  shouldRespawnDaemonElevated,
  shouldDeElevate,
  KITTY_DISAMBIGUATE,
  WIN32_INPUT_MODE,
  BRACKETED_PASTE_MODE,
  KITTY_KEYBOARD_STACK_MAX,
  clampKeyboardHistory,
  createKittyKeyboardState,
  kittyKeyboardActive,
  win32InputActive,
  applicationReadingInput,
  applyDecPrivateMode,
  kittySet,
  kittyPush,
  kittyPop,
  kittyQueryReply,
  applyKittyCsi,
  encodeEnterKey,
  encodeModifiedKey,
  kittyReportsAllKeys,
  KITTY_REPORT_ALL_KEYS,
  type KittyKeyboardState,
  type KittyCsiPrefix,
  type KittyCsiResult,
  type KeyChord,
  RetainedOutput,
  TERMINAL_BATCH_INTERVAL_MS,
  TERMINAL_BATCH_MAX_CHARS,
  TERMINAL_REPLAY_SLICE_CHARS,
  TERMINAL_RETAINED_CHARS,
  TERMINAL_RETAINED_LINES,
  trackAltScreen,
  createWindowTitleScan,
  scanWindowTitle,
  isShellTitle,
  isProgramTitle,
  type WindowTitleScan,
  createNegotiationScan,
  scanKeyboardNegotiation,
  type NegotiationScan,
  MOUSE_REPORTING_MODES,
  createMouseReportingState,
  decideWheel,
  type MouseReportingState,
  type WheelContext,
  type WheelRoute,
  assignConhosts,
  escalationTargets,
  DEFAULT_TERMINAL_TITLE_TEMPLATE,
  TITLE_PLACEHOLDERS,
  parseTitleTemplate,
  renderTitleTemplate,
  validateTitleTemplate,
  type TitlePlaceholder,
  type TitleTemplate,
  type TitleTemplateExpression,
  type TitleTemplateNode,
  type TitleTemplateParse,
} from './terminal/index.js';
// 076 — the terminal status bar's per-panel toggles, declared once.
export {
  TERMINAL_PANEL_TOGGLES,
  resolveTerminalToggles,
  type TerminalPanelToggle,
  type TerminalToggleId,
  type TerminalToggleValues,
} from './terminal/panel-toggles.js';
export {
  countPanels,
  collectPanels,
  validateMainLayout,
  isMainLayoutValid,
} from './workspace/invariants.js';
export {
  createDefaultLayout,
  addTab,
  addPanel,
  movePanelToEdge,
  movePanelToTab,
  addTabFromPanel,
  removePanel,
  reorderTab,
  setActiveTab,
  renameTab,
  retitlePanel,
  closeTab,
  closeOtherTabs,
  resizeSplit,
  setActivePanel,
  panelAfterRemoval,
  effectiveActivePanelId,
  activeContextLabel,
  panelZoomLevel,
  bumpZoom,
  resetZoom,
  addPanelBeside,
  removePanelsWhere,
  splitPanel,
  movePanelToOuterEdge,
} from './workspace/operations.js';
// 048 FR-035 — custom panel titles migrate away on load of every persisted layout.
export {
  dropCustomPanelTitles,
  renameLegacyDefaultTitles,
  migratePanelTitles,
} from './workspace/panel-title-migration.js';
export type { Edge, NewTabIds, SplitDirection } from './workspace/operations.js';
export { panelDisplayTitle, previewTitleParts, PREVIEW_TITLE_SUFFIX } from './workspace/panel-title.js';
export type { PanelTitleSources, PreviewTitleParts, TerminalTitleValues } from './workspace/panel-title.js';
// 011 FR-030/031 — which verb a Panel's own removal controls wear. Extracted from a ternary inside
// the panel header (035 T058), where it could only be read by launching the app.
export { panelRemovalVerb } from './workspace/removal-verbs.js';
export type { PanelRemovalContext, PanelRemovalVerb } from './workspace/removal-verbs.js';
export {
  detachPanel,
  detachTab,
  addTabToSubWorkspace,
  addPanelToSubWorkspace,
  reattachPanel,
  canReattachPanel,
  validateSubWorkspace,
  nextSubWorkspaceName,
  nextSubWorkspaceTabName,
  pickUnusedColour,
  renameSubWorkspace,
  recolourSubWorkspace,
  removePanelFromSubWorkspace,
  stripPanelFromSubWorkspaces,
  stripPanelsFromSubWorkspaces,
  findPanelLocations,
  DEFAULT_SUBWORKSPACE_NAME,
  DEFAULT_SUBWORKSPACE_COLOUR,
  SUBWORKSPACE_PALETTE,
} from './workspace/sub-workspace.js';
export type { SubWorkspaceIdentity } from './workspace/sub-workspace.js';
export {
  planConfirmations,
  findProjectPanelsInSubWorkspaces,
  projectPanelIdsInSubWorkspaces,
  canDestroyProject,
} from './workspace/destroy.js';
export { planUnload } from './workspace/unload.js';
export type { UnloadInput, UnloadStep } from './workspace/unload.js';
export type {
  DestroyTarget,
  ConfirmPlan,
  DestroyConfirmSettings,
  BlockingLocation,
} from './workspace/destroy.js';

// Persistence ports (research D4) — implemented by the daemon's repositories.
export type { IProjectStore } from './ports/project-store.js';
export type { IWorkspaceStore, WorkspaceLoadResult } from './ports/workspace-store.js';
export type { ISubWorkspaceStore, SubWorkspaceMeta } from './ports/subworkspace-store.js';

// Note: the OS contract-test helpers are intentionally NOT re-exported here.
// They live behind the "@throng/core/testing" subpath export so test utilities
// stay out of the production API surface.

// 018 / US4 — the themed colour picker's pure core. There was NO colour validation before this:
// the control committed raw text on every keystroke, so `zzz` went into the theme file on disk.
export type { Hsv, Rgba } from './config/colour.js';
export { parseHex, parseHexAlpha, isValidHex, toHex, toHexAlpha, rgbToHsv, hsvToRgb, rgbToCmyk } from './config/colour.js';

// 018 / US7 — digit grouping. Strictly a VIEW concern: the parser is the exact inverse of the
// formatter for the active locale, so a grouping character can never reach a settings file.
export { formatGrouped, parseGrouped } from './config/number-format.js';
export { escapeHtml } from './text/escape-html.js';
// 077 — a numeric setting between its stored and displayed unit, its bounds, and what a typed value means.
export {
  BYTES_PER_MB,
  checkTyped,
  clampToHard,
  formatSetting,
  hardBounds,
  isStop,
  nearestStop,
  toDisplay,
  typedProblem,
  unitNote,
  type TypedCheck,
} from './config/numeric-units.js';

// 024 US3 (#85) — file-operation undo/redo engine (pure; the main process applies, persistence v8 stores).
export {
  emptyStack,
  record as recordFileOp,
  undo as undoFileOp,
  redo as redoFileOp,
  validate as validateFileOp,
  plannedMoves,
  deletePaths,
  serialise as serialiseFileOpStack,
  parse as parseFileOpStack,
  FILEOP_UNDO_BOUND,
  NOT_UNDOABLE_REASONS,
  notUndoableTop,
  // 050 FR-020 — one entry in two projects' stacks.
  removeById as removeFileOpById,
  pushUndoEntry as pushFileOpUndoEntry,
  pushRedoEntry as pushFileOpRedoEntry,
  dropEntriesNamingProjects as dropFileOpEntriesNamingProjects,
  type CrossProject,
  type FileOpUndoEntry,
  type FileOpUndoStack,
  type PlacedItem,
  type UndoRefusal,
  type PlannedMove,
} from './fileop-undo/undo-stack.js';
// Durable diagnostics (#123) — levels, the record + crash-report format, and rotation/retention
// DECISIONS. The file sink that applies them lives in a platform package (core imports no builtin).
export * from './diagnostics/index.js';
// Globally unique panel names (024 follow-up) — the pure rule; the daemon supplies what is taken.
export {
  uniquePanelName,
  reconcilePanelNames,
  isDefaultPanelName,
  nextDefaultPanelName,
  BLANK_PANEL_NAME,
  LEGACY_DEFAULT_PANEL_NAME,
} from './workspace/unique-name.js';
// 029 — the shared failure-cause concept and daemon liveness. One idea for four bugs: a reason
// derived from a raw error, which also owns the wording and the "already reported" key.
export * from './failure/index.js';
// 030 — failure PRESENTATION: display modes, the severity→log-level map, notice subjects and the
// grouping key. Pure decisions shared by Preferences, the renderer and the main-process logger.
export * from './notice/index.js';
// 043 (R1) — the match model, hoisted out of the renderer because a file search runs in MAIN and
// main cannot import from renderer. `renderer/search/search-model.ts` re-exports it, so no caller
// moved with it. Case-sensitivity and whole word are the WHOLE vocabulary (FR-039/FR-040).
export {
  NO_MODES,
  NO_MATCHES,
  editorMatches,
  indexFrom,
  stepIndex,
  countOf,
  seedFrom,
} from './search/match-model.js';
export type { MatchModes, Match, SearchCount } from './search/match-model.js';
// 049 R8 — what counts as another occurrence of a selection (FR-015), and search-match precedence (FR-013).
export { isWordChar, occurrenceQuery, occurrenceMatches, withoutSearchMatches } from './search/occurrence-model.js';
export type { OccurrenceQuery } from './search/occurrence-model.js';
// 049 R3 — a loaded panel's state handed between windows (FR-000, FR-000a).
export { isPanelSnapshot, panelSnapshotBytes, MAX_PANEL_SNAPSHOT_BYTES } from './workspace/panel-snapshot.js';
export type {
  PanelSnapshot,
  PanelSnapshotFind,
  PanelSnapshotEditor,
  PanelSnapshotTerminal,
  PanelSnapshotPreviewSelection,
} from './workspace/panel-snapshot.js';
// 043 — the pure file-search model: ordering, grouping, snippets and staleness. The scan that
// fills these shapes lives in UI main; what the results MEAN is settled here, by unit test.
export {
  MAX_ROWS_PER_BATCH,
  MAX_LISTED_MATCHES,
  BATCH_FLUSH_MS,
  MAX_COMMIT_SNIPPET_CHARS,
  SNIPPET_CONTEXT_CHARS,
  snippetFor,
  groupRows,
  orderGroups,
  markStale,
} from './search/file-search.js';
export type {
  SearchScope,
  ResultRow,
  SnippetView,
  Grouping,
  GroupRowsOptions,
  ResultGroup,
  ScanStatus,
} from './search/file-search.js';
// 060 FR-023 — a path label that stays bounded in a menu, cut from the left on segment boundaries.
export { leftTruncatePath } from './search/path-label.js';
// 060 #532 — what a Find in Files scan skips, independent of the File Explorer's lists.
export {
  DEFAULT_SEARCH_EXCLUDE_GLOBS,
  parseExcludeBox,
  pathToSearchGlob,
  searchExcludeGlobs,
} from './search/search-exclude.js';
// 043 US4 — the pure replace model. `verifyEdits` is FR-054's re-check and `applyReplacements` is
// FR-055's single backwards pass; both are true over a buffer and over a file, which is why they
// live here rather than inside the commit service that calls them.
// `postCommitSnippets` is 043 FR-083b's re-derivation, and it is here for the same reason: the
// arithmetic between "where each write landed in the old text" and "what its line says now" is
// identical on both commit paths, and belongs in neither of them.
export { verifyEdits, applyReplacements, postCommitSnippets } from './search/replace-model.js';
export type { EditVerification, OwnCommit } from './search/replace-model.js';
// 043 FR-092b — what the Find in Files scope box's text means: root-relative, absolute-inside, or
// FR-070's refusal. Pure, so the renderer reads it before a scan starts and main never sees raw text.
export { readScopeInput } from './search/scope-input.js';
export type { ScopeInput } from './search/scope-input.js';
// 043 FR-017 — the Find in Files panel type. Registered in `defaultPanelTypeRegistry` so a panel of
// this kind has a header label and icon, and `offered: false` so the New Panel dialog never lists
// it: a search panel is opened by a command, not chosen from a dropdown.
export { FIND_IN_FILES_KIND, findInFilesPanelType } from './find-in-files/panel-type.js';
export type { FindInFilesValues } from './find-in-files/panel-type.js';

// 047 — the heading model shared by the preview outline, fold points and #375's editor outline
// (data-model.md "DocumentSymbol", research R2).
export { buildSymbolTree } from './outline/document-symbol.js';
export type { DocumentSymbol, HeadingRecord } from './outline/document-symbol.js';
// 047 — one fold state per document or standalone preview (data-model.md "FoldState", research R3).
export {
  collapseAll,
  canCollapseWithin,
  canExpandWithin,
  collapseWithin,
  expandAll,
  expandWithin,
  initialFold,
  isCollapsed,
  prune,
  revealing,
  setSection,
  toggleAll,
  toggleSection,
  visibleSections,
} from './outline/fold-state.js';
export type { FoldState } from './outline/fold-state.js';

// 044 — file previews (#10). The provider seam (descriptor types, the registry and the one decision
// every affordance is drawn from), the shipped registration, and the pure policies the renderer's
// sanitiser hook and main's request filter and protocol call.
export type {
  PreviewProviderKind,
  ProviderSettingDeclaration,
  PreviewProviderDescriptor,
  PreviewProviderRegistry,
} from './preview/provider.js';
export {
  PAGE_LAYOUTS,
  REMEMBERED_VIEW_FIELDS,
  REMEMBERED_VIEW_PROVIDERS,
  parseRememberedView,
  parseRememberedViews,
  remembersView,
} from './preview/remembered-view.js';
export type { RememberedPageLayout, RememberedView, RememberedViewProvider, RememberedViews } from './preview/remembered-view.js';
export { canPrint, isFlowingDocument, previewGoToKind, previewIconOf, supportsScrollSync } from './preview/provider.js';
export type { PreviewGoToKind } from './preview/provider.js';
export { recordAtLine, recordStartLines } from './csv/record-lines.js';
export { textFingerprint } from './csv/text-fingerprint.js';
export type { PrintCapability } from './preview/provider.js';
export type {
  PreviewCopyFormat,
  DefaultOpenAction,
  // 047 (research R8/R11, FR-015a) — where a standalone preview opens.
  PreviewOpenTarget,
  ProviderSettings,
  PreviewSettings,
} from './preview/settings-types.js';
export {
  createPreviewProviderRegistry,
  providerFor,
  enabledProviderFor,
  previewAffordance,
  binaryProviderClaims,
} from './preview/registry.js';
export type { PreviewAffordance } from './preview/registry.js';
// #799 — the File Explorer's badge on a file the OS default program opens.
export { OS_ONLY_EXTENSIONS, opensInDefaultProgram } from './explorer/opens-in-os.js';
export {
  SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS,
  SHIPPED_PREVIEW_PROVIDERS,
  // The Markdown provider's FR-090d heading grammar (fix round 1, item 3): forwarded through the
  // registration index, the one file outside a provider's own folder allowed to import from it.
  markdownHeadingLine,
  // 047 (research R2) — a Markdown heading's RENDERED text, so the editor's own heading extractor
  // (#375, T007) can slug from the same text the pipeline slugs, through the same `headingSlug`.
  // Forwarded the same way `markdownHeadingLine` is, above.
  markdownInlineText,
} from './preview/providers/index.js';
// The `editor.previews` defaults, descriptors and parse, generated from a registry (data-model §3),
// and the decisions main and the renderer read from them.
export {
  PREVIEW_COPY_FORMATS,
  DEFAULT_OPEN_ACTIONS,
  // 074 FR-016 — what a provider's Open <files> in offers.
  offeredOpenActions,
  // 047 (research R8/R11, FR-015a).
  PREVIEW_OPEN_TARGETS,
  previewSettingsDefaults,
  previewSettingsDescriptors,
  parsePreviewSettings,
  effectiveMaxWaitMs,
  // 074 FR-012 — a provider's own size cap.
  maxFileBytesFor,
  maxFileBytesKeyFor,
  hasOwnSizeCap,
  htmlSafeSourcesFrom,
  defaultOpenActionFor,
  // 054 FR-051 — the file's own provider's Open previews in.
  previewOpenTargetFor,
  remoteImagesPermitted,
  providersTurnedOff,
} from './config/preview-settings.js';
export {
  classifyPreviewLink,
  classifyResolvedWiki,
  resolvePreviewImage,
  headingSlug,
  languageForFenceInfo,
} from './preview/links.js';
export type { PreviewLink, PreviewImage } from './preview/links.js';
export {
  SHIPPED_HTML_SAFE_SOURCES,
  matchesSafeSource,
  normaliseSafeSource,
  safeSourceFault,
  safeSourceList,
  sourceOf,
} from './preview/safe-sources.js';
export { decideRendererRequest, resolvePreviewAsset } from './preview/request-policy.js';
export type { PreviewAssetResolution } from './preview/request-policy.js';
export { createSettleScheduler } from './preview/settle-scheduler.js';
export type { SettleClock, SettleScheduler, SettleSchedulerOptions } from './preview/settle-scheduler.js';
// The shapes that cross the `throng:preview:*` bridge (contracts/preview-ipc.md §1–§2).
export type {
  PreviewContent,
  PreviewNotice,
  PreviewUpdate,
  PreviewOpenRequest,
  PreviewOpenResponse,
  PreviewAttachRequest,
  PreviewAttachResponse,
  PreviewNavigateRequest,
  PreviewNavigateResponse,
  PreviewRefreshResponse,
  PreviewOpenChanged,
  PreviewPathChanged,
  PreviewFocusMessage,
  PreviewPlaceMessage,
  TaskToggleRequest,
  TaskToggleRefusal,
  TaskToggleResponse,
} from './preview/wire-types.js';
// 054 US2 (FR-022 – FR-029) — the marker a preview checkbox click toggles; main applies it.
export { applyTaskToggle, locateTaskToggle, taskItemText, taskOccurrence } from './preview/task-toggle.js';
export type { TaskOccurrence, TaskToggleEdit, TaskToggleLocateRefusal, TaskToggleLocation } from './preview/task-toggle.js';
export { splitFrontMatter } from './preview/front-matter.js';
export type { FrontMatterSplit } from './preview/front-matter.js';
// 047 (data-model.md "WikiTarget", research R12, FR-050 – FR-056) — `[[Target]]` wikilinks. Main
// needs `wikiCandidates` for `throng:preview:resolveWikiTargets` (contracts/preview-ipc-047.md §3).
export { parseWikilink, wikiCandidates, wikiDisplayText } from './preview/wiki-links.js';
export type { WikiTarget } from './preview/wiki-links.js';
// 054 — `![[x.mmd]]` / `![alt](x.mmd)` Mermaid embeds: the reference test (renderer) and the read's shape (main).
export {
  embedRefusalText,
  isImageEmbedRef,
  isMermaidEmbedRef,
  MAX_EMBED_REF_LENGTH,
  MAX_EMBEDS_PER_READ,
  MERMAID_EMBED_EXTENSIONS,
  parseImageEmbedAlias,
  PREVIEW_IMAGE_EXTENSIONS,
  PREVIEW_IMAGE_MIME_BY_EXTENSION,
  splitEmbedRef,
  splitTrailingImageSize,
  wikiEmbedRef,
} from './preview/embeds.js';
export type { EmbedRefusal, ImageEmbedAlias, PreviewEmbedRead } from './preview/embeds.js';
// 047 (data-model.md "ColumnProfile / fair widths", research R13, FR-060 – FR-062) — water-filling
// table-column widths. The renderer's two-pass measurement (`table-layout.ts`) feeds this.
export { fairColumnWidths } from './preview/table-widths.js';
export type { ColumnProfile, FairColumnWidthsResult } from './preview/table-widths.js';
// Registered in `defaultPanelTypeRegistry`, `offered: false` — the Find in Files arrangement above.
export { PREVIEW_KIND, previewPanelType, previewPanelTypeLabel, previewProviderIdOf } from './preview/panel-type.js';
// 054 FR-001, FR-002 — the preview recency a restored tab starts from.
export { initialPreviewRecency } from './workspace/preview-recency.js';
export type { PreviewValues } from './preview/panel-type.js';
// 075 FR-018 – FR-019a — throng's own callout type registry.
export {
  CALLOUT_ROLES,
  CALLOUT_TYPES,
  FALLBACK_CALLOUT_TYPE,
  calloutTitle,
  calloutTypeEntry,
  isCalloutTypeId,
  resolveCalloutType,
} from './preview/callouts.js';
export type { CalloutRole, CalloutTypeEntry } from './preview/callouts.js';
// 075 FR-040, FR-041 — GitHub's maths delimiter rules.
export { matchDisplayBlock, matchInlineMath } from './preview/math-delimiters.js';
export type { DisplayMathBlock, InlineMathMatch, InlineMathOpen } from './preview/math-delimiters.js';
export {
  COPIES_MAX,
  DEFAULT_PRINT_SETTINGS,
  MARGIN_MAX_MM,
  MARGIN_PRESETS_MM,
  PAGE_SIZE_MM,
  paperSizeLabel,
  paperSizeMm,
  paperOf,
  paperForPage,
  defaultPdfSave,
  PRINT_CENTRE_CSS,
  PRINT_NATURAL_DIAGRAM_CSS,
  PRINT_BAND_ALIGNS,
  PRINT_BAND_PLACEHOLDERS,
  PRINT_BAND_TEXT_MAX,
  printBandHtml,
  printPageFitCss,
  PRINT_PAGE_FITS,
  formatPrintTimeStamp,
  type PrintBand,
  type PrintPageFit,
  type PrintBandAlign,
  type PrintedFile,
  PRINT_DOCUMENT_MAX_LENGTH,
  PRINT_FIELDS,
  PRINT_PAGE_SIZES,
  SCALE_MAX,
  SCALE_MIN,
  checkPrintField,
  marginsMm,
  parsePageRanges,
  clipPageRanges,
  formatPageRanges,
  parsePrintSettings,
  parseRenderSettings,
  pickDefaultPrinter,
  printerChoices,
  serialisePrintSettings,
  toPdfOptions,
  toPrintOptions,
  printSheetHtml,
} from './preview/print.js';
export type {
  PdfOptions,
  PrintFieldBounds,
  PrintFieldCheck,
  PrintableOutput,
  PrinterChoice,
  PrinterInfoLike,
  PrintJobRequest,
  PrintJobView,
  PrintRenderResult,
  PrintMarginPreset,
  PrintMargins,
  PrintOptions,
  PrintSheet,
  PrintOrientation,
  PrintPageSize,
  PrintPaperSize,
  PrintSaveResult,
  PaperMm,
  PrintSettings,
} from './preview/print.js';
export { PRINT_PALETTE, printPaletteCss } from './preview/print-palette.js';
export type { IPrintEngine, PrintHostHandle, PrintSendResult } from './abstractions/print-engine.js';

// 044 — per-panel navigation history (#136): the pure reducer main's authority is built on.
export {
  EMPTY_HISTORY,
  MAX_VIEW_STATE_BYTES,
  recordOpen,
  recordJump,
  moveTo,
  canGoBack,
  canGoForward,
  targetOf,
  applyCap,
  rewritePaths,
  rewriteCurrent,
  setCurrentViewState,
  mergeCurrentPlace,
  recordCurrentPlace,
  parseHistory,
  serialiseHistory,
} from './navigation/history.js';
export type { NavigationEntry, NavigationHistory } from './navigation/history.js';
export { isGotoInput, resolveGotoNumber } from './navigation/go-to-input.js';

// 045 — clickable file links (#394 / #198). The grammar and every decision, pure and OS-free.
// `core/src/links/**` names no operating system, extension or drive mapping; the OS facts arrive
// through IPathForms and `executable.ts`, and `links-no-os-names.test.ts` fails the build on
// one that leaks in.
export type {
  Span,
  LinkPosition,
  LinkCandidate,
  LinkResolutionRequest,
  ResolvedLink,
  LinkResolution,
  LinkActionOutcome,
  LinkFollowOutcome,
} from './links/types.js';
export type { IPathForms } from './abstractions/path-forms.js';
export type { IRefusedUriSchemes } from './abstractions/refused-uri-schemes.js';
export { detectPathCandidates, detectPathSpans } from './links/detect.js';
export type { DetectOptions } from './links/detect.js';
export {
  KNOWN_FILE_EXTENSIONS,
  REMOVE_ALL_SHIPPED,
  knownFileExtensionsSet,
  resolveKnownExtensions,
} from './links/known-extensions.js';
export type { KnownExtensionEdits } from './links/known-extensions.js';
export {
  LINK_HINT_MS,
  LINK_MARK_THROTTLE_MS,
  LINK_ROOT_BACKOFF_MS,
  MAX_LINK_CANDIDATES_PER_LINE,
  MAX_TIMED_OUT_LINK_CHECKS,
} from './links/limits.js';
export { resolveCandidate, isLinkInProject } from './links/resolve.js';
export type { LinkResolutionContext } from './links/resolve.js';
export { resolveDefaultLinkAction } from './links/default-action.js';
export type { ClickTarget } from './links/default-action.js';
export { linkFollowHint, linkFollowScope, linkHoverText, uriHoverDestination } from './links/hover-text.js';
export type { LinkFollowScope, LinkHoverDestination } from './links/hover-text.js';
export { linkReadoutTarget } from './links/readout.js';
export { WEB_URL_REGEX, detectWebLinks } from './links/web-url.js';
export type { WebLinkSpan } from './links/web-url.js';
export { scanLinkLine } from './links/scan-line.js';
export type { ScannedLine, ScanOptions } from './links/scan-line.js';
export {
  DEFAULT_PROTOCOL_ALLOWLIST,
  detectProtocolSpans,
  normaliseProtocolScheme,
  protocolAllowlistSet,
} from './links/protocol-uri.js';
export type { ProtocolLinkSpan } from './links/protocol-uri.js';
export { CORE_REFUSED_URI_SCHEMES } from './links/refused-schemes.js';
export { sanitiseLinkTarget } from './links/sanitise.js';
export type { Sanitised } from './links/sanitise.js';
export { resourceClass } from './links/resource-class.js';
export type { ResourceClass } from './links/resource-class.js';
export {
  WINDOWS_DEFAULT_COMMAND_EXTENSIONS,
  WINDOWS_HIGH_RISK_EXTENSIONS,
  isApplicationBundle,
  isExecutableItem,
} from './links/executable.js';
export type { ExecutableFacts, ExecutablePlatform, ExecutableRule } from './links/executable.js';
export type { IExecutableProbe } from './abstractions/executable-probe.js';
export { cssColourOr, isCssColour } from './config/css-colour.js';
export { classifyLocality } from './links/host-locality.js';
export type { HostLocalityFacts, LocalIdentity, Locality } from './links/host-locality.js';
export type { IHostLocality } from './abstractions/host-locality.js';
export { buildLinkMenu } from './links/menu.js';
export type {
  LinkMenuApplicable,
  LinkMenuContext,
  LinkMenuItem,
  LinkMenuItemId,
  LinkTarget,
  ResolvedTarget,
} from './links/menu.js';

export { descendantsOf, type ProcessTreeRow } from './process/process-tree.js';
export * from './resources/index.js';

// 069 FR-061 — file icon categories and their colours.
export {
  FILE_ICON_CATEGORIES,
  FILE_ICON_CATEGORY_TOKENS,
  FILE_ICON_KEY_CATEGORY,
  FILE_ICON_HUES,
  FILE_ICON_MIN_CONTRAST,
  fileIconCategory,
  deriveFileIconColours,
  type FileIconCategory,
} from './config/file-icon-colours.js';
// 073 — the CSV grid model, its minimal-change writer, grid operations and clipboard formats.
export {
  cellValue,
  detectDelimiter,
  parseCsv,
  recordFieldCount,
  type CsvDelimiter,
  type CsvLineEnding,
  type CsvModel,
} from './csv/csv-model.js';
export { applyCsvChanges, encodeCsvField, type CsvCellEdit, type CsvTextChange } from './csv/csv-edit.js';
export {
  GRID_MAX_CELLS,
  GRID_MAX_ROW_COUNT,
  resolveGridOperation,
  validateGridOperation,
  type CsvGridOperation,
  type GridOperationResolution,
} from './csv/grid-operation.js';
export {
  CSV_LONG_CELL_THRESHOLD,
  cellDialogOn,
  cellDialogText,
  wrapCellsOn,
  lockFirstRowOn,
  lockFirstColumnOn,
  flattenCellText,
  isJsonContainer,
  isLongCell,
  longCellThresholdOf,
} from './csv/cell-text.js';
export { columnLabel, gridToHtmlTable, gridToTsv, parseTsv } from './csv/grid-clipboard.js';

// 073 FR-007a — the title of every on/off setting toggle (076 FR-002 first drew it for the terminal's).
export { settingToggleTitle } from './config/setting-toggle.js';

// 075 FR-020 – FR-023 — the callout colour roles as theme tokens, and their contrast guard.
export {
  CALLOUT_ICON_MIN_CONTRAST,
  CALLOUT_ROLE_TOKENS,
  CALLOUT_TEXT_MIN_CONTRAST,
  CALLOUT_TINT,
  calloutContrastFailures,
  calloutTint,
  deriveCalloutColours,
  measureCalloutContrast,
} from './config/callout-colours.js';

// #750 — every tint the app draws, as a translucent theme colour derived from its source.
export {
  LINK_UNDERLINE_ALPHA_VERSION,
  TINT_RULES,
  TINT_TOKENS,
  deriveTintColours,
  isTintToken,
  planLinkUnderlineAlphaUpgrade,
  tintFrom,
  type TintPlacement,
  type TintRule,
} from './config/tint-colours.js';
export type { CalloutContrastResult } from './config/callout-colours.js';
// 080 FR-004a, FR-009 — the user guide's map and help URLs.
export * from './help/index.js';
export * from './config/program-paths.js';
export { runInSlices, SLICE_BUDGET_MS, SliceQueue, type SliceOptions } from './work/run-in-slices.js';
export { firstProgramReason, newProblems, programDisabledReason, programNoticeMessage, terminalRefusalMessage } from './config/program-notice.js';
