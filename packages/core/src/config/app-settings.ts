/**
 * Application settings (FR-031/032, data-model §2). A sectioned, user-scoped
 * document. Pure schema + defaults + tolerant parse/merge/validate — a malformed
 * document resolves to defaults rather than throwing (research D1). No OS/DOM.
 */
import { DEFAULT_EXCLUDE_GLOBS } from '../explorer/exclude.js';
import { DEFAULT_SEARCH_EXCLUDE_GLOBS } from '../search/search-exclude.js';
import { isCodePageId, type CodePageId } from '../workspace/model.js';
import type { DragModifierKey } from '../explorer/drag.js';
import { SHIPPED_INDENT_BY_LANGUAGE, type IndentProfile } from '../editor/languages.js';
import { DEFAULT_LOG_LEVEL, parseLogLevel, type LogLevel } from '../diagnostics/log-level.js';
import { DEFAULT_RETENTION } from '../diagnostics/rotation.js';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_TYPES,
  parseNotificationSettings,
  type DisplayMode,
  type NotificationSettings,
} from '../notice/display-mode.js';
// 044 — imports neither this module nor `settings-metadata.ts`, so no cycle (see its header).
import { LEGACY_PROGRAM_IDS } from './external-programs.js';
import { parsePreviewSettings, previewSettingsDefaults } from './preview-settings.js';
import { SHIPPED_PREVIEW_PROVIDERS } from '../preview/providers/index.js';
import type { PreviewSettings } from '../preview/settings-types.js';
import { DEFAULT_PROTOCOL_ALLOWLIST } from '../links/protocol-uri.js';
import { DEFAULT_TERMINAL_TITLE_TEMPLATE } from '../terminal/title-template.js';
import {
  KNOWN_FILE_EXTENSIONS,
  resolveKnownExtensions,
  type KnownExtensionEdits,
} from '../links/known-extensions.js';

/** Confirmation depth for a destroy action: none / single / double (wry second). */
export type ConfirmLevel = 'none' | 'single' | 'double';

/**
 * What Unload does to a project's terminals (046 FR-034, FR-034a). `keepRunning` closes idle shells
 * and leaves running processes to reattach on the next load; `endTerminals` ends every one.
 */
export type UnloadTerminalAction = 'keepRunning' | 'endTerminals';

/** Project-behaviour preferences (046). Not `panes.projects`, which is the pane's geometry. */
export interface ProjectsSettings {
  /** The action Unload applies with no dialog, and the dialog's default button (FR-034a). */
  unloadTerminalAction: UnloadTerminalAction;
  /** Whether a folder opened from outside throng switches to its project or only loads it (067 FR-035). */
  openFromOutside: OpenFromOutside;
  /** #695, 077 FR-027 — how long the pointer rests on a project row before its popover opens, in ms. */
  popoverDelayMs: number;
  /** #695, 077 FR-027 — whether a project row shows its popover at all. */
  popoverEnabled: boolean;
}

/** What a folder arriving from outside throng does to the active project (067 FR-035). */
export type OpenFromOutside = 'switch' | 'load';

/** File delete behaviour: OS Recycle Bin (default, recoverable) or permanent (004, FR-018). */
export type DeleteMode = 'recycle' | 'permanent';

/**
 * How the File Explorer orders names within a group (#470, 004 FR-036a): `natural` compares runs of
 * digits by value (`test 2` before `test 10`, the default); `characters` compares character by
 * character, the order before #470.
 */
export type ExplorerSortOrder = 'natural' | 'characters';

/** File Explorer tree preferences (004, contracts/config-additions.md). */
export interface ExplorerSettings {
  deleteMode: DeleteMode;
  /**
   * What a paste's Replace does with the item it overwrites (050 FR-018f): the Recycle Bin (default,
   * so the paste's undo can restore it) or permanent. Deliberately its own setting, not `deleteMode`:
   * a user who deletes permanently on purpose has not thereby agreed that a mis-clicked Replace should.
   */
  replaceMode: DeleteMode;
  /** Globs hiding entries by root-relative path; default = VS Code files.exclude. */
  excludeGlobs: string[];
  /** Drag modifier that copies (default Ctrl, Windows-style) (006, FR-095). */
  dragCopyModifier: DragModifierKey;
  /** Drag modifier that forces move (default Shift) (006, FR-095). */
  dragMoveModifier: DragModifierKey;
  /** Double-clicking a file throng cannot open opens it in the OS default program (067 FR-116). Default on. */
  openUnsupportedInOs: boolean;
  /**
   * Follow the active editor: expand and select its file in the tree whenever it changes (#188).
   * Default ON — the tree is the thing you act on the current file WITH, so it keeping a stale
   * selection made every rename/reveal/delete start with a hunt. Off restores the old behaviour,
   * where only the manual "Reveal File" action moves it (#137).
   */
  autoRevealActiveFile: boolean;
  /**
   * Follow the active preview: expand and select a preview's source file in the tree whenever the
   * active preview's file changes (081 FR-060, #724). Default ON, independent of the editor follow.
   */
  autoRevealActivePreview: boolean;
  /** Name ordering within folders and within files (#470). Default `natural`. */
  sortOrder: ExplorerSortOrder;
  /** Whether Open in OS Default Program shows on the tree's and the panel title's menus (067 FR-021). */
  showOpenInOsDefaultProgram: boolean;
  /** Milliseconds the pointer rests on a tree row before its icon-and-path popover opens (069 FR-059). */
  popoverDelayMs: number;
}

/** A user-defined terminal flavour (005 Phase B, settings.terminals.flavours). */
export interface TerminalFlavourConfig {
  id: string;
  label: string;
  /** Executable path or command. */
  file: string;
  /** Base args inherent to launching it (before the user's Shell Arguments). */
  args: string[];
  /** Default Shell Arguments pre-filled when this flavour is chosen (025: was `defaultParams`). */
  defaultShellArguments: string;
  /**
   * How this flavour is handed a Startup Command so it runs AND leaves an interactive shell
   * behind (025 FR-011): an argv template with exactly one `{command}` placeholder, e.g.
   * `['/K', '{command}']`. Absent → the universal PTY-write fallback (FR-012).
   */
  commandRecipe?: string[];
}

/**
 * The mechanism's preferences (057): how marks clear, and the taskbar badge. How they are announced is
 * `notifications.attention` (FR-111).
 */
export interface AttentionSettings {
  /** FR-095: how long a marked panel must be in view before its mark clears, in milliseconds. */
  clearDelayMs: number;
  /** FR-039: master switch for the taskbar badge. */
  taskbarBadge: boolean;
}

/** 057 FR-081/FR-082: which terminal signals raise a mark. Exact signals first, heuristics last. */
export interface TerminalAttentionSignals {
  processExited: boolean;
  commandFinished: boolean;
  bell: boolean;
  notification: boolean;
  progressEnded: boolean;
  unseenOutput: boolean;
  outputQuiet: boolean;
}

/** 057: the terminal PRODUCER's preferences, under `terminals.attention`. */
export interface TerminalAttentionSettings {
  /** Master switch: off withdraws every terminal mark (FR-063). */
  enabled: boolean;
  signals: TerminalAttentionSignals;
  /** How long a terminal must be silent before `outputQuiet` fires, in ms (077 FR-001). */
  quietMs: number;
}

/**
 * Terminal preferences (005 Phase B, contracts/config-additions.md).
 *
 * `linkHoverDelayMs` (024 US7, #159 follow-up) is RETIRED (045 round five, #408): the terminal's
 * custom hover tooltip is replaced by a native HTML `title`, whose delay belongs to the OS and
 * cannot be configured. There is no leaf, no descriptor and no value array — a persisted value is
 * dropped by the tolerant parse (`terminalSettings` rebuilds the block from the leaves it knows)
 * and the next ordinary write leaves it out, 019 FR-023's mechanism, same as `editor.links.defaultAction`
 * (FR-112/FR-113).
 */
/** Remembered Startup Command and Shell Arguments values, per terminal type (067 FR-061). */
export interface TerminalFormHistorySettings {
  enabled: boolean;
  /** How many values each list keeps; the descriptor states the 1 to 50 range. */
  maxEntries: number;
}

export interface TerminalSettings {
  /** User-defined flavours, shown in the Flavour dropdown alongside built-ins. */
  flavours: TerminalFlavourConfig[];
  /** Built-in flavour ids to hide from the dropdown. */
  disabledBuiltins: string[];
  /** Per-flavour-id Shell Arguments override (wins over the catalogue default).
   *  025: renamed from `defaultParams`; the old key is still read (FR-002d). */
  defaultShellArguments: Record<string, string>;
  /** Per-flavour-id Startup Command recipe override (025 FR-011). Wins over a user flavour's
   *  own `commandRecipe` and over the built-in catalogue. */
  commandRecipes: Record<string, string[]>;
  /**
   * How often the daemon observes each terminal's foreground command, in milliseconds
   * (025 FR-019c). Externalised rather than a module constant: it is the knob that trades the
   * staleness window (FR-019d) against observation cost.
   */
  commandPollMs: number;
  /** The terminal form's remembered values (067 FR-064, FR-064a). */
  formHistory: TerminalFormHistorySettings;
  /**
   * Ask shells that cannot be observed from outside to REPORT their working directory
   * (025 follow-up). PowerShell's `Set-Location` never moves the process working directory, so
   * without this its terminals always reopen at the project root. On by default; switch it off if
   * it disagrees with a custom prompt.
   */
  shellIntegration: boolean;
  /** 024 US1 (#152): show the terminal's per-panel status bar (new surface; carries the shell
   *  flavour label). When off, the bar is hidden and its row reclaimed. */
  showStatusBar: boolean;
  /**
   * 045 FR-080/FR-080b (#394): tell the programs a terminal runs that throng renders OSC 8
   * hyperlinks, by starting them with `FORCE_HYPERLINK=1`.
   *
   * It lives with the terminal settings rather than beside the link settings because it changes
   * what a terminal is STARTED with (FR-061), which is also why it applies to the next terminal and
   * never to one already running — a process's environment is fixed when it starts (FR-080c). A
   * `FORCE_HYPERLINK` the user set themselves is never overridden, in either direction (FR-080a).
   */
  advertiseHyperlinks: boolean;
  /**
   * 039 FR-001/FR-002 (#223): seeds the New Panel dialog's "Remember the last running command"
   * checkbox for a FRESH Panel, and resolves an ABSENT per-Panel value (FR-005a). A Panel that
   * holds its own explicit value still wins (FR-005).
   *
   * Ships **OFF**, which RESTORES 025 FR-015 ("a per-Panel opt-in control … MUST default to off").
   * The code had shipped absent-means-on since an undocumented change, which quietly removed the
   * safeguard 025 FR-047a leans on when it permits a captured command to re-run with no prompt.
   * What 039 supersedes is that code-level default, not FR-015 — see the 039 spec's Supersessions.
   */
  defaultRememberCommand: boolean;
  /** 039 FR-001/FR-002 (#223): seeds "Reopen in the last directory". Ships **ON**, unchanged —
   *  025 FR-027b really does say absent-means-on for the DIRECTORY, and a remembered directory
   *  cannot execute anything, which is why it differs from the field above. */
  defaultRememberDirectory: boolean;
  /** 039 FR-001/FR-002 (#223): seeds "Run as administrator". Ships **OFF**. A seed only —
   *  `canRunAsAdmin()` remains the sole elevation gate, so a preference of `true` never forces,
   *  implies or grants elevation (FR-008). */
  defaultRunAsAdmin: boolean;
  /** 076 FR-025: seeds "Terminal notifications", and is what a terminal panel with no `notifications` of its
   *  own resolves to, read-side, panels saved before 076 included (Clarifications Q4). Ships **ON**. Main
   *  pushes it to the daemon as the producer config's `notifyByDefault`, and the daemon decides. */
  defaultNotifications: boolean;
  /**
   * 070 FR-031 (research R22): whether Option sends Meta (ESC-prefixed) to a terminal on macOS, read into xterm's own
   * `macOptionIsMeta`. Ships **OFF**, so Option types the characters the keyboard layout puts on it. macOS only.
   */
  macOptionIsMeta: boolean;
  /**
   * 039 FR-020 (#293): whether opening a project reloads its terminals.
   *
   * `'automatic'` is today's behaviour and the shipped default — every terminal in every tab
   * reloads at once. `'manual'` starts none of them; each panel shows a dormant placeholder with a
   * Reload action (FR-023). Dormancy is a designed STATE, not a failure, and never reaches the
   * notice surfaces (FR-029).
   */
  reloadMode: TerminalReloadMode;
  /**
   * 053 FR-014: the template a terminal panel's name is rendered from (contracts/title-template.md).
   * Read as written, valid or not: an invalid one renders as the default and settings validity
   * reports it through the descriptor's `validate` (FR-008), so what the user typed is never erased.
   */
  titleTemplate: string;
  /** 053 FR-012: the longest `{command}` a name shows, in characters, before it is shortened. */
  titleCommandMaxLength: number;
  /** 053 FR-012: the longest `{path}` a name shows, in characters, before middle folders drop. */
  titlePathMaxLength: number;
  /** 057: which terminal events raise an attention mark. */
  attention: TerminalAttentionSettings;
}

