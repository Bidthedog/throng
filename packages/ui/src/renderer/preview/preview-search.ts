/**
 * Find in a preview (047, US1, research.md R1) — the third `SearchController`, beside the editor's
 * and the terminal's. Read-only like the terminal's (no replace: `find-bar.tsx` already gates replace
 * on `panelKind === 'editor'`, so a `'preview'` kind needs no new flag), but over a rendered DOM
 * rather than a CodeMirror document or a terminal's scrollback.
 *
 * ══ THE TEXT MODEL IS REBUILT ON EVERY QUERY, NEVER CACHED ══
 *
 * The body re-renders under this controller's feet on every keystroke elsewhere in the file, and
 * `preview-search-model.ts` has no way to be told "the DOM changed" — so every call that needs fresh
 * matches (`setQuery`, `refresh`) rebuilds the model from the live body first. This is cheap: a walk
 * over already-rendered nodes, not a reparse.
 *
 * ══ THE HIGHLIGHT PAINTER SEAM ══
 *
 * The real painter uses the CSS Custom Highlight API (`CSS.highlights`), which paints without
 * touching the sanitised DOM — no `<mark>` wrapper to disturb `data-source-line` measurement or copy
 * (R1). jsdom has neither the API nor its types, so this file never references the global `Highlight`
 * constructor or `CSS.highlights` by NAME — only through {@link HighlightPainter}, which a component
 * test satisfies with a recording double, and {@link createCssHighlightPainter}, which feature-detects
 * the real thing at runtime instead of asserting it exists at compile time.
 */
import { countOf, indexFrom, NO_MATCHES, seedFrom, stepIndex, type MatchModes, type Match, type SearchCount } from '@throng/core';
import type { BaseSearchController } from '../search/search-controller.js';
import { setPanelRanges } from './highlight-registry.js';
import { scrollNodeIntoView } from './node-reveal.js';
import { buildPreviewTextModel, findPreviewMatches, firstMatch, locate, locateEnd, paintableMatches,
  sourceTextAt, type PreviewTextModel, type TextModelNode } from './preview-search-model.js';
import type { TextSource } from './text-source.js';
import { logExpected } from '@throng/core';

/** The two named highlights this feature paints (R1); colours come from theme tokens in `preview.css`. */
export const PREVIEW_MATCH_HIGHLIGHT = 'throng-preview-match';
export const PREVIEW_CURRENT_MATCH_HIGHLIGHT = 'throng-preview-match-current';

/**
 * The seam over the CSS Custom Highlight API. `current: -1` means "no current match" — paint every
 * match but clear the current-match highlight.
 */
export interface HighlightPainter {
  paint(ranges: Range[], current: number): void;
  clear(): void;
}

/** The production painter (R1), per panel (049 R2) — paints through the shared registry. A runtime with no Custom Highlight API silently paints nothing. */
export function createCssHighlightPainter(panelId: string): HighlightPainter {
  return {
    paint(ranges, current) {
      setPanelRanges(PREVIEW_MATCH_HIGHLIGHT, panelId, ranges);
      const cur = ranges[current];
      setPanelRanges(PREVIEW_CURRENT_MATCH_HIGHLIGHT, panelId, cur ? [cur] : []);
    },
    clear() {
      setPanelRanges(PREVIEW_MATCH_HIGHLIGHT, panelId, []);
      setPanelRanges(PREVIEW_CURRENT_MATCH_HIGHLIGHT, panelId, []);
    },
  };
}

/**
 * One frame of the match-frame layer (047 FR-074, R16): a client rect of a match range, in VIEWPORT
 * coordinates, and whether it belongs to the current match (drawn in `searchMatchCurrentBorder`, the
 * others in `searchMatchBorder`).
 */
export interface MatchFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  current: boolean;
  /**
   * The sides at which a box the text scrolls in cut the frame: the frame stops at that box's edge and draws no border
   * there, as the box would have clipped it. Absent when nothing cut it.
   */
  cut?: { left?: true; top?: true; right?: true; bottom?: true };
}

/**
 * The seam over the frame layer. `::highlight()` accepts no `outline` (R16), so the outline every match
 * carries is drawn as frames in a layer of its own — never in the sanitised content, copy, or find's text model.
 * The controller decides WHICH frames; the painter decides how they reach the screen.
 */
