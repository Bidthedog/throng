/**
 * Docking-workspace domain model (Constitution Principle XI v3.0.0). Pure types
 * describing the per-project Workspace Pane: a tab group whose Tabs each hold a
 * recursive split tree of Panels. Panels are generic, **untyped** placeholders
 * this iteration (FR-015) — no editor/terminal `kind` field yet.
 *
 * The leaf of the split tree is the Panel itself (carrying its `originProjectId`
 * so the cross-project invariants INV-4/5/6 travel with it). A `type`
 * discriminator makes the recursion type-safe.
 *
 * No OS/DOM/process imports (Principle II) — verified by the no-os-imports guard.
 */
import type { TerminalMemory } from '../panel-type/descriptor.js';

/** Current version of the layout JSON document (for forward migration).
 * v2 (003) adds `Tab.activePanelId`; v1 documents are migrated on load
 * (default `activePanelId` = first panel). v3 (012) adds per-panel `Panel.zoom`
 * (each panel's own text-zoom level); an absent `zoom` is inherited (level 0) and
 * needs no migration content. */
export const LAYOUT_SCHEMA_VERSION = 3;

/**
 * A Panel's assigned type (005). Open by design: the panel-type registry is the
 * source of truth, so new kinds register without widening a closed union. The
 * `'terminal'` literal is surfaced for ergonomics; `(string & {})` keeps the type
 * open for future kinds (editor, agent, …) without losing the literal hint.
 */
export type PanelKind = 'terminal' | (string & {});

/**
 * The per-type configuration captured when a Panel's type is confirmed (005).
 * An open record; each panel type narrows it to its own shape (e.g. the Terminal
 * type's `TerminalPanelConfig`). Serialised verbatim inside the layout blob.
 */
export type PanelConfig = Record<string, unknown>;

/**
 * Text encoding of an editor document (006, widened by 059 FR-010 and FR-069). With `hasBom` it names
 * UTF-8 with and without a BOM, UTF-16 LE and BE (each with or without one), and the single-byte
 * Windows code pages (never a BOM). The id is persisted in {@link EditorPanelConfig} so a reopened
 * document re-emits its original encoding on save.
 */
export type EncodingId = 'utf8' | 'utf16le' | 'utf16be' | CodePageId;

/** 059 FR-069 — the single-byte Windows code pages, in number order. */
export type CodePageId =
  | 'windows1250'
  | 'windows1251'
  | 'windows1252'
  | 'windows1253'
  | 'windows1254'
  | 'windows1255'
  | 'windows1256'
  | 'windows1257'
  | 'windows1258';

export const CODE_PAGE_IDS: readonly CodePageId[] = [
  'windows1250',
  'windows1251',
  'windows1252',
  'windows1253',
  'windows1254',
  'windows1255',
  'windows1256',
  'windows1257',
  'windows1258',
];

const ENCODING_IDS: readonly string[] = ['utf8', 'utf16le', 'utf16be', ...CODE_PAGE_IDS];

/** Guard for a code page id (the `editor.fallbackEncoding` values, 059 FR-069). */
export function isCodePageId(x: unknown): x is CodePageId {
  return typeof x === 'string' && (CODE_PAGE_IDS as readonly string[]).includes(x);
}

/** Guard for an encoding id arriving over IPC or out of a persisted blob. */
export function isEncodingId(x: unknown): x is EncodingId {
  return typeof x === 'string' && ENCODING_IDS.includes(x);
}

/** Line-ending style of an editor document (006): LF, CRLF, or CR-only. */
export type LineEndingId = 'lf' | 'crlf' | 'cr';

/**
 * Configuration captured for an Editor Panel (006 / `kind: 'editor'`). Persisted
 * verbatim inside the layout blob (rides `Panel.config` — no SQLite migration).
 * Every field is optional: a brand-new, never-saved document has no `filePath`
 * and its in-progress content is restored from the recovery temp file instead.
 */
