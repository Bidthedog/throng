/**
 * The RENDERER half of a preview provider (044, FR-070, data-model §13,
 * contracts/preview-provider-seam.md §1).
 *
 * The core half (`PreviewProviderDescriptor`) says what a provider IS — its id, extensions, kind and
 * settings. This half says how its content is DRAWN, which needs React and a DOM and therefore cannot
 * live in core (Principle II). The two meet by `id`: `preview/providers/index.ts` registers one view per
 * shipped descriptor, and `provider-views.test.ts` holds the two key sets equal.
 *
 * The panel chrome — header, status bar, notices, menus, Back/Forward, zoom, copy routing, keyboard
 * scope — belongs to `preview-panel.tsx` and is identical for every provider. A body reaches nothing
 * but its props (FR-074): it is handed content, never a path to read, and it asks the chrome to follow
 * a link or raise a notice rather than doing either itself.
 */
import type { ComponentType } from 'react';
import type { DocumentSymbol, FoldState, PreviewContent, PreviewEmbedRead, PreviewLink, PreviewNotice, PrintableOutput, ProviderSettings } from '@throng/core';
import type { PreviewLinkWording } from './link-dom.js';
import type { TaskToggle } from './task-toggle.js';

import type { SyncMark, SyncMarkSource } from './sync-mark-store.js';
import type { SyncCaret } from './scroll-sync-policy.js';

/** One per-panel grid toggle: whether it is on for this panel, and its flip. */
export interface GridViewToggle {
  on: boolean;
  onToggle: () => void;
}

/** A grid body's per-panel view toggles (073 FR-013, FR-039a), as its status bar and its body menus show them. */
export interface GridViewToggles {
  wrap?: GridViewToggle;
  lockFirstRow?: GridViewToggle;
  lockFirstColumn?: GridViewToggle;
}

