/**
 * The PDF provider's body (074 US4, FR-060 – FR-068; research R5).
 *
 * Every page, one after another, in one keyboard-scrollable body. The document's bytes come from main through
 * `readSource` (the preview protocol's own handler: confined, MIME-checked, size-capped — FR-061); PDF.js sits
 * behind `pdf-renderer.ts` and is loaded on first use (FR-065).
 *
 * ══ ON DEMAND ══
 *
 * Each page is a placeholder of its size (page 1's size until its own is known) and is painted only when an
 * IntersectionObserver with a one-viewport margin sees it, so a 500-page PDF paints a handful of pages, not 500
 * (SC-004). A page is painted at the panel's zoom (`--throng-zoom-preview`, FR-034) times the device pixel ratio,
 * and painted AGAIN when the zoom changes, so it is sharp rather than a stretched bitmap (FR-062).
 *
 * ══ SMOOTH (2026-11-20, FR-065a – FR-065c) ══
 *
 * Measured over a 500-page PDF: a steady scroll cost nothing (no long task, no layout shift), but a Fit resize
 * dropped 13 frames in 2.6 s — every width the drag passed through refitted the zoom, and every new zoom cleared and
 * repainted every page in view (175 canvas resets) and rebuilt its text. So:
 * - Nothing paints on the scroll path. A page the scroll brings near is painted once scrolling has been still for
 *   {@link PDF_SCROLL_SETTLE_MS}; a page that leaves before its paint is done has that paint cancelled.
 * - A zoom change — a resize under Fit, a zoom step — resizes every page box at once and lets the drawn bitmap
 *   stretch to it; the pages are drawn sharp once the zoom has been still for {@link PDF_ZOOM_SETTLE_MS}.
 * - A paint draws off screen and swaps the finished bitmap in, so a page never shows blank while it redraws.
 * - A page with nothing drawn yet shows a spinner {@link PDF_PAGE_SPINNER_DELAY_MS} after it comes near, the scroll still
 *   moving or not, in the part of the page the panel shows; it fades in when it is drawn.
 * Every page keeps its placeholder's size throughout, so nothing below it moves while pages paint.
 * - (Maintainer, 2026-11-22) Pages are painted {@link PDF_PAINT_CONCURRENCY} at a time, those nearest the middle of
 *   the view first, the thread handed back between them. PDF.js steps every paint in progress in each animation
 *   frame, so a 400-page PDF side by side and zoomed right out — dozens of pages in view — held the thread for
 *   seconds: menus would not open and panels resized late. A page waiting its turn shows its spinner.
 * - (Maintainer, 2026-11-22) A page's selectable text is laid out only at {@link PDF_TEXT_MIN_ZOOM} and above, and
 *   dropped when the zoom settles below it. Measured on that 400-page PDF at 10%: every page's text layer (thousands
 *   of transformed spans) cost 7.0 s to paint everything with five to eight long tasks of up to 96 ms; without them,
 *   5.3 s and none. Find still lays out every page's text while it holds a query, at any zoom. Below it, the page the
 *   pointer comes over lays its text out, and every painted page does while Caret Selection Mode is on, so a drag or the
 *   caret still selects: a reader reaching for one page costs that page's layer, never a layer per page in view.
 *
 * ══ LINKS ══
 *
 * Drawn here, over the canvas, from what `pdf-renderer.ts` admits: a page inside the document, or an
 * `http:`/`https:`/`mailto:` URL. Both follow on the constitution's one gesture — Ctrl+click, or Ctrl+Enter on a
 * focused link (FR-079's rule, 044 FR-091) — and a plain click does nothing. An external link goes to the chrome
 * through `onFollow`; an internal one scrolls this body to its page. A link's popup and the link popup follow
 * #755: the title names the gesture, the follow modifier swaps the popup to the target, and the link popup names it.
 *
 * ══ VIEW CONTROLS (2026-11-19, FR-062a) ══
 *
 * A toolbar pinned top-left, outside the scrolling pages, carries the controls a picture preview has — Fit, Zoom In,
 * Zoom 100%, Zoom Out — with the fading zoom percentage. Fit fills the panel's width with the widest page. A PDF opens
 * at 100%, or at Fit where that page is wider than the panel (FR-020a). The panel's zoom chords and Ctrl+wheel act on this view, as they do on a
 * drawing that fills its panel (`diagram-zoom.ts`), and a step keeps the point at the centre (or under the pointer)
 * where it is. Any zoom the panel itself still carries multiplies in. From the keyboard the toolbar is one Tab stop
 * (`PdfViewToolbar`), as the picture frame's is.
 *
 * ══ TEXT (2026-11-19, FR-068a) ══
 *
 * Each painted page carries PDF.js's text layer over its canvas — transparent spans the reader can select and copy
 * with the body menu's Copy, Select All or the Copy chord; links stay above it.
 *
 * ══ FIND (FR-086c) ══
 *
 * The panel's one find engine searches the text layers in this body. So that it finds the whole document, not the
 * pages painted so far, every page still without a text layer gets one — text only, no canvas — in idle batches
 * while this panel's find bar holds a query, and the find session is re-run as each batch lands. The match the
 * reader is on is a span in its page's layer, so stepping to it scrolls that page into view, which paints it.
 *
 * ══ PLACE ══
 *
 * The view state is `{ page, offset }` (offset: how far into that page, 0 – 1). A re-render after the file
 * changes on disk keeps the reader at the same page where it still exists, else the last page (FR-064).
 */
import { CARET_BROWSING_ATTR, registerCaretBrowsing } from '../../caret-browsing.js';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { GROUP, moveInTabGroup, useTabGroups } from '../../../common/tab-groups.js';
import { classifyPreviewLink, firstBinding, formatGrouped, formatSetting, linkFollowHint, linkHoverText, logCaught, logExpected, type FieldDescriptor } from '@throng/core';
import { isBoundFollowKey, linkClick, showPlainClickHint } from '../../../links/link-gesture.js';

/** The PDF size limit as Preferences shows it (MB, with its bytes), for the refusal that names it (077 T061). */
const LIMIT_DESCRIPTOR: FieldDescriptor = { key: '', label: '', description: '', group: '', control: 'slider', storedUnit: 'bytes', display: 'MB' };

/**
 * 077 T061 (constitution X, FR-015) — the file grew past the limit between main's size check and this read, or the
 * limit was lowered since. Only the limit is known here; Refresh re-runs main's check, which names the size too.
 */
function overLimitReason(limit: unknown): string {
  return typeof limit === 'number'
    ? `it is over the ${formatSetting(limit, LIMIT_DESCRIPTOR)} preview size limit set in Preferences. Refresh to check it again`
    : 'it is over the preview size limit set in Preferences. Refresh to check it again';
}
import type { PageLayout, PreviewBodyProps } from '../../provider-view.js';
import { PreviewBodyBanner } from '../../preview-banner-slot.js';
import { PAGE_LAYOUT_ROWS } from '../../content-menu.js';
import { nextLinkSlot, type LinkSlot } from './pdf-link-tab.js';
import { IconButton } from '../../../common/icon-button.js';
import { Spinner, useDelayedFlag } from '../../../common/loading.js';
import { RESIZE_SETTLE_MS } from '../../resize-freeze.js';
import { useKeybindings } from '../../../config/config-store.js';
import { zoomPercent, zoomTitles } from '../../zoom-titles.js';
import { usePlaceReset } from '../../place-reset.js';
import { panelOwnView, recordRememberedView, rememberedViewOf, setPanelOwnView } from '../../remembered-view-store.js';
import { ZoomIndicator } from '../../../workspace/zoom-indicator.js';
import { DIAGRAM_MAX_SCALE, DIAGRAM_MIN_SCALE, ZOOM_STEP } from '../../diagram/diagram-frame.js';
import {
  DIAGRAM_FILLS_PANEL_ATTR,
  DIAGRAM_ZOOM_KEY_ATTR,
  diagramZoomKey,
  registerDiagramZoom,
  type DiagramZoomAction,
  type DiagramZoomPoint,
} from '../../diagram/diagram-zoom.js';
import { registerNodeScroller } from '../../node-reveal.js';
import { getPanelSearch } from '../../../search/search-controller.js';
import type { PreviewSearchController } from '../../preview-search.js';
import { isFindShowingOn, updateCount, useFindSession } from '../../../search/search-store.js';
import { textLayerRunning } from './text-layer-guard.js';
import { openPdf, type PdfDocument, type PdfLink, type PdfPage } from './pdf-renderer.js';
import { previewLinkDestination, previewLinkHoverText, stripBidiControls } from '../../link-dom.js';
import { HELD_TITLE } from '../../../common/title-tooltips.js';
import { trackInputModality, type InputModality } from '../../../common/input-modality.js';
import { primaryModifierLabel } from '../../../config/host-modifiers.js';
import { GoToDialog } from '../../../navigate/go-to-dialog.js';
import './pdf.css';

/** The space either side of a page and between two in a row (`pdf.css`): Fit leaves it clear. */
const PAGE_GAP_PX = 12;

