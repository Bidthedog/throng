/**
 * #853 — a PDF that changes on disk while a paint is waiting for the scroll to settle draws its pages from the new
 * revision. The paint was scheduled against the document on screen; the reload destroys that document, and the waiting
 * paint must draw from the new one rather than fail against the old one and leave the page blank.
 *
 * Layer: component — the body's own scheduling over a fake PDF engine (jsdom has no canvas and no IntersectionObserver,
 * so the engine is faked and the observer is a recorder the test fires), as `pdf-release.test.ts` does.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { PDF_SCROLL_SETTLE_MS, PDF_ZOOM_SETTLE_MS, PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
const renders: Array<{ rev: string; page: number }> = [];
const observers: Array<{ callback: IntersectionObserverCallback; targets: Element[] }> = [];

/** A document that, like PDF.js, refuses every call once destroyed. */
function fakeDoc(rev: string, pageCount: number): PdfDocument {
  let destroyed = false;
  return {
    pageCount,
    page: (n) =>
      destroyed
        ? Promise.reject(new TypeError("Cannot read properties of null (reading 'sendWithPromise')"))
        : Promise.resolve({
            width: 600,
            height: 800,
            render: (canvas: HTMLCanvasElement) => {
              renders.push({ rev, page: n });
              canvas.width = 600;
              canvas.height = 800;
              return Promise.resolve();
            },
            renderText: () => Promise.resolve(() => undefined), text: () => Promise.resolve(''),
            links: () => Promise.resolve([]),
          }),
    destroy: () => {
      destroyed = true;
    },
  };
}

/**
 * The elements reported in view and not since reported gone. A real observer reports an element's current state as soon as
 * it is observed, so a page shown before the body's effect observes it is still reported then; without this the report
 * reached nobody and the page was never drawn (release run 52362043030, Windows: component).
 */
const shownElements = new Set<Element>();
function report(element: Element): void {
  shownElements.add(element);
  for (const o of observers) {
    if (o.targets.includes(element)) o.callback([{ target: element, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
  }
}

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
  onDrawn: vi.fn(),
  onBodyFailure: vi.fn(),
  onStatusReadout: vi.fn(),
  readSource: () => Promise.resolve({ ok: true as const, bytes: BYTES, mime: 'application/pdf' }),
});

const pages = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-pdf-page]')];

beforeEach(() => {
  renders.length = 0;
  observers.length = 0;
  shownElements.clear();
  openPdf.mockReset();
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
      disconnect(): void {
        const at = observers.indexOf(this.record);
        if (at >= 0) observers.splice(at, 1);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a reload while a paint waits for the scroll to settle (#853)', () => {
  it('draws the waiting pages from the new revision', async () => {
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc('old', 2) });
    const host = document.createElement('div');
    host.style.setProperty('--throng-zoom-preview', '1');
    document.body.appendChild(host);
    const view = render(createElement(PdfBody, props(1)), { container: host });
    await waitFor(() => expect(pages()).toHaveLength(2));
    act(() => report(pages()[0]!));
    await waitFor(() => expect(renders).toEqual([{ rev: 'old', page: 1 }]));

    // A scroll brings page 2 near: its paint waits for the scroll to settle.
    const scroller = document.querySelector('[data-testid="preview-pdf-p1"]')!;
    fireEvent.scroll(scroller);
    act(() => report(pages()[1]!));
    // The file changes on disk before the scroll settles.
    openPdf.mockResolvedValueOnce({ ok: true, doc: fakeDoc('new', 3) });
    view.rerender(createElement(PdfBody, props(2)));
    await waitFor(() => expect(pages()).toHaveLength(3));
    act(() => pages().slice(0, 2).forEach(report));
    // The reader keeps scrolling past the moment the new revision's zoom has settled; then stops.
    const until = performance.now() + PDF_ZOOM_SETTLE_MS + 2 * PDF_SCROLL_SETTLE_MS;
    while (performance.now() < until) {
      fireEvent.scroll(scroller);
      await act(() => new Promise((r) => setTimeout(r, PDF_SCROLL_SETTLE_MS / 4)));
    }

    await waitFor(() =>
      expect(renders.filter((r) => r.rev === 'new').map((r) => r.page).sort()).toEqual([1, 2]),
    );
  });
});
