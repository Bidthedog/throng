/**
 * 082 FR-069, SC-026 — a PDF preview releases a page's drawing, its text layer and the engine's per-page data once the
 * page moves beyond the paint margin, and repaints it at its size when it returns. What the preview holds for page
 * drawings depends on the pages near the view, not on the pages visited.
 *
 * Layer: component — the body's own decisions over a fake PDF engine (jsdom has no canvas and no IntersectionObserver,
 * so the engine is faked and the observer is a recorder the test fires), as `pdf-preview.test.ts` does.
 */
import { act, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { createCssHighlightPainter, createPreviewSearchController } from '../../src/renderer/preview/preview-search.js';
import { __resetFindState, attachPanelSearch, findNext, findPrevious, getFindSession, openFind, setTerm } from '../../src/renderer/search/search-store.js';
import { exclusiveTextLayer } from '../../src/renderer/preview/providers/pdf/text-layer-guard.js';
import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
const renders: Array<{ page: number; scale: number }> = [];
const released: number[] = [];
/** When set, a page's text streams in through the real guard and ends only when this resolves. */
let textGate: Promise<void> | null = null;
const observers: Array<{ callback: IntersectionObserverCallback; targets: Element[] }> = [];

function fakeDoc(pageCount: number): PdfDocument {
  return {
    pageCount,
    page: (n) =>
      Promise.resolve({
        width: 600,
        height: 800,
        render: (canvas: HTMLCanvasElement, scale: number) => {
          renders.push({ page: n, scale });
          // A drawing: what the fake paints is a sized canvas, as the real one is.
          canvas.width = 600;
          canvas.height = 800;
          return Promise.resolve();
        },
        renderText: (container: HTMLElement, _scale: number) => {
          if (textGate !== null) {
            const gate = textGate;
            let stopped = false;
            return exclusiveTextLayer(container, () => ({
              render: async () => {
                const first = document.createElement('span');
                first.textContent = 'Text of ';
                container.appendChild(first);
                await gate;
                if (stopped) return;
                const rest = document.createElement('span');
                rest.textContent = `page ${n}`;
                container.appendChild(rest);
              },
              cancel: () => {
                stopped = true;
              },
            }));
          }
          const span = document.createElement('span');
          span.textContent = `Text of page ${n}`;
          container.replaceChildren(span);
          return Promise.resolve(() => undefined);
        },
        links: () => Promise.resolve([]),
        release: () => {
          released.push(n);
        },
      }),
    destroy: vi.fn(),
  };
}

function report(element: Element, isIntersecting: boolean): void {
  for (const o of observers) {
    if (!o.targets.includes(element)) continue;
    o.callback([{ target: element, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
  }
}

const props = (): PreviewBodyProps => ({
  panelId: 'p1',
  content: { kind: 'resource', url: 'throng-preview://source/p1?rev=1' },
  filePath: 'D:/proj/docs/a.pdf',
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true },
  initialViewState: undefined,
  onViewStateCapture: vi.fn(),
  onFollow: vi.fn(),
  onNotice: vi.fn(),
  onDrawn: vi.fn(),
  onBodyFailure: vi.fn(),
  onStatusReadout: vi.fn(),
  readSource: () => Promise.resolve({ ok: true as const, bytes: BYTES, mime: 'application/pdf' }),
});

const pages = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-pdf-page]')];
const canvasOf = (n: number): HTMLCanvasElement => pages()[n - 1]!.querySelector('canvas')!;
const textOf = (n: number): string => document.querySelector(`[data-testid="pdf-text-p1-${n}"]`)?.textContent ?? '';

beforeEach(() => {
  renders.length = 0;
  released.length = 0;
  observers.length = 0;
  openPdf.mockReset();
  textGate = null;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly record: { callback: IntersectionObserverCallback; targets: Element[] };
      constructor(callback: IntersectionObserverCallback) {
        this.record = { callback, targets: [] };
        observers.push(this.record);
      }
      observe(el: Element): void {
        this.record.targets.push(el);
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function mountShowing(pageCount: number, shown: number[]): Promise<void> {
  openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(pageCount) });
  const host = document.createElement('div');
  host.style.setProperty('--throng-zoom-preview', '1');
  document.body.appendChild(host);
  render(createElement(PdfBody, props()), { container: host });
  await waitFor(() => expect(pages()).toHaveLength(pageCount));
  act(() => shown.forEach((n) => report(pages()[n - 1]!, true)));
  await waitFor(() => expect(renders.map((r) => r.page).sort()).toEqual([...shown].sort()));
  await waitFor(() => expect(textOf(shown[0]!)).not.toBe(''));
}

describe('Find reads page text without keeping the pages (FR-069, T274)', () => {
  afterEach(() => __resetFindState());

  it('lets go of the engine’s data for every page it laid text out for, and still counts them all', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(5) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(5));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 5 }));
    // Nothing was painted, so no page was near the view: every page's data goes once its text is laid out.
    await waitFor(() => expect([...released].sort()).toEqual([1, 2, 3, 4, 5]));
    expect(renders).toEqual([]);
  });

  // 082 FR-069, US30-AC1 (T294): beyond the margin Find holds each page's text as one node, not a layer of positioned spans.
  it('holds a page beyond the margin as one text node for Find, and lays the layer out again when it returns', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(3) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(3));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    const layer = (n: number): HTMLElement => document.querySelector(`[data-testid="pdf-text-p1-${n}"]`)!;
    await waitFor(() => expect(layer(3).dataset.findOnly).toBeDefined());
    for (const n of [1, 2, 3]) {
      expect(layer(n).childNodes).toHaveLength(1);
      expect(layer(n).firstChild?.nodeType).toBe(Node.TEXT_NODE);
      expect(layer(n).textContent).toBe(`Text of page ${n}`);
    }
    // T307: once the query clears, text held only for Find goes, beyond the margin, at any zoom.
    act(() => setTerm('p1', ''));
    await waitFor(() => expect(layer(3).childNodes).toHaveLength(0));
    for (const n of [1, 2, 3]) {
      expect(layer(n).dataset.findOnly).toBeUndefined();
      expect(layer(n).textContent).toBe('');
    }
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(layer(3).dataset.findOnly).toBeDefined());
    // The page comes into view: it is painted, and its own layer replaces the held text.
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(layer(1).dataset.findOnly).toBeUndefined());
    await waitFor(() => expect(layer(1).querySelector('span')).not.toBeNull());
    // Leaving the margin again, with the query still set, holds it as text once more.
    act(() => report(pages()[0]!, false));
    await waitFor(() => expect(layer(1).dataset.findOnly).toBeDefined());
    expect(layer(1).textContent).toBe('Text of page 1');
  });
});