/** 039 FR-020 (#293). A closed set, rendered as a `select` so both states are named (039 D-4). */
export type TerminalReloadMode = 'automatic' | 'manual';

/** The values `terminals.reloadMode` accepts, shared by the parser and the descriptor so the two
 *  cannot drift. */
export const TERMINAL_RELOAD_MODES: readonly TerminalReloadMode[] = ['automatic', 'manual'];

/** File-tree click that opens a file into the last active editor (006, FR-009). */
export type EditorOpenOnClick = 'single' | 'double' | 'none';

/** Default target when opening a file (US7, #141): reuse the last active editor, or a new one. */
export type EditorOpenTarget = 'lastActive' | 'new';

/**
 * 047 (research R3, data-model.md "Settings") — a Markdown document's heading sections' starting
 * state: `initialFold(pref)` seeds a document's `FoldState` with this, in both the editor and a
 * fresh preview (FR-039). NOT a provider leaf: it governs the editor as well, so it must not be
 * disabled while Markdown previews are off.
 */
export type MarkdownSectionsOpen = 'expanded' | 'collapsed';

/** Scope a `Ctrl+Shift+S` Save-All covers (006, FR-023). */
export type SaveAllScopeSetting = 'tab' | 'project' | 'all';

/** New-document line-ending style (006, FR-026a). */
export type DefaultLineEnding = 'lf' | 'crlf' | 'cr';

/** How an editor pill shows a document's identity (006, FR-088): the fully-qualified
 *  path, or just the file name. Chosen separately for project- and sub-workspace-
 *  owned editors. */
export type EditorPathDisplay = 'full' | 'name';

/**
 * The navigation modals' preferences (033, `Editor · Navigation`).
 *
 * Its own block rather than loose keys on `EditorSettings`, because these govern the Quick Open /
 * Go To Line modals rather than an editor panel, and the preferences group they appear in is the
 * shape the user reads them in.
 */
export interface EditorNavigationSettings {
  /**
   * FR-069b — where Quick Open's exclusion toggle STARTS. Ships **on**: files the project hides are
   * not candidates.
   *
   * The toggle changes the current modal; this decides where every modal begins. They are separate
   * on purpose: showing the hidden ones for one search is a different act from changing what the
   * project hides, and a toggle that wrote itself back to the setting would conflate the two.
   */
  quickOpenExcludeHidden: boolean;
  /**
   * FR-058 — Quick Open reopens with the last query that actually **opened a file**.
   *
   * Ships **off**, and that is a requirement rather than taste (FR-057): the second invocation must
   * look exactly like the first unless the user has asked otherwise, so the first keystroke always
   * means what it appears to mean. What is remembered lives in memory, per window, for the running
   * application only (FR-062) — this setting is the only part of it that reaches disk.
   */
  rememberQuickOpenQuery: boolean;
  /**
   * FR-058 — Go To Line reopens with the last number that was actually **gone to**.
   *
   * A separate setting from {@link rememberQuickOpenQuery} rather than one "remember what I typed"
   * switch, because the two values are worth remembering for opposite reasons: a query names a file
   * you may want again, a line number names a place in one document. Wanting one is no evidence at
   * all about wanting the other.
   */
  rememberGotoLineNumber: boolean;
  /**
   * 044 FR-108 — how many files each editor and preview panel's Back/Forward history holds. Ships
   * **10** (#136); the 1–100 range is the descriptor's, enforced by the guarded read (#227).
   *
   * Here rather than beside the preview settings because it governs editors too, and the preferences
   * group it appears in (`Editor · Navigation`) is the shape the user reads it in.
   */
  historySize: number;
}

/**
 * What the editor status bar REPORTS (040, `Editor → Status Bar`).
 *
 * Its own block rather than loose keys on `EditorSettings`, for the same reason
 * {@link EditorNavigationSettings} is one: these three govern one surface, and the preferences
 * group they appear in is the shape the user reads them in. `editor.showStatusBar` stays where it
 * is — renaming a shipped key silently resets every existing `settings.json` (FR-039) — and is
 * joined to these two by its descriptor's `subgroup`, not by its path.
 *
 * TWO toggles for five figures, not five (FR-032). A bar that can be assembled into a dozen
 * near-identical arrangements is a cost with no reader.
 */
export interface EditorStatusBarSettings {
  /**
   * FR-030 — the caret's **line and column**, and nothing else.
   *
   * Ships **on**: the position is the readout a user goes to the bar for, and a bar that shipped
   * without it would have to be discovered before it could be switched on.
   */
  showCursorPosition: boolean;
  /**
   * FR-031 — the three counts as ONE: selected characters, total characters, total words.
   *
   * One switch rather than three, because they are the same kind of answer about the same
   * document; a user who does not want the document measured does not want it measured three ways.
   */
  showCounts: boolean;
}

/** Editor panel preferences (006, contracts/config-additions.md). */
export interface EditorSettings {
  /** How a file-tree click opens into the last active editor. */
  openOnClick: EditorOpenOnClick;
  /** Where an opened file lands (US7, #141): the last active editor, or a new editor panel. */
  openTarget: EditorOpenTarget;
  /** Write on edit-settle without an explicit Ctrl+S. */
  autoSave: boolean;
  /** US8 (#154): remember a document's scroll position across in-place reopens (default off). */
  saveDocumentScroll: boolean;
  /** Debounce (ms) after typing stops before an auto-save writes (FR-060). */
  autoSaveDebounceMs: number;
  /** Default scope of a Ctrl+Shift+S Save-All. */
  saveAllScope: SaveAllScopeSetting;
  /** Line ending applied to brand-new documents. */
  defaultLineEnding: DefaultLineEnding;
  /** 059 FR-069 — the code page a file no detection step claims is read in. */
  fallbackEncoding: CodePageId;
  /** Files larger than this (bytes) report "too large" instead of opening (FR-062). */
  maxOpenFileBytes: number;
  /** Project-owned editor pill: full (project-relative) path, or just the name (FR-088). */
  projectPathDisplay: EditorPathDisplay;
  /** Sub-workspace-owned editor pill: full (absolute) path, or just the name (FR-088). */
  subWorkspacePathDisplay: EditorPathDisplay;
  /** Report an editor whose file is missing/deleted (FR-105). When false, missing-file editors
   *  restore silently. 030 US3 changed WHERE that report appears — the panel joins the project's
   *  consolidated notice rather than popping a per-tab dialog (FR-035) — and not whether it
   *  appears, which is what this setting has always governed. */
  warnOnMissingFile: boolean;
  /**
   * The GLOBAL indentation profile (016, FR-018) — the fallback when nothing more specific applies.
   *
   * The order of precedence is: what the FILE already does (inferred, FR-018a) ▸ the language's
   * profile ▸ this. The file wins because a document's existing indentation is a fact about that
   * document, and a setting that overruled it would silently mix tabs and spaces in a file the user
   * did not intend to convert (FR-018d).
   */
  indent: IndentProfile;
  /** Per-language indentation, keyed by language id (FR-018/FR-022). Shipped from the registry. */
  indentByLanguage: Record<string, IndentProfile>;
  /** User extension→language mappings (FR-005a): `.foo` → `python`. Shipped EMPTY. */
  languageByExtension: Record<string, string>;
  /** Persist the undo history alongside the crash-recovery snapshot (FR-027a). */
  persistUndoHistory: boolean;
  /** 024 US1 (#152): starting word-wrap state for a freshly-opened document. The per-document
   *  status-bar/menu/chord toggle overrides this in memory only (not persisted). */
  defaultWordWrap: boolean;
  /** 059 FR-060: whether a new editor panel starts with View Whitespace on. Each panel's own toggle
   *  overrides it and is kept with the panel. */
  defaultShowWhitespace: boolean;
  /** 059 FR-067: a View Whitespace marker names its character in a popover after a hover, and shows the
   *  help cursor. Off, neither. */
  whitespaceHoverNames: boolean;
  /** 024 US1 (#152): show the editor's per-panel status strip. When off, the strip is hidden and
   *  its row reclaimed; the wrap command and language picker stay reachable by chord/menu. */
  showStatusBar: boolean;
  /**
   * 040 US4 (#254): draw the line-number gutter down the left of every editor surface.
   *
   * App-wide and nothing else — no per-language and no per-document override (FR-046). Read by BOTH
   * editors: the panels and the standalone editor the preferences and theme editors mount (FR-042).
   */
  showGutter: boolean;
  /**
   * 049 FR-019: a selection softly tints every other instance of its text, in editor panels AND Markdown
   * previews — one setting for both, on by default. Read by the renderer's occurrence painters only.
   */
  highlightOccurrences: boolean;
  /**
   * 047 (research R3, data-model.md "Settings") — a Markdown document's heading sections' starting
   * state, in the editor and in a fresh preview alike. Default `'expanded'`.
   */
  markdownSectionsOpen: MarkdownSectionsOpen;
  /** 040: what the status bar REPORTS, when it is shown at all (`Editor → Status Bar`). */
  statusBar: EditorStatusBarSettings;
  /** 033: the navigation modals' own preferences (`Editor · Navigation`). */
  navigation: EditorNavigationSettings;
  /**
   * 044: file previews (`Editor → Previews`) — generated from `SHIPPED_PREVIEW_PROVIDERS` by
   * `config/preview-settings.ts`, so a registered provider's settings arrive here without this file
   * naming it (FR-071).
   */
  previews: PreviewSettings;
  /**
   * 045: clickable file links (`Editor · Links`, #394). Its leaves share one block because FR-061
   * requires the link settings "together in one place", and `group` + `subgroup` is the mechanism
   * that puts them there.
   */
  links: EditorLinkSettings;
}

/**
 * 045 FR-060, FR-120 — the `Editor · Links` block (#394).
 *
 * `defaultAction` (FR-050) is RETIRED (FR-112): what a click does is fixed by the click rule
 * (FR-110), so there is nothing left to choose. A persisted value is dropped by `linkSettings`,
 * which rebuilds the block from the leaves below, and the next ordinary write leaves it out — 019
 * FR-023's mechanism for `explorer.openMode` (FR-113).
 *
 * ══ round five (#408): `detectInEditors` / `detectInTerminals` now govern EVERY kind of link ══
 *
 * The two switches used to gate only a GUESSED path, leaving a web link, an allowlisted protocol
 * link and a program-emitted OSC 8 hyperlink drawn regardless. The maintainer's round-five reading
 * of FR-060 is the opposite: ON means every kind of link is shown, OFF means none is. The renderer
 * mechanics that make the switch actually gate the other three kinds belong to the panel-owning
 * agents; this interface and its descriptors (`settings-metadata.ts`) state the new MEANING.
 */
export interface EditorLinkSettings {
  /** Round five (#408): show every kind of link in editor documents — detected paths, web links,
   *  allowlisted protocol links and OSC 8 hyperlinks alike. Off shows none of them. */
  detectInEditors: boolean;
  /** Round five (#408): show every kind of link in terminal output — detected paths, web links,
   *  allowlisted protocol links and OSC 8 hyperlinks alike. Off shows none of them. */
  detectInTerminals: boolean;
  /**
   * FR-120, reworded round five (#408): how long ONE resolution may take when a link is followed or
   * its Link menu opens — nothing checks existence before a link is drawn (FR-155), so there is no
   * "existence check" left for this to name. Bounded 250 – 25,000 by its descriptor, which
   * `applyDeclaredBounds` enforces; there is no clamp here. Still read at
   * `packages/ui/src/main/file-link-resolver.ts` to bound resolution — the KEY is unchanged, only
   * the label and description are (renaming it would drop every persisted value).
   */
  existenceCheckTimeoutMs: number;
  /**
   * FR-159 (round four): URI schemes whose links are drawn and followed, besides web links. Stored as
   * the whole list on purpose — a later release must never silently widen which schemes a user's
   * throng hands to the OS (research R28). Entries are kept as typed; FR-159b's normalisation happens
   * where they are compared (`protocolAllowlistSet`).
   */
  protocolAllowlist: string[];
  /**
   * Round five (#408): the FULL set of file extensions that end a path containing spaces — shipped as
   * `KNOWN_FILE_EXTENSIONS` itself (`packages/core/src/links/known-extensions.ts`), not as edits
   * against a hidden copy of it. The preferences array control shows the real list; adding to or
   * removing from it is ordinary array editing.
   *
   * ══ SUPERSEDES round four's `{ added, removed }` shape (FR-178, FR-178a) ══
   *
   * That shape reached every install with a later-shipped extension automatically, because the
   * shipped half moved with the release and only the user's edits were stored. A whole list cannot:
   * an install that has edited this array stops receiving extensions this app ships afterwards. The
   * maintainer chose this trade-off explicitly, for a list the user can actually see and edit rather
   * than a two-list delta against one spelled out in prose.
   *
   * A document still holding the old `{ added, removed }` shape is migrated ONCE, on read — see
   * `linkSettings` in `app-settings.ts`.
   */
  knownFileExtensions: string[];
}