export type EditorPanelConfig = {
  /** Real target path; `undefined` for a never-saved new document. */
  filePath?: string;
  /** Detected/last-saved encoding (default `'utf8'`). */
  encoding?: EncodingId;
  /** BOM presence for utf8 or utf16 (default `false` for new docs). */
  hasBom?: boolean;
  /**
   * The user chose `encoding` by Reopen or Save with Encoding (059 FR-028), so a session restore reads
   * the file in it rather than detecting. A display and restore copy of main's value, never the truth.
   */
  encodingChosen?: boolean;
  /** Line-ending style (new-doc default from `settings.editor.defaultLineEnding`). */
  lineEnding?: LineEndingId;
  /**
   * 059 FR-059 — this panel's View Whitespace toggle. Absent until the user toggles it: the panel then
   * follows `settings.editor.defaultShowWhitespace`. Per panel, so two views of one document differ.
   */
  showWhitespace?: boolean;
  /**
   * The panel's navigation history (044 FR-109), mirrored from main's authority by the window that
   * holds the panel. Absent on a layout written before 044 — the editor's first load then records its
   * first entry, so no migration is needed and `LAYOUT_SCHEMA_VERSION` does not move.
   */
  history?: PersistedHistory;
  /**
   * 050 FR-035 (R18, R19) — a move took `filePath` out of this panel's project. The panel mounts showing
   * the moved notice, read-only, without reading the file. Written by main's walk of unheld layouts and by
   * the holding window's `MovedPathSync`; cleared (absent) when a move brings the path back inside.
   */
  movedOut?: true;
  /**
   * 052 FR-011 (R7) — this panel shows ANOTHER panel's document: a Replace landed the owner's file on the path
   * this panel had open. `filePath` equals the owner's. Restored as a link while the owner is mounted; with the
   * owner gone the key is dropped and `filePath` loads as an ordinary editor. Never rewritten by a move — panel
   * ids do not move.
   */
  linkedTo?: string;
  /**
   * 052 T024 (FR-012) — a Replace landed on this DIRTY document's path: its buffer is kept, it holds no claim and
   * is Saved As or discarded, never plainly saved. Written from the `replaced` relay by the holding window's
   * `MovedPathSync`, so it survives a restart: the restore registers the document as replaced with the unsaved
   * text that survived instead of loading the path another document holds. Absent once the state clears.
   */
  replaced?: true;
};

/**
 * A navigation history as it rides a layout blob (044 FR-109). `v` versions the shape inside the
 * blob, independently of `LAYOUT_SCHEMA_VERSION`: the field is optional and additive, so the layout
 * version stays 3 and a reader that finds an unknown `v` treats the history as absent.
 *
 * Paths are absolute and in storage canon — `canonicalisePersistedPaths` walks
 * `entries[].filePath` (FR-068). `viewState` is present only on preview entries (FR-101).
 */
export type PersistedHistory = {
  v: 1;
  entries: { filePath: string; viewState?: unknown }[];
  index: number;
};

/**
 * Configuration persisted for a Preview Panel (044 / `kind: 'preview'`). Rides `Panel.config`, like
 * the editor's, so no SQLite migration.
 *
 * ══ WHAT IS DELIBERATELY NOT HERE ══
 *
 * Whether the preview is parented, the parent's panel id or title, the rendered content, a dirty flag
 * and the notice. Their absence is what makes FR-066's "derived afresh on restore" and FR-043/FR-044
 * true by construction (data-model §9).
 */
export type PreviewPanelConfig = {
  /**
   * The file the preview currently shows. The same key as the editor's, so `CONFIG_PATH_KEYS`
   * canonicalises it (FR-068). On restore it is a FALLBACK: the current entry of `history` wins when
   * present — `previewPathOf` is the one reader of that precedence.
   */
  filePath?: string;
  /** Mirror of main's history authority, written by the window (FR-066, FR-109). */
  history?: PersistedHistory;
  /**
   * The `projectId` of the LAYOUT the window that opened this preview was showing — a real project id,
   * or `subworkspace:<id>`. Written once, when the preview is placed; never rewritten.
   *
   * It is what tells a preview a sub-workspace window OPENED (its run is that window's to end) from a
   * project preview SYNCED into that window (one run, two views — the project still shows it). Both are
   * project-owned panels inside a `subworkspace:<id>` layout, so nothing else in the layout separates
   * them, and after a relaunch the window holds no other memory of which it is (044 FR-012, FR-014).
   * Ownership, not derived state: absent on a layout written before this field, where the origin rule
   * alone decides, as it did then.
   */
  placedInLayoutProjectId?: string;
  /** 050 FR-035 — as {@link EditorPanelConfig.movedOut}: the preview shows the moved notice and reads nothing. */
  movedOut?: true;
  /**
   * 073 FR-036b — the CSV Preview Editor's own choice to offer its cell dialog (on or off). Absent: the panel follows
   * the "Edit long cells in a dialog" setting. Written by the status-bar toggle, so it survives a restart.
   */
  cellDialog?: boolean;
  /**
   * 073 FR-013 — the CSV Preview Editor's own choice to wrap its cells (on or off). Absent: the panel follows the
   * "Wrap cells" setting. Written by the status-bar toggle and the panel menu's Wrap, so it survives a restart.
   */
  wrapCells?: boolean;
  /**
   * 073 FR-039a — the CSV Preview Editor's own choice to lock its first row / first column (on or off). Absent: the
   * panel follows the "Lock first row" / "Lock first column" setting. Written by the status-bar toggles and the panel
   * menu, so it survives a restart.
   */
  lockFirstRow?: boolean;
  lockFirstColumn?: boolean;
  /**
   * 054 FR-005, FR-009 — the preview panel TYPE: the id of the provider whose file it shows. Written when
   * the preview is placed, and whenever it comes to show a file of another provider. Absent on a layout
   * written before 054 — `previewProviderIdOf` derives it from the file, without writing it back.
   */
  providerId?: string;
  /**
   * 082 FR-178 — this panel has taken its first view (the remembered one for its type, when that setting was on). Written once;
   * a panel without it is new, and the remembered view is never pushed into one that has it.
   */
  viewSeeded?: true;
};