export interface PreviewBodyProps {
  panelId: string;
  content: PreviewContent;
  filePath: string;
  projectRoot: string;
  providerSettings: ProviderSettings;
  /**
   * 073 FR-036b — this panel's own choice to offer the cell dialog (the CSV Preview Editor's status-bar toggle,
   * persisted with the panel). Absent: the panel follows the provider's "Edit long cells in a dialog" setting.
   */
  cellDialogChoice?: boolean;
  /**
   * 073 FR-013 — this panel's own choice to wrap its cells (the CSV Preview Editor's Wrap toggle, persisted with the
   * panel). Absent: the panel follows the provider's "Wrap cells" setting.
   */
  wrapChoice?: boolean;
  /**
   * 073 FR-039a — this panel's own choice to lock its first row / first column (the CSV Preview Editor's status-bar
   * toggles, persisted with the panel). Absent: the panel follows the provider's "Lock first row" / "Lock first
   * column" setting.
   */
  lockFirstRowChoice?: boolean;
  lockFirstColumnChoice?: boolean;
  /**
   * 073 FR-043a, 074 FR-062b — a body that has a Go to (a grid: rows; a PDF: pages) hands the panel its opener, and
   * takes it back with `null` on unmount. `preview.goToHeading` (Ctrl+G) and the menus' Go to Page… run it in place
   * of the heading pop-down. The chrome names no provider.
   */
  registerGoTo?(open: (() => void) | null): void;
  /**
   * 045 FR-168 (review round four, editor M2) — what this window's settings make a link's Ctrl+click
   * DO, for the tooltip and the plain-click hint only. The chrome supplies it because judging it
   * needs the provider registry, which a body never sees (FR-074). Absent: every in-project file
   * link is worded for the preview, which is what a body did before this existed.
   */
  linkWording?: PreviewLinkWording;
  /**
   * FR-107 — from the last `PreviewUpdate.viewState` (attach, history navigate); `undefined` otherwise. On a
   * history step it is always present, and `null` names an entry with no saved place (044 FR-121e).
   */
  initialViewState: unknown;
  /**
   * 048 FR-083/FR-084 (review R3) — the content `initialViewState` was measured against, when the chrome knows
   * it: a view shown again may come back to a newer text than it left. A body that names places by source
   * position carries the place onto `content` through the edit; one that does not ignores it.
   */
  initialViewStateBasis?: PreviewContent | null;
  /**
   * 044 T177 (FR-024 with FR-013c) — main's count of this run's NAVIGATIONS, from `PreviewUpdate`. A
   * `filePath` that changes while this number stands still is a re-point — the same document under a new
   * path, after an in-app rename or move or a Save As — and the body MUST keep the reader's place, as it
   * does for any other update. A changed number is a link followed or a history step: the new file is
   * shown from its top. `undefined` (no update has carried one) reads as "every file change is a
   * navigation", which is what a body did before the count existed.
   */
  navigationSeq?: number;
  /**
   * #848 — main's count of changes on disk to the images this run's page loaded (`PreviewUpdate.assetRevision`). A
   * body that loads images from the asset route names it, with the panel's Refresh count, on their URLs
   * (`previewImageRevision`), so a changed image is fetched again. Absent reads as 0.
   */
  assetRevision?: number;
  /**
   * FR-113 — the parent editor's top visible source line (0-based, the numbering `data-source-line` uses)
   * while scroll sync applies: the setting is on, the preview is parented, its provider is `text`, and a view
   * of that editor is mounted in this window. `null` or `undefined` otherwise. Optional: a body that ignores
   * it still conforms (FR-070) — it simply does not follow.
   *
   * A body that honours it brings the source line to the top when the value CHANGES, or once its file is
   * drawn if the value came first — and only then. A live update keeps the reader's captured place (FR-024),
   * which is wherever the last sync or the reader's own later scroll left it, so a reader who scrolls the
   * preview by hand is not snapped back on the next keystroke. Nothing in a preview writes this value back.
   *
   * 044 FR-121g — a body that honours it skips a line that falls in the block already at its top: the two
   * mappings are block-granular, and a line inside the shown block is already there.
   */
  syncLine?: number | null;
  /**
   * 044 FR-121c, FR-121g — `syncLine` is an ECHO: the place the editor went to follow this preview (or as
   * far as it could get). The body records it as where the editor is, and never scrolls to it. Optional:
   * absent reads as `false`.
   */
  syncEcho?: boolean;
  /**
   * #854 — the linked editor's caret while it is on screen there (`scroll-sync-policy.ts`'s `SyncCaret`), and `null`
   * otherwise; handed down only where `syncLine` is. While it is present the caret's line anchors the body in place of
   * `syncLine`: a caret that moved (`caretMoved`) brings its block to the height the line has in the editor
   * (`caretBlockOffset`), and a live update keeps that block where it is drawn. An echo is recorded and never placed.
   * Once it is `null` the body follows `syncLine` again. Optional: a body that ignores it follows `syncLine` alone.
   */
  syncCaret?: SyncCaret | null;
  /**
   * 044 FR-121f — the source line of the block now at the top, for any scroll this body did NOT make to
   * follow `syncLine`: the reader's wheel, scrollbar or keyboard, a heading jump, a live update's kept place,
   * a history place restored, a navigation's start position. Reported at most once a frame, and only when
   * that block differs from the block `syncLine` falls in (FR-121g). The chrome decides whether an editor is
   * driven by it (FR-121a). Optional: a body that never calls it still conforms, and drives no editor.
   *
   * An answer of `false` means the chrome could not act on it yet — the body compared its block with an
   * editor line that is no longer the latest — and the body reports again once `syncLine` next changes.
   */
  onTopLineChange?(line: number, centreLine?: number | null): boolean | void;
  /**
   * The reader clicked what `line` (0-based) is drawn as: a CSV record, by its first line. The chrome flashes that line in
   * the editor beside this view, as a click on the line there flashes the record here.
   */
  onLineClick?(line: number): void;
  /**
   * 044 FR-121h — the body hands the chrome a way to read the source line of the block at its top now, for
   * placing a newly adopted editor where the preview already is. The reader answers `null` before anything
   * is drawn. Optional, like `onTopLineChange`.
   */
  onTopLineRead?(read: () => number | null): void;
  /**
   * 073 FR-033d — the source line (0-based) the preview and its editor are in step at, while a sync scroll moves one with
   * the other: `on` while it is shown, false while it fades out. `null` when sync does not apply or nothing has moved.
   * The body marks where that line is drawn — a CSV its row, Markdown a gutter indicator beside its block — and touches no
   * focus, selection or scroll. Optional: a body that ignores it still conforms.
   */
  syncMark?: SyncMark | null;
  /**
   * 073 T075 — the same mark as a subscribable source, which the panel chrome gives a body in place of `syncMark` so a mark
   * that moves every frame re-renders the body and not the chrome. When present it wins over `syncMark`.
   */
  syncMarkSource?: SyncMarkSource | null;
  /**
   * 044 FR-121e, FR-121h (data-model §15.2) — how the body treats `initialViewState`:
   *
   * - `restore` (absent): FR-107 as shipped — a saved place is restored.
   * - `editorLineIfTop`: the place is a HISTORY step's (`null` = an entry with no saved place). A step across
   *   files onto the top lands on `syncLine`; any other step onto the top lands at the top; any other place is
   *   restored (`placeOnStep`).
   * - `editorLine`: the place is an opening's or a restore's (the attach answer). With `syncLine` known, the
   *   editor's line wins over it and the place is not restored; without, it is restored.
   * - `keep` (048 FR-083, FR-084): the view's OWN place, kept when its tab was hidden. Restored as it stands,
   *   whatever `syncLine` says, and nothing is driven to the editor: each side keeps its own place.
   */
  placePolicy?: 'restore' | 'editorLineIfTop' | 'editorLine' | 'keep';
  /** The body hands the panel a way to read its view state when the panel leaves an entry (FR-107). */
  onViewStateCapture(capture: () => unknown): void;
  /** FR-090, FR-091 — the chrome decides what following means. */
  onFollow(link: PreviewLink): void;
  /** FR-090e/f — a notice only the renderer can know about (a heading the rendered body lacks). */
  onNotice(notice: PreviewNotice): void;
  /**
   * FR-095, FR-096d — the reader asked for a link's menu (right-click, Shift+F10 or the menu key on a
   * focused link) with nothing selected. The chrome builds and opens the menu; `point` is where, in
   * client coordinates. Optional: a body that draws no links never calls it.
   */
  onLinkMenu?(link: PreviewLink, point: { x: number; y: number }): void;
  /**
   * FR-118 — the followable link under the pointer (`'hover'`) or holding keyboard focus (`'focus'`) now names
   * `target`, its display target as the link's tooltip names it; `null` when the pointer or focus has left
   * every link. The two are reported separately, and the chrome resolves them — the hovered link wins, the
   * focused one is the fallback — into its link popup (#755). Optional: a body that draws no links never
   * calls it.
   */
  onLinkTarget?(source: 'hover' | 'focus', target: string | null): void;
  /**
   * The body has put `filePath`'s content on screen. REQUIRED to call (data-model §13, amended in the US3
   * review): after EVERY draw a body calls exactly one of `onDrawn` or `onBodyFailure` — including a body
   * with no headings and no links.
   *
   * Three things wait on it. The chrome scrolls to a followed link's fragment only once the file is drawn,
   * because before then there is no heading to find (FR-090b); a focus that names a fragment does the same;
   * and the failure banner's Try again after `onBodyFailure` remounts the body and resolves from what the
   * remounted body reports. A body that reported neither would leave that Try again waiting forever.
   */
  onDrawn(filePath: string): void;
  /**
   * The body could not draw — its renderer or a chunk it loads failed (044 u8 review). The chrome shows
   * the shared failure banner and, on Try again, remounts the body, so a body must not cache a failed
   * load across mounts.
   */
  onBodyFailure(error: unknown): void;