/** FR-062a / FR-062c — the view: Fit (the widest page, or two side by side, across the panel), or a zoom. */
type PdfView = { mode: 'fit' } | { mode: 'zoom'; scale: number } | { mode: 'open' };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** A link's address as a reader recognises it: percent escapes decoded where they decode, no bidi control left (#755). */
function displayUrl(url: string): string {
  let shown = url.trim();
  try {
    shown = decodeURI(shown);
  } catch (error) {
    logExpected('pdf-body: decode a link address for display', 'the PDF may carry a malformed percent-escape; the address is shown as written', error);
  }
  return stripBidiControls(shown);
}

/**
 * FR-062a / FR-062d — the least Fit goes to. Not the zoom steps' floor (`DIAGRAM_MIN_SCALE`, 10%): a panel narrower
 * than a tenth of a page plus its gutter is ordinary (five panels in a 1024px window left one 58px wide, macOS CI
 * 2026-11-20), and Fit held there scrolled sideways in the panel it was meant to fit. This only keeps a page drawable.
 */
const FIT_MIN_SCALE = 0.01;

/**
 * FR-065a — how long scrolling must be still before the pages it brought near are painted: under the gap between two
 * wheel notches or two key repeats (about 30 – 60 ms), a scroll in progress never paints; a reader who stops sees the
 * pages start drawing within a tenth of a second.
 */
export const PDF_SCROLL_SETTLE_MS = 100;

/** FR-065b — how long the zoom must be still before the pages are drawn sharp at it: the panel's own resize settle. */
export const PDF_ZOOM_SETTLE_MS = RESIZE_SETTLE_MS;

/**
 * FR-065c — how long a page may be near the view with nothing drawn before its spinner shows. A page of text
 * draws well inside it, so a reader who steps to a page sees no spinner flash; one who keeps scrolling, or a page that
 * takes longer (a scan, a dense drawing), gets a spinner and never a blank page.
 */
export const PDF_PAGE_SPINNER_DELAY_MS = 150;

/** How many pages paint at once (maintainer, 2026-11-22): enough to keep the view filling, few enough that each frame stays short. */
export const PDF_PAINT_CONCURRENCY = 2;

/** The least zoom a painted page's selectable text is laid out at: below it the text is too small to select. */
export const PDF_TEXT_MIN_ZOOM = 0.5;

/** FR-065c — the spinner in a page that has nothing drawn yet, shown only once the delay has passed. */
function PageSpinner({ panelId, page }: { panelId: string; page: number }): ReactElement | null {
  const show = useDelayedFlag(PDF_PAGE_SPINNER_DELAY_MS);
  if (!show) return null;
  return (
    <div className="preview-pdf__page-loading" data-testid={`pdf-page-loading-${panelId}-${page}`}>
      <div className="preview-pdf__page-loading-view">
        <Spinner label={`Loading page ${formatGrouped(page)}`} />
      </div>
    </div>
  );
}

/** The toolbar's class, which the Tab loop reads it by. */
const TOOLBAR_CLASS = 'preview-pdf__toolbar';

/**
 * The view toolbar: one Tab stop in Panel Body Mode, walked with Left and Right (wrapping, a disabled button skipped),
 * the button last used the stop next time. Its own component so the group's observer starts with the toolbar, which is
 * drawn only once the document has opened. The window's section root runs the tab groups as well; the toolbar keeps
 * its own so they hold wherever the view is drawn, and a key the window already moved arrives default-prevented, which
 * `moveInTabGroup` leaves alone. Only buttons are members: a text box put in the row would stay a Tab stop of its own
 * and keep its Left and Right for its caret.
 */
function PdfViewToolbar({ panelId, children }: { panelId: string; children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  useTabGroups(ref);
  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>): void => {
    if (ref.current) moveInTabGroup(e, ref.current);
  }, []);
  return (
    <div ref={ref} className={TOOLBAR_CLASS} role="toolbar" aria-label="PDF view" {...{ [GROUP]: `pdf-view-${panelId}` }} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

/** FR-086c — pages whose text is laid out for Find in one idle moment. */
const TEXT_BATCH_PAGES = 4;

type IdleHandle = { idle: number } | { timer: ReturnType<typeof setTimeout> };

/** Run `cb` when the renderer is idle; a runtime without `requestIdleCallback` (jsdom) runs it on the next task. */
function whenIdle(cb: () => void): IdleHandle {
  return typeof requestIdleCallback === 'function' ? { idle: requestIdleCallback(cb, { timeout: 500 }) } : { timer: setTimeout(cb, 0) };
}

function cancelIdle(handle: IdleHandle): void {
  if ('idle' in handle) cancelIdleCallback(handle.idle);
  else clearTimeout(handle.timer);
}

/** This panel's preview find engine (`preview-search.ts`), or `null` while the panel has none. */
function previewEngine(panelId: string): PreviewSearchController | null {
  const controller = getPanelSearch(panelId);
  return controller?.panelKind === 'preview' && 'refresh' in controller ? (controller as PreviewSearchController) : null;
}

/** What a reader's place in a PDF is (FR-064). */
export interface PdfViewState {
  page: number;
  offset: number;
}

const ZOOM_VAR = '--throng-zoom-preview';

function isViewState(v: unknown): v is PdfViewState {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as PdfViewState).page === 'number' &&
    typeof (v as PdfViewState).offset === 'number'
  );
}

/** The nearest ancestor that carries the panel's zoom in its own style, and that zoom. */
function zoomHost(el: Element | null): HTMLElement | null {
  for (let at = el?.parentElement ?? null; at !== null; at = at.parentElement) {
    if (at.style.getPropertyValue(ZOOM_VAR) !== '') return at;
  }
  return null;
}

function zoomOf(host: HTMLElement | null): number {
  const value = Number.parseFloat(host?.style.getPropertyValue(ZOOM_VAR) ?? '');
  return Number.isFinite(value) && value > 0 ? value : 1;
}

type Loaded =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: string }
  | { kind: 'ready'; doc: PdfDocument; size: { width: number; height: number } };

