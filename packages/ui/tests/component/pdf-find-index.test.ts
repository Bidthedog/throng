/**
 * Find in a long PDF: the document's text is read once, as soon as it opens, so the count is whole from the first
 * keystroke and Next and Previous reach every match. A match on a page not drawn yet brings its page into view first; the
 * match is highlighted, and brought into view itself, once the page has laid its text out.
 *
 * Layer: component — the body, the panel's find engine and the find session together over a fake PDF engine (jsdom has
 * no canvas and no IntersectionObserver), as `pdf-release.test.ts` does.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { createPreviewSearchController } from '../../src/renderer/preview/preview-search.js';
import { exclusiveTextLayer } from '../../src/renderer/preview/providers/pdf/text-layer-guard.js';
import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';
import { __resetFindState, attachPanelSearch, findNext, findPrevious, getFindSession, openFind, setTerm } from '../../src/renderer/search/search-store.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

/** The pages whose text has been read, and those whose text layer has been laid out. */
const read: number[] = [];
const laid: number[] = [];
/** While set, reading any page's text waits for it. */
let readGate: Promise<void> | null = null;
/** The pages whose text cannot be read. */
const unreadable = new Set<number>();
const observers: Array<{ callback: IntersectionObserverCallback; targets: Element[] }> = [];

/** Each page's text is drawn in three spans, as PDF.js draws a run each: a match can start in one and end in the next. */
const runsOf = (n: number): string[] => ['Text of ', 'page ', String(n)];

function fakeDoc(pageCount: number): PdfDocument {
  return {
    pageCount,
    page: (n) =>
      Promise.resolve({
        width: 600,
        height: 800,
        render: () => Promise.resolve(),
        text: async () => {
          read.push(n);
          if (readGate !== null) await readGate;
          if (unreadable.has(n)) throw new Error(`page ${n} is damaged`);
          return runsOf(n).join('');
        },
        renderText: (container: HTMLElement) => {
          laid.push(n);
          return exclusiveTextLayer(container, () => ({
            render: async () => {
              await Promise.resolve();
              for (const run of runsOf(n)) {
                const span = document.createElement('span');
                span.textContent = run;
                container.append(span);
              }
            },
            cancel: () => undefined,
          }));
        },
        links: () => Promise.resolve([]),
      }),
    destroy: vi.fn(),
  };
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
const count = (): unknown => getFindSession('p1')?.count;
const scrolls = (): Element[] => vi.mocked(Element.prototype.scrollIntoView).mock.contexts as Element[];

/** What Find has painted: each highlighted text, and which of them is the current match. */
let painted: { texts: string[]; current: string | null } = { texts: [], current: null };

/**
 * The elements reported in view and not since reported gone. A real observer reports an element's current state as soon as
 * it is observed, so a page shown before the body's effect observes it is still reported then; without this the report
 * reached nobody and the page was never drawn (release run 52362043030, Windows: component).
 */
const shownElements = new Set<Element>();
function near(n: number, isIntersecting: boolean): void {
  const target = pages()[n - 1]!;
  if (isIntersecting) shownElements.add(target);
  else shownElements.delete(target);
  for (const o of observers) {
    if (o.targets.includes(target)) o.callback([{ target, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
  }
}

async function mount(pageCount: number, zoom = '1'): Promise<void> {
  openPdf.mockResolvedValue({ ok: true, doc: fakeDoc(pageCount) });
  const host = document.createElement('div');
  host.style.setProperty('--throng-zoom-preview', zoom);
  document.body.appendChild(host);
  render(createElement(PdfBody, props()), { container: host });
  await waitFor(() => expect(pages()).toHaveLength(pageCount));
  attachPanelSearch(
    'p1',
    createPreviewSearchController({
      host: () => host,
      painter: {
        paint: (ranges, current) => {
          painted = { texts: ranges.map((r) => r.toString()), current: ranges[current]?.toString() ?? null };
        },
        clear: () => {
          painted = { texts: [], current: null };
        },
      },
    }),
  );
}

const settle = (ms = 20): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, ms)));

beforeEach(() => {
  read.length = 0;
  laid.length = 0;
  observers.length = 0;
  shownElements.clear();
  readGate = null;
  unreadable.clear();
  painted = { texts: [], current: null };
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
      disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  __resetFindState();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Find in a PDF searches text read when the document opens', () => {
  it('reads every page’s text on open, lays none of it out, and counts every match at the first keystroke', async () => {
    await mount(40);
    await waitFor(() => expect(read).toHaveLength(40));
    await settle();
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'text of page'));
    // At once: no waiting for pages to be laid out.
    expect(count()).toEqual({ current: 1, total: 40 });
    await settle();
    expect(laid).toEqual([]);
    // Another word costs no second read.
    act(() => setTerm('p1', 'page 4'));
    expect(count()).toEqual({ current: 1, total: 2 });
    expect(read).toHaveLength(40);
  });

  it('goes from the first match back to the true last one: its page at once, the highlight when the page is drawn', async () => {
    await mount(40);
    await waitFor(() => expect(read).toHaveLength(40));
    await settle();
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'text of page'));
    act(() => findPrevious('p1'));
    expect(count()).toEqual({ current: 40, total: 40 });
    expect(scrolls().at(-1)).toBe(pages()[39]);
    expect(painted).toEqual({ texts: [], current: null });

    // A neighbour is drawn first: its match is highlighted, and the last page is still awaited.
    act(() => near(39, true));
    await waitFor(() => expect(painted.texts).toEqual(['Text of page']));
    expect(painted.current).toBeNull();
    expect(scrolls().at(-1)).toBe(pages()[39]);

    act(() => near(40, true));
    // The match runs across two of the page's spans.
    await waitFor(() => expect(painted.current).toBe('Text of page'));
    expect((scrolls().at(-1) as Element).tagName).toBe('SPAN');
    expect(pages()[39]!.contains(scrolls().at(-1)!)).toBe(true);
    // Drawn again later (a zoom, a neighbour), the reader is not moved a second time.
    const moved = scrolls().length;
    act(() => near(38, true));
    await waitFor(() => expect(painted.texts).toHaveLength(3));
    expect(scrolls()).toHaveLength(moved);
  });

  it('says it is still searching until the text is read, and makes the steps pressed meanwhile once it is', async () => {
    let open!: () => void;
    readGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await mount(10);
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'text of page'));
    expect(count()).toEqual({ current: 0, total: 0, pending: true });
    act(() => findPrevious('p1'));
    await act(async () => open());
    await waitFor(() => expect(count()).toEqual({ current: 10, total: 10 }));
    expect(scrolls().at(-1)).toBe(pages()[9]);
    act(() => findNext('p1'));
    expect(count()).toEqual({ current: 1, total: 10 });
  });

  it('counts the rest of the document when one page’s text cannot be read', async () => {
    unreadable.add(3);
    await mount(5);
    await waitFor(() => expect(read).toHaveLength(5));
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'text of page'));
    await waitFor(() => expect(count()).toEqual({ current: 1, total: 4 }));
  });

  it('highlights the matches on a page already drawn too small to lay its text out', async () => {
    await mount(3, '0.4');
    act(() => near(1, true));
    await waitFor(() => expect(read).toHaveLength(3));
    await waitFor(() => expect(pages()[0]!.querySelector('canvas')).toHaveAttribute('data-drawn'));
    await settle();
    expect(laid).toEqual([]);
    openFind('p1', 'preview');
    act(() => setTerm('p1', 'text of page'));
    await waitFor(() => expect(painted.current).toBe('Text of page'));
    expect(laid).toEqual([1]);
  });
});