/**
 * Configuration captured for a Find in Files Panel (043 / `kind: 'findInFiles'`). Persisted
 * verbatim inside the layout blob (rides `Panel.config` — no SQLite migration, R11).
 *
 * Every field is optional, for the same reason {@link EditorPanelConfig}'s are: a restored panel
 * with an absent field takes the default, which is what lets a layout blob written before this
 * feature load unchanged.
 *
 * ══ WHAT IS DELIBERATELY NOT HERE ══
 *
 * The results, the groups, the scan status and the pending replace preview. Their absence is what
 * makes FR-023, FR-027b, FR-027c and FR-027d true BY CONSTRUCTION rather than by cleanup code that
 * has to remember to run — a restored panel has nothing to show because there was nothing to write,
 * not because something wiped it on the way back in.
 *
 * ══ ONE REGISTRATION NOT TO MISS ══
 *
 * `scopeSubPath` is ROOT-RELATIVE, so it does NOT belong in `CONFIG_PATH_KEYS`
 * (`persisted-paths.ts`), which exists to rewrite ABSOLUTE paths. Storing it relative is the point:
 * it survives the project moving on disk, and rewriting it as though it were absolute would break
 * exactly that.
 */
export type FindInFilesPanelConfig = {
  /** The search term, restored into the panel's own input. */
  term?: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Root-relative POSIX sub-directory the search was scoped to; `null` for the whole root. */
  scopeSubPath?: string | null;
  /** Whether the replace row was disclosed (FR-027a). */
  replaceShown?: boolean;
  /** The replacement text — restored, but never applied: a pending preview does not survive. */
  replacement?: string;
  /** 060 #532 (FR-027, FR-031) — the panel's exclusions toggle; absent on a pre-#532 panel = on. */
  useExcludeGlobs?: boolean;
  /** 060 #532 (FR-029, FR-031) — the panel's exclusions box, as the user typed it (semicolon-separated). */
  extraExcludes?: string;
};

/** A leaf node: one Panel (the atomic, draggable content unit). */
export interface Panel {
  type: 'panel';
  /** Stable identity. */
  id: string;
  /** The Panel's original project — drives merge-to-origin (FR-023/024, INV-4/6). */
  originProjectId: string;
  /**
   * The panel's automatic fallback title ("Panel 3"), shown only when nothing it holds names it
   * (`panelDisplayTitle`). 048 removed panel renaming: the pre-048 `titleIsCustom` / `defaultTitle`
   * fields are no longer part of the model, and `dropCustomPanelTitles` takes them off old documents.
   */
  title: string;
  /**
   * The Panel's assigned type (005 / FR-006). `undefined` = untyped placeholder
   * showing the type-selection form (back-compatible: old layouts deserialise
   * untyped). Assignable only from the untyped state; cleared back to untyped
   * when a Terminal Panel's content ends (FR-020) so the Panel is re-typeable.
   */
  kind?: PanelKind;
  /** The configuration captured at Confirm for `kind` (005 / FR-007). */
  config?: PanelConfig;
  /**
   * What a Terminal Panel remembers ACROSS its own terminal ending (025 FR-007a).
   *
   * Deliberately NOT part of `config`: `clearPanelType` deletes `kind` and `config` when a
   * terminal's content ends, which is precisely the moment this must survive — it is what the
   * pre-filled empty-panel form reads, and what command memory writes to. Living on the Panel
   * also means destroying the Panel destroys it (FR-007d), with no cleanup code and no way for
   * a new Panel in the same position to inherit it.
   */
  terminalMemory?: TerminalMemory;
  /**
   * 002 FR-016a — the type this panel had before it last returned to the blank form, which the form preselects when it
   * still offers that type. Written by `clearPanelType`, dropped when the panel is typed again. Beside
   * `terminalMemory` and outside `config`, for the same reason: it must survive the clear that removes `config`.
   */
  formerKind?: PanelKind;
  /**
   * 083 FR-070 — with {@link formerKind} `preview`, the provider that preview was for, so the form starts on that
   * preview rather than on Terminal. Written and dropped with `formerKind`.
   */
  formerProviderId?: string;
  /**
   * 039 FR-022/FR-027 (#293) — this Terminal Panel has NOT been reloaded, and is waiting to be.
   *
   * Set when a project is opened while `terminals.reloadMode` is `'manual'`; cleared when the user
   * reloads the panel, or when a project is opened while the mode is back to `'automatic'`
   * (FR-029a). While set, the panel renders a placeholder offering **Reload** and holds no PTY,
   * no shell and no `conhost` (FR-026).
   *
   * **Absent means not dormant.** A layout written before 039 therefore loads unchanged, and
   * Automatic mode never writes this field at all — which is what keeps FR-021's "no observable
   * change" true even of the workspace file.
   *
   * Beside `terminalMemory` and NOT inside `config`, for the reason given above it: `clearPanelType`
   * deletes `config` when a terminal's content ends, and dormancy has to survive that. It is also
   * not view state — a dormant panel has no shell anywhere, in any window — so Principle XI's
   * "only view state may differ per Panel" does not make it per-view.
   */
  dormant?: boolean;
  /**
   * This panel's own text-zoom level (012, revised to per-instance). An integer
   * step in the shared zoom range (see config/zoom.ts); absent / 0 = inherited (no
   * adjustment). Every panel zooms independently of every other — terminals and
   * editors alike. Persisted as part of the layout blob.
   */
  zoom?: number;
}