export interface FramePainter {
  paint(frames: MatchFrame[]): void;
  clear(): void;
}

/**
 * The production frame painter: one 1px frame per {@link MatchFrame}, replacing the last paint's, in `layer()` —
 * an element OUTSIDE the body the panel owns (`preview-panel.tsx`), positioned relative to itself. Colours come
 * from theme tokens in `match-frames.css`; nothing here names one.
 */
export function createDomFramePainter(layer: () => HTMLElement | null): FramePainter {
  return {
    paint(frames) {
      const el = layer();
      if (!el) return;
      // The layer sits inside the scrolling body (049 FR-029): its origin moves with the content, as do the
      // frames placed against it, and the body's own overflow clips what is under the header and bars.
      const origin = el.getBoundingClientRect();
      const doc = el.ownerDocument;
      const drawn = frames.map((f) => {
        const frame = doc.createElement('div');
        frame.className = f.current ? 'preview-match-frame preview-match-frame--current' : 'preview-match-frame';
        frame.style.left = `${f.left - origin.left}px`;
        frame.style.top = `${f.top - origin.top}px`;
        frame.style.width = `${f.width}px`;
        frame.style.height = `${f.height}px`;
        if (f.cut?.left) frame.style.borderLeftWidth = '0';
        if (f.cut?.top) frame.style.borderTopWidth = '0';
        if (f.cut?.right) frame.style.borderRightWidth = '0';
        if (f.cut?.bottom) frame.style.borderBottomWidth = '0';
        return frame;
      });
      el.replaceChildren(...drawn);
    },
    clear() {
      const el = layer();
      if (!el) return;
      el.replaceChildren();
    },
  };
}

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/**
 * #851 — whether `range`'s text is drawn on screen. Text laid out but never drawn (`visibility: hidden`) still has client
 * rects, so a frame drawn from them outlined empty space. A runtime without `checkVisibility` (jsdom) counts every range
 * as drawn.
 */
function drawn(range: Range): boolean {
  const node = range.startContainer as Node | undefined;
  const el = node === undefined ? null : node.nodeType === 1 ? (node as Element) : node.parentElement;
  return typeof el?.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true });
}

/**
 * 074 R6d — how a client rect of `range` maps into `panelDoc`'s viewport: `null` when the range is in that document
 * (no mapping), a mapping when it is in a same-origin frame below it, `undefined` when it is in a document no longer
 * framed there (a replaced page). The mapping walks out through each frame: its box, its border, and its scale (the
 * panel's zoom scales an HTML Preview's frame with a transform, FR-083); a rect outside a frame's viewport is not on
 * screen and maps to `null`.
 */
function frameMapping(range: Range, panelDoc: Document): ((rect: DOMRectReadOnly) => Box | null) | null | undefined {
  const doc = (range.startContainer as Node | undefined)?.ownerDocument;
  if (doc === undefined || doc === null || doc === panelDoc) return null;
  const frames: HTMLIFrameElement[] = [];
  for (let at: Document | null = doc; at !== null && at !== panelDoc; ) {
    const frame = at.defaultView?.frameElement as HTMLIFrameElement | null | undefined;
    if (frame === null || frame === undefined) return undefined;
    frames.push(frame);
    at = frame.ownerDocument;
  }
  return (rect) => {
    let box: Box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    for (const frame of frames) {
      if (box.bottom < 0 || box.right < 0 || box.top > frame.clientHeight || box.left > frame.clientWidth) return null;
      const outer = frame.getBoundingClientRect();
      const scale = frame.offsetWidth > 0 && outer.width > 0 ? outer.width / frame.offsetWidth : 1;
      const left = outer.left + (frame.clientLeft + box.left) * scale;
      const top = outer.top + (frame.clientTop + box.top) * scale;
      box = { left, top, right: left + box.width * scale, bottom: top + box.height * scale, width: box.width * scale, height: box.height * scale };
    }
    return box;
  };
}

/** A clip on each axis, in the panel's viewport coordinates; an axis left open is not clipped. */
type Clip = { left: number; right: number; top: number; bottom: number };
const OPEN: Clip = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };

/**
 * A scroller that holds parts of itself still over what scrolls (a grid's column letters and row numbers, its locked first
 * row and column) says how much they cover of its top and left in `data-covered-top` and `data-covered-left`, in CSS
 * pixels; an element inside it that is itself held there, and so is never behind them, carries `data-held="top"` or
 * `"left"`. An outline lies above the content, so one behind a held part is cut as the part hides its text.
 */
