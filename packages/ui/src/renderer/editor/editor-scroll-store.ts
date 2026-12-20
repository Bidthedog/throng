/**
 * Per-PANEL top visible source line of each mounted editor view, for the previews beside it (044 FR-113;
 * data-model §14.4, research R23).
 *
 * A parented preview follows its editor's scroll. Main already tells the preview WHICH editor is its parent
 * (`PreviewUpdate.parent.panelId`), but scroll is view state main does not own — the same line
 * `caret-store.ts` draws — so no channel carries it, and the editor view registry (`editor-views.ts`) has no
 * change notification a preview that mounted first could wait on. This store is that notification: the
 * editor writes, the preview reads, and nothing in a preview ever writes a line.
 *
 * 044 FR-121 (round 2) made sync two-way, and the store carries that direction too — as a REQUEST, not a
 * write: a preview asks the editor's registered scroller to move (`requestEditorTopLine`), the editor
 * scrolls, and the line it then publishes is marked `fromSync` so the preview does not relay it back
 * (FR-121g). Each side still owns its own scroll (research R30).
 *
 * ══ PER WINDOW, AND ONLY WHILE A VIEW IS MOUNTED ══
 *
 * Module state, so one per renderer window. An editor publishes when its view registers and on scroll, and
 * forgets itself when the view unmounts. A preview whose parent is shown only in another window, or in a tab
 * not in front, therefore finds nothing and does not follow — the same-window reading recorded under FR-113.
 *
 * ══ 0-BASED, LIKE `data-source-line` ══
 *
 * The Markdown pipeline numbers blocks by 0-based file line; CodeMirror's `doc.lineAt(pos).number` is
 * 1-based. The conversion happens once, in {@link editorTopLine}, so the value stored is the one a preview
 * body compares against its blocks without translation.
 */
import { useSyncExternalStore } from 'react';
import { nonBlankSyncLine } from '@throng/core';

/**
 * An editor panel's top visible source line (0-based), and whether it is where the editor went to FOLLOW
 * a preview (044 FR-121g; data-model §15.1). A preview never relays a `fromSync` value back: it is the
 * echo of its own request.
 */
export interface EditorTopLine {
  line: number;
  fromSync: boolean;
}

/** Scrolls one editor view so `line` (0-based) is at its top — registered by `editor-scroll-relay.ts`. */
export type EditorScroller = (line: number) => void;

const lines = new Map<string, EditorTopLine>();
const scrollers = new Map<string, EditorScroller>();
/** How many lines each editor view's document has — what renumbers a preview's `data-source-line`s. */
const docLines = new Map<string, number>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/**
 * Publish an editor panel's top visible source line (0-based).
 *
 * The same value twice emits nothing, and keeps the snapshot object: the editor publishes once per
 * animation frame while it scrolls, and most of those frames move less than a line. The object is
 * replaced exactly when a field changes, which is what lets `useSyncExternalStore` compare by identity.
 */
export function publishEditorTopLine(panelId: string, line: number, fromSync = false): void {
  const held = lines.get(panelId);
  if (held !== undefined && held.line === line && held.fromSync === fromSync) return;
  lines.set(panelId, { line, fromSync });
  emit();
}

/**
 * 073 FR-033e — the 0-based line at the VERTICAL CENTRE of an editor panel's viewport, published beside its top line.
 * Only the sync MARK reads it (the soft highlight names the place under the middle of the scrolled view); sync itself
 * still keys on the top line. Stored apart from {@link EditorTopLine} so a centre change never replaces that object.
 */
const centres = new Map<string, number | (() => number)>();

export function publishEditorCentreLine(panelId: string, line: number): void {
  centres.set(panelId, line);
}

/**
 * 073 T075 — the editor view registers HOW to read its centre line rather than publishing it each frame. The centre is
 * needed only when a sync mark is published (at most once a frame, and only while Synchronise Scrolling is on), so a view
 * that is scrolled or typed in with no pair pays no layout read for it. The reader is called at that moment.
 */
