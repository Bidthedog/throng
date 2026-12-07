/** Public surface of the pure terminal domain (005). Grows across Phases B/C. */
export {
  TERMINAL_KIND,
  terminalPanelType,
  readTerminalPanelConfig,
  SHIPPED_TERMINAL_PANEL_DEFAULTS,
  type TerminalPanelConfig,
  type TerminalValues,
} from './panel-type.js';
export { mergeFlavours, type TerminalFlavour } from './flavour.js';
export {
  validateFlavourRecord,
  checkFlavourRecord,
  NOT_ABSOLUTE_FILE_MESSAGE,
  type FlavourProblem,
} from './flavour-record.js';
export { BUILTIN_FLAVOUR_DEFAULT_SHELL_ARGUMENTS, resolveDefaultShellArguments } from './defaults.js';
export {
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
  DIRECTORY_REPORT_TOKEN_PLACEHOLDER,
  withDirectoryToken,
  BASH_ENTER_START_DIR,
  START_DIR_ENV,
  BUILTIN_SHELL_INTEGRATION_ENV,
  flavourReportsDirectory,
  BUILTIN_SHELL_INTEGRATION,
} from './command-recipe.js';
export { isWslExecutable } from './wsl-flavour.js';
export {
  THRONG_TEST_SHELL_HISTORY,
  SHELL_HISTORY_OFF_SNIPPET,
  SHELL_HISTORY_OFF_ENV,
  resolveShellHistorySuppression,
  shellHistoryOff,
} from './shell-history.js';
export type { ShellHistorySuppression } from './shell-history.js';
export { quoteDropPath, formatDroppedPaths, dropInsertion, dropShellOf, formatDroppedPathsFor, type DropShell, type DropText } from './drop-paths.js';
export { bracketedPasteOf } from './bracketed-paste.js';
export { flavourAcceptsDirectoryReports, parseDirectoryReport } from './directory-report.js';
export {
  resolveLaunchSpec,
  tokenizeParams,
  type LaunchSpec,
  type LaunchFlavour,
} from './launch-spec.js';
export {
  isBusy,
  shouldCloseOnOwnerClose,
  attachDecision,
  shouldSurfaceExit,
  terminalExitNotice,
  terminalExitFailureText,
} from './lifecycle.js';
export { resolveShellFile, type ShellProbe, type ShellResolver } from './resolve-shell.js';
export { sanitizeSpawnEnv, hyperlinkAdvertisementEnv } from './spawn-env.js';
export { canRunAsAdmin, shouldRespawnDaemonElevated, shouldDeElevate } from './elevation.js';
export {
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
  type KittyKeyboardState,
  type KittyCsiPrefix,
  type KittyCsiResult,
  type KeyChord,
} from './kitty-keyboard.js';
export {
  captureDecision,
  commandDisplay,
  foregroundCommand,
  foregroundProcess,
  normaliseCommand,
  isResolvedForm,
  isCapturableCommand,
  shouldNotifyCaptureOutcome,
  captureLogLine,
  MAX_CAPTURABLE_COMMAND_LENGTH,
  type CaptureOutcome,
  type CaptureReason,
} from './command-capture.js';
export {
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
} from './title-template.js';
export {
  resolveStartDirectory,
  fallbackToReport,
  inRootSpelling,
  requestedStartDirectory,
} from './start-directory.js';
export { RetainedOutput } from './retained-output.js';
export {
  TERMINAL_BATCH_INTERVAL_MS,
  TERMINAL_BATCH_MAX_CHARS,
  TERMINAL_REPLAY_SLICE_CHARS,
  TERMINAL_RETAINED_CHARS,
  TERMINAL_RETAINED_LINES,
} from './output-constants.js';
export {
  MOUSE_REPORTING_MODES,
  createMouseReportingState,
  decideWheel,
  type MouseReportingState,
  type WheelContext,
  type WheelRoute,
} from './wheel-decision.js';
export { trackAltScreen } from './alt-screen.js';
export {
  createWindowTitleScan,
  isProgramTitle,
  isShellTitle,
  scanWindowTitle,
  type WindowTitleScan,
} from './window-title.js';
export {
  createNegotiationScan,
  scanKeyboardNegotiation,
  type NegotiationScan,
} from './negotiation-scan.js';
export { encodeModifiedKey, kittyReportsAllKeys, KITTY_REPORT_ALL_KEYS } from './kitty-keyboard.js';
export {
  terminalReloadAction,
  startsTerminal,
  changesDormancy,
  applyReloadMode,
  type TerminalReloadAction,
} from './reload-mode.js';
export {
  shouldWatchForRecovery,
  watchTargetFor,
  reconnectsReleasedBy,
  type PendingReconnect,
} from './reconnect.js';
export { assignConhosts } from './conhost-assignment.js';
export { escalationTargets } from './escalation-targets.js';
export { splitWindowsCommandLine } from './command-line-args.js';
export { isClaudeCodeProcess, claudeResumeCommand, resumeShellFor, type ResumeShell } from './claude-resume.js';