function coveredBy(el: Element, side: 'top' | 'left', held: ReadonlySet<string>): number {
  if (held.has(side)) return 0;
  return Number((el as HTMLElement).dataset?.[side === 'top' ? 'coveredTop' : 'coveredLeft'] ?? 0);
}

/**
 * Where the text `el` still shows ends, when the browser has put its ellipsis in place of the rest; `Infinity` when it
 * cuts nothing. The browser lays such a text out twice, whole and cut short, and reports a box for each: the outline of a
 * match the ellipsis stands for was drawn round the ellipsis, or as a sliver after it.
 */
function beforeEllipsis(el: Element, right: number): number {
  if (el.scrollWidth <= el.clientWidth) return Infinity;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  if (typeof range.getClientRects !== 'function') return Infinity;
  const ends = Array.from(range.getClientRects(), (r) => r.right).filter((end) => end <= right);
  return ends.length === 0 ? Infinity : Math.max(...ends);
}

/** What `el` clips its content to, on the axes it clips; `null` when it clips neither. A frame clips to its own box. */
function clipOf(el: Element): Clip | null {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  const framed = el.tagName === 'IFRAME';
  if (!framed && (style === undefined || style.display === 'inline' || style.display === 'contents')) return null;
  const clips = (axis: string | undefined): boolean => axis !== undefined && axis !== '' && axis !== 'visible';
  const clipsX = framed || clips(style?.overflowX);
  const clipsY = framed || clips(style?.overflowY);
  if (!clipsX && !clipsY) return null;
  // The padding box, inside the borders and short of a scrollbar: what the box shows of what it holds. Its client
  // measures are before any transform (the panel's zoom scales an HTML Preview's frame with one), its box after.
  const box = el.getBoundingClientRect();
  const html = el as HTMLElement;
  const scale = html.offsetWidth > 0 && box.width > 0 ? box.width / html.offsetWidth : 1;
  const left = box.left + el.clientLeft * scale;
  const top = box.top + el.clientTop * scale;
  const right = left + el.clientWidth * scale;
  return {
    left: clipsX ? left : -Infinity,
    right: clipsX ? (style?.textOverflow === 'ellipsis' ? Math.min(right, beforeEllipsis(el, right)) : right) : Infinity,
    top: clipsY ? top : -Infinity,
    bottom: clipsY ? top + el.clientHeight * scale : Infinity,
  };
}

/**
 * The part of the panel's viewport `range`'s text can show in: every box between it and `host` that clips it (a PDF's
 * page scroller, a grid's, a code block that scrolls sideways, an HTML Preview's frame), intersected. `OPEN` when none
 * does: the text scrolls with the body, which frames a band beyond its view (`paintFrames`). `cache` holds each box's
 * clip for one paint.
 */
function visibleClip(range: Range, host: HTMLElement, cache: Map<Element, Clip | null>): Clip {
  let node: Node | null = range.startContainer;
  // A range in a same-origin frame is shown through that frame's element in the panel's document.
  for (let doc = node.ownerDocument; doc !== null && doc !== host.ownerDocument; doc = node?.ownerDocument ?? null) {
    node = doc.defaultView?.frameElement ?? null;
    if (node === null) return OPEN;
  }
  let clip = OPEN;
  const held = new Set<string>();
  for (let el = node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null); el !== null && el !== host; el = el.parentElement) {
    let own = cache.get(el);
    if (own === undefined) {
      own = clipOf(el);
      cache.set(el, own);
    }
    const side = (el as HTMLElement).dataset?.held;
    if (side !== undefined) held.add(side);
    if (own === null) continue;
    clip = {
      left: Math.max(clip.left, own.left + coveredBy(el, 'left', held)),
      right: Math.min(clip.right, own.right),
      top: Math.max(clip.top, own.top + coveredBy(el, 'top', held)),
      bottom: Math.min(clip.bottom, own.bottom),
    };
  }
  return clip;
}

const sameBox = (a: MatchFrame, b: MatchFrame): boolean =>
  Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