  /*
   * ── 047 US3 — Markdown section folding (research R3, R6; data-model.md "FoldState"; Principle XI) ──
   *
   * Every prop below is optional: a provider with no headings to fold (today, every provider but
   * Markdown) simply never calls or reads any of them, exactly as `syncLine`/`onTopLineChange` are
   * ignored by a provider with no source lines to follow.
   *
   * PRINCIPLE XI — THE BODY NEVER HOLDS ITS OWN FOLD STATE. `foldState` is the chrome's own copy of
   * what main's fold store holds for this run (R3: `file:<path>` for a parented preview, `panel:<id>`
   * for a standalone one) — read-only as far as the body is concerned. A reader's click on a gutter
   * marker calls `onFoldChange` with the NEXT state (computed from `foldState` plus the toggle, e.g.
   * `core`'s `toggleSection`/`toggleAll`); the chrome relays it to main and gets the SAME state back
   * on the next `foldState` prop once main's broadcast lands — never applied locally first. A body
   * that painted its own guess ahead of that round-trip would be the second original Principle XI
   * forbids the moment main's answer disagreed with it.
   */

  /** This document's current fold state, or `null` before the chrome has one to hand down. */
  foldState?: FoldState | null;
  /** The reader toggled a section or Collapse/Expand All in the gutter or status bar — see above. */
  onFoldChange?(next: FoldState): void;
  /** `editor.previews.providers.markdown.gutter` — whether the fold gutter draws at all (FR-032b). */
  gutter?: boolean;
  /**
   * This render's heading tree (R2), reported after every draw — the SAME call `onDrawn` accompanies,
   * so the outline pop-down (T052/T053) and the chrome's fold/reveal logic follow edits live. An empty
   * array is a real answer (a document with no headings), not an omission.
   */
  onHeadings?(symbols: readonly DocumentSymbol[]): void;
  /**
   * FR-040 — the body hands the chrome a way to reveal one section (expand its collapsed ancestors and
   * itself) and scroll to it, for a link followed, a find match landed on, or a heading jumped to
   * inside a fold. The `onViewStateCapture`/`onTopLineRead` idiom (a registered callback, not a DOM
   * ref) rather than `forwardRef`: this file already reaches every body capability this way, and a
   * capability a provider does not have is simply never registered.
   */
  onRevealSection?(reveal: (slug: string) => void): void;