describe('a Find step onto a page whose text is held for Find (#851)', () => {
  afterEach(() => __resetFindState());

  it('brings the page into view, then the match itself once the page has laid its text out', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(3) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(3));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    const layer = document.querySelector<HTMLElement>('[data-testid="pdf-text-p1-3"]')!;
    await waitFor(() => expect(layer.dataset.findOnly).toBeDefined());
    const scrolls = vi.mocked(Element.prototype.scrollIntoView);
    scrolls.mockClear();
    act(() => {
      findNext('p1');
      findNext('p1');
    });
    expect(getFindSession('p1')?.count).toEqual({ current: 3, total: 3 });
    // Held text has no place on its page: the page is what is brought into view.
    expect(scrolls.mock.contexts.at(-1)).toBe(pages()[2]);
    // The page comes near and lays its text out: now the match has its place, and is brought into view by it.
    act(() => report(pages()[2]!, true));
    await waitFor(() => expect(layer.dataset.findOnly).toBeUndefined());
    await waitFor(() => expect(layer.contains(scrolls.mock.contexts.at(-1) as Element)).toBe(true));
    expect((scrolls.mock.contexts.at(-1) as Element).tagName).toBe('SPAN');
  });

  it('leaves the reader where they scrolled to, once they have moved before the page laid its text out', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(3) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(3));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    const layer = document.querySelector<HTMLElement>('[data-testid="pdf-text-p1-3"]')!;
    await waitFor(() => expect(layer.dataset.findOnly).toBeDefined());
    act(() => findPrevious('p1'));
    expect(getFindSession('p1')?.count).toEqual({ current: 3, total: 3 });
    const scrolls = vi.mocked(Element.prototype.scrollIntoView);
    // The reader turns the wheel before the page has laid its text out.
    act(() => {
      document.querySelector('[data-testid="preview-pdf-p1"]')!.dispatchEvent(new Event('wheel'));
    });
    scrolls.mockClear();
    act(() => report(pages()[2]!, true));
    await waitFor(() => expect(layer.dataset.findOnly).toBeUndefined());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(scrolls).not.toHaveBeenCalled();
  });
});