export function registerEditorCentreReader(panelId: string, read: () => number): () => void {
  centres.set(panelId, read);
  return () => {
    if (centres.get(panelId) === read) centres.delete(panelId);
  };
}

/** The editor panel's centre line (read now, for a registered reader), or `null` when no mounted view of it can say. */
export function editorCentreLineOf(panelId: string): number | null {
  const held = centres.get(panelId);
  return held === undefined ? null : typeof held === 'number' ? held : held();
}

/** The editor panel's top line, or `null` when no mounted view of it has published one in this window. */
export function editorTopLineOf(panelId: string): EditorTopLine | null {
  return lines.get(panelId) ?? null;
}

/**
 * 044 T242 (analysis U2) — publish how many lines the editor panel's document has. The editor publishes its
 * new top line one frame after an edit, but a parented preview draws the edited text only after its update
 * delay; while the two line counts differ, the preview's `data-source-line`s number the OLD text, and the
 * preview holds its side rather than compare numbers from two different documents.
 */
export function publishEditorDocLines(panelId: string, count: number): void {
  if (docLines.get(panelId) === count) return;
  docLines.set(panelId, count);
  emit();
}

/** The editor panel's document line count, or `null` when no mounted view of it has published one here. */
export function editorDocLinesOf(panelId: string): number | null {
  return docLines.get(panelId) ?? null;
}

/** Subscribe a component to ONE editor panel's document line count; `null` panel id reads `null`. */
export function useEditorDocLines(panelId: string | null): number | null {
  return useSyncExternalStore(subscribeEditorTopLine, () => (panelId === null ? null : editorDocLinesOf(panelId)));
}

/** Drop an editor panel's line, its line count and its scroller — its view unmounted. */
export function forgetEditorTopLine(panelId: string): void {
  scrollers.delete(panelId);
  centres.delete(panelId);
  const hadCount = docLines.delete(panelId);
  const hadCaret = carets.delete(panelId);
  if (lines.delete(panelId) || hadCount || hadCaret) emit();
}

/**
 * 044 FR-121 — the request direction. An editor view in this window registers how to scroll itself; the
 * returned function unregisters it, and only it (a view that replaced it keeps its own).
 */
export function registerEditorScroller(panelId: string, scroller: EditorScroller): () => void {
  scrollers.set(panelId, scroller);
  return () => {
    if (scrollers.get(panelId) === scroller) scrollers.delete(panelId);
  };
}

/**
 * Ask the editor panel's view in THIS window to put `line` (0-based) at its top. `false` when this window
 * has no view of that editor — FR-121a's "drives nothing": nothing is queued, and no other window is asked.
 * A view that exists but has not finished placing itself holds the request (the relay's R-E4).
 */
export function requestEditorTopLine(panelId: string, line: number): boolean {
  const scroller = scrollers.get(panelId);
  if (scroller === undefined) return false;
  scroller(line);
  return true;
}

const revealers = new Map<string, EditorScroller>();

/** An editor view in this window registers how to bring a line into view; as {@link registerEditorScroller}. */
export function registerEditorRevealer(panelId: string, reveal: EditorScroller): () => void {
  revealers.set(panelId, reveal);
  return () => {
    if (revealers.get(panelId) === reveal) revealers.delete(panelId);
  };
}

/** Have the editor panel's view in this window show `line` (0-based), scrolling no further than it must. */
export function revealEditorLine(panelId: string, line: number): void {
  revealers.get(panelId)?.(line);
}