/** `r` cut to `clip`, with the sides cut; `null` when none of it is inside. */
function cutTo(r: Box, clip: Clip, current: boolean): MatchFrame | null {
  const left = Math.max(r.left, clip.left);
  const top = Math.max(r.top, clip.top);
  const right = Math.min(r.right, clip.right);
  const bottom = Math.min(r.bottom, clip.bottom);
  if (right <= left || bottom <= top) return null;
  // Too thin to hold a letter: the rounding at the edge of a match that is out of sight, drawn as a stray line.
  if (right - left < 3 && right - left < r.right - r.left) return null;
  const frame: MatchFrame = { left, top, width: right - left, height: bottom - top, current };
  const cut: NonNullable<MatchFrame['cut']> = {};
  if (left > r.left) cut.left = true;
  if (top > r.top) cut.top = true;
  if (right < r.right) cut.right = true;
  if (bottom < r.bottom) cut.bottom = true;
  if (Object.keys(cut).length > 0) frame.cut = cut;
  return frame;
}

/**
 * The preview's own `SearchController` —`search/search-controller.ts`'s `PreviewSearchController`
 * (already in the shared `SearchController` union) plus one extra member this file alone calls.
 * Find-only by TYPE — there are no replace methods to gate.
 */
export interface PreviewSearchController extends BaseSearchController {
  readonly panelKind: 'preview';
  /**
   * FR-005 — re-run the ACTIVE query against the body as it stands now, keeping the current match
   * nearest to its old text offset rather than snapping back to the first match. A no-op while no
   * query is active. The chrome calls this from the body's `onDrawn` (T025), so a re-render (an edit
   * in the paired editor, a live update) does not lose the reader's place in their search.
   */
  refresh(): SearchCount;
  /**
   * 047 FR-074 (R16) — the frames must be redrawn from the geometry as it is NOW: the body scrolled, the
   * panel was resized, or a redraw moved the matches. Coalesced to one `requestAnimationFrame`, so any number
   * of triggers in a frame cost one repaint; a no-op while no query is active.
   */
  repaintFrames(): void;
  /**
   * The matches' geometry is moving under the frames (a PDF zooming): `true` takes every frame down and draws none
   * until `false`, which draws them again from the geometry as it is then. The fill follows the text by itself and is
   * left alone. Zooming quickly otherwise left the frames trailing behind the zoom (v1.0.0 manual test, 2026-12-17).
   */
  holdFrames(held: boolean): void;
  /**
   * 049 FR-029 — the body scrolled. The frames scroll with their text and need no work, so this does nothing
   * (reads two numbers) unless the viewport has left the band the frames were drawn for, and then asks for one repaint.
   */
  scrolled(): void;
  /**
   * 049 R4 — bring the CURRENT match into view, re-locating it from its text offset against the body as it is
   * now. The panel finishes a reveal with this: expanding a collapsed section redraws the body, and the node the
   * reveal started from may be gone. A no-op with no current match.
   */
  scrollToCurrent(): void;
  /**
   * Whether the reader searched or stepped while the text was still being read, asked once it is: their match is then
   * brought into view. A document read again behind an open find bar is not that, and keeps the reader's place.
   */
  takeShowWhenRead(): boolean;
  /**
   * 049 FR-013 — the matches currently painted, as text-model offsets in document order. The occurrence tint reads
   * this to leave a range that is a find match to find's own highlight.
   */
  matchRanges(): readonly Match[];
  /**
   * 060 FR-047 — paint `range` (a Find in Files match the preview was opened for) as find paints its current
   * match: the current fill and the current frame, repainted on scroll and resize like any other. It replaces
   * any find session's matches, and the next query or `close` replaces it in turn.
   */
  markRevealed(range: Range): void;
}

export interface PreviewSearchDeps {
  /** The body host to search — read fresh on every call, so a re-render is always picked up. */
  host(): HTMLElement | null;
  painter: HighlightPainter;
  /** 047 FR-074 — where each match's outline is drawn. Omitted: the matches carry their fill alone. */
  frames?: FramePainter;
  /** Test seams for the one repaint frame; default `requestAnimationFrame` / `cancelAnimationFrame`. */
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (handle: number) => void;
  /**
   * FR-040 (T050) — reveal the section containing `node` (expand its collapsed ancestors) BEFORE it is
   * scrolled to. Supplied by the panel. Revealing a COLLAPSED section changes the document's fold
   * state, which only reaches the DOM on the next render — so this returns `true` when it started a
   * reveal, telling the caller to leave the scroll to the panel (which finishes it once the section's
   * blocks are no longer `hidden`) rather than calling `scrollIntoView` on an element still collapsed.
   * A falsy return (including the default, absent, undefined dep) means nothing needed revealing, and
   * this function should scroll immediately — correct for a document with no folds at all.
   */
  revealBeforeScroll?: (node: Node) => boolean | void;
  /** Called after every paint or clear of the matches — the occurrence tint re-evaluates against the new set (049 FR-013). */
  onPaint?: () => void;
}