describe('a text layer still streaming when its page leaves the margin (L4)', () => {
  afterEach(() => __resetFindState());

  it('is not replaced by held text mid-stream, so Find counts the page once', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(2) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(2));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page 1'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 1 }));
    // The page is painted, and its own layer starts to stream; the page leaves the margin before it ends.
    let open!: () => void;
    textGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(renders.some((r) => r.page === 1)).toBe(true));
    act(() => report(pages()[0]!, false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
      open();
      await new Promise((r) => setTimeout(r, 30));
    });
    const layer = document.querySelector<HTMLElement>('[data-testid="pdf-text-p1-1"]')!;
    // Once the stream ended beyond the margin the page is held as ONE node, with its text once, and counted once.
    await waitFor(() => expect(layer.dataset.findOnly).toBeDefined());
    expect(layer.childNodes).toHaveLength(1);
    expect(layer.textContent).toBe('Text of page 1');
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 1 }));
  });
});

describe('a held page painted again below the least readable zoom (L5)', () => {
  afterEach(() => __resetFindState());

  it('lays its positioned layer out again while a query is held, so Find lands on the text', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(2) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '0.4');
    host.setAttribute('data-panel-host', 'p1');
    document.body.appendChild(host);
    render(createElement(PdfBody, props()), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(2));
    attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'Text of page'));
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 2 }));
    const layer = document.querySelector<HTMLElement>('[data-testid="pdf-text-p1-1"]')!;
    await waitFor(() => expect(layer.dataset.findOnly).toBeDefined());
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(renders.some((r) => r.page === 1)).toBe(true));
    await waitFor(() => expect(layer.dataset.findOnly).toBeUndefined());
    expect(layer.querySelector('span')).not.toBeNull();
  });
});

describe('a page that leaves the paint margin (FR-069)', () => {
  it('lets go of its drawing, its text and the engine’s data for it', async () => {
    await mountShowing(3, [1]);
    expect(canvasOf(1).width).toBe(600);
    act(() => report(pages()[0]!, false));
    await waitFor(() => expect(released).toEqual([1]));
    expect(canvasOf(1).width).toBe(0);
    expect(textOf(1)).toBe('');
  });

  it('repaints it at its size when it returns', async () => {
    await mountShowing(3, [1]);
    act(() => report(pages()[0]!, false));
    await waitFor(() => expect(released).toEqual([1]));
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(renders.filter((r) => r.page === 1)).toHaveLength(2));
    await waitFor(() => expect(canvasOf(1).width).toBe(600));
    await waitFor(() => expect(textOf(1)).toBe('Text of page 1'));
  });

  it('holds drawings only for the pages near the view, however many were visited', async () => {
    await mountShowing(6, [1]);
    for (let n = 2; n <= 6; n += 1) {
      act(() => {
        report(pages()[n - 2]!, false);
        report(pages()[n - 1]!, true);
      });
      await waitFor(() => expect(renders.some((r) => r.page === n)).toBe(true));
    }
    await waitFor(() => expect(released.sort()).toEqual([1, 2, 3, 4, 5]));
    const drawn = pages().filter((_, i) => canvasOf(i + 1).width > 0).length;
    expect(drawn).toBe(1);
  });
});
