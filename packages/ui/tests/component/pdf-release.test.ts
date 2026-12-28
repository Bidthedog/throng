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
        text: () => Promise.resolve(`Text of page ${n}`),
        links: () => Promise.resolve([]),
        release: () => {
          released.push(n);
        },
      }),
    destroy: vi.fn(),
  };
}

/**
 * The elements reported in view and not since reported gone. A real observer reports an element's current state as soon as
 * it is observed, so a page shown before the body's effect observes it is still reported then; without this the report
 * reached nobody and the page was never drawn (release run 52362043030, Windows: component).
 */
const shownElements = new Set<Element>();
function report(element: Element, isIntersecting: boolean): void {
  if (isIntersecting) shownElements.add(element);
  else shownElements.delete(element);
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
  shownElements.clear();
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
        if (shownElements.has(el)) {
          setTimeout(() => this.record.callback([{ target: el, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver), 0);
        }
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

/** The preview over `pageCount` pages with Find open on `term`, no page near the view yet. */
async function mountFinding(pageCount: number, term: string, zoom = '1'): Promise<void> {
  openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(pageCount) });
  const host = document.createElement('div');
  host.style.setProperty('--throng-zoom-preview', zoom);
  host.setAttribute('data-panel-host', 'p1');
  document.body.appendChild(host);
  render(createElement(PdfBody, props()), { container: host });
  await waitFor(() => expect(pages()).toHaveLength(pageCount));
  attachPanelSearch('p1', createPreviewSearchController({ host: () => host, painter: createCssHighlightPainter('p1') }));
  openFind('p1', 'preview');
  act(() => setTerm('p1', term));
}

describe('Find keeps no page (FR-069, T274)', () => {
  afterEach(() => __resetFindState());

  it('counts every page without laying out or drawing one, and a page that leaves lets its text go while Find is open', async () => {
    await mountFinding(3, 'Text of page');
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    expect(renders).toEqual([]);
    expect([1, 2, 3].map(textOf)).toEqual(['', '', '']);
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(textOf(1)).toBe('Text of page 1'));
    act(() => report(pages()[0]!, false));
    await waitFor(() => expect(textOf(1)).toBe(''));
    expect(released).toEqual([1]);
    expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 });
  });
});

describe('a Find step onto a page not drawn yet (#851)', () => {
  afterEach(() => __resetFindState());

  it('brings the page into view, then the match itself once the page has laid its text out', async () => {
    await mountFinding(3, 'Text of page');
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    const scrolls = vi.mocked(Element.prototype.scrollIntoView);
    scrolls.mockClear();
    act(() => {
      findNext('p1');
      findNext('p1');
    });
    expect(getFindSession('p1')?.count).toEqual({ current: 3, total: 3 });
    // The match has no place on its page yet: the page is what is brought into view.
    expect(scrolls.mock.contexts.at(-1)).toBe(pages()[2]);
    act(() => report(pages()[2]!, true));
    await waitFor(() => expect((scrolls.mock.contexts.at(-1) as Element).tagName).toBe('SPAN'));
    expect(pages()[2]!.contains(scrolls.mock.contexts.at(-1) as Element)).toBe(true);
  });

  it('leaves the reader where they scrolled to, once they have moved before the page laid its text out', async () => {
    await mountFinding(3, 'Text of page');
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 3 }));
    act(() => findPrevious('p1'));
    expect(getFindSession('p1')?.count).toEqual({ current: 3, total: 3 });
    const scrolls = vi.mocked(Element.prototype.scrollIntoView);
    // The reader turns the wheel before the page has laid its text out.
    act(() => {
      document.querySelector('[data-testid="preview-pdf-p1"]')!.dispatchEvent(new Event('wheel'));
    });
    scrolls.mockClear();
    act(() => report(pages()[2]!, true));
    await waitFor(() => expect(textOf(3)).toBe('Text of page 3'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(scrolls).not.toHaveBeenCalled();
  });
});

describe('a text layer still streaming when its page leaves the margin (L4)', () => {
  afterEach(() => __resetFindState());

  it('is let go once the stream ends, and Find still counts the page once', async () => {
    await mountFinding(2, 'Text of page 1');
    await waitFor(() => expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 1 }));
    let open!: () => void;
    textGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    act(() => report(pages()[0]!, true));
    await waitFor(() => expect(textOf(1)).toBe('Text of '));
    act(() => report(pages()[0]!, false));
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(textOf(1)).toBe('');
    expect(getFindSession('p1')?.count).toEqual({ current: 1, total: 1 });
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