/** Where the new-project folder picker opens (011, FR-041). */
export type StartingFolderMode = 'profile' | 'lastViewed' | 'override';

/** New-project folder-picker preferences (011, US3). `lastProjectFolder` is
 *  internal bookkeeping (the folder last chosen for a project) — not surfaced in
 *  the settings editor; see SETTINGS_INTERNAL_KEYS. */
export interface NewProjectSettings {
  /** Which folder the picker opens at. Default 'lastViewed'. */
  startingFolder: StartingFolderMode;
  /** The fixed override folder used when startingFolder === 'override'. */
  overridePath: string;
  /** INTERNAL: the folder last chosen for a project (drives 'lastViewed'). */
  lastProjectFolder: string;
}

const STARTING_FOLDER_MODES: readonly StartingFolderMode[] = ['profile', 'lastViewed', 'override'];

const CONFIRM_LEVELS: readonly ConfirmLevel[] = ['none', 'single', 'double'];
const UNLOAD_TERMINAL_ACTIONS: readonly UnloadTerminalAction[] = ['keepRunning', 'endTerminals'];
const EDITOR_OPEN_ON_CLICK: readonly EditorOpenOnClick[] = ['single', 'double', 'none'];
const EDITOR_OPEN_TARGETS: readonly EditorOpenTarget[] = ['lastActive', 'new'];
const MARKDOWN_SECTIONS_OPEN: readonly MarkdownSectionsOpen[] = ['expanded', 'collapsed'];
const SAVE_ALL_SCOPES: readonly SaveAllScopeSetting[] = ['tab', 'project', 'all'];
const LINE_ENDINGS: readonly DefaultLineEnding[] = ['lf', 'crlf', 'cr'];
const PATH_DISPLAYS: readonly EditorPathDisplay[] = ['full', 'name'];

export interface PaneState {
  /** User-configurable maximum width (px) the pane can be dragged to. */
  maxWidth: number;
}

/** Default maximum widths (px) for the side panes; overridable per pane in settings.
 *  The File Explorer gets a roomier default than Projects. */
export const DEFAULT_PROJECTS_MAX_WIDTH = 400;
export const DEFAULT_EXPLORER_MAX_WIDTH = 700;

/**
 * 082 FR-014b to FR-014c. `paths` maps a program id to its absolute path (a key holding `""` is confirmed and not
 * set; an absent key is unconfirmed). `autoEmpty` lists the ids stored empty only because nothing was found.
 */
export interface ExternalProgramsSettings {
  /** A path, or `""` for confirmed and not set. A denial keeps the path (FR-014q): it is in `denied`. */
  paths: Record<string, string>;
  /** The ids of the programs the user denied (FR-014j, FR-014q): throng may not start them, whatever their path. */
  denied: string[];
  autoEmpty: string[];
}

export interface AppSettings {
  version: number;
  appearance: { theme: string };
  /** How the window reaches the desktop (062 FR-028). */
  window: { nativeWayland: boolean };
  confirmations: {
    destroyProject: ConfirmLevel;
    destroyTab: ConfirmLevel;
    destroyPanel: ConfirmLevel;
    destroySubWorkspace: ConfirmLevel;
    /** 055 FR-063 — Kill Process and Kill All Below in the Resource Monitor. */
    killProcesses: ConfirmLevel;
    /** 080 FR-063 — ask before any external link is handed to the OS. On by default. */
    openExternalLink: boolean;
    /** 082 — ask before a file throng cannot open is handed to the OS. On by default. */
    openFileInOs: boolean;
    /** 082 FR-042 — ask before a multi-line paste into a program that has not turned on bracketed paste. */
    multiLinePaste: boolean;
    // 046 FR-111 withdrew `unloadProject` (FR-034b): no Unload row asks anything, so the level had
    // nothing to govern. A saved value is an unmodelled key, dropped by the next write (019 FR-023).
  };
  /** Project behaviour (046). */
  projects: ProjectsSettings;
  /** 082 FR-014 — the programs throng starts, by absolute path the user confirmed. */
  externalPrograms: ExternalProgramsSettings;
  /** Per-pane config. Visibility is not stored here — it is a live per-window
   *  preference (Projects shown by default; File Explorer only inside a project). */
  panes: {
    projects: PaneState;
    fileExplorer: PaneState;
  };
  behaviour: {
    /** Hover-over-a-tab dwell (ms) during a panel drag before it activates (FR-023). */
    tabHoverActivateMs: number;
    /** Hover dwell (ms) before a context-menu submenu opens (global, all menus). */
    submenuHoverMs: number;
  };
  /** File Explorer tree preferences (004). */
  explorer: ExplorerSettings;
  /** Terminal preferences (005 Phase B). */
  terminals: TerminalSettings;
  /** Attention marks: clearing and delivery (057). */
  attention: AttentionSettings;
  /** Editor panel preferences (006). */
  editor: EditorSettings;
  /** Tab-strip preferences (031). */
  tabs: TabSettings;
  /** New-project folder-picker preferences (011). */
  newProject: NewProjectSettings;
  /** In-panel search preferences (013). */
  search: SearchSettings;
  /** Durable diagnostics (#123). */
  diagnostics: DiagnosticsSettings;
  /**
   * How long a notice of each severity stays on screen, or whether it appears at all (030, #224).
   *
   * The shape and the defaults belong to `notice/display-mode.ts`, not here: `parseNotificationSettings`
   * takes no defaults argument, so it must hold its own fallbacks, and a second copy of that
   * four-row table beside it is a copy nobody keeps in step.
   */
  notifications: NotificationSettings;
  /** The Resource Monitor (055). Cross-field rules resolve in `resolveResourceMonitorSettings`. */
  resourceMonitor: ResourceMonitorSettings;
}

/**
 * The Resource Monitor's settings (055, research R11). Each range is declared on its descriptor and
 * enforced by the bounds guard; the rules BETWEEN fields (the history window's minimum interval, a
 * warning below its critical) are resolved where they are read, by `resolveResourceMonitorSettings`.
 */
export interface ResourceMonitorSettings {
  /** Milliseconds between captures, for the status bar and the modal alike (FR-004; 077 FR-001). */
  captureIntervalMs: number;
  /** Milliseconds of history a modal session keeps per node (FR-033a; 077 FR-001). */
  historyMs: number;
  /** Usage bands (FR-046): % of the machine for CPU, % of installed RAM for memory. */
  cpuWarningPercent: number;
  cpuCriticalPercent: number;
  memoryWarningPercent: number;
  memoryCriticalPercent: number;
  /** Milliseconds the pointer rests on the status-bar item before its popover opens. */
  popoverDelayMs: number;
}

/**
 * Diagnostics preferences (#123).
 *
 * The log level is a SETTING rather than a constant because the build a user is running is the one
 * they cannot rebuild: when an installed throng misbehaves, turning the detail up has to be
 * something they can do from the preferences editor, not something we ship in the next release
 * (Constitution Principle X).
 */
export interface DiagnosticsSettings {
  /** Threshold for what reaches the log files: fatal | error | warn | info | debug. Fatal is always written. */
  logLevel: LogLevel;
  /** Size in bytes a log file may reach before it rolls over (066 FR-018; 077 FR-001). */
  maxFileBytes: number;
  /** How many ACTIVE days of logs to keep — days throng ran, not calendar days (066 FR-019). */
  keepDays: number;
  /** The most the logs folder may hold, in bytes; oldest files go first (066 FR-019a; 077 FR-001). */
  maxTotalBytes: number;
}

/**
 * Where a tab created with **+** lands (031 US6, FR-053/FR-053a).
 *
 * `afterActive` is the default because a new tab is nearly always *about* the tab you were just
 * on — appending it to the end put it wherever the strip happened to have grown to, which on a
 * scrolled strip is somewhere you cannot even see.
 */
/*
 * 031 FR-053a — re-exported, NOT redeclared.
 *
 * Two agents introduced this type independently, with identical values, which would have been a
 * duplicate identifier the moment the barrel exported both. The OPERATION owns it: `addTab`'s
 * position is the operation's own vocabulary, and the setting exists to choose between the values
 * the operation offers. Typing the setting from the operation makes it impossible for the two to
 * drift into disagreement; the reverse would point the layout layer at the settings layer for a
 * word that is really about layout.
 */
export type { NewTabPosition } from '../workspace/operations.js';
import type { NewTabPosition } from '../workspace/operations.js';

/**
 * Tab-strip preferences (031).
 *
 * Every one of these is bounded by its DESCRIPTOR alone (FR-041): there is no hand-written clamp
 * here, and there must never be one — the read-side guard enforces what `settings-metadata.ts`
 * declares, so a range stated twice is a range that can disagree with itself (#227). The same goes
 * for `newTabPosition`'s two allowed values, which are declared once, on its descriptor.
 */
export interface TabSettings {
  /**
   * How long (ms) the strip takes to ease to a new scroll position (FR-030). 0 scrolls instantly,
   * as does an active `prefers-reduced-motion`, which overrides this without changing it.
   */
  smoothScrollMs: number;
  /**
   * How long (ms) the pointer must rest on a tab before its close affordance will act (FR-044h).
   * The delay is what stops a close arriving on the way past a tab the user never meant to touch.
   */
  closeArmingDelayMs: number;
  /**
   * The most characters (grapheme clusters, FR-033a) a tab OR panel name may use (FR-034).
   *
   * One setting for both, deliberately (FR-033): they are the same kind of name in the same strip,
   * and two limits would be two things to discover and keep in agreement.
   */
  maxNameLength: number;
  /**
   * The widest a tab may render, in CHARACTERS (FR-050) — the same unit as `maxNameLength`, so the
   * two can be read against each other without converting anything.
   *
   * It is a cap on the VIEW, not on the name: a title past it is ellipsised where it is drawn and
   * shown in full on hover (FR-050a/b), while the name itself is untouched. A tab can therefore be
   * ellipsised without ever being truncated.
   */
  maxWidth: number;
  /** Where a tab created with **+** is inserted (FR-053a). */
  newTabPosition: NewTabPosition;
  /**
   * How long (ms) a press-and-hold on a scroll chevron waits before it starts repeating (FR-054a).
   * Short enough that holding is the obvious way to cross a long strip; long enough that an
   * ordinary click never turns into one.
   */
  chevronRepeatDelayMs: number;
  /**
   * How long (ms) the pointer must rest on a tab before its info popover appears (US7, FR-058).
   *
   * A separate setting from {@link closeArmingDelayMs} even though both time a hover, because they
   * guard opposite mistakes: the arming delay stops something DESTRUCTIVE from happening too
   * eagerly, while this one only decides when a read-only surface shows up. Anyone who wants the
   * popover instantly (0) still wants the close button to make them wait.
   */
  popoverDelayMs: number;
}

/**
 * Where a Find in Files search puts its results (043, FR-021): back into the panel that ran the
 * last one, or into a fresh panel each time.
 *
 * Its members coincide with {@link EditorOpenTarget}'s, and it is deliberately NOT that type. The
 * two answer different questions about different things — "which EDITOR does this file open into"
 * against "which RESULTS panel does this search open into" — and sharing the alias would mean a
 * later change to either (a third editor target, say) silently changed the other. Same reasoning as
 * the icon-token convention in `theme.ts`: a shared spelling is not a shared meaning.
 */
export type FindInFilesOpenTarget = 'lastActive' | 'new';

/** The values `search.inFiles.openTarget` accepts, shared by the parser and the descriptor. */
export const FIND_IN_FILES_OPEN_TARGETS: readonly FindInFilesOpenTarget[] = ['lastActive', 'new'];

/**
 * What starts a Find in Files scan (043, FR-043a / FR-043b): an explicit **Run**, or typing.
 *
 * A closed set rather than a boolean, and rendered as a `select`, for the reason 039 D-4 records
 * for `terminals.reloadMode` — both states have to describe themselves, and "search as you type:
 * off" never says that the alternative is a button you press.
 */