export function PdfBody({
  panelId,
  content,
  filePath,
  projectRoot,
  initialViewState,
  navigationSeq,
  onViewStateCapture,
  onFollow,
  onLinkMenu,
  onLinkTarget,
  linkWording,
  providerSettings,
  onDrawn,
  onBodyFailure,
  onStatusReadout,
  readSource,
  registerGoTo,
  registerPageLayout,
  registerSelectionHost,
  registerFragmentReveal,
}: PreviewBodyProps): ReactElement {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  /** FR-062c — one page under another, two to a row, or as many as fit the panel's width. */
  // 082 FR-178 — the view this panel chose for this file, else (setting on) the one last chosen in any PDF preview, else the shipped one.
  const memoryKey = `${panelId}:${filePath}`;
  const remembering = providerSettings.rememberView !== false;
  const startView = useRef(panelOwnView(memoryKey) ?? (remembering ? rememberedViewOf('pdf') : undefined));
  const [layout, setLayout] = useState<PageLayout>(startView.current?.layout ?? 'single');
  /** Whatever zoom the panel itself carries (044 FR-034); the view's own scale multiplies it. */
  const [panelZoom, setPanelZoom] = useState(1);
  /** FR-020a — a PDF opens at 100%, or Fit where its widest page is wider than the panel, until the reader zooms. */
  const [view, setView] = useState<PdfView>(() =>
    startView.current?.fit === true
      ? { mode: 'fit' }
      : startView.current?.scale !== undefined
        ? { mode: 'zoom', scale: startView.current.scale }
        : { mode: 'open' },
  );
  // A view the panel opened in is not a change of the user's: only a later Fit, zoom or page layout is recorded.
  const openedIn = useRef({ view, layout });
  useEffect(() => {
    if (view === openedIn.current.view && layout === openedIn.current.layout) return;
    const next = {
      layout,
      ...(view.mode === 'fit' ? { fit: true } : view.mode === 'zoom' ? { fit: false, scale: view.scale } : {}),
    };
    setPanelOwnView(memoryKey, next);
    if (remembering) recordRememberedView('pdf', next);
  }, [view, layout, memoryKey, remembering]);
  const [width, setWidth] = useState(0);
  const [zoomCue, setZoomCue] = useState(0);
  const [current, setCurrent] = useState(1);
  /** Each page's own size once known, and its links once painted. */
  const [sizes, setSizes] = useState<Record<number, { width: number; height: number }>>({});
  const [links, setLinks] = useState<Record<number, readonly PdfLink[]>>({});
  const linksRef = useRef(links);
  linksRef.current = links;
  /** Links read for Tab from pages not drawn yet, by page. */
  const linkCache = useRef(new Map<number, readonly PdfLink[]>());
  /** The link Tab is waiting to focus once its page's links are drawn. */
  const pendingLink = useRef<LinkSlot | null>(null);
  const tabbing = useRef(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  // 083 slice 1 row 13 — F7's caret runs through the pages' text layers.
  useEffect(() => registerCaretBrowsing(panelId, () => scrollerRef.current), [panelId]);
  // 074 FR-068a — the PDF's text layers are the page's text: the panel's Select All and Ctrl+A select within the
  // pages, as an HTML page's do (FR-085a), never the whole window.
  useEffect(() => {
    if (registerSelectionHost === undefined) return undefined;
    registerSelectionHost(() => scrollerRef.current);
    return () => registerSelectionHost(null);
  }, [registerSelectionHost]);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const visible = useRef(new Set<number>());
  const painted = useRef(new Map<number, number>());
  /** Each page's text layer in progress, cancelled when the page is painted again. */
  const textLayers = useRef(new Map<number, () => void>());
  /** FR-086c — the pages whose text layer has been laid out, painted or not. */
  const textBuilt = useRef(new Set<number>());
  /** FR-065a — each page's paint in progress, cancelled when the page leaves or is painted again. */
  const paints = useRef(new Map<number, AbortController>());
  /** FR-065c — the pages whose canvas holds a drawing, at any scale. */
  const drawn = useRef(new Set<number>());
  /** 082 FR-069 — the engine's page for each page painted, so its data can be released when the page leaves. */
  const enginePages = useRef(new Map<number, PdfPage>());
  /** FR-065c — the pages being drawn for the first time: each shows a spinner once the delay has passed. */
  const [drawing, setDrawing] = useState<ReadonlySet<number>>(() => new Set());
  const lastScrollAt = useRef(Number.NEGATIVE_INFINITY);
  const lastZoomAt = useRef(Number.NEGATIVE_INFINITY);
  const paintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The pages waiting to paint, nearest the middle of the view first, and how many are painting now. */
  const queue = useRef<number[]>([]);
  const running = useRef(0);
  /** The page the pointer was last over: below {@link PDF_TEXT_MIN_ZOOM} its text is laid out for the reader to select. */
  const pointerPage = useRef<number | null>(null);
  /** Whether Caret Selection Mode is on in this body: below the least readable zoom every painted page lays its text out. */
  const caretOn = useRef(false);

  /*
   * FR-062a (amended 2026-11-19) — Fit FILLS the panel's width with the widest known page, enlarging a page narrower
   * than the panel; in Two Pages (FR-062c) it fills it with two of them side by side. Side by Side fits one page across,
   * as Single Page does, and wraps however many fit at any other zoom.
   */
  const widest = Math.max(
    loaded.kind === 'ready' ? loaded.size.width : 0,
    ...Object.values(sizes).map((s) => s.width),
  );
  const columns = layout === 'two' ? 2 : 1;
  const fitScale =
    width > 0 && widest > 0
      ? clamp((width - PAGE_GAP_PX * (columns + 1)) / (widest * columns), FIT_MIN_SCALE, DIAGRAM_MAX_SCALE)
      : 1;
  const viewScale = view.mode === 'fit' ? fitScale : view.mode === 'open' ? Math.min(1, fitScale) : view.scale;
  const zoom = viewScale * panelZoom;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const viewScaleRef = useRef(viewScale);
  viewScaleRef.current = viewScale;
  /** Where a zoom step leaves the scroll: the content point under (`px`, `py`) stays there. */
  const pendingScroll = useRef<{ ratio: number; px: number; py: number } | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  /** Where to put the reader once the next document is laid out. */
  const restoreTo = useRef<PdfViewState | null>(isViewState(initialViewState) ? initialViewState : null);
  /** The file and navigation the document on screen was loaded for: what tells a navigation from a reload of the same file. */
  const drawnFor = useRef({ file: filePath, seq: navigationSeq });
  /** The latest place the chrome handed over for the entry being shown (a history step's own), read by the load below. */
  const entryPlace = useRef(initialViewState);
  entryPlace.current = initialViewState;
  const fileRef = useRef(filePath);
  fileRef.current = filePath;
  const navigationRef = useRef(navigationSeq);
  navigationRef.current = navigationSeq;

  const latest = useRef({ onDrawn, onBodyFailure, onStatusReadout, readSource, onFollow, onLinkMenu, onLinkTarget, providerSettings });
  latest.current = { onDrawn, onBodyFailure, onStatusReadout, readSource, onFollow, onLinkMenu, onLinkTarget, providerSettings };
  // #755 — a link this body drew under the pointer or the focus goes with it, and its removal sends no leave or blur.
  const clearLinkTargets = useCallback((): void => {
    latest.current.onLinkTarget?.('hover', null);
    latest.current.onLinkTarget?.('focus', null);
  }, []);
  useEffect(() => clearLinkTargets, [clearLinkTargets]);
  // #755 — a link a click focused is the pointer's, so the popup fades when the pointer leaves it.
  const modality = useRef<InputModality | null>(null);
  useEffect(() => {
    const tracked = trackInputModality(document);
    modality.current = tracked;
    return () => tracked.stop();
  }, []);

  // FR-064 — the reader's place, as the chrome reads it when it leaves this entry.
  const capture = useCallback((): PdfViewState => {
    const page = currentRef.current;
    const scroller = scrollerRef.current;
    const el = pageEls.current.get(page);
    let offset = 0;
    // The page is the one across the middle of the view, so its top can be below the view's own: the offset is then
    // negative. Held at 0 it put that page's top at the top of the view, and every refresh moved the reader down.
    if (scroller !== null && el !== undefined && el.offsetHeight > 0) offset = (scroller.scrollTop - el.offsetTop) / el.offsetHeight;
    return { page, offset };
  }, []);
  useEffect(() => {
    onViewStateCapture(capture);
  }, [onViewStateCapture, capture]);

  // 082 FR-184 — the file this preview already shows, opened again from the explorer, opens as a new file: at its top.
  usePlaceReset(panelId, () => {
    setCurrent(1);
    const scroller = scrollerRef.current;
    if (scroller !== null) scroller.scrollTop = 0;
  });

  // The panel's zoom: read from the panel root's own style, and followed as it changes.
  useEffect(() => {
    const host = zoomHost(scrollerRef.current);
    setPanelZoom(zoomOf(host));
    if (host === null) return undefined;
    const observer = new MutationObserver(() => setPanelZoom(zoomOf(host)));
    observer.observe(host, { attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, []);

  // FR-062a — the body's width, for Fit.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null) return undefined;
    // The scroller keeps a stable scrollbar gutter (`pdf.css`), so a vertical scrollbar coming and going never
    // changes this width — measured, it did, and Fit flipped between two scales every frame (2026-11-19).
    const measure = (): void => setWidth(scroller.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  // FR-062a — the controls, the chords and Ctrl+wheel. A step keeps the content under `at` (the pointer, or the
  // centre of the view) where it is.
  const cue = useCallback((): void => setZoomCue((c) => c + 1), []);
  const onFit = useCallback((): void => {
    setView({ mode: 'fit' });
    cue();
  }, [cue]);
  const onZoomActual = useCallback((): void => {
    setView({ mode: 'zoom', scale: 1 });
    cue();
  }, [cue]);
  const zoomAbout = useCallback(
    (factor: number, at?: { x: number; y: number }): void => {
      const scroller = scrollerRef.current;
      const from = viewScaleRef.current;
      // A Fit below the steps' floor stays where it is on a step out, rather than jumping up to the floor.
      const next = clamp(from * factor, Math.min(DIAGRAM_MIN_SCALE, from), DIAGRAM_MAX_SCALE);
      if (scroller !== null) {
        pendingScroll.current = {
          ratio: next / from,
          px: at?.x ?? scroller.clientWidth / 2,
          py: at?.y ?? scroller.clientHeight / 2,
        };
      }
      setView({ mode: 'zoom', scale: next });
      cue();
    },
    [cue],
  );
  useLayoutEffect(() => {
    const pending = pendingScroll.current;
    const scroller = scrollerRef.current;
    if (pending === null || scroller === null) return;
    pendingScroll.current = null;
    scroller.scrollLeft = Math.max(0, (scroller.scrollLeft + pending.px) * pending.ratio - pending.px);
    scroller.scrollTop = Math.max(0, (scroller.scrollTop + pending.py) * pending.ratio - pending.py);
  }, [zoom]);

  // The panel's zoom chords and Ctrl+wheel zoom this view, as they zoom a drawing that fills its panel.
  const keybindings = useKeybindings();
  // The key bound to `preview.followLink`: named in each link's hint, and answered by this body's links.
  const followKey = firstBinding(keybindings, 'preview.followLink') ?? null;
  const titles = useMemo(() => zoomTitles(keybindings, 'Fit page width', 'actual'), [keybindings]);
  const zoomKey = diagramZoomKey(panelId, 'pdf');
  useEffect(
    () =>
      registerDiagramZoom(zoomKey, (action: DiagramZoomAction, at?: DiagramZoomPoint): void => {
        // The reset is the view the document opened in (FR-020a, 2026-11-20): 100% unless the pages are wider.
        if (action === 'reset') {
          setView({ mode: 'open' });
          cue();
          return;
        }
        const rect = at === undefined ? undefined : scrollerRef.current?.getBoundingClientRect();
        const point =
          at !== undefined && rect !== undefined && at.clientX >= rect.left && at.clientX <= rect.right && at.clientY >= rect.top && at.clientY <= rect.bottom
            ? { x: at.clientX - rect.left, y: at.clientY - rect.top }
            : undefined;
        zoomAbout(action === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP, point);
      }),
    [zoomKey, zoomAbout, cue],
  );

  // Load the document: on mount, and whenever main hands a new revision of the source.
  const url = content.kind === 'resource' ? content.url : '';
  useEffect(() => {
    let cancelled = false;
    let opened: PdfDocument | null = null;
    // 082 FR-184 — the place belongs to a history entry for ONE file, never to the panel. A navigation (another file, or a
    // fresh open) shows its file from the top, or from the place its history entry recorded (a Back or Forward step carries it);
    // the place the reader had in the file being left goes with that file. A reload of the SAME file (it changed on disk, or was
    // renamed in place: no navigation) keeps the reader where they are (FR-064).
    const was = drawnFor.current;
    drawnFor.current = { file: fileRef.current, seq: navigationRef.current };
    const navigated =
      fileRef.current !== was.file ? navigationRef.current === undefined || navigationRef.current !== was.seq : navigationRef.current !== was.seq;
    if (navigated) restoreTo.current = isViewState(entryPlace.current) ? entryPlace.current : null;
    else if (loaded.kind === 'ready') restoreTo.current = capture();
    void (async () => {
      const read = (await latest.current.readSource?.()) ?? { ok: false as const, status: 404 };
      if (cancelled) return;
      if (!read.ok) {
        setLoaded({ kind: 'failed', reason: read.status === 413 ? overLimitReason(latest.current.providerSettings.maxFileBytes) : 'it could not be read' });
        return;
      }
      const result = await openPdf(read.bytes);
      if (cancelled) {
        if (result.ok) result.doc.destroy();
        return;
      }
      if (!result.ok) {
        setLoaded({ kind: 'failed', reason: result.reason });
        return;
      }
      opened = result.doc;
      const first = result.doc.pageCount > 0 ? await result.doc.page(1) : null;
      if (cancelled) return;
      for (const controller of paints.current.values()) controller.abort();
      paints.current.clear();
      painted.current.clear();
      visible.current.clear();
      /*
       * The old document's text goes with it. The pages stay mounted through a reload, so a text layer, or text held for
       * Find, would stay in the page until that page's layer was laid out again: Find's refresh on this draw found the
       * old document's matches, and in a long document went on finding them while its pages were laid out a few at a
       * time (v1.0.0 manual test, 2026-12-17). The engine's pages belong to the old document too.
       */
      for (const cancel of textLayers.current.values()) cancel();
      textLayers.current.clear();
      for (const el of pageEls.current.values()) {
        const text = el.querySelector<HTMLElement>('.preview-pdf__text');
        if (text === null) continue;
        text.replaceChildren();
        delete text.dataset.findOnly;
      }
      textBuilt.current.clear();
      enginePages.current.clear();
      drawn.current.clear();
      setDrawing(new Set());
      // Read again now: the reader may have scrolled since the reload began.
      const kept = !navigated && pageEls.current.size > 0;
      if (kept) restoreTo.current = capture();
      // A reload keeps the sizes its pages had until each is drawn again. Taken for the first page's size meanwhile, a page
      // of another size above the reader changed height twice, and moved what they were reading.
      setSizes((s) => {
        const next = kept ? { ...s } : {};
        return first === null ? next : { ...next, 1: { width: first.width, height: first.height } };
      });
      setLinks({});
      linkCache.current.clear();
      pendingLink.current = null;
      // The old document's links go with it, and their removal sends no leave or blur.
      clearLinkTargets();
      setLoaded({ kind: 'ready', doc: result.doc, size: first === null ? { width: 612, height: 792 } : first });
    })().catch((error: unknown) => {
      // The chrome shows the shared failure banner for it (data-model §13); logged here, where it was caught.
      logCaught('pdf-body: open the document', error);
      if (!cancelled) latest.current.onBodyFailure(error);
    });
    return () => {
      cancelled = true;
      opened?.destroy();
    };
    // `loaded` and `capture` are read for the reload's place only; the source revision is what reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // Where the reader is put once a document has been laid out. Keyed by the DOCUMENT, never by the file's path: a path that
  // changes while the old document is still on screen would spend the place on it, and the new document would open at the top
  // (082 FR-184 found this: a Back step's own place was lost, and a rename lost the reader's).
  useEffect(() => {
    if (loaded.kind !== 'ready') return;
    const target = restoreTo.current;
    restoreTo.current = null;
    const page = target === null ? 1 : Math.min(Math.max(1, Math.round(target.page)), loaded.doc.pageCount);
    setCurrent(page);
    if (target === null) {
      // A file with no place to come back to starts at its top, whatever the last one left the scroller at.
      if (scrollerRef.current !== null) scrollerRef.current.scrollTop = 0;
    } else {
      // FR-064 — back to the same point of the page, not only its top: `offset` is the fraction of the page above
      // the scroller's top edge, as `capture` measured it.
      const el = pageEls.current.get(page);
      const scroller = scrollerRef.current;
      if (el !== undefined && scroller !== null && el.offsetHeight > 0) {
        scroller.scrollTop = el.offsetTop + target.offset * el.offsetHeight;
      } else el?.scrollIntoView({ block: 'start' });
    }
  }, [loaded]);

  // Report every draw (provider-view.ts): the laid-out document, or the one notice.
  useEffect(() => {
    if (loaded.kind === 'loading') return;
    latest.current.onDrawn(filePath);
  }, [loaded, filePath]);

  // FR-062 — "Page n of m", digit-grouped, and the zoom the pages are shown at (2026-11-20), as the indicator shows it.
  useEffect(() => {
    if (loaded.kind !== 'ready') {
      latest.current.onStatusReadout?.(null);
      return;
    }
    const page = `Page ${formatGrouped(current)} of ${formatGrouped(loaded.doc.pageCount)}`;
    // Before the panel is measured only a chosen zoom is known: Fit and the opening view read its width.
    latest.current.onStatusReadout?.(view.mode === 'zoom' || width > 0 ? `${page} · ${zoomPercent(zoom)}` : page);
  }, [loaded, current, zoom, width, view.mode]);
  useEffect(() => () => latest.current.onStatusReadout?.(null), []);

  /*
   * FR-086c — this panel's find session, its bar up or hidden behind another active panel: a document regenerated
   * meanwhile is searched as it loads, and the matches are there when the panel is active again. A text layer laid out under it replaces the spans its
   * matches were found in, so the session is re-run (once per task, however many layers landed) to find them again
   * and paint them over the new spans. A session that had no current match and now has one scrolls to it, while its bar is up.
   */
  const findSession = useFindSession(panelId);
  const hasQuery = (findSession?.term.length ?? 0) > 0;
  const hasQueryRef = useRef(hasQuery);
  hasQueryRef.current = hasQuery;
  const findRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * #851 — the page Find was asked to bring a match into view on while that page's text was only held for Find, or null.
   * Held text has no place on the page, so the page itself was brought into view; once its layer is laid out the match
   * has one, and is brought into view then. The reader scrolling first takes the request back.
   */
  const revealOnLayout = useRef<number | null>(null);
  const scheduleFindRefresh = useCallback((): void => {
    if (!hasQueryRef.current || findRefreshTimer.current !== null) return;
    findRefreshTimer.current = setTimeout(() => {
      findRefreshTimer.current = null;
      const engine = previewEngine(panelId);
      if (engine === null || !hasQueryRef.current) return;
      const before = engine.currentFrom();
      updateCount(panelId, engine.refresh());
      const waiting = revealOnLayout.current;
      const laidOut =
        waiting !== null &&
        textBuilt.current.has(waiting) &&
        pageEls.current.get(waiting)?.querySelector<HTMLElement>('.preview-pdf__text')?.dataset.findOnly === undefined;
      if (laidOut) revealOnLayout.current = null;
      if ((before === null || laidOut) && isFindShowingOn(panelId) && engine.currentFrom() !== null) engine.scrollToCurrent();
    }, 0);
  }, [panelId]);
  // #851 — Find brings a match on a page whose text is held for it into view by its page, and again once the page has
  // laid its text out (above). A match on a laid-out page is left to the default, which centres the match itself.
  useEffect(() => {
    const root = scrollerRef.current;
    if (root === null) return undefined;
    const unregister = registerNodeScroller(root, (node) => {
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      const pageEl = el?.closest<HTMLElement>('.preview-pdf__text[data-find-only]')?.closest<HTMLElement>('[data-pdf-page]');
      if (pageEl == null || !root.contains(pageEl)) {
        revealOnLayout.current = null;
        return false;
      }
      revealOnLayout.current = Number(pageEl.dataset.pdfPage);
      pageEl.scrollIntoView({ block: 'start' });
      return true;
    });
    const readerMoved = (): void => {
      revealOnLayout.current = null;
    };
    root.addEventListener('wheel', readerMoved, { passive: true });
    root.addEventListener('pointerdown', readerMoved);
    root.addEventListener('keydown', readerMoved);
    return () => {
      unregister();
      root.removeEventListener('wheel', readerMoved);
      root.removeEventListener('pointerdown', readerMoved);
      root.removeEventListener('keydown', readerMoved);
    };
  }, []);
  useEffect(
    () => () => {
      if (findRefreshTimer.current !== null) clearTimeout(findRefreshTimer.current);
    },
    [],
  );

  const setPageDrawing = useCallback((n: number, on: boolean): void => {
    setDrawing((d) => {
      if (d.has(n) === on) return d;
      const next = new Set(d);
      if (on) next.add(n);
      else next.delete(n);
      return next;
    });
  }, []);

  /** FR-065a — stop page `n`'s paint in progress; it is painted again when it next comes near. */
  const cancelPaint = useCallback(
    (n: number): void => {
      const queued = queue.current.indexOf(n);
      if (queued >= 0) {
        queue.current.splice(queued, 1);
        if (!paints.current.has(n)) setPageDrawing(n, false);
      }
      const controller = paints.current.get(n);
      if (controller === undefined) return;
      controller.abort();
      paints.current.delete(n);
      painted.current.delete(n);
      setPageDrawing(n, false);
    },
    [setPageDrawing],
  );

  /**
   * 082 FR-069 (T294) — hold page `n`'s text for Find as ONE text node, in place of its layer of positioned spans. Find
   * reads rendered text and not geometry, and the model joins text nodes without separators, so what it finds is the same;
   * the page lays its layer out again when it is painted, and the held text is hidden until then.
   */
  const holdTextForFind = useCallback((n: number): void => {
    const el = pageEls.current.get(n)?.querySelector<HTMLElement>('.preview-pdf__text');
    // A layer still streaming into the container would append spans beside the held text and be counted twice: it is held
    // once the stream has ended (the paint's own end calls this again).
    if (el == null || textLayerRunning(el)) return;
    const held = el.textContent ?? '';
    textLayers.current.get(n)?.();
    textLayers.current.delete(n);
    el.replaceChildren(document.createTextNode(held));
    el.dataset.findOnly = '';
    // #851 — the matches on the spans just replaced are found again in the held text, so no outline stays behind.
    scheduleFindRefresh();
  }, [scheduleFindRefresh]);

  /**
   * 082 FR-069 — page `n` has moved beyond the paint margin: its drawing, its text layer and the engine's data for it
   * go, so what the preview holds depends on the pages near the view, not the pages visited. It is painted again, at its
   * size, when it returns. While Find has a term its text layer stays: Find walks the pages' text.
   */
  const releasePage = useCallback((n: number): void => {
    const el = pageEls.current.get(n);
    const canvas = el?.querySelector('canvas');
    if (canvas) {
      delete canvas.dataset.drawn;
      canvas.width = 0;
      canvas.height = 0;
    }
    drawn.current.delete(n);
    painted.current.delete(n);
    if (!hasQueryRef.current) {
      textLayers.current.get(n)?.();
      textLayers.current.delete(n);
      el?.querySelector('.preview-pdf__text')?.replaceChildren();
      textBuilt.current.delete(n);
    } else if (textBuilt.current.has(n)) {
      holdTextForFind(n);
    }
    const page = enginePages.current.get(n);
    enginePages.current.delete(n);
    page?.release?.();
  }, [holdTextForFind]);

  /** Whether the reader is reaching for page `n`'s text below the least readable zoom: the pointer is over it, or the caret is on. */
  const textWanted = (n: number): boolean => caretOn.current || pointerPage.current === n;

  /** Paint page `n` at the current zoom, unless it already is. Settles when the paint ends, however it ends. */
  const startPaint = useCallback(
    (n: number): Promise<void> => {
      if (loaded.kind !== 'ready') return Promise.resolve();
      const scale = zoomRef.current;
      if (painted.current.get(n) === scale) return Promise.resolve();
      painted.current.set(n, scale);
      paints.current.get(n)?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      paints.current.set(n, controller);
      // FR-065c — a page with a drawing keeps it while it redraws; only a page with nothing on it waits visibly.
      if (!drawn.current.has(n)) setPageDrawing(n, true);
      const doc = loaded.doc;
      return doc
        .page(n)
        .then(async (page: PdfPage) => {
          if (signal.aborted) return;
          enginePages.current.set(n, page);
          setSizes((s) => (s[n]?.width === page.width && s[n]?.height === page.height ? s : { ...s, [n]: { width: page.width, height: page.height } }));
          const pageEl = pageEls.current.get(n);
          const canvas = pageEl?.querySelector('canvas');
          if (canvas) await page.render(canvas, scale, window.devicePixelRatio || 1, signal);
          if (signal.aborted) return;
          if (paints.current.get(n) === controller) paints.current.delete(n);
          drawn.current.add(n);
          // The first drawing on an empty canvas fades in (`pdf.css`); a redraw finds the mark there and swaps in place.
          canvas?.toggleAttribute('data-drawn', true);
          setPageDrawing(n, false);
          // FR-068a — the selectable text, at the scale just painted; a layer still building for an older one stops.
          const text = pageEl?.querySelector<HTMLElement>('.preview-pdf__text');
          // Below the least readable zoom no layer is drawn for reading, but a held query still needs one that Find can
          // frame and scroll to, as Find's own build laid it out before the text was held; and the page the pointer is
          // over, or every page while the caret is on, needs one to select.
          if (text && painted.current.get(n) === scale && (scale >= PDF_TEXT_MIN_ZOOM || hasQueryRef.current || textWanted(n))) {
            textLayers.current.get(n)?.();
            delete text.dataset.findOnly;
            textLayers.current.set(n, await page.renderText(text, scale));
            textBuilt.current.add(n);
            // The page left the margin while its layer streamed: hold it now the stream has ended.
            if (hasQueryRef.current && !visible.current.has(n)) holdTextForFind(n);
            scheduleFindRefresh();
          }
          const found = await page.links();
          setLinks((l) => (l[n] === undefined && found.length === 0 ? l : { ...l, [n]: found }));
        })
        .catch((error: unknown) => {
          // A paint cancelled because the page left, or was painted again, is not a failure.
          if (signal.aborted) return;
          if (paints.current.get(n) === controller) paints.current.delete(n);
          painted.current.delete(n);
          setPageDrawing(n, false);
          logCaught('pdf-body: paint a page', error);
        });
    },
    [loaded, scheduleFindRefresh, setPageDrawing, holdTextForFind],
  );

  /** Start the queued paints, up to {@link PDF_PAINT_CONCURRENCY} at once; each that ends hands the thread back first. */
  const pumpRef = useRef<() => void>(() => {});
  const pump = useCallback((): void => {
    while (running.current < PDF_PAINT_CONCURRENCY && queue.current.length > 0) {
      const n = queue.current.shift()!;
      if (!visible.current.has(n) || painted.current.get(n) === zoomRef.current) continue;
      running.current += 1;
      void startPaint(n).finally(() => {
        running.current -= 1;
        setTimeout(() => pumpRef.current(), 0);
      });
    }
  }, [startPaint]);
  pumpRef.current = pump;

  /** Queue page `n` to paint at the current zoom; one with nothing drawn shows its spinner while it waits. */
  const paint = useCallback(
    (n: number): void => {
      if (loaded.kind !== 'ready' || painted.current.get(n) === zoomRef.current) return;
      if (!queue.current.includes(n)) queue.current.push(n);
      if (!drawn.current.has(n)) setPageDrawing(n, true);
      pump();
    },
    [loaded, pump, setPageDrawing],
  );
  /*
   * #853 — the settle timer outlives the render that armed it, and re-arms itself while the scroll goes on. Through a
   * reload it would paint from the document it was armed for, which the reload destroyed: each paint failed and left its
   * page blank. It paints through this ref, so it draws from the document on screen when it fires.
   */
  const paintRef = useRef(paint);
  paintRef.current = paint;

  /*
   * FR-065a / FR-065b — paint the pages near the view once scrolling has been still. While the zoom is still moving
   * (a resize under Fit), only a page with nothing on it is painted; the rest stretch until the zoom settles.
   */
  const schedulePaints = useCallback((): void => {
    if (paintTimer.current !== null) return;
    const flush = (): void => {
      const now = performance.now();
      const scrolling = now - lastScrollAt.current < PDF_SCROLL_SETTLE_MS;
      if (scrolling) {
        paintTimer.current = setTimeout(flush, lastScrollAt.current + PDF_SCROLL_SETTLE_MS - now);
        return;
      }
      paintTimer.current = null;
      const zoomSettled = now - lastZoomAt.current >= PDF_ZOOM_SETTLE_MS;
      // Nearest the middle of the view first; pages that have left since they were queued are dropped.
      const scroller = scrollerRef.current;
      const middle = scroller === null ? 0 : scroller.scrollTop + scroller.clientHeight / 2;
      const distance = (n: number): number => {
        const el = pageEls.current.get(n);
        return el === undefined ? Number.POSITIVE_INFINITY : Math.abs(el.offsetTop + el.offsetHeight / 2 - middle);
      };
      queue.current = [];
      const wanted = [...visible.current].filter((n) => zoomSettled || !painted.current.has(n)).sort((a, b) => distance(a) - distance(b) || a - b);
      for (const n of wanted) paintRef.current(n);
    };
    paintTimer.current = setTimeout(flush, Math.max(0, lastScrollAt.current + PDF_SCROLL_SETTLE_MS - performance.now()));
  }, []);
  useEffect(
    () => () => {
      if (paintTimer.current !== null) clearTimeout(paintTimer.current);
      paintTimer.current = null;
      for (const controller of paints.current.values()) controller.abort();
      paints.current.clear();
      queue.current = [];
    },
    [],
  );

/** Whether page `n`'s paint lays out its text: painted, at a zoom the text is laid out at. */
  const paintLaysText = (n: number): boolean => (painted.current.get(n) ?? 0) >= PDF_TEXT_MIN_ZOOM;

  // FR-086c — while there is a query, every page still without text gets its text layer (no canvas), a few pages per
  // idle moment so typing and scrolling stay responsive; the find session re-runs as each batch lands.
  useEffect(() => {
    if (loaded.kind !== 'ready' || !hasQuery) return undefined;
    const doc = loaded.doc;
    const pending = Array.from({ length: doc.pageCount }, (_, i) => i + 1).filter((n) => !textBuilt.current.has(n));
    if (pending.length === 0) return undefined;
    let cancelled = false;
    let handle: IdleHandle | null = null;
    const buildText = async (n: number): Promise<void> => {
      if (textBuilt.current.has(n) || paintLaysText(n)) return;
      const page = await doc.page(n);
      const text = pageEls.current.get(n)?.querySelector<HTMLElement>('.preview-pdf__text');
      // A page painted meanwhile lays its own text out, at the scale it was painted.
      if (cancelled || text == null || textBuilt.current.has(n) || paintLaysText(n)) return;
      const cancel = await page.renderText(text, zoomRef.current);
      if (!textLayers.current.has(n)) textLayers.current.set(n, cancel);
      textBuilt.current.add(n);
      // Beyond the margin the layer is not kept: Find holds the page's text as one node.
      if (!visible.current.has(n)) holdTextForFind(n);
      // 082 FR-069: Find reads the text layer's spans, not the engine's page, so a page laid out only for Find gives the
      // engine's data back at once. A page the view holds (painted or near) keeps its own, and releases it on leaving.
      if (!enginePages.current.has(n)) page.release?.();
    };
    const step = (): void => {
      handle = null;
      const batch = pending.splice(0, TEXT_BATCH_PAGES);
      void Promise.all(batch.map((n) => buildText(n)))
        .catch((error: unknown) => logCaught('pdf-body: lay out a page’s text for Find', error))
        .then(() => {
          if (cancelled) return;
          scheduleFindRefresh();
          if (pending.length > 0) handle = whenIdle(step);
        });
    };
    handle = whenIdle(step);
    return () => {
      cancelled = true;
      if (handle !== null) cancelIdle(handle);
    };
  }, [loaded, hasQuery, scheduleFindRefresh, holdTextForFind]);

  // FR-065 — pages near the viewport are painted; the rest stay placeholders.
  useEffect(() => {
    if (loaded.kind !== 'ready') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const n = Number((entry.target as HTMLElement).dataset.pdfPage);
          if (entry.isIntersecting) {
            visible.current.add(n);
            // It waits from now, not from when the scroll is still and its paint is queued.
            if (!drawn.current.has(n)) setPageDrawing(n, true);
            schedulePaints();
          } else {
            visible.current.delete(n);
            cancelPaint(n);
            setPageDrawing(n, false);
            releasePage(n);
          }
        }
      },
      { root: scrollerRef.current, rootMargin: '100% 0px' },
    );
    for (const el of pageEls.current.values()) observer.observe(el);
    return () => observer.disconnect();
  }, [loaded, schedulePaints, cancelPaint, releasePage, setPageDrawing]);

  /** Every page's selectable text, gone: too small to select at this zoom, and costly in every frame (FR-065a). */
  const dropTextLayers = useCallback((): void => {
    for (const cancel of textLayers.current.values()) cancel();
    textLayers.current.clear();
    for (const n of textBuilt.current) pageEls.current.get(n)?.querySelector('.preview-pdf__text')?.replaceChildren();
    textBuilt.current.clear();
    scheduleFindRefresh();
  }, [scheduleFindRefresh]);

  /*
   * Below the least readable zoom a reader can still drag across a page or move the caret into it, and with no layer
   * there was nothing to select. The page they reach for lays its text out at the scale it was painted: the page the
   * pointer comes over, or every painted page while Caret Selection Mode is on. A page still painting lays it out when
   * its paint ends. Scrolling at a small zoom still lays out none, which is what the threshold is for.
   */
  const layTextFor = useCallback(
    (n: number): void => {
      const page = enginePages.current.get(n);
      const scale = painted.current.get(n);
      const text = pageEls.current.get(n)?.querySelector<HTMLElement>('.preview-pdf__text');
      if (page === undefined || scale === undefined || text == null) return;
      if (paints.current.has(n) || textLayerRunning(text) || (textBuilt.current.has(n) && text.dataset.findOnly === undefined)) return;
      delete text.dataset.findOnly;
      void page
        .renderText(text, scale)
        .then((cancel) => {
          textLayers.current.set(n, cancel);
          textBuilt.current.add(n);
          scheduleFindRefresh();
        })
        .catch((error: unknown) => logCaught('pdf-body: lay out a page’s text for selection', error));
    },
    [scheduleFindRefresh],
  );

  const onPagesPointerOver = useCallback(
    (e: PointerEvent<HTMLElement>): void => {
      const pageEl = (e.target as Element).closest<HTMLElement>('[data-pdf-page]');
      const n = pageEl === null ? null : Number(pageEl.dataset.pdfPage);
      if (n === pointerPage.current) return;
      pointerPage.current = n;
      if (n !== null && zoomRef.current < PDF_TEXT_MIN_ZOOM) layTextFor(n);
    },
    [layTextFor],
  );

  // Caret Selection Mode marks the body's root (`caret-browsing.ts`); while it is on, the painted pages lay their text
  // out at any zoom so the caret has text to move through. Turning it off keeps the layers, and the selection in them.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (loaded.kind !== 'ready' || scroller === null) return undefined;
    const sync = (): void => {
      const on = scroller.hasAttribute(CARET_BROWSING_ATTR);
      if (on === caretOn.current) return;
      caretOn.current = on;
      if (on && zoomRef.current < PDF_TEXT_MIN_ZOOM) for (const n of visible.current) layTextFor(n);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(scroller, { attributes: true, attributeFilter: [CARET_BROWSING_ATTR] });
    return () => observer.disconnect();
  }, [loaded, layTextFor]);

  // 082 FR-069 (T307) — the query cleared: the text held only for Find on pages beyond the paint margin goes, at any zoom.
  // A page in view keeps its own layer, which is the reader's selection and copy and is not marked find-only.
  useEffect(() => {
    if (hasQuery) return;
    for (const [n, el] of pageEls.current) {
      const held = el.querySelector<HTMLElement>('.preview-pdf__text[data-find-only]');
      if (held === null || visible.current.has(n)) continue;
      held.replaceChildren();
      delete held.dataset.findOnly;
      textBuilt.current.delete(n);
    }
  }, [hasQuery]);

  // A text layer still building when the body goes stops there.
  useEffect(
    () => () => {
      for (const cancel of textLayers.current.values()) cancel();
      textLayers.current.clear();
    },
    [],
  );

  // FR-062 / FR-065b — a zoom change repaints the pages in view at the new scale, once the zoom has been still.
  /*
   * Find's match frames are drawn from the geometry of one moment and do not follow a zoom: zooming in and out quickly
   * left them behind it (v1.0.0 manual test, 2026-12-17). They go before the first frame at the new zoom is shown and
   * come back, drawn where the matches are, once the zoom has been still. The fill follows the text by itself.
   */
  const zoomShown = useRef(zoom);
  useLayoutEffect(() => {
    lastZoomAt.current = performance.now();
    if (zoomShown.current === zoom) return;
    zoomShown.current = zoom;
    previewEngine(panelId)?.holdFrames(true);
  }, [zoom, panelId]);
  useEffect(() => {
    const timer = setTimeout(() => previewEngine(panelId)?.holdFrames(false), PDF_ZOOM_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [zoom, panelId]);
  // A body that goes mid-zoom (another file in the panel) leaves the panel's frames drawn.
  useEffect(() => () => previewEngine(panelId)?.holdFrames(false), [panelId]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (zoomRef.current < PDF_TEXT_MIN_ZOOM && !hasQueryRef.current && !caretOn.current) dropTextLayers();
      schedulePaints();
    }, PDF_ZOOM_SETTLE_MS);
    return () => clearTimeout(timer);
    // On the query too: the text Find laid out below the least readable zoom goes once there is nothing to find (074 T086).
  }, [zoom, hasQuery, schedulePaints, dropTextLayers]);

  // The page whose row starts last above the middle of the view is the current page — the first of that row, where a
  // row holds several (FR-062c).
  const onScroll = useCallback((): void => {
    // FR-065a — a scroll in progress paints nothing.
    lastScrollAt.current = performance.now();
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const middle = scroller.scrollTop + scroller.clientHeight / 2;
    let page = 1;
    let top = Number.NEGATIVE_INFINITY;
    for (const [n, el] of pageEls.current) {
      if (el.offsetTop > middle) continue;
      if (el.offsetTop > top || (el.offsetTop === top && n < page)) {
        top = el.offsetTop;
        page = n;
      }
    }
    if (page !== currentRef.current) setCurrent(page);
  }, []);

  // FR-062c — the layout, for the body menu's rows; a change keeps the current page in view.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const keepPage = useRef<number | null>(null);
  const changeLayout = useCallback((next: PageLayout): void => {
    if (next === layoutRef.current) return;
    keepPage.current = currentRef.current;
    setLayout(next);
  }, []);
  useLayoutEffect(() => {
    const page = keepPage.current;
    keepPage.current = null;
    if (page !== null) pageEls.current.get(page)?.scrollIntoView({ block: 'start' });
  }, [layout, zoom]);
  useEffect(() => {
    registerPageLayout?.({ get: () => layoutRef.current, set: changeLayout });
    return () => registerPageLayout?.(null);
  }, [registerPageLayout, changeLayout]);

  // 074 T083 — the panel's heading follows (Open Link on a page link) go to the page a `page=N` fragment names.
  const goToPageRef = useRef<(page: number) => void>(() => undefined);
  useEffect(() => {
    if (registerFragmentReveal === undefined) return undefined;
    registerFragmentReveal((fragment) => {
      const match = /^page[=-](\d+)$/i.exec(fragment.trim());
      if (match === null) return false;
      goToPageRef.current(Number(match[1]));
      return true;
    });
    return () => registerFragmentReveal(null);
  }, [registerFragmentReveal]);

  const goToPage = useCallback((page: number): void => {
    pageEls.current.get(page)?.scrollIntoView({ block: 'start' });
    setCurrent(page);
  }, []);
  goToPageRef.current = goToPage;

  // FR-062b — Go to Page: the panel opens it (Ctrl+G, the menus) once there are pages to go to.
  const [goToOpen, setGoToOpen] = useState(false);
  const ready = loaded.kind === 'ready';
  useEffect(() => {
    if (!ready) return undefined;
    registerGoTo?.(() => setGoToOpen(true));
    return () => registerGoTo?.(null);
  }, [ready, registerGoTo]);
  // The link Tab found on a page whose links had not been drawn: focused once they are.
  useEffect(() => {
    const slot = pendingLink.current;
    if (slot === null) return;
    const anchor = pageEls.current.get(slot.page)?.querySelectorAll<HTMLElement>('.preview-pdf__link')[slot.index];
    if (anchor === undefined) return;
    pendingLink.current = null;
    anchor.focus({ preventScroll: true });
    anchor.scrollIntoView({ block: 'nearest' });
  }, [links]);

  const onGoToDismiss = useCallback((): void => setGoToOpen(false), []);
  const onGoToClosed = useCallback((): void => scrollerRef.current?.focus({ preventScroll: true }), []);

  /** A link to an address, classified as every preview classifies one (044 FR-090). */
  const previewLinkOf = (url: string) => classifyPreviewLink(url, { docPath: filePath, projectRoot });
  const follow = (link: PdfLink): void => {
    if (link.target.kind === 'page') {
      goToPage(link.target.page);
      return;
    }
    latest.current.onFollow(previewLinkOf(link.target.url));
  };
  /**
   * 074 convergence T060, T083 — Constitution VI: the panel's menu over a link offers Open Link and Copy Link to
   * Clipboard. A link to an address is reported as that address; a link to a page of this PDF as the fragment
   * `#page=N` (the PDF open parameter), whose Open Link the panel follows through the reveal registered below.
   */
  const onLinkContextMenu = (link: PdfLink) => (e: MouseEvent<HTMLAnchorElement>): void => {
    const report = latest.current.onLinkMenu;
    if (!report) return;
    e.preventDefault();
    e.stopPropagation();
    const point = { x: e.clientX, y: e.clientY };
    if (link.target.kind === 'url') report(previewLinkOf(link.target.url), point);
    else report({ kind: 'heading', fragment: `page=${link.target.page}` }, point);
  };
  /**
   * #755 — a link's popup and link popup, as every preview draws them. The title says how to follow it, with
   * the platform's modifier and the key bound to `preview.followLink`, which this body's own key handler answers; the
   * held title and the link popup name the target: the address, or `Page N` for a page of this PDF.
   */
  const linkHover = (link: PdfLink): { title: string; target: string } | null => {
    const chord = primaryModifierLabel();
    const enterKey = followKey;
    if (link.target.kind === 'page') {
      return { title: linkFollowHint({ kind: 'page' }, chord, enterKey), target: `Page ${formatGrouped(link.target.page)}` };
    }
    const classified = previewLinkOf(link.target.url);
    if (classified.kind === 'inert') return null;
    return {
      title: linkFollowHint(previewLinkDestination(classified, linkWording), chord, enterKey),
      target: displayUrl(link.target.url),
    };
  };
  /**
   * #755 — the link under the pointer, or holding keyboard focus, names its target in the panel's link popup;
   * leaving it clears. A focus a click gave the link is not reported, as Markdown's press never focuses one.
   */
  const reportLinkTarget = (source: 'hover' | 'focus', target: string | null): void => {
    if (source === 'focus' && target !== null && modality.current?.pointer() === true) return;
    latest.current.onLinkTarget?.(source, target);
  };
  /** The plain-click hint's words for a link: FR-168's, as every surface words where a link goes. */
  const plainHintText = (link: PdfLink): string => {
    const chord = primaryModifierLabel();
    if (link.target.kind === 'page') return linkHoverText({ kind: 'page' }, chord);
    return previewLinkHoverText(previewLinkOf(link.target.url), chord, linkWording ?? {});
  };
  // Constitution VI, *Every link acts the same* (`links/link-gesture.ts`): a plain click shows the hint; Ctrl+click
  // (Cmd on macOS) or the key bound to `preview.followLink` follows.
  const onLinkClick = (link: PdfLink) => (e: MouseEvent<HTMLAnchorElement>): void => {
    e.preventDefault();
    const anchor = e.currentTarget;
    linkClick(e, {
      follow: () => follow(link),
      hint: () => showPlainClickHint(plainHintText(link), { x: e.clientX, y: e.clientY }, panelId, anchor),
    });
  };
  const onLinkKey = (link: PdfLink) => (e: KeyboardEvent<HTMLAnchorElement>): void => {
    if (e.key === 'Enter') e.preventDefault(); // a plain Enter on a link navigates nothing
    if (isBoundFollowKey(e, followKey)) follow(link);
  };

  const pageCount = loaded.kind === 'ready' ? loaded.doc.pageCount : 0;

  /*
   * Tab through the links reaches every link in the document, not only those on the pages drawn so far: past the last
   * drawn link it finds the next page with links, loading their rectangles if the page is not drawn yet, draws them
   * and focuses the link, which scrolls it into view. Shift+Tab goes back the same way. Past the last link, Tab wraps
   * to the view toolbar's one stop, as Tab does everywhere in Panel Body Mode.
   */
  const anchorAt = (slot: LinkSlot): HTMLElement | null =>
    pageEls.current.get(slot.page)?.querySelectorAll<HTMLElement>('.preview-pdf__link')[slot.index] ?? null;
  const focusLink = (slot: LinkSlot): boolean => {
    const anchor = anchorAt(slot);
    if (anchor === null) return false;
    anchor.focus({ preventScroll: true });
    anchor.scrollIntoView({ block: 'nearest' });
    return true;
  };
  const loadLinks = async (n: number): Promise<readonly PdfLink[]> => {
    const held = linkCache.current.get(n);
    if (held !== undefined) return held;
    if (loaded.kind !== 'ready') return [];
    const drawnPage = enginePages.current.get(n);
    const page = drawnPage ?? (await loaded.doc.page(n));
    const found = await page.links();
    if (drawnPage === undefined) page.release?.();
    linkCache.current.set(n, found);
    return found;
  };
  /** The toolbar's one Tab stop: the button last used, else its first enabled one (`tab-groups.ts` keeps it). */
  const toolbarStop = (): HTMLElement | null => {
    const toolbar = scrollerRef.current?.parentElement?.querySelector<HTMLElement>(`.${TOOLBAR_CLASS}`);
    const buttons = Array.from(toolbar?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    return buttons.find((b) => b.tabIndex === 0) ?? buttons[0] ?? null;
  };
  const goToSlot = (slot: LinkSlot): void => {
    if (focusLink(slot)) return;
    // Not drawn yet: draw the page's links now, and focus the one wanted once they are in the page.
    pendingLink.current = slot;
    const found = linkCache.current.get(slot.page) ?? [];
    setLinks((l) => (l[slot.page] !== undefined ? l : { ...l, [slot.page]: found }));
  };
  /**
   * The loop Tab walks in the PDF: the toolbar (one stop), then every link in the document in reading order, then the
   * toolbar again; Shift+Tab the other way. With no links, the pages themselves stand in for them.
   */
  const onViewKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || loaded.kind !== 'ready') return;
    const step = e.shiftKey ? -1 : 1;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const stop = toolbarStop();
    const anchor = target?.closest<HTMLElement>('.preview-pdf__link') ?? null;
    const pageCount = loaded.doc.pageCount;
    const known = (n: number): readonly PdfLink[] | undefined => linksRef.current[n] ?? linkCache.current.get(n);
    // Where the search starts, and where focus goes when the search finds no link.
    let search: () => Promise<LinkSlot | null>;
    let none: () => HTMLElement | null | undefined;
    if (anchor !== null) {
      const pageEl = anchor.closest<HTMLElement>('[data-pdf-page]');
      const from = {
        page: Number(pageEl?.dataset.pdfPage),
        index: Array.from(pageEl?.querySelectorAll('.preview-pdf__link') ?? []).indexOf(anchor),
      };
      search = () => nextLinkSlot(from, step, pageCount, known, loadLinks);
      none = () => stop ?? scrollerRef.current;
    } else if (target === scrollerRef.current) {
      if (step === -1) {
        // Back from the pages: the toolbar, on the button last used.
        if (stop === null) return;
        e.preventDefault();
        stop.focus({ preventScroll: true });
        return;
      }
      search = () => nextLinkSlot({ page: currentRef.current, index: -1 }, 1, pageCount, known, loadLinks);
      none = () => stop ?? scrollerRef.current;
    } else if (target?.closest(`.${TOOLBAR_CLASS}`) && target.matches('button')) {
      // Out of the toolbar, from whichever button: the document's first link, or (Shift+Tab) its last.
      search = async () => {
        if (step === 1) return nextLinkSlot({ page: 1, index: -1 }, 1, pageCount, known, loadLinks);
        const last = known(pageCount) ?? (await loadLinks(pageCount));
        return nextLinkSlot({ page: pageCount, index: last.length }, -1, pageCount, known, loadLinks);
      };
      none = () => scrollerRef.current;
    } else return;
    e.preventDefault();
    // One look-ahead at a time: a Tab held down waits for the link it is already finding.
    if (tabbing.current) return;
    tabbing.current = true;
    void search()
      .then((slot) => {
        if (slot === null) none()?.focus({ preventScroll: true });
        else goToSlot(slot);
      })
      .catch((error: unknown) => logCaught('pdf-body: find the next link for Tab', error))
      .finally(() => {
        tabbing.current = false;
      });
  };

  const fallback = loaded.kind === 'ready' ? loaded.size : { width: 612, height: 792 };

  return (
    <div
      className="preview-pdf-view"
      onKeyDown={onViewKeyDown}
      // The panel's zoom gestures zoom this view, focused or not, as they zoom a drawing that fills its panel.
      {...{ [DIAGRAM_ZOOM_KEY_ATTR]: zoomKey, [DIAGRAM_FILLS_PANEL_ATTR]: '' }}
      data-scale={String(viewScale)}
    >
      {loaded.kind === 'ready' ? (
        <PdfViewToolbar panelId={panelId}>
          <IconButton
            token="diagramFit"
            title={titles.fit}
            onClick={onFit}
            // Pressed while the view is fitted, chosen or opened that way (the maintainer, 2026-12-07).
            ariaPressed={view.mode === 'fit' || (view.mode === 'open' && fitScale <= 1)}
            testId={`pdf-fit-${panelId}`}
          />
          <IconButton token="zoomIn" title={titles.zoomIn} onClick={() => zoomAbout(ZOOM_STEP)} testId={`pdf-zoom-in-${panelId}`} />
          <IconButton token="diagramZoomReset" title={titles.actual} onClick={onZoomActual} testId={`pdf-zoom-actual-${panelId}`} />
          <IconButton token="zoomOut" title={titles.zoomOut} onClick={() => zoomAbout(1 / ZOOM_STEP)} testId={`pdf-zoom-out-${panelId}`} />
          <span className="preview-pdf__toolbar-gap" aria-hidden="true" />
          {PAGE_LAYOUT_ROWS.map((row) => (
            <IconButton
              key={row.layout}
              token={row.icon}
              title={row.label}
              ariaPressed={layout === row.layout}
              onClick={() => changeLayout(row.layout)}
              testId={`pdf-layout-${row.layout}-${panelId}`}
            />
          ))}
        </PdfViewToolbar>
      ) : null}
    <div
      ref={scrollerRef}
      className="preview-pdf"
      data-testid={`preview-pdf-${panelId}`}
      tabIndex={0}
      // Enter into Panel Body Mode lands on the pages, so the arrows and paging keys scroll them at once.
      data-panel-focus-first=""
      onScroll={onScroll}
    >
      {loaded.kind === 'loading' ? (
        // 075 FR-043a — the placeholder everything in a preview shows while it loads (`loading-placeholder.css`).
        <div className="preview-loading preview-loading--block" data-testid={`pdf-loading-${panelId}`}>
          <Spinner label="Loading PDF" />
          <span>Loading PDF…</span>
        </div>
      ) : null}
      {loaded.kind === 'failed' ? (
        // #779 — in the panel's banner slot, above the body.
        <PreviewBodyBanner
          panelId={panelId}
          testId={`preview-pdf-notice-${panelId}`}
          headline={`This PDF cannot be displayed: ${loaded.reason}.`}
          actions={[]}
          copyable
        />
      ) : null}
      <div className={`preview-pdf__pages preview-pdf__pages--${layout}`} data-testid={`pdf-pages-${panelId}`} onPointerOver={onPagesPointerOver}>
      {Array.from({ length: pageCount }, (_, i) => {
        const n = i + 1;
        const size = sizes[n] ?? fallback;
        return (
          <div
            key={n}
            ref={(el) => {
              if (el === null) pageEls.current.delete(n);
              else pageEls.current.set(n, el);
            }}
            className="preview-pdf__page"
            data-pdf-page={String(n)}
            style={
              {
                width: `${size.width * zoom}px`,
                height: `${size.height * zoom}px`,
                // FR-062d — the text layer's scale is the view's, not the paint's: PDF.js sizes the layer and its spans
                // from this variable, so a page not repainted since a zoom still matches its box (a stale, wider
                // layer scrolled the panel sideways, 2026-11-19).
                '--total-scale-factor': String(zoom),
              } as CSSProperties
            }
          >
            <canvas className="preview-pdf__canvas" aria-label={`Page ${formatGrouped(n)}`} />
            {drawing.has(n) ? <PageSpinner panelId={panelId} page={n} /> : null}
            {/* FR-068a — PDF.js's text layer: selectable, transparent text over the canvas. */}
            <div className="preview-pdf__text" data-testid={`pdf-text-${panelId}-${n}`} />

            {(links[n] ?? []).map((link, k) => {
              const [left, top, width, height] = link.rect;
              const hover = linkHover(link);
              return (
                <a
                  key={k}
                  className="preview-pdf__link"
                  href={link.target.kind === 'url' ? link.target.url : `#page-${link.target.page}`}
                  title={hover?.title}
                  {...(hover ? { [HELD_TITLE]: hover.target } : {})}
                  style={{ left: `${left * zoom}px`, top: `${top * zoom}px`, width: `${width * zoom}px`, height: `${height * zoom}px` }}
                  onClick={onLinkClick(link)}
                  onKeyDown={onLinkKey(link)}
                  onContextMenu={onLinkContextMenu(link)}
                  onPointerEnter={() => reportLinkTarget('hover', hover?.target ?? null)}
                  onPointerLeave={() => reportLinkTarget('hover', null)}
                  onFocus={() => reportLinkTarget('focus', hover?.target ?? null)}
                  onBlur={() => reportLinkTarget('focus', null)}
                />
              );
            })}
          </div>
        );
      })}
      </div>
    </div>
      <ZoomIndicator percent={zoom * 100} cue={zoomCue} testId={`pdf-zoom-indicator-${panelId}`} resting />
      {goToOpen && loaded.kind === 'ready' ? (
        // 074 FR-062b — the shared Go to dialog (073 FR-043b) counting pages: "Page 3 of 120", a field that takes only a page
        // that exists. Enter goes, Escape or the scrim dismisses; focus returns to the pages either way.
        <GoToDialog
          panelId={panelId}
          unit="Page"
          current={current}
          count={loaded.doc.pageCount}
          onGo={goToPage}
          onDismiss={onGoToDismiss}
          returnFocus={onGoToClosed}
          testIdPrefix={`pdf-goto-${panelId}`}
        />
      ) : null}
    </div>
  );
}
