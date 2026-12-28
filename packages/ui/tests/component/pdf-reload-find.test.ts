/**
 * A PDF regenerated on disk while Find holds a query: the preview reloads the document in place, and Find's count and
 * matches describe the reloaded document, not the one it replaced (v1.0.0 manual test, 2026-12-17).
 *
 * Layer: component — the body's own reload lifecycle (React state, its text layers, its find refresh) with the panel's
 * find engine attached and the panel's `onDrawn` refresh wired as `preview-panel.tsx` wires it. jsdom has no canvas and
 * no IntersectionObserver, so the engine is faked and the observer is a recorder, as `pdf-reload-paint.test.ts` does.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';
import { BannerSlotWrapper } from './helpers/banner-slot.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';
import { createCssHighlightPainter, createPreviewSearchController, type PreviewSearchController } from '../../src/renderer/preview/preview-search.js';
import { __resetFindState, attachPanelSearch, followActivePanel, getFindSession, openFind, setTerm, updateCount } from '../../src/renderer/search/search-store.js';
import { resetRememberedViewsForTest } from '../../src/renderer/preview/remembered-view-store.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

/** The pages whose text is waiting to be read, and the call that lets each be. */
const releases = new Map<number, () => void>();

/**
 * A document whose page `n` reads `text(n)`, refusing every call once destroyed, as PDF.js does. A page in `waiting` has
 * not had its text read yet (a long document's takes a moment): it is when `releases.get(n)` is called.
 */
function fakeDoc(pageCount: number, text: (n: number) => string, waiting: ReadonlySet<number> = new Set()): PdfDocument {
  let destroyed = false;
  return {
    pageCount,
    page: (n) =>
      destroyed
        ? Promise.reject(new TypeError("Cannot read properties of null (reading 'sendWithPromise')"))
        : Promise.resolve({
            width: 600,
            height: 800,
            render: () => Promise.resolve(),
            renderText: (container: HTMLElement) => {
              const span = document.createElement('span');
              span.textContent = text(n);
              container.replaceChildren(span);
              return Promise.resolve(() => undefined);
            },
            text: () =>
              waiting.has(n) ? new Promise<string>((resolve) => releases.set(n, () => resolve(text(n)))) : Promise.resolve(text(n)),
            links: () => Promise.resolve([]),
          }),
    destroy: () => {
      destroyed = true;
    },
  };
}

const pages = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-pdf-page]')];

let engine: PreviewSearchController | null = null;
/** How many times the body has reported a draw. */
let draws = 0;

const props = (rev: number): PreviewBodyProps => ({
  panelId: 'p1',
  content: { kind: 'resource', url: `throng-preview://source/p1?rev=${rev}` },
  filePath: 'D:/proj/docs/a.pdf',
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true },
  initialViewState: undefined,
  onViewStateCapture: vi.fn(),
  onFollow: vi.fn(),
  onNotice: vi.fn(),
  // As `preview-panel.tsx`'s `onDrawn`: the body redrew, so any find session re-runs its query.
  onDrawn: () => {
    draws += 1;
    const refreshed = engine?.refresh();
    if (refreshed) updateCount('p1', refreshed);
  },
  onBodyFailure: vi.fn(),
  onStatusReadout: vi.fn(),
  readSource: () => Promise.resolve({ ok: true as const, bytes: BYTES, mime: 'application/pdf' }),
});

beforeEach(() => {
  resetRememberedViewsForTest();
  openPdf.mockReset();
  releases.clear();
  draws = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      // Every page is in view, as in a short document: each is reported on the next task, as a real observer does.
      observe(el: Element): void {
        setTimeout(() => this.callback([{ target: el, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver), 0);
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  __resetFindState();
  engine = null;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Find over a PDF reloaded in place', () => {
  it('re-runs the query against the reloaded document', async () => {
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the first revision`) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    document.body.appendChild(host);
    const view = render(createElement(PdfBody, props(1)), { container: host, wrapper: BannerSlotWrapper });
    await waitFor(() => expect(pages()).toHaveLength(3));
    engine = createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') });
    attachPanelSearch('p1', engine);
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'first'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));

    // The file is regenerated: the same pages, none of which says "first" any more. Page 3's text is read last.
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the second revision`, new Set([3])) });
    const before = draws;
    view.rerender(createElement(PdfBody, props(2)));
    await waitFor(() => expect(draws).toBeGreaterThan(before));
    await waitFor(() => expect(releases.has(3)).toBe(true));

    // The old document's text went with it: Find counts nothing the reloaded document does not say.
    expect(getFindSession('p1')?.count).toEqual({ current: 0, total: 0, pending: true });
    expect(host.textContent).not.toContain('first');

    act(() => setTerm('p1', 'second'));
    expect(getFindSession('p1')?.count).toEqual({ current: 0, total: 0, pending: true });
    act(() => releases.get(3)!());
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    act(() => setTerm('p1', 'first'));
    expect(getFindSession('p1')?.count).toEqual({ current: 0, total: 0 });
  });

  it('has its matches when the panel becomes active again after a reload behind another panel', async () => {
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the report`) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    document.body.appendChild(host);
    const view = render(createElement(PdfBody, props(1)), { container: host, wrapper: BannerSlotWrapper });
    await waitFor(() => expect(pages()).toHaveLength(3));
    engine = createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') });
    attachPanelSearch('p1', engine);
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'report'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));

    act(() => followActivePanel('p2'));
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the report, the report`) });
    const before = draws;
    // A match is drawn in a span; the reload scrolls a page, putting the reader back where they were.
    const matchScrolls = (): number =>
      vi.mocked(Element.prototype.scrollIntoView).mock.contexts.filter((el) => (el as unknown as Element).tagName === 'SPAN').length;
    const scrolled = matchScrolls();
    view.rerender(createElement(PdfBody, props(2)));
    await waitFor(() => expect(draws).toBeGreaterThan(before));
    await waitFor(() => expect(host.textContent).toContain('Page 3 of the report, the report'));
    // The reloaded pages are searched as they arrive, behind the other panel.
    await waitFor(() => expect(getFindSession('p1')?.count.total).toBe(6));

    act(() => followActivePanel('p1'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 6 }));
    expect(matchScrolls(), 'neither the reload nor coming back scrolls to a match').toBe(scrolled);
  });

  it('keeps the reader’s place when it reloads with the find bar open, and shows the match of a word typed meanwhile', async () => {
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the report`) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    document.body.appendChild(host);
    const view = render(createElement(PdfBody, props(1)), { container: host, wrapper: BannerSlotWrapper });
    await waitFor(() => expect(pages()).toHaveLength(3));
    engine = createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') });
    attachPanelSearch('p1', engine);
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'report'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));

    const shown = vi.spyOn(engine, 'scrollToCurrent');
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the report again`, new Set([3])) });
    view.rerender(createElement(PdfBody, props(2)));
    await waitFor(() => expect(releases.has(3)).toBe(true));
    act(() => releases.get(3)!());
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    expect(shown, 'the rebuild moved the reader to the match').not.toHaveBeenCalled();

    releases.clear();
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc(3, (n) => `Page ${n} of the third report`, new Set([3])) });
    view.rerender(createElement(PdfBody, props(3)));
    await waitFor(() => expect(releases.has(3)).toBe(true));
    act(() => setTerm('p1', 'third'));
    act(() => releases.get(3)!());
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    expect(shown).toHaveBeenCalledTimes(1);
  });
});