export type FindInFilesTrigger = 'run' | 'asYouType';

/** The values `search.inFiles.trigger` accepts, shared by the parser and the descriptor. */
export const FIND_IN_FILES_TRIGGERS: readonly FindInFilesTrigger[] = ['run', 'asYouType'];

/**
 * How a results panel groups its rows (043, FR-033a): by file, or by folder and file together.
 *
 * ══ WHY THERE IS NO `'folder'` (FR-073, R25) ══
 *
 * There was, and it was withdrawn: a row under a folder-only heading shows a position and a snippet,
 * and the file it belongs to reaches the reader only through a `title` attribute — so the list could
 * not say which file a line came from. Naming the file on the row was offered as the narrower remedy
 * and declined.
 *
 * A stored `'folder'` therefore needs no hand-written coercion, and deliberately has none. This array
 * is what the descriptor's `allowedValues` points at, and `bounds-guard.ts`'s `correctScalar`
 * substitutes the default for anything outside it on EVERY read — so the deletion above IS the
 * migration. `settings-grouping-retired.test.ts` is what holds that claim up.
 *
 * 060 FR-012/FR-017 ADDED `'folderTree'` — Folder structure, the File Explorer's tree with file headings
 * as leaves. It is not the retired `'folder'` under a new name: every row in it still sits under a
 * heading naming its file. Additive, so an older build reading it substitutes its default as above.
 */
export type FindInFilesGrouping = 'file' | 'fileAndFolder' | 'folderTree';

/** The values `search.inFiles.defaultGrouping` accepts, shared by the parser and the descriptor. */
export const FIND_IN_FILES_GROUPINGS: readonly FindInFilesGrouping[] = ['file', 'fileAndFolder', 'folderTree'];

/** 060 FR-043 — how Find in Files shows its result groups: every heading collapsed, or expanded. */
export type FindInFilesShowResults = 'collapsed' | 'expanded';

/** The values `search.inFiles.showResults` accepts, shared by the parser and the descriptor. */
export const FIND_IN_FILES_SHOW_RESULTS: readonly FindInFilesShowResults[] = ['collapsed', 'expanded'];

/** Find in Files preferences (043, FR-059 — six leaves, and two more at FR-082). */
export interface FindInFilesSettings {
  /** Whether a search reuses the last Find in Files panel or opens a new one (FR-021). */
  openTarget: FindInFilesOpenTarget;
  /** Whether a scan waits for **Run** or starts as you type (FR-043a, FR-043b). */
  trigger: FindInFilesTrigger;
  /**
   * Quiet period (ms) after the last keystroke before an as-you-type scan starts walking the tree.
   *
   * Its own key rather than a second use of {@link SearchSettings.asYouTypeDebounceMs}, which the
   * find bar reads: 120 ms is tuned for re-scanning ONE buffer that is already in memory, and this
   * one gates a walk over the whole project (SC-004's corpus is 5,000 files on disk). Sharing the
   * key would mean a user who wanted a snappier find bar paid for it in disk churn.
   */
  settleMs: number;
  /**
   * How results panels group their rows (FR-033a). 060 FR-046 links it to the panels: choosing a
   * grouping in one writes it, and every open panel follows it. `rememberGrouping` (FR-033b) is
   * RETIRED with that — a persisted value is dropped by the parse below (019 FR-023's mechanism).
   */
  defaultGrouping: FindInFilesGrouping;
  /**
   * Whether a replace that cannot be undone asks first (FR-057c).
   *
   * Defaults to `true`, and the asymmetry is the argument: the cost of the confirmation is one
   * keystroke, and the cost of its absence is edits across many files with no undo to reach for.
   */
  warnIrreversibleCommit: boolean;
  /**
   * 060 #532 (FR-026) — the globs Find in Files skips, its OWN list. The File Explorer's
   * `explorer.excludeGlobs` decides what the tree draws and no longer reaches search (FR-025). An
   * explicit empty list is honoured, as the explorer's is.
   */
  excludeGlobs: string[];
  /** 060 #532 (FR-028) — whether a NEW panel's exclusions toggle starts on, applying the list above. */
  useExcludeGlobs: boolean;
  /**
   * 060 FR-043 — whether result headings start collapsed or expanded. Every panel follows it, and the
   * panel's own toolbar toggle writes it; a heading the user flips stays flipped until it changes.
   */
  showResults: FindInFilesShowResults;
  /**
   * How the replace summary notice (FR-058) is displayed — ITS OWN mode, not its severity's
   * (043, FR-082).
   *
   * ══ WHY THIS NOTICE HAS A SETTING OF ITS OWN ══
   *
   * Everywhere else in the application a notice's dwell comes from `notifications.<severity>`, and
   * that is 030's whole design: the USER decides how long they need to read something, per severity.
   * This one notice is the stated exception, and FR-082 records the cost rather than leaving it to be
   * discovered — a user whose global preference is that errors stay until dismissed does not get that
   * behaviour from a failed replace. What moves is which control the user reaches for, not whether
   * there is one.
   *
   * It governs ALL THREE outcomes of a commit — success, warning and error. The severity is still
   * computed per outcome (it decides the colour, the icon and the log level); only the display
   * resolution comes from here.
   */
  summaryNoticeMode: DisplayMode;
}

/** In-panel search preferences (013, FR-002a / SC-007; 043 added `inFiles`). */
export interface SearchSettings {
  /**
   * Quiet period (ms) after the last keystroke before the as-you-type search re-runs.
   * Bounds the cost of searching a large file or scrollback while keeping results inside
   * the 1000 ms budget (SC-007). Externalised rather than hardcoded (Principle X).
   */
  asYouTypeDebounceMs: number;
  /** Find in Files (043) — the panel that searches the project rather than one buffer. */
  inFiles: FindInFilesSettings;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  version: 1,
  appearance: { theme: 'throng' },
  window: { nativeWayland: false },
  confirmations: {
    destroyProject: 'double',
    destroyTab: 'double',
    destroyPanel: 'double',
    destroySubWorkspace: 'double',
    killProcesses: 'double',
    openExternalLink: true,
    openFileInOs: true,
    multiLinePaste: true,
  },
  externalPrograms: { paths: {}, autoEmpty: [], denied: [] },
  projects: { unloadTerminalAction: 'keepRunning', openFromOutside: 'switch', popoverDelayMs: 300, popoverEnabled: true },
  panes: {
    projects: { maxWidth: DEFAULT_PROJECTS_MAX_WIDTH },
    fileExplorer: { maxWidth: DEFAULT_EXPLORER_MAX_WIDTH },
  },
  behaviour: {
    tabHoverActivateMs: 600,
    submenuHoverMs: 100,
  },
  explorer: {
    deleteMode: 'recycle',
    replaceMode: 'recycle',
    excludeGlobs: [...DEFAULT_EXCLUDE_GLOBS],
    dragCopyModifier: 'ctrl',
    dragMoveModifier: 'shift',
    openUnsupportedInOs: true,
    autoRevealActiveFile: true,
    autoRevealActivePreview: true,
    sortOrder: 'natural',
    showOpenInOsDefaultProgram: true,
    popoverDelayMs: 500,
  },
  terminals: {
    flavours: [],
    disabledBuiltins: [],
    defaultShellArguments: {},
    commandRecipes: {},
    commandPollMs: 1000,
    formHistory: { enabled: true, maxEntries: 10 },
    shellIntegration: true,
    showStatusBar: true,
    // 045 FR-080b (#394): shipped ON. A program that emits OSC 8 is emitting a link throng did not
    // have to guess, which is strictly better than one it did.
    advertiseHyperlinks: true,
    // 039 FR-002. OFF restores 025 FR-015; ON for the directory is 025 FR-027b and is unchanged.
    defaultRememberCommand: false,
    defaultRememberDirectory: true,
    defaultRunAsAdmin: false,
    // 076 FR-025: ships on — no terminal is silenced until the user asks.
    defaultNotifications: true,
    // 070 FR-031: Option types the layout's characters unless the user asks for Meta.
    macOptionIsMeta: false,
    // 039 FR-021: the default is exactly what throng does today, so this setting is a no-op until
    // a user goes looking for it.
    reloadMode: 'automatic',
    // 053 FR-009: `ping localhost -t | Git Bash (D:\git\throng)`.
    titleTemplate: DEFAULT_TERMINAL_TITLE_TEMPLATE,
    titleCommandMaxLength: 40,
    titlePathMaxLength: 40,
    // 057 FR-081/FR-082: the exact signals ship ON, the two heuristics OFF (they can be wrong).
    attention: {
      enabled: true,
      signals: {
        processExited: true,
        commandFinished: true,
        bell: true,
        notification: true,
        progressEnded: true,
        unseenOutput: false,
        outputQuiet: false,
      },
      quietMs: 10_000,
    },
  },
  attention: {
    clearDelayMs: 1000,
    taskbarBadge: true,
  },
  editor: {
    openOnClick: 'single',
    openTarget: 'lastActive',
    autoSave: false,
    saveDocumentScroll: false,
    autoSaveDebounceMs: 300,
    saveAllScope: 'project',
    defaultLineEnding: 'lf',
    fallbackEncoding: 'windows1252',
    maxOpenFileBytes: 10485760,
    projectPathDisplay: 'full',
    subWorkspacePathDisplay: 'full',
    warnOnMissingFile: true,
    // Two spaces is the majority convention across the languages this editor ships with; the ones
    // that disagree say so in the registry, and the file itself overrules both (FR-018a).
    indent: { style: 'spaces', indentWidth: 2, tabWidth: 4 },
    // DERIVED from the language registry, so there is one place a convention is declared.
    indentByLanguage: SHIPPED_INDENT_BY_LANGUAGE,
    // Shipped EMPTY, and it MUST be resettable back to empty (FR-022c): a user who maps `.foo` to
    // Python and then clears it must end up with no mapping, not with the mapping restored.
    languageByExtension: {},
    persistUndoHistory: true,
    defaultWordWrap: true,
    defaultShowWhitespace: false,
    whitespaceHoverNames: true,
    showStatusBar: true,
    // 040 FR-040 — the gutter ships ON. It is what every editor in this class draws by default, and
    // a preference that reclaims width is opt-IN: shipping it off would change what today's users
    // see on upgrade without anyone having asked for it.
    showGutter: true,
    highlightOccurrences: true,
    // 047 FR-039 — a Markdown document's sections start expanded.
    markdownSectionsOpen: 'expanded',
    // 040 FR-030/FR-031 — both readout groups ship ON. The bar already has to earn its row; a
    // reader who does not want the figures switches them off, rather than a reader who does having
    // to discover they exist.
    statusBar: {
      showCursorPosition: true,
      showCounts: true,
    },
    // FR-069b — Quick Open starts by excluding what the project hides. The shipped answer to "is
    // this file hidden?" has to be the same one the tree gives, and the tree hides it.
    // FR-058 — both remember settings ship OFF. FR-057 is the shipped behaviour: both modals open
    // empty every time until the user asks for otherwise.
    navigation: {
      quickOpenExcludeHidden: true,
      rememberQuickOpenQuery: false,
      rememberGotoLineNumber: false,
      // 044 FR-108 — ten files of Back/Forward history per editor or preview panel (#136).
      historySize: 10,
    },
    // 044 — DERIVED from the provider registry, as `indentByLanguage` is from the language registry.
    previews: previewSettingsDefaults(SHIPPED_PREVIEW_PROVIDERS),
    // 045 FR-060/FR-120 — both detection switches on, and a two-second resolution timeout. Detection
    // is shipped on because a link a user has to enable is a feature they never find (#394). Round
    // five (#408): the switches now gate every kind of link, not detected paths alone.
    links: {
      detectInEditors: true,
      detectInTerminals: true,
      existenceCheckTimeoutMs: 2000,
      // 045 FR-159 — the schemes a user most often meets in a terminal or a document.
      protocolAllowlist: [...DEFAULT_PROTOCOL_ALLOWLIST],
      // Round five (#408) — the shipped list itself, not a copy of it; see `EditorLinkSettings`.
      knownFileExtensions: [...KNOWN_FILE_EXTENSIONS],
    },
  },
  tabs: {
    smoothScrollMs: 300,
    closeArmingDelayMs: 300,
    maxNameLength: 64,
    maxWidth: 32,
    newTabPosition: 'afterActive',
    chevronRepeatDelayMs: 350,
    popoverDelayMs: 500,
  },
  newProject: {
    startingFolder: 'lastViewed',
    overridePath: '',
    lastProjectFolder: '',
  },
  search: {
    // 077 FR-011 — on the 25 ms grid.
    asYouTypeDebounceMs: 125,
    inFiles: {
      // Reuse the panel you already have. A user searching repeatedly is refining ONE question, and
      // a fresh panel per attempt buries the workspace in results they have already read (FR-021).
      openTarget: 'lastActive',
      // As-you-type, not an explicit Run (FR-074). The cost argument that shipped the other way is
      // kept rather than deleted, because it is still true and it LOST rather than being wrong:
      // this walks the project's tree where the find bar re-scans a buffer already in memory, so a
      // scan that starts on its own is genuinely more expensive. What pays for it is `settleMs`
      // below — long enough that a word typed at speed costs ONE walk rather than several — with
      // the ceiling at four settles (`SETTLE_CEILING_FACTOR`) so a user who never pauses still gets
      // results rather than none. Explicit Run is now the preference.
      trigger: 'asYouType',
      // 500 ms, and deliberately about FOUR times `asYouTypeDebounceMs`. The multiple grew with
      // FR-074: this interval used to gate a path a user had to opt into, and it now gates the
      // SHIPPED one — so every keystroke anyone types in this panel is measured against it, and it
      // has to be long enough that a whole word arrives inside one quiet period rather than merely
      // long enough not to surprise someone who asked for the behaviour.
      settleMs: 500,
      // By file. Grouping by folder AND file is useful once results are broad, and a user who has
      // just typed a term is usually looking for the file it is in (FR-033a).
      defaultGrouping: 'file',
      warnIrreversibleCommit: true,
      // 060 #532 — the explorer's shipped globs plus build, cache, log, editor and lock files, and
      // switched on for new panels: noise is what a search most often has to wade through.
      excludeGlobs: [...DEFAULT_SEARCH_EXCLUDE_GLOBS],
      useExcludeGlobs: true,
      // 060 FR-043 — expanded, as results have always opened (043 FR-034a, 060 FR-016).
      showResults: 'expanded',
      // `panel` (043 FR-082, 068 FR-021d): a summary naming which files changed and which did not is
      // read, not glanced at, so it is kept in the Notifications panel like `error` and `warning`.
      summaryNoticeMode: 'panel',
    },
  },
  diagnostics: {
    logLevel: DEFAULT_LOG_LEVEL,
    maxFileBytes: DEFAULT_RETENTION.maxFileBytes,
    keepDays: DEFAULT_RETENTION.keepDays,
    maxTotalBytes: DEFAULT_RETENTION.maxTotalBytes,
  },
  // IMPORTED, never retyped (030 T017): the parse falls back to this same object, so a divergence
  // between "what the file resolves to when the section is absent" and "what a reset returns you
  // to" could not otherwise be detected by any test either side owns.
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
  resourceMonitor: {
    captureIntervalMs: 2000,
    historyMs: 300_000,
    cpuWarningPercent: 50,
    cpuCriticalPercent: 80,
    memoryWarningPercent: 50,
    memoryCriticalPercent: 80,
    popoverDelayMs: 500,
  },
};