/** Subscribe to any editor panel's top line changing. */
export function subscribeEditorTopLine(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Subscribe a component to ONE editor panel's top line; `null` panel id reads `null`.
 *
 * The snapshot is the stored object or `null`; the store replaces the object only when a field changes,
 * so a re-render happens only when this panel's line or its `fromSync` really moved.
 */
export function useEditorTopLine(panelId: string | null): EditorTopLine | null {
  return useSyncExternalStore(subscribeEditorTopLine, () => (panelId === null ? null : editorTopLineOf(panelId)));
}

/** What {@link editorTopLine} reads of an editor view — a real `EditorView` satisfies it unchanged. */
export interface TopLineView {
  scrollDOM: { getBoundingClientRect(): { top: number; left: number } };
  contentDOM: { getBoundingClientRect(): { top: number; left: number } };
  posAtCoords(coords: { x: number; y: number }, precise: false): number | null;
  state: { doc: { readonly lines: number; lineAt(pos: number): { number: number }; line(n: number): { from: number; text: string } } };
}

/**
 * The 0-based source line at the top of `view`'s viewport.
 *
 * `posAtCoords` at the viewport's top-left, not `lineBlockAtHeight`, which answers for a whole logical line
 * and so is wrong inside a wrapped one (`use-editor.ts`'s gutter-toggle note has the measurement). Inset by
 * a pixel on both axes, as that anchor is, and at the CONTENT's left edge rather than the gutter's.
 *
 * The imprecise lookup (`false`), as that anchor uses: the precise one answers `null` for a row outside the
 * rendered viewport, which is exactly where a fast scroll's first frame can land, and publishing "no line"
 * there would throw the preview to the top mid-scroll. CodeMirror types the imprecise call as total; a
 * `null` from it anyway reads as the top of the document rather than a crash on the scroll path.
 */
export function editorTopLine(view: TopLineView): number {
  const top = view.scrollDOM.getBoundingClientRect().top;
  const left = view.contentDOM.getBoundingClientRect().left;
  const pos = view.posAtCoords({ x: left + 1, y: top + 1 }, false);
  return pos === null ? 0 : view.state.doc.lineAt(pos).number - 1;
}

/**
 * 073 FR-033e — the 0-based source line at the vertical centre of `view`'s viewport: the same lookup as
 * {@link editorTopLine}, a half-viewport lower. A view that cannot say how tall it is answers its top line.
 *
 * 081 FR-032 — a blank line there names the next non-blank line instead, or the previous one at the end of the document,
 * so a stop between two paragraphs still highlights a line. A document of blank lines answers the line as it stands.
 */
export function editorCentreLine(view: TopLineView): number {
  const rect = view.scrollDOM.getBoundingClientRect() as { top: number; height?: number };
  const height = rect.height ?? 0;
  if (!(height > 0)) return editorTopLine(view);
  const left = view.contentDOM.getBoundingClientRect().left;
  const pos = view.posAtCoords({ x: left + 1, y: rect.top + height / 2 }, false);
  if (pos === null) return editorTopLine(view);
  const { doc } = view.state;
  const line = doc.lineAt(pos).number - 1;
  return nonBlankSyncLine({ count: doc.lines, text: (n: number) => doc.line(n + 1).text }, line) ?? line;
}

/** What {@link editorCaretOnScreen} reads of an editor view — a real `EditorView` satisfies it unchanged. */
export interface CaretView {
  scrollDOM: { getBoundingClientRect(): { top: number; height?: number } };
  coordsAtPos(pos: number): { top: number; bottom: number } | null;
  state: {
    selection: { main: { head: number } };
    doc: { lineAt(pos: number): { number: number; from: number } };
  };
}

/**
 * #854 — the caret's line (0-based) and the height its first row has in the viewport (0 at the top, 1 at the bottom,
 * to a thousandth), or `null` when the caret is off screen. The caret is on screen while any of its row is inside the
 * viewport. A line whose start is scrolled above the viewport (a long wrapped line) sits at 0.
 */
export function editorCaretOnScreen(view: CaretView): { line: number; ratio: number } | null {
  const box = view.scrollDOM.getBoundingClientRect();
  const height = box.height ?? 0;
  if (!(height > 0)) return null;
  const head = view.state.selection.main.head;
  const caret = view.coordsAtPos(head);
  if (caret === null || caret.bottom <= box.top || caret.top >= box.top + height) return null;
  const line = view.state.doc.lineAt(head);
  const start = line.from === head ? caret : (view.coordsAtPos(line.from) ?? caret);
  const ratio = Math.min(1, Math.max(0, (start.top - box.top) / height));
  return { line: line.number - 1, ratio: Math.round(ratio * 1000) / 1000 };
}

/*
 * 081 FR-032 (R7) — an editor scroll that moved the view without moving its top line: inside a long wrapped line, the
 * centre moves on while the top stays put. The top-line store dedupes that frame away, so the scroll relay reports it
 * here, and only for a scroll the reader made (never the echo of a preview's request), so the preview can still mark
 * the place the scroll stops at. No React state: a listener per panel, called at most once per scroll event.
 */
const scrolled = new Map<string, Set<() => void>>();

/** The editor panel's view scrolled at the reader's hand — `editor-scroll-relay.ts` calls it from its scroll listener. */
export function noteEditorScrolled(panelId: string): void {
  for (const l of scrolled.get(panelId) ?? []) l();
}

/** Be told each time {@link noteEditorScrolled} fires for one editor panel. */
export function subscribeEditorScrolled(panelId: string, listener: () => void): () => void {
  let set = scrolled.get(panelId);
  if (set === undefined) {
    set = new Set();
    scrolled.set(panelId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0 && scrolled.get(panelId) === set) scrolled.delete(panelId);
  };
}

/*
 * A click on a line of an editor, for the preview beside it to flash the line's counterpart. An event, as
 * `noteEditorScrolled` is, not state: a second click on the same line is heard again.
 */
const clicked = new Map<string, Set<(line: number) => void>>();

/** The reader clicked the 0-based `line` of an editor panel — called by `editor-scroll-relay.ts`. */
export function noteEditorClicked(panelId: string, line: number): void {
  for (const l of clicked.get(panelId) ?? []) l(line);
}

/** Be told the line of each click {@link noteEditorClicked} reports for one editor panel. */
export function subscribeEditorClicked(panelId: string, listener: (line: number) => void): () => void {
  let set = clicked.get(panelId);
  if (set === undefined) {
    set = new Set();
    clicked.set(panelId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0 && clicked.get(panelId) === set) clicked.delete(panelId);
  };
}

/*
 * #854 — the editor's caret, for the preview beside it. While the caret is on screen in the editor, its line anchors
 * the preview: the preview draws that line's block at the same height in its own viewport (`ratio`, 0 at the top and 1
 * at the bottom), and keeps it there through edits and saves. `null` once the caret is off screen, and the preview
 * follows the editor's top line instead. `fromSync`, as on {@link EditorTopLine}: the caret moved on screen only
 * because the editor followed a preview, so the preview does not move again for it.
 */
export interface EditorCaret {
  /** The caret's line, 0-based. */
  line: number;
  /** Where the top of that line sits in the editor's viewport: 0 at its top, 1 at its bottom. */
  ratio: number;
  fromSync: boolean;
}

const carets = new Map<string, EditorCaret | null>();

/**
 * Publish an editor panel's caret, or `null` when it is off screen. The same value twice emits nothing and keeps the
 * snapshot object, as {@link publishEditorTopLine} does.
 */
export function publishEditorCaret(panelId: string, caret: EditorCaret | null): void {
  if (carets.has(panelId) && sameCaret(carets.get(panelId)!, caret)) return;
  carets.set(panelId, caret === null ? null : { ...caret });
  emit();
}

function sameCaret(a: EditorCaret | null, b: EditorCaret | null): boolean {
  if (a === null || b === null) return a === b;
  return a.line === b.line && a.ratio === b.ratio && a.fromSync === b.fromSync;
}

/** The editor panel's caret while it is on screen, or `null`: off screen, or no mounted view of it here. */
export function editorCaretOf(panelId: string): EditorCaret | null {
  return carets.get(panelId) ?? null;
}

/** Subscribe a component to ONE editor panel's caret; `null` panel id reads `null`. */
export function useEditorCaret(panelId: string | null): EditorCaret | null {
  return useSyncExternalStore(subscribeEditorTopLine, () => (panelId === null ? null : editorCaretOf(panelId)));
}

/** Test-only: clear all state. */
export function __resetEditorScrollStore(): void {
  carets.clear();
  lines.clear();
  centres.clear();
  scrollers.clear();
  revealers.clear();
  scrolled.clear();
  clicked.clear();
  docLines.clear();
  emit();
}