  /**
   * 047 US6 (T063) — resolve a batch of wikilink targets against this run's document folder and
   * project root, for the unresolved-link styling. A pure passthrough to
   * `window.throng.preview.resolveWikiTargets(panelId, targets)`: unlike `onFollow`/`onFoldChange`
   * there is no chrome-level decision to make, so the chrome supplies nothing but the wired channel.
   * Optional: a provider that draws no wikilinks never calls it.
   */
  resolveWikiTargets?(targets: readonly { path: string; rooted: boolean }[]): Promise<{ resolved: (string | null)[] }>;

  /**
   * 054 — read the Mermaid files this document embeds (`![[x.mmd]]`, `![alt](x.mmd)`), resolved and confined
   * by main against this run's document and project. A passthrough to `window.throng.preview.readEmbeds`.
   * Optional: absent, every embed shows its not-found notice.
   */
  readEmbeds?(refs: readonly string[]): Promise<{ results: PreviewEmbedRead[] }>;

  /**
   * 054 FR-022 (R4) — the reader clicked, or pressed Space on, a task-list checkbox. The body prevents the
   * native toggle and reports the task; the chrome asks main to change the marker in the source, and the
   * box shows its new state only from the re-render that follows. Optional: a provider with no task
   * lists never calls it.
   */
  onToggleTask?(task: TaskToggle): void;

  /**
   * 073 — this panel's own zoom factor (044 FR-034), for a body that lays out in JavaScript (the grid's
   * row heights and column widths) rather than through `--throng-zoom-preview`. Optional: absent reads 1.
   */
  zoom?: number;
  /**
   * 073 FR-046 — the chrome's Open in Editor route (044 FR-015), for a body whose own notice or menu offers it: it
   * goes to the linked editor, or opens or focuses one. Optional: a body that offers no such route never calls it.
   */
  onOpenInEditor?(): void;
  /**
   * 073 FR-024 (T082) — a grid's Copy or Cut stopped at the cell bound: `copied` of `selected` cells went to the
   * clipboard, and `bound` is the most one copy holds. A cut capped so removes nothing. The chrome says so, naming the
   * panel. Absent, the body says nothing.
   */
  onCopyCapped?(copied: number, selected: number, bound: number, verb: 'copy' | 'cut' | 'paste'): void;
  /**
   * v1 review (#732), amending 073 FR-013 and FR-039a — a grid's Wrap, Lock First Row and Lock First Column as its
   * body menus show them: each one's value for this panel and its flip, the same pair the status bar's toggles hold.
   * Absent (or a member absent): the provider has no such toggle, and the menus draw no row.
   */
  gridToggles?: GridViewToggles;
  /**
   * 074 R8 (FR-022, FR-062) — a short sentence about what is drawn, for the status bar's readout slot: an image's
   * pixel size and file size, a PDF's page. `null` clears it. A followed link's target, when there is one, is shown
   * instead. Optional: a body that never calls it shows nothing there.
   */
  onStatusReadout?(text: string | null): void;