/**
 * A whole number, or the shipped default when the file does not hold one.
 *
 * TYPE tolerance only — deliberately no range (031 T033, FR-009). A range belongs on the
 * descriptor, where the Settings form and the read-side guard both read it; a second copy here is
 * how `diagnostics.keepFiles` came to declare 1–20 and accept 1–50 for a year without anyone
 * noticing the two had drifted (#227).
 */
function wholeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
}

/**
 * Tolerant parse of the diagnostics section; an unknown level falls back rather than throwing —
 * a typo in a settings file must never stop the application starting.
 *
 * 031 T033: the 64–65536 and 1–50 range checks are gone. Both keys declare their range on a
 * descriptor, and the wider ceiling this function used to carry in silence is now declared out
 * loud as `hardMax: 65536`, so a hand-set 64 MB log cap still survives (FR-015a).
 */
function diagnosticsSettings(raw: unknown, d: DiagnosticsSettings): DiagnosticsSettings {
  const v = isRecord(raw) ? raw : {};
  return {
    logLevel: parseLogLevel(v.logLevel, d.logLevel),
    maxFileBytes: wholeNumber(v.maxFileBytes, d.maxFileBytes),
    keepDays: wholeNumber(v.keepDays, d.keepDays),
    maxTotalBytes: wholeNumber(v.maxTotalBytes, d.maxTotalBytes),
    // `keepFiles` (031 FR-015) is superseded by 066 FR-020: a file that still carries it is read
    // without complaint and the key simply dropped.
  };
}

/**
 * Tolerant parse of the tabs section (031).
 *
 * TYPE only — no range check, and no membership check either. Every bound these settings have is
 * declared on their descriptors and enforced by the read-side guard (FR-009/FR-041); repeating it
 * here is exactly the duplication that let a declared range and a parsed range drift apart in the
 * first place (#227).
 *
 * So `newTabPosition` is accepted as any STRING and handed on. An unrecognised one is not this
 * function's business — `allowedValues` on the descriptor is the single statement of the set, and
 * the guard substitutes the default for anything outside it.
 */
function tabsSettings(raw: unknown, d: TabSettings): TabSettings {
  const v = isRecord(raw) ? raw : {};
  return {
    smoothScrollMs: wholeNumber(v.smoothScrollMs, d.smoothScrollMs),
    closeArmingDelayMs: wholeNumber(v.closeArmingDelayMs, d.closeArmingDelayMs),
    maxNameLength: wholeNumber(v.maxNameLength, d.maxNameLength),
    maxWidth: wholeNumber(v.maxWidth, d.maxWidth),
    newTabPosition:
      typeof v.newTabPosition === 'string' ? (v.newTabPosition as NewTabPosition) : d.newTabPosition,
    chevronRepeatDelayMs: wholeNumber(v.chevronRepeatDelayMs, d.chevronRepeatDelayMs),
    popoverDelayMs: wholeNumber(v.popoverDelayMs, d.popoverDelayMs),
  };
}

/**
 * Tolerant parse of the search section; a value that is not a number falls back.
 *
 * 031 T033: the `>= 0` floor is gone with the other clamps. The descriptor declares 0–1000 and the
 * guard enforces it — where this function enforced a floor and no ceiling whatsoever, so a typo
 * could set a debounce of a minute and the search would simply appear to have stopped working.
 */
function searchSettings(raw: unknown, d: SearchSettings): SearchSettings {
  const v = isRecord(raw) ? raw : {};
  return {
    asYouTypeDebounceMs:
      typeof v.asYouTypeDebounceMs === 'number' && Number.isFinite(v.asYouTypeDebounceMs)
        ? v.asYouTypeDebounceMs
        : d.asYouTypeDebounceMs,
    inFiles: findInFilesSettings(v.inFiles, d.inFiles),
  };
}

/**
 * Tolerant per-field parse of `search.inFiles` (043). A bad leaf falls back to its own default.
 *
 * TYPE tolerance only, and that is the whole rule here — no range on `settleMs`, and no closed-set
 * check on the three enumerated leaves. Both belong on the DESCRIPTOR, where the Settings form and
 * `applyDeclaredBounds` read them from one place; a second copy in this function is how
 * `diagnostics.keepFiles` came to declare 1–20 and accept 1–50 for a year (#227, and 031 T033 which
 * deleted the last of them).
 *
 * So an unrecognised `trigger` is accepted as a string and handed on, exactly as `newTabPosition`
 * is. It does not survive to a reader: `bounds-guard.ts` substitutes the default for anything
 * outside the descriptor's `allowedValues`, and the three constants above ARE those `allowedValues`,
 * so the parser and the form cannot disagree about the set.
 */