/** Viewports of margin, each side, that are framed ahead of a scroll (049 FR-029). */
const BAND = 3;

const EMPTY_MODEL: PreviewTextModel = { text: '', entries: [] };

/** Build a `PreviewSearchController` over `deps.host()`'s current content. */
export function createPreviewSearchController(deps: PreviewSearchDeps): PreviewSearchController {
  const { host, painter } = deps;
  const revealBeforeScroll = deps.revealBeforeScroll ?? ((): void => {});

  let term = '';
  let modes: MatchModes = { caseSensitive: false, wholeWord: false };
  let model: PreviewTextModel = EMPTY_MODEL;
  let matches: Match[] = [];
  let current = -1;
  /** The text offset of the current match the last time there was one — see `restore` (049 R1). */
  let lastFrom: number | null = null;
  /** The steps asked for (Next +1, Previous -1) while the text was still being read: taken once the matches are known. */
  let queuedSteps = 0;
  /** The reader searched or stepped while the text was still being read, so its match is to be shown once it is. */
  let showWhenRead = false;
  /** The count the bar shows: none yet while the text is still being read. */
  const counted = (): SearchCount => (model.pending === true ? { ...NO_MATCHES, pending: true } : countOf(matches, current));
  /** Move the current match by `by`, wrapping at both ends, or keep the step until there are matches to move through. */
  const step = (by: 1 | -1): SearchCount => {
    if (model.pending === true) {
      queuedSteps += by;
      showWhenRead = true;
    }
    if (matches.length === 0) return counted();
    current = stepIndex(current, matches.length, by);
    paint();
    revealAndScroll();
    return counted();
  };

  /*
   * #875 — a body with a text source (a virtualised grid) is searched through its data, so a match can be in a text it
   * has not drawn: that match has no range until the body draws it. Each redraw the source reports repaints the
   * matches, and finishes a reveal the controller asked the source for.
   */
  let sourceListeners: (() => void)[] = [];
  /** The current match is in a text a source was asked to reveal; its redraw brings the match into view. */
  let revealPending = false;
  const stopWatchingSources = (): void => {
    for (const off of sourceListeners) off();
    sourceListeners = [];
    revealPending = false;
  };
  const watchSources = (): void => {
    stopWatchingSources();
    const seen = new Set<object>();
    for (const entry of model.entries) {
      if (entry.source === undefined || seen.has(entry.source)) continue;
      seen.add(entry.source);
      sourceListeners.push(entry.source.onDrawn(() => sourceDrawn()));
    }
  };

  /** The source told of the current match, so it is told when there is none. */
  let showing: TextSource | null = null;
  /** Have the current match's source show it within its text, before anything measures where it is. */
  const showCurrent = (): void => {
    const m = matches[current];
    const at = m === undefined ? null : sourceTextAt(model, m.from);
    if (showing !== null && showing !== at?.source) showing.showMatch(null);
    showing = at?.source ?? null;
    if (m !== undefined && at !== null) at.source.showMatch({ index: at.index, from: at.offset, to: at.offset + (m.to - m.from) });
  };

  const runQuery = (): void => {
    const h = host();
    model = h ? buildPreviewTextModel(h as unknown as TextModelNode) : EMPTY_MODEL;
    matches = findPreviewMatches(model, term, modes);
    watchSources();
  };

  /** A range over `m` as the body draws it now; `null` when it is not drawn. */
  const rangeOf = (m: Match, h: HTMLElement): Range | null => {
    const start = locate(model, m.from);
    const end = locateEnd(model, m.to);
    if (!start || !end) return null;
    // 074 R6d — a match in a same-origin frame is a range of the frame's document, painted by its registry.
    const range = ((start.node as unknown as Node).ownerDocument ?? h.ownerDocument).createRange();
    range.setStart(start.node as unknown as Node, start.offset);
    range.setEnd(end.node as unknown as Node, end.offset);
    return range;
  };

  const rangesFor = (ms: Match[]): Range[] => {
    const h = host();
    if (!h) return [];
    const out: Range[] = [];
    for (const m of ms) {
      const range = rangeOf(m, h);
      if (range) out.push(range);
    }
    return out;
  };

  const framePainter = deps.frames;
  const requestFrame = deps.requestFrame ?? ((cb: () => void): number => requestAnimationFrame(cb));
  const cancelFrame = deps.cancelFrame ?? ((handle: number): void => cancelAnimationFrame(handle));
  // The ranges of the last paint, so a scroll or resize re-reads their GEOMETRY without re-walking the body.
  let ranges: Range[] = [];
  /** Which of `ranges` is the current match's, or -1: a match a body has not drawn has no range (#875). */
  let currentRange = -1;
  let frameHandle: number | null = null;
  /** The scroll-content region the last paint framed (049 FR-029); null before the first paint. */
  let band: { left: number; right: number; top: number; bottom: number } | null = null;
  /** The frames are down while the geometry moves (`holdFrames`). */
  let framesHeld = false;

  /**
   * FR-074 — a frame per client rect of each match range still inside the body's viewport. A range with no
   * client rects (its section collapsed, `display: none`) has none; a runtime without `Range.getClientRects`
   * (jsdom) draws none.
   */
  const paintFrames = (): void => {
    if (!framePainter || framesHeld) return;
    const h = host();
    if (!h) return framePainter.clear();
    const view = h.getBoundingClientRect();
    // 049 FR-029 — frames are drawn in the scrolling content, so they move with their text and a scroll costs no
    // script. A match scrolled into view must already have one: a BAND of three viewports each way is framed,
    // and `scrolled()` rebuilds it only when the viewport leaves it.
    const bandX = view.width * BAND;
    const bandY = view.height * BAND;
    band = {
      left: h.scrollLeft - bandX,
      right: h.scrollLeft + h.clientWidth + bandX,
      top: h.scrollTop - bandY,
      bottom: h.scrollTop + h.clientHeight + bandY,
    };
    const out: MatchFrame[] = [];
    const clips = new Map<Element, Clip | null>();
    ranges.forEach((range, i) => {
      if (typeof range.getClientRects !== 'function' || !drawn(range)) return;
      const toPanel = frameMapping(range, h.ownerDocument);
      if (toPanel === undefined) return;
      /*
       * Text in a box that scrolls or clips inside the body (a PDF's pages, a grid, a page in a frame) is framed only
       * where that box shows it, and cut at its edges as the box cuts the text. A frame beyond it sat outside the body's
       * own box as well when the body does not scroll, and the body grew a second scrollbar for it (v1.0.0 manual test,
       * 2026-12-17). That box's scroll repaints the frames (`preview-panel.tsx`), so no band is wanted there.
       */
      const clip = visibleClip(range, h, clips);
      const own = new Set<MatchFrame | undefined>();
      for (const rect of Array.from(range.getClientRects())) {
        const r = toPanel === null ? rect : toPanel(rect);
        if (r === null) continue;
        if (r.right < view.left - bandX || r.left > view.right + bandX || r.bottom < view.top - bandY || r.top > view.bottom + bandY) continue;
        if (clip === OPEN) {
          out.push({ left: r.left, top: r.top, width: r.width, height: r.height, current: i === currentRange });
          continue;
        }
        const frame = cutTo(r, clip, i === currentRange);
        // A text cut by the browser's ellipsis has two boxes for one match (`beforeEllipsis`): one outline, the whole box's.
        const last = out.at(-1);
        if (frame !== null && !(own.has(last) && sameBox(last!, frame))) {
          out.push(frame);
          own.add(frame);
        }
      }
    });
    framePainter.paint(out);
  };

  /*
   * 074 R6d — a match in a same-origin frame is framed from the frame's own viewport rects, so the frames follow
   * that frame's scroll as well as the body's: each frame window the matches are in repaints them as it scrolls.
   */
  const frameWindows = new Set<Window>();
  const onFrameScroll = (): void => repaintFrames();
  const listenToFrames = (): void => {
    const h = host();
    for (const range of ranges) {
      const view = (range.startContainer as Node | undefined)?.ownerDocument?.defaultView ?? null;
      if (view === null || view === h?.ownerDocument.defaultView || frameWindows.has(view)) continue;
      frameWindows.add(view);
      view.addEventListener('scroll', onFrameScroll, { passive: true });
    }
  };
  const stopListeningToFrames = (): void => {
    for (const view of frameWindows) view.removeEventListener('scroll', onFrameScroll);
    frameWindows.clear();
  };

  const repaintFrames = (): void => {
    if (!framePainter || framesHeld || ranges.length === 0 || frameHandle !== null) return;
    frameHandle = requestFrame(() => {
      frameHandle = null;
      paintFrames();
    });
  };

  const paint = (): void => {
    const from = matches[current]?.from;
    if (from !== undefined) lastFrom = from;
    showCurrent();
    const h = host();
    const out: Range[] = [];
    currentRange = -1;
    if (h) {
      // #875 — only the matches the body draws now can have a range: a grid repaints on every scroll step.
      for (const i of paintableMatches(model, matches)) {
        const range = rangeOf(matches[i]!, h);
        if (range === null) continue;
        if (i === current) currentRange = out.length;
        out.push(range);
      }
    }
    ranges = out;
    painter.paint(ranges, currentRange);
    paintFrames();
    if (framePainter) listenToFrames();
    deps.onPaint?.();
  };

  const cancelPendingFrame = (): void => {
    if (frameHandle === null) return;
    cancelFrame(frameHandle);
    frameHandle = null;
  };

  /**
   * FR-040 (reveal), then bring the current match into view — a no-op with no current match. Skips
   * ITS OWN scroll (`scrollNodeIntoView`) when `revealBeforeScroll` reports it started a reveal (T050): the match's
   * element is still `hidden` until the fold state reaches the DOM, and the panel finishes the scroll
   * once it does.
   */
  const revealAndScroll = (askSource = true): void => {
    revealPending = false;
    const m = matches[current];
    if (!m) return;
    const start = locate(model, m.from);
    if (!start) {
      if (askSource) revealInSource(m);
      return;
    }
    const node = start.node as unknown as Node;
    if (revealBeforeScroll(node)) return;
    scrollNodeIntoView(node, rangesFor([m])[0]);
  };

  /** #875 — ask the source of a match its body has not drawn to draw it; `sourceDrawn` finishes the reveal. */
  const revealInSource = (m: Match): void => {
    const at = sourceTextAt(model, m.from);
    if (at === null) return;
    revealPending = true;
    at.source.reveal(at.index);
  };

  /** A source redrew: paint the matches it now draws, and bring the current match into view if it was asked for. */
  const sourceDrawn = (): void => {
    if (matches.length === 0) return;
    // A source that now shows other text (a grid's wrap turned on draws a line break its one-line view marks) is
    // searched again, the current match kept nearest its old offset, as a redraw of the body is.
    if (model.entries.some((e) => e.source !== undefined && e.source.texts() !== e.basis)) {
      const anchor = matches[current]?.from ?? lastFrom ?? 0;
      runQuery();
      current = matches.length === 0 ? -1 : Math.min(indexFrom(matches, anchor), matches.length - 1);
    }
    paint();
    if (!revealPending) return;
    const m = matches[current];
    const source = m === undefined ? undefined : sourceTextAt(model, m.from)?.source;
    if (m !== undefined && source?.awaitingReveal !== undefined) {
      if (!source.awaitingReveal()) {
        revealPending = false;
        return;
      }
      // Another part of the body was drawn first: the match's own is still to come.
      if (locate(model, m.from) === null) return;
    }
    revealPending = false;
    revealAndScroll(false);
  };

  return {
    panelKind: 'preview',

    seedFromSelection(): string {
      const h = host();
      if (!h) return '';
      const sel = h.ownerDocument.defaultView?.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0 && h.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        return seedFrom(sel.toString());
      }
      // 074 R6d — a selection inside a same-origin frame (an HTML Preview's page) is that frame's own.
      for (const frame of h.querySelectorAll('iframe')) {
        let inner: Selection | null | undefined;
        try {
          inner = frame.contentDocument?.getSelection();
        } catch (error) {
          logExpected('preview-search: a frame\'s selection', 'a cross-origin frame is not ours to read', error);
          inner = null;
        }
        if (inner && !inner.isCollapsed && inner.rangeCount > 0) return seedFrom(inner.toString());
      }
      return '';
    },

    setQuery(nextTerm: string, nextModes: MatchModes): SearchCount {
      term = nextTerm;
      modes = nextModes;
      queuedSteps = 0;
      runQuery();
      // The last search's place is not this one's: once the text is read it starts at its own first match.
      showWhenRead = model.pending === true;
      if (showWhenRead) lastFrom = null;
      current = firstMatch(model, matches);
      paint();
      revealAndScroll();
      return counted();
    },

    findNext: () => step(1),

    findPrevious: () => step(-1),

    refresh(): SearchCount {
      if (term.length === 0) return NO_MATCHES;
      // Anchor on the OLD current match's text offset (R1) — never on its index, which a document
      // change can make point at an unrelated match once the count shifts.
      const anchor = matches[current]?.from ?? lastFrom ?? 0;
      runQuery();
      current = matches.length === 0 ? -1 : Math.min(indexFrom(matches, anchor), matches.length - 1);
      if (model.pending !== true) {
        for (; queuedSteps !== 0; queuedSteps -= Math.sign(queuedSteps)) {
          current = stepIndex(current, matches.length, queuedSteps > 0 ? 1 : -1);
        }
      }
      paint();
      return counted();
    },

    /**
     * 049 R1 — re-establish a find session on a REBUILT body. The body may not have drawn yet (it arrives a
     * moment after the panel mounts), in which case the query finds nothing now and `refresh()` — run from
     * `onDrawn` — re-lands on `anchor` once it has. Never scrolls or reveals: the body's restored scroll
     * position stands.
     */
    restore(nextTerm: string, nextModes: MatchModes, anchor: number | null): SearchCount {
      term = nextTerm;
      modes = nextModes;
      lastFrom = anchor;
      queuedSteps = 0;
      showWhenRead = false;
      runQuery();
      current = matches.length === 0 ? -1 : indexFrom(matches, anchor ?? 0);
      paint();
      return counted();
    },

    takeShowWhenRead(): boolean {
      const wanted = showWhenRead;
      showWhenRead = false;
      return wanted;
    },

    currentFrom(): number | null {
      return matches[current]?.from ?? null;
    },

    matchRanges(): readonly Match[] {
      return matches;
    },

    markRevealed(range: Range): void {
      queuedSteps = 0;
      showWhenRead = false;
      term = '';
      matches = [];
      lastFrom = null;
      showCurrent();
      current = 0;
      ranges = [range];
      currentRange = 0;
      stopWatchingSources();
      cancelPendingFrame();
      painter.paint(ranges, currentRange);
      paintFrames();
      deps.onPaint?.();
    },

    scrollToCurrent(): void {
      const m = matches[current];
      const h = host();
      if (!m || !h) return;
      // The body may have been redrawn since the model was built; the offsets still describe the same text.
      model = buildPreviewTextModel(h as unknown as TextModelNode);
      watchSources();
      const start = locate(model, m.from);
      if (!start) return revealInSource(m);
      scrollNodeIntoView(start.node as unknown as Node, rangesFor([m])[0]);
    },

    scrolled(): void {
      const h = host();
      if (!h || band === null) return;
      const inside =
        h.scrollTop >= band.top &&
        h.scrollTop + h.clientHeight <= band.bottom &&
        h.scrollLeft >= band.left &&
        h.scrollLeft + h.clientWidth <= band.right;
      if (!inside) this.repaintFrames();
    },

    repaintFrames,

    holdFrames(held: boolean): void {
      if (held === framesHeld) return;
      framesHeld = held;
      if (held) {
        cancelPendingFrame();
        framePainter?.clear();
      } else {
        repaintFrames();
      }
    },

    close(opts?: { refocus?: boolean }): void {
      queuedSteps = 0;
      showWhenRead = false;
      term = '';
      matches = [];
      current = -1;
      lastFrom = null;
      showCurrent();
      model = EMPTY_MODEL;
      ranges = [];
      currentRange = -1;
      framesHeld = false;
      stopWatchingSources();
      cancelPendingFrame();
      stopListeningToFrames();
      painter.clear();
      framePainter?.clear();
      deps.onPaint?.();
      // Do not pull focus back into a body the reader has already navigated away from.
      if (opts?.refocus !== false) host()?.focus({ preventScroll: true });
    },
  };
}