/** An internal split container tiling its children into a row or column. */
export interface SplitNode {
  type: 'split';
  orientation: 'row' | 'column';
  /** ≥ 2 children (a single-child split is always collapsed away — INV-3). */
  children: LayoutNode[];
  /** Fractional sizes aligned with `children`; sum ≈ 1 (INV-7). */
  sizes: number[];
}

/** The recursive split tree: either a leaf Panel or a SplitNode. */
export type LayoutNode = SplitNode | Panel;

/** A workspace Tab: an ordered, titled view holding one split tree (≥ 1 Panel). */
export interface Tab {
  id: string;
  title: string;
  root: LayoutNode;
  /**
   * The Tab's active (highlighted) Panel (003 / FR-002). Optional for forward
   * compatibility with v1 layout documents; when absent or stale, the effective
   * active panel falls back to the Tab's first Panel (see `effectiveActivePanelId`).
   */
  activePanelId?: string;
  /**
   * 054 FR-001, FR-002 — this tab's preview panel ids, most recently active first: which preview Last
   * Active reuses after a restore. Optional; a layout saved before 054 carries none, and
   * `initialPreviewRecency` supplies the fallback. Ids of panels no longer in the tab are ignored on read.
   */
  previewRecency?: string[];
}

/** The active project's Workspace Pane — a tab group with exactly one active Tab. */
export interface WorkspaceLayout {
  projectId: string;
  schemaVersion: number;
  /** Ordered; length ≥ 1. */
  tabs: Tab[];
  /** Always references an existing Tab (INV-7). */
  activeTabId: string;
  /** 067 FR-056: which side panes are expanded for this project. Absent until the user first toggles one (FR-058). */
  sidePanes?: SidePanes;
}

export interface SidePanes {
  projects: boolean;
  files: boolean;
}

/** Absent, or anything malformed, reads as expanded (FR-057): a bad value must not cost the layout. */
export function effectiveSidePanes(layout: Pick<WorkspaceLayout, 'sidePanes'>): SidePanes {
  return { projects: layout.sidePanes?.projects !== false, files: layout.sidePanes?.files !== false };
}

/** On-screen bounds of a detached sub-workspace window (US4). */
export interface SubWorkspaceBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Identifier of the display the window was last on (validated on restore). */
  displayId?: string;
}

/**
 * A detached window (US4): one or more Tabs that MAY mix Panels from several
 * projects (INV-5). Reattach is per-Panel and only to the Panel's origin project
 * (INV-6).
 */
export interface SubWorkspace {
  id: string;
  ownerUser: string;
  /** Friendly, independent name (003 / FR-012). Auto-assigned on detach. */
  name: string;
  /** Dominant colour (003 / FR-012), from the shared palette. */
  colour: string;
  tabs: Tab[];
  /** The sub-workspace window's active Tab, persisted so a cross-window drop can
   *  target it (003). Absent on legacy records → defaults to the first Tab. */
  activeTabId?: string;
  bounds: SubWorkspaceBounds;
}

/** Type guards for narrowing layout nodes. */
export function isPanel(node: LayoutNode): node is Panel {
  return node.type === 'panel';
}

export function isSplit(node: LayoutNode): node is SplitNode {
  return node.type === 'split';
}