function findInFilesSettings(raw: unknown, d: FindInFilesSettings): FindInFilesSettings {
  if (!isRecord(raw)) return { ...d, excludeGlobs: [...d.excludeGlobs] };
  return {
    openTarget:
      typeof raw.openTarget === 'string'
        ? (raw.openTarget as FindInFilesOpenTarget)
        : d.openTarget,
    trigger:
      typeof raw.trigger === 'string' ? (raw.trigger as FindInFilesTrigger) : d.trigger,
    settleMs: wholeNumber(raw.settleMs, d.settleMs),
    defaultGrouping:
      typeof raw.defaultGrouping === 'string'
        ? (raw.defaultGrouping as FindInFilesGrouping)
        : d.defaultGrouping,
    warnIrreversibleCommit:
      typeof raw.warnIrreversibleCommit === 'boolean'
        ? raw.warnIrreversibleCommit
        : d.warnIrreversibleCommit,
    // 060 #532 — `explorer.excludeGlobs`' rule: an explicit array (even empty) is honoured, anything
    // else is the default.
    excludeGlobs: Array.isArray(raw.excludeGlobs)
      ? raw.excludeGlobs.filter((g): g is string => typeof g === 'string')
      : [...d.excludeGlobs],
    useExcludeGlobs:
      typeof raw.useExcludeGlobs === 'boolean' ? raw.useExcludeGlobs : d.useExcludeGlobs,
    showResults: FIND_IN_FILES_SHOW_RESULTS.includes(raw.showResults as FindInFilesShowResults)
      ? (raw.showResults as FindInFilesShowResults)
      : d.showResults,
    // FR-082. Type tolerance only, as above: an unrecognised mode is handed on as a string and
    // `bounds-guard.ts` substitutes the default for anything outside the descriptor's
    // `allowedValues` — which IS `DISPLAY_MODES`. A closed-set check here would be the second copy
    // #227 was about.
    summaryNoticeMode:
      typeof raw.summaryNoticeMode === 'string'
        ? (raw.summaryNoticeMode as DisplayMode)
        : d.summaryNoticeMode,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function projectsSettings(raw: unknown, d: ProjectsSettings): ProjectsSettings {
  const p = isRecord(raw) ? raw : {};
  return {
    unloadTerminalAction: UNLOAD_TERMINAL_ACTIONS.includes(p.unloadTerminalAction as UnloadTerminalAction)
      ? (p.unloadTerminalAction as UnloadTerminalAction)
      : d.unloadTerminalAction,
    openFromOutside: p.openFromOutside === 'switch' || p.openFromOutside === 'load' ? p.openFromOutside : d.openFromOutside,
    // 077 FR-016 — no clamp here: the bounds guard holds it to the descriptor's range, the one bound.
    popoverDelayMs: wholeNumber(p.popoverDelayMs, d.popoverDelayMs),
    popoverEnabled: typeof p.popoverEnabled === 'boolean' ? p.popoverEnabled : d.popoverEnabled,
  };
}

function confirmLevel(v: unknown, fallback: ConfirmLevel): ConfirmLevel {
  return CONFIRM_LEVELS.includes(v as ConfirmLevel) ? (v as ConfirmLevel) : fallback;
}

function paneState(v: unknown, fallback: PaneState): PaneState {
  if (!isRecord(v)) return { ...fallback };
  const maxWidth = typeof v.maxWidth === 'number' && v.maxWidth > 0 ? v.maxWidth : fallback.maxWidth;
  return { maxWidth };
}

function explorerSettings(v: unknown, fallback: ExplorerSettings): ExplorerSettings {
  if (!isRecord(v)) return cloneExplorer(fallback);
  const deleteMode: DeleteMode =
    v.deleteMode === 'recycle' || v.deleteMode === 'permanent' ? v.deleteMode : fallback.deleteMode;
  const replaceMode: DeleteMode =
    v.replaceMode === 'recycle' || v.replaceMode === 'permanent' ? v.replaceMode : fallback.replaceMode;
  // An explicit array (even empty = "exclude nothing") is honoured; anything else
  // falls back to the default list. Non-string entries are dropped.
  const excludeGlobs = Array.isArray(v.excludeGlobs)
    ? v.excludeGlobs.filter((g): g is string => typeof g === 'string')
    : [...fallback.excludeGlobs];
  const dragCopyModifier = DRAG_MODIFIER_KEYS.includes(v.dragCopyModifier as DragModifierKey)
    ? (v.dragCopyModifier as DragModifierKey)
    : fallback.dragCopyModifier;
  const dragMoveModifier = DRAG_MODIFIER_KEYS.includes(v.dragMoveModifier as DragModifierKey)
    ? (v.dragMoveModifier as DragModifierKey)
    : fallback.dragMoveModifier;
  const autoRevealActiveFile =
    typeof v.autoRevealActiveFile === 'boolean' ? v.autoRevealActiveFile : fallback.autoRevealActiveFile;
  const autoRevealActivePreview =
    typeof v.autoRevealActivePreview === 'boolean' ? v.autoRevealActivePreview : fallback.autoRevealActivePreview;
  const sortOrder: ExplorerSortOrder =
    v.sortOrder === 'natural' || v.sortOrder === 'characters' ? v.sortOrder : fallback.sortOrder;
  const showOpenInOsDefaultProgram =
    typeof v.showOpenInOsDefaultProgram === 'boolean' ? v.showOpenInOsDefaultProgram : fallback.showOpenInOsDefaultProgram;
  return {
    deleteMode,
    replaceMode,
    excludeGlobs,
    dragCopyModifier,
    dragMoveModifier,
    openUnsupportedInOs: typeof v.openUnsupportedInOs === 'boolean' ? v.openUnsupportedInOs : fallback.openUnsupportedInOs,
    autoRevealActiveFile,
    autoRevealActivePreview,
    sortOrder,
    showOpenInOsDefaultProgram,
    // 077 FR-016 — no clamp here: the bounds guard holds it to the descriptor's range, the one bound.
    popoverDelayMs: wholeNumber(v.popoverDelayMs, fallback.popoverDelayMs),
  };
}

/** The upper bound of `explorer.popoverDelayMs`, shared with its descriptor. */
export const EXPLORER_POPOVER_DELAY_MAX_MS = 1500;

const DRAG_MODIFIER_KEYS: readonly DragModifierKey[] = ['ctrl', 'shift', 'alt'];

function cloneExplorer(e: ExplorerSettings): ExplorerSettings {
  return {
    deleteMode: e.deleteMode,
    replaceMode: e.replaceMode,
    excludeGlobs: [...e.excludeGlobs],
    dragCopyModifier: e.dragCopyModifier,
    dragMoveModifier: e.dragMoveModifier,
    openUnsupportedInOs: e.openUnsupportedInOs,
    autoRevealActiveFile: e.autoRevealActiveFile,
    autoRevealActivePreview: e.autoRevealActivePreview,
    sortOrder: e.sortOrder,
    showOpenInOsDefaultProgram: e.showOpenInOsDefaultProgram,
    popoverDelayMs: e.popoverDelayMs,
  };
}

/** Parse one user flavour entry; returns null when it is malformed (dropped). */
function terminalFlavour(v: unknown): TerminalFlavourConfig | null {
  if (!isRecord(v)) return null;
  if (typeof v.id !== 'string' || v.id.length === 0) return null;
  if (typeof v.file !== 'string' || v.file.length === 0) return null;
  const label = typeof v.label === 'string' && v.label.length > 0 ? v.label : v.id;
  const args = Array.isArray(v.args) ? v.args.filter((a): a is string => typeof a === 'string') : [];
  // 025 FR-002d: read-side migration. A flavour written before this feature spells it
  // `defaultParams`; the new key wins when both are present, and re-reading migrated data never
  // sees the old key, so this is idempotent by construction (FR-002e).
  const defaultShellArguments =
    typeof v.defaultShellArguments === 'string'
      ? v.defaultShellArguments
      : typeof v.defaultParams === 'string'
        ? v.defaultParams
        : '';
  const commandRecipe = Array.isArray(v.commandRecipe)
    ? v.commandRecipe.filter((a): a is string => typeof a === 'string')
    : undefined;
  const entry: TerminalFlavourConfig = {
    id: v.id,
    label,
    file: v.file,
    args,
    defaultShellArguments,
  };
  if (commandRecipe !== undefined) entry.commandRecipe = commandRecipe;
  return entry;
}

function terminalSettings(v: unknown, fallback: TerminalSettings): TerminalSettings {
  if (!isRecord(v)) return cloneTerminals(fallback);
  const flavours = Array.isArray(v.flavours)
    ? v.flavours.map(terminalFlavour).filter((f): f is TerminalFlavourConfig => f !== null)
    : [...fallback.flavours];
  const disabledBuiltins = Array.isArray(v.disabledBuiltins)
    ? v.disabledBuiltins.filter((s): s is string => typeof s === 'string')
    : [...fallback.disabledBuiltins];
  // 025 FR-002d: prefer the new key; fall back to the pre-025 `defaultParams` spelling; only then
  // to the shipped default. Nothing is rewritten on disk — a read-side migration cannot half-write
  // a config file, which is why it was chosen over an eager rewrite (research R6, cf. #102).
  const migratedShellArgs = isRecord(v.defaultShellArguments)
    ? v.defaultShellArguments
    : isRecord(v.defaultParams)
      ? v.defaultParams
      : null;
  const defaultShellArguments: Record<string, string> = {};
  if (migratedShellArgs) {
    for (const [key, val] of Object.entries(migratedShellArgs)) {
      if (typeof val === 'string') defaultShellArguments[key] = val;
    }
  } else {
    Object.assign(defaultShellArguments, fallback.defaultShellArguments);
  }
  const commandRecipes: Record<string, string[]> = {};
  if (isRecord(v.commandRecipes)) {
    for (const [key, val] of Object.entries(v.commandRecipes)) {
      if (Array.isArray(val)) {
        commandRecipes[key] = val.filter((a): a is string => typeof a === 'string');
      }
    }
  } else {
    for (const [key, val] of Object.entries(fallback.commandRecipes)) commandRecipes[key] = [...val];
  }
  const shellIntegration =
    typeof v.shellIntegration === 'boolean' ? v.shellIntegration : fallback.shellIntegration;
  // 031 T033: this used to clamp here as well as declare a range on its descriptor — the two had
  // disagreed (declared 0–2000, clamped 0–5000) until `linkHoverDelayMs` itself was retired (round
  // five, #408). The clamp is gone; the descriptor is the range (FR-015, FR-016).
  const commandPollMs = wholeNumber(v.commandPollMs, fallback.commandPollMs);
  const history = isRecord(v.formHistory) ? v.formHistory : {};
  const formHistory: TerminalFormHistorySettings = {
    enabled: typeof history.enabled === 'boolean' ? history.enabled : fallback.formHistory.enabled,
    maxEntries: wholeNumber(history.maxEntries, fallback.formHistory.maxEntries),
  };
  const showStatusBar =
    typeof v.showStatusBar === 'boolean' ? v.showStatusBar : fallback.showStatusBar;
  // 045 FR-080b.
  const advertiseHyperlinks =
    typeof v.advertiseHyperlinks === 'boolean' ? v.advertiseHyperlinks : fallback.advertiseHyperlinks;
  // 039 FR-002. Per-field fallback, like every setting above: a config that sets one of these must
  // not reset the other three by omission.
  const defaultRememberCommand =
    typeof v.defaultRememberCommand === 'boolean'
      ? v.defaultRememberCommand
      : fallback.defaultRememberCommand;
  const defaultRememberDirectory =
    typeof v.defaultRememberDirectory === 'boolean'
      ? v.defaultRememberDirectory
      : fallback.defaultRememberDirectory;
  const defaultRunAsAdmin =
    typeof v.defaultRunAsAdmin === 'boolean' ? v.defaultRunAsAdmin : fallback.defaultRunAsAdmin;
  const defaultNotifications = boolOr(v.defaultNotifications, fallback.defaultNotifications);
  const macOptionIsMeta = boolOr(v.macOptionIsMeta, fallback.macOptionIsMeta);
  // A value outside the closed set falls back rather than throwing, which is this parser's contract
  // everywhere else. Checked against TERMINAL_RELOAD_MODES so the parser and the descriptor cannot
  // disagree about what is accepted.
  const reloadMode = TERMINAL_RELOAD_MODES.includes(v.reloadMode as TerminalReloadMode)
    ? (v.reloadMode as TerminalReloadMode)
    : fallback.reloadMode;
  // 053 FR-014. The template is kept as written even when it does not parse (see the field's doc).
  const titleTemplate =
    typeof v.titleTemplate === 'string' ? v.titleTemplate : fallback.titleTemplate;
  const titleCommandMaxLength = wholeNumber(v.titleCommandMaxLength, fallback.titleCommandMaxLength);
  const titlePathMaxLength = wholeNumber(v.titlePathMaxLength, fallback.titlePathMaxLength);
  const attention = terminalAttentionSettings(v.attention, fallback.attention);
  return {
    flavours,
    disabledBuiltins,
    defaultShellArguments,
    commandRecipes,
    commandPollMs,
    formHistory,
    shellIntegration,
    showStatusBar,
    advertiseHyperlinks,
    defaultRememberCommand,
    defaultRememberDirectory,
    defaultRunAsAdmin,
    defaultNotifications,
    macOptionIsMeta,
    reloadMode,
    titleTemplate,
    titleCommandMaxLength,
    titlePathMaxLength,
    attention,
  };
}

function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** 057: per-field tolerant parse of `terminals.attention` — a bad leaf costs only itself. */
function terminalAttentionSettings(
  v: unknown,
  fallback: TerminalAttentionSettings,
): TerminalAttentionSettings {
  if (!isRecord(v)) return cloneTerminalAttention(fallback);
  const s = isRecord(v.signals) ? v.signals : {};
  const f = fallback.signals;
  return {
    enabled: boolOr(v.enabled, fallback.enabled),
    signals: {
      processExited: boolOr(s.processExited, f.processExited),
      commandFinished: boolOr(s.commandFinished, f.commandFinished),
      bell: boolOr(s.bell, f.bell),
      notification: boolOr(s.notification, f.notification),
      progressEnded: boolOr(s.progressEnded, f.progressEnded),
      unseenOutput: boolOr(s.unseenOutput, f.unseenOutput),
      outputQuiet: boolOr(s.outputQuiet, f.outputQuiet),
    },
    quietMs: wholeNumber(v.quietMs, fallback.quietMs),
  };
}

function cloneTerminalAttention(a: TerminalAttentionSettings): TerminalAttentionSettings {
  return { enabled: a.enabled, signals: { ...a.signals }, quietMs: a.quietMs };
}

/** 057: per-field tolerant parse of the top-level `attention` section. */
function attentionSettings(v: unknown, fallback: AttentionSettings): AttentionSettings {
  if (!isRecord(v)) return cloneAttention(fallback);
  return {
    clearDelayMs: wholeNumber(v.clearDelayMs, fallback.clearDelayMs),
    taskbarBadge: boolOr(v.taskbarBadge, fallback.taskbarBadge),
  };
}

function cloneAttention(a: AttentionSettings): AttentionSettings {
  return { clearDelayMs: a.clearDelayMs, taskbarBadge: a.taskbarBadge };
}

function cloneTerminals(t: TerminalSettings): TerminalSettings {
  return {
    flavours: t.flavours.map((f) => ({
      ...f,
      args: [...f.args],
      ...(f.commandRecipe ? { commandRecipe: [...f.commandRecipe] } : {}),
    })),
    disabledBuiltins: [...t.disabledBuiltins],
    defaultShellArguments: { ...t.defaultShellArguments },
    commandRecipes: Object.fromEntries(
      Object.entries(t.commandRecipes).map(([k, v]) => [k, [...v]]),
    ),
    commandPollMs: t.commandPollMs,
    formHistory: { ...t.formHistory },
    shellIntegration: t.shellIntegration,
    showStatusBar: t.showStatusBar,
    // 045 FR-080b, and the note below applies to it exactly as it does to 039's four.
    advertiseHyperlinks: t.advertiseHyperlinks,
    // 039 FR-002. A field missing HERE is silently dropped on a settings write (032), which no
    // assertion about parsing would catch — hence the dedicated test.
    defaultRememberCommand: t.defaultRememberCommand,
    defaultRememberDirectory: t.defaultRememberDirectory,
    defaultRunAsAdmin: t.defaultRunAsAdmin,
    defaultNotifications: t.defaultNotifications,
    // 070 FR-031 — the same note applies.
    macOptionIsMeta: t.macOptionIsMeta,
    reloadMode: t.reloadMode,
    // 053 FR-014 — the same note applies.
    titleTemplate: t.titleTemplate,
    titleCommandMaxLength: t.titleCommandMaxLength,
    titlePathMaxLength: t.titlePathMaxLength,
    // 057 — the same note applies, and the nested `signals` object must not be shared.
    attention: cloneTerminalAttention(t.attention),
  };
}

/** Tolerant per-field parse of the `editor` section; bad values fall back to the
 *  default for that field (never throws — mirrors `terminalSettings`). */
function editorSettings(v: unknown, fallback: EditorSettings): EditorSettings {
  if (!isRecord(v)) return cloneEditor(fallback);
  const openOnClick = EDITOR_OPEN_ON_CLICK.includes(v.openOnClick as EditorOpenOnClick)
    ? (v.openOnClick as EditorOpenOnClick)
    : fallback.openOnClick;
  const openTarget = EDITOR_OPEN_TARGETS.includes(v.openTarget as EditorOpenTarget)
    ? (v.openTarget as EditorOpenTarget)
    : fallback.openTarget;
  const autoSave = typeof v.autoSave === 'boolean' ? v.autoSave : fallback.autoSave;
  const saveDocumentScroll =
    typeof v.saveDocumentScroll === 'boolean' ? v.saveDocumentScroll : fallback.saveDocumentScroll;
  const autoSaveDebounceMs =
    typeof v.autoSaveDebounceMs === 'number' && v.autoSaveDebounceMs >= 0
      ? v.autoSaveDebounceMs
      : fallback.autoSaveDebounceMs;
  const saveAllScope = SAVE_ALL_SCOPES.includes(v.saveAllScope as SaveAllScopeSetting)
    ? (v.saveAllScope as SaveAllScopeSetting)
    : fallback.saveAllScope;
  const defaultLineEnding = LINE_ENDINGS.includes(v.defaultLineEnding as DefaultLineEnding)
    ? (v.defaultLineEnding as DefaultLineEnding)
    : fallback.defaultLineEnding;
  const fallbackEncoding = isCodePageId(v.fallbackEncoding) ? v.fallbackEncoding : fallback.fallbackEncoding;
  const maxOpenFileBytes =
    typeof v.maxOpenFileBytes === 'number' && v.maxOpenFileBytes > 0
      ? v.maxOpenFileBytes
      : fallback.maxOpenFileBytes;
  const projectPathDisplay = PATH_DISPLAYS.includes(v.projectPathDisplay as EditorPathDisplay)
    ? (v.projectPathDisplay as EditorPathDisplay)
    : fallback.projectPathDisplay;
  const subWorkspacePathDisplay = PATH_DISPLAYS.includes(
    v.subWorkspacePathDisplay as EditorPathDisplay,
  )
    ? (v.subWorkspacePathDisplay as EditorPathDisplay)
    : fallback.subWorkspacePathDisplay;
  const warnOnMissingFile =
    typeof v.warnOnMissingFile === 'boolean' ? v.warnOnMissingFile : fallback.warnOnMissingFile;
  const persistUndoHistory =
    typeof v.persistUndoHistory === 'boolean' ? v.persistUndoHistory : fallback.persistUndoHistory;
  const defaultWordWrap =
    typeof v.defaultWordWrap === 'boolean' ? v.defaultWordWrap : fallback.defaultWordWrap;
  const defaultShowWhitespace =
    typeof v.defaultShowWhitespace === 'boolean' ? v.defaultShowWhitespace : fallback.defaultShowWhitespace;
  const whitespaceHoverNames =
    typeof v.whitespaceHoverNames === 'boolean' ? v.whitespaceHoverNames : fallback.whitespaceHoverNames;
  const showStatusBar =
    typeof v.showStatusBar === 'boolean' ? v.showStatusBar : fallback.showStatusBar;
  const showGutter = typeof v.showGutter === 'boolean' ? v.showGutter : fallback.showGutter;
  const highlightOccurrences =
    typeof v.highlightOccurrences === 'boolean' ? v.highlightOccurrences : fallback.highlightOccurrences;
  const markdownSectionsOpen = MARKDOWN_SECTIONS_OPEN.includes(v.markdownSectionsOpen as MarkdownSectionsOpen)
    ? (v.markdownSectionsOpen as MarkdownSectionsOpen)
    : fallback.markdownSectionsOpen;
  return {
    openOnClick,
    openTarget,
    autoSave,
    saveDocumentScroll,
    autoSaveDebounceMs,
    saveAllScope,
    defaultLineEnding,
    fallbackEncoding,
    maxOpenFileBytes,
    projectPathDisplay,
    subWorkspacePathDisplay,
    warnOnMissingFile,
    indent: indentProfile(v.indent, fallback.indent),
    indentByLanguage: indentMap(v.indentByLanguage, fallback.indentByLanguage),
    languageByExtension: extensionMap(v.languageByExtension, fallback.languageByExtension),
    persistUndoHistory,
    defaultWordWrap,
    defaultShowWhitespace,
    whitespaceHoverNames,
    showStatusBar,
    // The FOURTH edit this key needs. A field in the interface, the defaults and the local above but
    // NOT in this hand-listed literal compiles, ships, and is silently dropped on every read — the
    // user's `false` comes back as the default `true` and nothing anywhere says so.
    showGutter,
    highlightOccurrences,
    // 047 FR-039 — same trap, same fix: the local above is dead without this line.
    markdownSectionsOpen,
    statusBar: statusBarSettings(v.statusBar, fallback.statusBar),
    navigation: navigationSettings(v.navigation, fallback.navigation),
    // 044 — tolerant per leaf, and it keeps an unknown provider id (see `parsePreviewSettings`).
    previews: parsePreviewSettings(v.previews, SHIPPED_PREVIEW_PROVIDERS),
    // 045 — tolerant per leaf, like every block above it.
    links: linkSettings(v.links, fallback.links),
  };
}

/**
 * Tolerant per-field parse of `editor.links` (045 FR-060, FR-120). A bad leaf falls back to its own
 * default. The block is REBUILT from the leaves it knows rather than spread from `v`, which is what
 * drops a retired `defaultAction` (FR-112, FR-113): it is never read, so it is never written back.
 * The timeout's range is its descriptor's, enforced by `applyDeclaredBounds` — no clamp here.
 */
function linkSettings(v: unknown, fallback: EditorLinkSettings): EditorLinkSettings {
  if (!isRecord(v)) return cloneLinks(fallback);
  return {
    detectInEditors:
      typeof v.detectInEditors === 'boolean' ? v.detectInEditors : fallback.detectInEditors,
    detectInTerminals:
      typeof v.detectInTerminals === 'boolean' ? v.detectInTerminals : fallback.detectInTerminals,
    existenceCheckTimeoutMs: wholeNumber(v.existenceCheckTimeoutMs, fallback.existenceCheckTimeoutMs),
    // Round four (FR-159, FR-178a). Strings are kept AS TYPED: the preferences list commits every
    // keystroke and adds a row as `''`, so trimming or dropping empties here would delete the row being
    // typed into. They are normalised where they are compared.
    protocolAllowlist: stringList(v.protocolAllowlist, fallback.protocolAllowlist),
    knownFileExtensions: knownFileExtensionsSetting(v.knownFileExtensions, fallback.knownFileExtensions),
  };
}

/** A list of strings: a non-array falls back (copied), a non-string item is dropped. */
function stringList(v: unknown, fallback: readonly string[]): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [...fallback];
}

/**
 * Round five (#408) — `editor.links.knownFileExtensions`, inverted from round four's two-list delta
 * into the one list a user actually edits.
 *
 * A plain array is the CURRENT shape, and is honoured AS TYPED — an explicit `[]` is a deliberate
 * choice (no extension ever ends a spaced path), not something to fall back from, exactly as
 * `protocolAllowlist` above is (FR-159b's precedent). Non-string entries are dropped.
 *
 * A document still holding round four's `{ added, removed }` shape is migrated ONCE, on read:
 * `resolveKnownExtensions` is the exact function that used to compute the effective set from those
 * two lists (leading dot optional, case-insensitive), so the migration reuses it rather than
 * re-implementing its normalisation. The migrated value is not written back until the next ordinary
 * save — `linkSettings` rebuilds the whole block from the leaves it knows, so that save leaves the
 * old keys out on its own (019 FR-023 / FR-112/FR-113's mechanism).
 *
 * Anything else (absent, `null`, a non-array-non-edit value) falls back to `fallback` — the shipped
 * list on a fresh read, or the caller's own value when re-parsing an already-migrated document.
 */
function knownFileExtensionsSetting(v: unknown, fallback: readonly string[]): string[] {
  if (Array.isArray(v)) return v.filter((s): s is string => typeof s === 'string');
  if (isRecord(v) && (Array.isArray(v.added) || Array.isArray(v.removed))) {
    const edits: KnownExtensionEdits = {
      added: stringList(v.added, []),
      removed: stringList(v.removed, []),
    };
    return [...resolveKnownExtensions(KNOWN_FILE_EXTENSIONS, edits)];
  }
  return [...fallback];
}

/** A deep copy of the links block: two arrays, and a third that used to be a nested object. */
function cloneLinks(l: EditorLinkSettings): EditorLinkSettings {
  return {
    ...l,
    protocolAllowlist: [...l.protocolAllowlist],
    knownFileExtensions: [...l.knownFileExtensions],
  };
}

/**
 * A defensive copy of the editor section — the counterpart of `cloneExplorer` / `cloneTerminals`,
 * and the ONE place the section's nesting is written down.
 *
 * Both callers hand out `DEFAULT_APP_SETTINGS.editor`: `editorSettings` when the document has no
 * `editor` key (the commonest input there is), and `structuredCloneSettings` when it has no settings
 * at all. A shallow spread hands every one of those callers the SAME nested objects, and for the
 * defaults those objects are not private to this module — `indentByLanguage` IS the language
 * registry's derived table (see `SHIPPED_INDENT_BY_LANGUAGE` above). Nothing is frozen, so a reader
 * mutating what it was given would silently edit the shipped defaults, and through them the
 * registry, for the whole process.
 *
 * THE TRAP, since the spread below is what makes this short: it copies the scalar members and it
 * copies the object-valued ones BY REFERENCE. Every object-valued member of `EditorSettings` must
 * therefore be re-cloned underneath it. There are six (040 added `statusBar`, 044 `previews`);
 * `editor-settings.test.ts` asserts identity over the named ones AND sweeps every object-valued
 * member for the same fault, because adding one and forgetting this line compiles.
 */
function cloneEditor(e: EditorSettings): EditorSettings {
  return {
    ...e,
    indent: { ...e.indent },
    indentByLanguage: cloneIndentMap(e.indentByLanguage),
    languageByExtension: { ...e.languageByExtension },
    navigation: { ...e.navigation },
    // 040: the FIFTH object-valued member the comment above warned about. `editor-settings.test.ts`
    // sweeps for exactly this omission, so adding the block above without adding this line turns a
    // neighbouring test file red for a reason that reads like an unrelated regression.
    statusBar: { ...e.statusBar },
    // 044: the SIXTH, and the first nested past one level — `providers` and each provider's record
    // are objects too, so a spread of `previews` alone would still share them with the defaults.
    // `editor-settings.test.ts` asserts identity down to a provider's record. The spread carries the
    // section's primitives — `syncScroll` (FR-114) among them — so only `providers` is rebuilt.
    previews: {
      ...e.previews,
      providers: Object.fromEntries(
        Object.entries(e.previews.providers).map(([id, p]) => [id, { ...p }]),
      ),
    },
    // 045: the SEVENTH object-valued member. It holds three arrays (round five inverted the third
    // from a nested `{ added, removed }` object into a plain list), so a spread is no longer enough —
    // `cloneLinks` copies them. Omitting this line entirely shares the block with the shipped
    // defaults, which is the fault `editor-settings.test.ts` sweeps for.
    links: cloneLinks(e.links),
  };
}

/** Tolerant per-field parse of `editor.statusBar` (040). A bad leaf falls back to its own default. */
function statusBarSettings(
  v: unknown,
  fallback: EditorStatusBarSettings,
): EditorStatusBarSettings {
  if (!isRecord(v)) return { ...fallback };
  return {
    showCursorPosition:
      typeof v.showCursorPosition === 'boolean'
        ? v.showCursorPosition
        : fallback.showCursorPosition,
    showCounts: typeof v.showCounts === 'boolean' ? v.showCounts : fallback.showCounts,
  };
}

/** Tolerant per-field parse of `editor.navigation` (033). A bad leaf falls back to its own default. */
function navigationSettings(
  v: unknown,
  fallback: EditorNavigationSettings,
): EditorNavigationSettings {
  if (!isRecord(v)) return { ...fallback };
  return {
    quickOpenExcludeHidden:
      typeof v.quickOpenExcludeHidden === 'boolean'
        ? v.quickOpenExcludeHidden
        : fallback.quickOpenExcludeHidden,
    rememberQuickOpenQuery:
      typeof v.rememberQuickOpenQuery === 'boolean'
        ? v.rememberQuickOpenQuery
        : fallback.rememberQuickOpenQuery,
    rememberGotoLineNumber:
      typeof v.rememberGotoLineNumber === 'boolean'
        ? v.rememberGotoLineNumber
        : fallback.rememberGotoLineNumber,
    // 044 FR-108. The type and the floor only: a history that cannot hold the current file is
    // meaningless rather than small. The 1–100 range is the descriptor's (#227).
    historySize:
      typeof v.historySize === 'number' && Number.isFinite(v.historySize) && v.historySize >= 1
        ? Math.round(v.historySize)
        : fallback.historySize,
  };
}

/**
 * A malformed profile falls back WHOLE — half a profile is not a convention.
 *
 * 031 (#227): the RANGE checks that used to live here are gone. They hard-coded 1–16, which is
 * exactly what `editor.indent.indentWidth` / `.tabWidth` and `editor.indentByLanguage`'s columns
 * already declare, so the number existed twice and only one copy was reachable from the Settings
 * form. Raising the descriptor's maximum — a change the guard's contract says needs no other edit —
 * would have left this substituting the default for anything above 16, silently.
 *
 * What stays is what the guard cannot do: the TYPE tolerance, and the floor. A fractional width is
 * meaningless rather than out of range, and the guard clamps ranges without rounding.
 */
function indentProfile(v: unknown, fallback: IndentProfile): IndentProfile {
  if (!isRecord(v)) return { ...fallback };
  const style = v.style === 'tabs' || v.style === 'spaces' ? v.style : fallback.style;
  const width = (raw: unknown, fb: number): number =>
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fb;
  return {
    style,
    indentWidth: width(v.indentWidth, fallback.indentWidth),
    tabWidth: width(v.tabWidth, fallback.tabWidth),
  };
}

/**
 * A keyed map, parsed TOLERANTLY — and an explicit `{}` means EMPTY, not "use the defaults".
 *
 * That distinction is the whole of FR-022c. A map that fell back to its shipped value whenever it
 * was empty could never be cleared: the user would delete every row, save, and watch the rows come
 * straight back. `terminals.defaultParams` set the precedent; this follows it.
 *
 * Individual malformed entries are DROPPED rather than failing the whole map — one bad row in a
 * hand-edited JSON file must not cost the user the other twenty.
 */
function indentMap(
  v: unknown,
  fallback: Record<string, IndentProfile>,
): Record<string, IndentProfile> {
  if (!isRecord(v)) return cloneIndentMap(fallback);
  const out: Record<string, IndentProfile> = {};
  for (const [key, value] of Object.entries(v)) {
    if (!isRecord(value)) continue; // a row that is not a profile at all
    if (value.style !== 'tabs' && value.style !== 'spaces') continue; // …or has no style
    out[key] = indentProfile(value, { style: 'spaces', indentWidth: 2, tabWidth: 4 });
  }
  return out;
}

function extensionMap(v: unknown, fallback: Record<string, string>): Record<string, string> {
  if (!isRecord(v)) return { ...fallback };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'string' && value.length > 0) out[key] = value;
  }
  return out;
}