  /**
   * 074 R4 — this run's SOURCE bytes, read by main through the preview protocol's own handler (confined, MIME-checked,
   * size-capped): what a binary provider needs when an `<img>` URL is not enough — PDF.js, or a bitmap for Copy
   * Image. With `asset` (a root-relative path), that asset of the run instead, confined as an `<img>` load is. A
   * passthrough to `window.throng.preview.readSource`. Optional: absent, every read is refused.
   */
  readSource?(asset?: string): Promise<{ ok: true; bytes: Uint8Array; mime: string } | { ok: false; status: number }>;
  /**
   * 074 FR-062c — a paged body (PDF) hands the panel its page layout, read and set, and `null` when it unmounts; the
   * body menu draws one checked row per layout from it (every panel action has a menu item, Principle VI).
   */
  registerPageLayout?(control: PageLayoutControl | null): void;
  /**
   * 074 FR-085a — a body that draws its page in a same-origin frame (HTML) hands the panel the element whose
   * selection is the page's — the frame document's body — and `null` when it goes. The panel's Copy, Copy as…,
   * Select All, the copy gesture and the body menu read the selection there instead of in its own body host.
   */
  registerSelectionHost?(host: (() => HTMLElement | null) | null): void;
  /**
   * 074 FR-079, Constitution VI — a body whose headings and anchors live outside the panel's body host (an HTML page's
   * frame) hands the panel how to scroll to a `#fragment` in what it shows, and `null` when it goes. The panel's
   * heading follows (Open Link, a link to the shown file with a fragment) use it instead of looking in its own body
   * host; it answers whether the fragment named anything.
   */
  registerFragmentReveal?(reveal: ((fragment: string) => boolean) | null): void;
}

/** 074 FR-062c — how a paged body lays its pages out: one under another, two to a row, or as many as fit. */
export type PageLayout = 'single' | 'two' | 'wrap';

export interface PageLayoutControl {
  get(): PageLayout;
  set(layout: PageLayout): void;
}

export type PreviewBody = ComponentType<PreviewBodyProps>;

/** 075 FR-060 — what a view's `printable` is told besides the body. */
export interface PrintableContext {
  readonly title: string;
  /** 075 FR-075c — the previewed file's bytes, through the source route; absent where the chrome offers none. */
  readonly readSource?: () => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number }>;
}

export interface PreviewProviderView {
  /** The id of the core descriptor this view draws. */
  id: string;
  /** Loaded on first use (R21), so no provider's body — or its libraries — rides in the eager bundle. */
  load(): Promise<PreviewBody>;
  /** The body menu offers Copy and Select All only when true (FR-035). */
  textSelection: boolean;
  /**
   * 074 FR-086a — `false`: the body has no text to search at all (a picture), so Find is not offered — absent from the
   * body and header menus, its chord consumed. Absent reads `true`.
   */
  findable?: boolean;
  /**
   * FR-035a — the HTML a RICH copy puts on the clipboard, from a clone of the selected part of this
   * provider's body: the provider's own export profile, since only the provider knows what its DOM carries
   * that must not travel. Loaded on first use, like the body. A provider without one copies rich text as
   * its plain text alone.
   */
  exportHtml?(selection: DocumentFragment): Promise<string>;
  /**
   * 075 FR-060 — what Print Preview prints for what `body` shows now. Required when the core descriptor declares
   * `print` (`provider-views.test.ts`); a provider without it cannot print, and Print… says so (FR-062).
   */
  printable?(body: HTMLElement, context: PrintableContext): Promise<PrintableOutput>;
}