/** Keeps a string value for every key, an empty one included: `""` is a confirmed "not set" (082 FR-014b1). */
function externalProgramsSettings(v: unknown, fallback: ExternalProgramsSettings): ExternalProgramsSettings {
  if (!isRecord(v)) return { paths: { ...fallback.paths }, autoEmpty: [...fallback.autoEmpty], denied: [...fallback.denied] };
  const current = (id: string): string => LEGACY_PROGRAM_IDS[id] ?? id;
  const paths: Record<string, string> = {};
  const denied = new Set<string>(Array.isArray(v.denied) ? v.denied.filter((id): id is string => typeof id === 'string').map(current) : []);
  if (isRecord(v.paths)) {
    // An old key is read as the merged id first, so the merged key wins when both are there (FR-014v).
    const legacyFirst = [...Object.entries(v.paths)].sort(([a], [b]) => Number(b in LEGACY_PROGRAM_IDS) - Number(a in LEGACY_PROGRAM_IDS));
    for (const [key, value] of legacyFirst) {
      const id = current(key);
      if (typeof value === 'string') paths[id] = value;
      // A `false` is what development builds stored before FR-014q: an empty path and a denial, with no notice.
      else if (value === false) {
        paths[id] = '';
        denied.add(id);
      }
    }
  }
  const autoEmpty = Array.isArray(v.autoEmpty) ? [...new Set(v.autoEmpty.filter((id): id is string => typeof id === 'string').map(current))] : [];
  return { paths, autoEmpty, denied: [...denied] };
}

function cloneIndentMap(m: Record<string, IndentProfile>): Record<string, IndentProfile> {
  return Object.fromEntries(Object.entries(m).map(([k, p]) => [k, { ...p }]));
}

/** Tolerant per-field parse of the `newProject` section; bad values fall back to
 *  the default for that field (never throws). */
function newProjectSettings(v: unknown, fallback: NewProjectSettings): NewProjectSettings {
  if (!isRecord(v)) return { ...fallback };
  const startingFolder = STARTING_FOLDER_MODES.includes(v.startingFolder as StartingFolderMode)
    ? (v.startingFolder as StartingFolderMode)
    : fallback.startingFolder;
  const overridePath = typeof v.overridePath === 'string' ? v.overridePath : fallback.overridePath;
  const lastProjectFolder =
    typeof v.lastProjectFolder === 'string' ? v.lastProjectFolder : fallback.lastProjectFolder;
  return { startingFolder, overridePath, lastProjectFolder };
}

/**
 * Parse raw JSON into a complete, valid AppSettings by merging over the defaults.
 * Unknown/invalid fields fall back to their default. Never throws.
 *
 * 031 (#227): this does NOT apply the declared-bounds guard. It cannot — `settings-metadata.ts`
 * imports `DEFAULT_APP_SETTINGS` from here, so importing the registry back would close a cycle whose
 * only symptom is an undefined registry at module-init time. The guarded entry point lives in
 * `settings-read.ts`, which imports both and is what every reader should call.
 */
export function parseAppSettings(raw: unknown): AppSettings {
  const d = DEFAULT_APP_SETTINGS;
  if (!isRecord(raw)) return structuredCloneSettings(d);

  const appearance = isRecord(raw.appearance) ? raw.appearance : {};
  const confirmations = isRecord(raw.confirmations) ? raw.confirmations : {};
  const panes = isRecord(raw.panes) ? raw.panes : {};
  const behaviour = isRecord(raw.behaviour) ? raw.behaviour : {};
  const explorer = isRecord(raw.explorer) ? raw.explorer : {};

  return {
    version: typeof raw.version === 'number' ? raw.version : d.version,
    appearance: {
      theme: typeof appearance.theme === 'string' && appearance.theme.length > 0
        ? appearance.theme
        : d.appearance.theme,
    },
    confirmations: {
      destroyProject: confirmLevel(confirmations.destroyProject, d.confirmations.destroyProject),
      destroyTab: confirmLevel(confirmations.destroyTab, d.confirmations.destroyTab),
      destroyPanel: confirmLevel(confirmations.destroyPanel, d.confirmations.destroyPanel),
      destroySubWorkspace: confirmLevel(
        confirmations.destroySubWorkspace,
        d.confirmations.destroySubWorkspace,
      ),
      killProcesses: confirmLevel(confirmations.killProcesses, d.confirmations.killProcesses),
      openExternalLink:
        typeof confirmations.openExternalLink === 'boolean' ? confirmations.openExternalLink : d.confirmations.openExternalLink,
      openFileInOs:
        typeof confirmations.openFileInOs === 'boolean' ? confirmations.openFileInOs : d.confirmations.openFileInOs,
      multiLinePaste:
        typeof confirmations.multiLinePaste === 'boolean' ? confirmations.multiLinePaste : d.confirmations.multiLinePaste,
    },
    externalPrograms: externalProgramsSettings(raw.externalPrograms, d.externalPrograms),
    window: {
      nativeWayland:
        isRecord(raw.window) && typeof raw.window.nativeWayland === 'boolean' ? raw.window.nativeWayland : d.window.nativeWayland,
    },
    projects: projectsSettings(raw.projects, d.projects),
    panes: {
      projects: paneState(panes.projects, d.panes.projects),
      fileExplorer: paneState(panes.fileExplorer, d.panes.fileExplorer),
    },
    behaviour: {
      tabHoverActivateMs:
        typeof behaviour.tabHoverActivateMs === 'number' && behaviour.tabHoverActivateMs >= 0
          ? behaviour.tabHoverActivateMs
          : d.behaviour.tabHoverActivateMs,
      submenuHoverMs:
        typeof behaviour.submenuHoverMs === 'number' && behaviour.submenuHoverMs >= 0
          ? behaviour.submenuHoverMs
          : d.behaviour.submenuHoverMs,
    },
    explorer: explorerSettings(explorer, d.explorer),
    terminals: terminalSettings(raw.terminals, d.terminals),
    attention: attentionSettings(raw.attention, d.attention),
    editor: editorSettings(raw.editor, d.editor),
    tabs: tabsSettings(raw.tabs, d.tabs),
    newProject: newProjectSettings(raw.newProject, d.newProject),
    search: searchSettings(raw.search, d.search),
    diagnostics: diagnosticsSettings(raw.diagnostics, d.diagnostics),
    // 030 (#224). No `d.notifications` argument: unlike every other section here, this parse owns
    // its own fallbacks (they live beside it, in notice/display-mode.ts) precisely so the notice
    // domain can resolve settings without depending on the config package. It is TOTAL, so an
    // absent section, a malformed value and an unknown severity all resolve here rather than
    // costing the user the rest of the file (FR-015).
    notifications: parseNotificationSettings(raw.notifications),
    resourceMonitor: resourceMonitorSettings(raw.resourceMonitor, d.resourceMonitor),
  };
}

/** Tolerant parse; ranges are the bounds guard's, so a number outside one is kept here and clamped there. */
function resourceMonitorSettings(raw: unknown, d: ResourceMonitorSettings): ResourceMonitorSettings {
  const v = isRecord(raw) ? raw : {};
  return {
    captureIntervalMs: wholeNumber(v.captureIntervalMs, d.captureIntervalMs),
    historyMs: wholeNumber(v.historyMs, d.historyMs),
    cpuWarningPercent: wholeNumber(v.cpuWarningPercent, d.cpuWarningPercent),
    cpuCriticalPercent: wholeNumber(v.cpuCriticalPercent, d.cpuCriticalPercent),
    memoryWarningPercent: wholeNumber(v.memoryWarningPercent, d.memoryWarningPercent),
    memoryCriticalPercent: wholeNumber(v.memoryCriticalPercent, d.memoryCriticalPercent),
    popoverDelayMs: wholeNumber(v.popoverDelayMs, d.popoverDelayMs),
  };
}

function structuredCloneSettings(s: AppSettings): AppSettings {
  return {
    version: s.version,
    appearance: { ...s.appearance },
    confirmations: { ...s.confirmations },
    externalPrograms: { paths: { ...s.externalPrograms.paths }, autoEmpty: [...s.externalPrograms.autoEmpty], denied: [...s.externalPrograms.denied] },
    window: { ...s.window },
    projects: { ...s.projects },
    panes: {
      projects: { ...s.panes.projects },
      fileExplorer: { ...s.panes.fileExplorer },
    },
    behaviour: { ...s.behaviour },
    explorer: cloneExplorer(s.explorer),
    terminals: cloneTerminals(s.terminals),
    attention: cloneAttention(s.attention),
    // Shared with the `!isRecord` path in `editorSettings` rather than spelled out twice: the two
    // used to be separate spreads, and they disagreed about which nested members to re-clone —
    // this one cloned all four, that one cloned `navigation` alone.
    editor: cloneEditor(s.editor),
    tabs: { ...s.tabs },
    newProject: { ...s.newProject },
    // 043: `search` stopped being all-scalar when `inFiles` arrived, so the spread now copies an
    // OBJECT by reference and the nested member has to be re-cloned underneath it — the same trap
    // `cloneEditor` above spells out at length. Without this line every caller of
    // `structuredCloneSettings` shares one `inFiles`, and for the defaults path that object is
    // `DEFAULT_APP_SETTINGS.search.inFiles` itself.
    // 060 #532: `excludeGlobs` is the first array in `inFiles`, so it is copied under the spread.
    search: {
      ...s.search,
      inFiles: { ...s.search.inFiles, excludeGlobs: [...s.search.inFiles.excludeGlobs] },
    },
    diagnostics: { ...s.diagnostics },
    // Deep-cloned for the same reason as the indent maps above: `DEFAULT_APP_SETTINGS.notifications`
    // IS the notice module's shipped table, so a shallow spread would hand every caller the same
    // four severity objects and let one of them edit the defaults for everybody.
    notifications: cloneNotifications(s.notifications),
    resourceMonitor: { ...s.resourceMonitor },
  };
}

function cloneNotifications(n: NotificationSettings): NotificationSettings {
  const out = {
    os: n.os,
    toastDurationMs: n.toastDurationMs,
    toastWidthPx: n.toastWidthPx,
    hoverDelayMs: n.hoverDelayMs,
    confirmDismissAll: n.confirmDismissAll,
    panelLimit: n.panelLimit,
  } as NotificationSettings;
  for (const type of NOTIFICATION_TYPES) out[type] = { ...n[type] };
  return out;
}
