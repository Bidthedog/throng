/**
 * 082 FR-184 — a PDF preview's scroll position belongs to a history entry for one file, never to the panel.
 *
 * - A file opened other than by Back or Forward (a click in the explorer, a link, a command) opens at its top, even when the
 *   panel was scrolled in the file before it.
 * - The same file opened again from the explorer opens as a new file: at its top.
 * - Back and Forward restore the place their entry recorded (044 FR-101).
 * - A reload of the SAME file (it changed on disk) keeps the reader where they are.
 *
 * Layer: component — the PDF body over the fake PDF.js seam `pdf-preview.test.ts` uses. jsdom does no layout, so the page the
 * reader is on (the status readout) and the scroller's `scrollTop` (stood in by a plain property) are what is observed;
 * how a real long PDF lands is the E2E's.
 *
 * ANTI-VACUITY: each "at the top" case begins from a body scrolled to page 3, so a body that carries the place over fails.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';
import { requestPlaceReset } from '../../src/renderer/preview/place-reset.js';
import { resetRememberedViewsForTest } from '../../src/renderer/preview/remembered-view-store.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
const fakeDoc = (pageCount: number): PdfDocument => ({
  pageCount,
  page: () =>
    Promise.resolve({ width: 600, height: 800, render: () => Promise.resolve(), renderText: () => Promise.resolve(() => undefined), text: () => Promise.resolve(''), links: () => Promise.resolve([]) }),
  destroy: vi.fn(),
});

const base = (over: Partial<PreviewBodyProps>): PreviewBodyProps => ({
  panelId: 'p1',
  content: { kind: 'resource', url: 'throng-preview://source/p1?rev=1' },
  filePath: 'D:/proj/a.pdf',
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true },
  initialViewState: undefined,
  navigationSeq: 0,
  onViewStateCapture: vi.fn(),
  onFollow: vi.fn(),
  onNotice: vi.fn(),
  onDrawn: vi.fn(),
  onBodyFailure: vi.fn(),
  onStatusReadout: vi.fn(),
  readSource: () => Promise.resolve({ ok: true as const, bytes: BYTES, mime: 'application/pdf' }),
  ...over,
});

const A = (over: Partial<PreviewBodyProps> = {}): PreviewBodyProps => base({ ...over });
const B = (over: Partial<PreviewBodyProps> = {}): PreviewBodyProps =>
  base({ filePath: 'D:/proj/b.pdf', content: { kind: 'resource', url: 'throng-preview://source/p1?rev=2' }, navigationSeq: 1, ...over });

let view: ReturnType<typeof render>;
const mount = (p: PreviewBodyProps) => {
  const host = document.createElement('div');
  host.style.setProperty('--throng-zoom-preview', '1');
  host.setAttribute('data-panel-host', p.panelId);
  document.body.appendChild(host);
  view = render(createElement(PdfBody, p), { container: host });
};
const show = (p: PreviewBodyProps): void => view.rerender(createElement(PdfBody, p));

const readout = (p: PreviewBodyProps): string => String((p.onStatusReadout as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] ?? '');
const pageOf = (p: PreviewBodyProps): number => Number(/Page (\d+)/.exec(readout(p))?.[1] ?? 0);
let scrollTop = 0;

beforeEach(() => {
  resetRememberedViewsForTest();
  openPdf.mockReset();
  openPdf.mockImplementation(() => Promise.resolve({ ok: true, doc: fakeDoc(5) }));
  vi.stubGlobal('IntersectionObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  Element.prototype.scrollIntoView = vi.fn();
  scrollTop = 0;
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (v: number) => {
      scrollTop = v;
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop');
  document.body.replaceChildren();
});

describe('a PDF preview\'s place belongs to a history entry for one file (FR-184)', () => {
  it('a file opened other than by history opens at its top, though the panel was scrolled in the last one', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0.5 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    scrollTop = 1700;

    const b = B();
    show(b);
    await waitFor(() => expect(pageOf(b)).toBe(1));
    expect(scrollTop, 'the scroller is at the top of the new file').toBe(0);
  });

  it('Back restores the place its entry recorded, and Forward the one the other entry recorded', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    const b = B();
    show(b);
    await waitFor(() => expect(pageOf(b)).toBe(1));

    // Back onto A's entry: its recorded place.
    const backToA = A({ content: { kind: 'resource', url: 'throng-preview://source/p1?rev=3' }, navigationSeq: 2, initialViewState: { page: 4, offset: 0 } });
    show(backToA);
    await waitFor(() => expect(pageOf(backToA)).toBe(4));

    // Forward onto B's entry: its recorded place.
    const forwardToB = B({ content: { kind: 'resource', url: 'throng-preview://source/p1?rev=4' }, navigationSeq: 3, initialViewState: { page: 2, offset: 0 } });
    show(forwardToB);
    await waitFor(() => expect(pageOf(forwardToB)).toBe(2));

    // A step onto an entry that recorded no place lands at the top.
    const stepToA = A({ content: { kind: 'resource', url: 'throng-preview://source/p1?rev=5' }, navigationSeq: 4, initialViewState: null });
    show(stepToA);
    await waitFor(() => expect(pageOf(stepToA)).toBe(1));
  });

  it('a reload of the same file (it changed on disk) keeps the reader where they are', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    const refreshed = A({ content: { kind: 'resource', url: 'throng-preview://source/p1?rev=2' }, initialViewState: undefined });
    show(refreshed);
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(pageOf(refreshed)).toBe(3));
  });

  describe('refreshed with the pages laid out', () => {
    // Five pages of 400 px, 12 px apart, in a view tall enough to hold one and a half: the page the reader is told of is the
    // one across the middle of the view, which starts below its top edge for much of the way down.
    const props = ['offsetTop', 'offsetHeight', 'clientHeight'] as const;
    const originals = props.map((p) => [p, Object.getOwnPropertyDescriptor(p === 'clientHeight' ? Element.prototype : HTMLElement.prototype, p)!] as const);
    const pageNo = (el: Element): number => Number(el.getAttribute('data-pdf-page') ?? 0);
    beforeEach(() => {
      Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: Element) { return pageNo(this) > 0 ? 12 + (pageNo(this) - 1) * 412 : 0; } });
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: Element) { return pageNo(this) > 0 ? 400 : 0; } });
      Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 600 });
    });
    afterEach(() => {
      for (const [p, d] of originals) Object.defineProperty(p === 'clientHeight' ? Element.prototype : HTMLElement.prototype, p, d);
    });

    it.each([0, 5, 250, 418, 700, 1_000])('keeps the scroll position at %i px through every refresh', async (top) => {
      let rev = 1;
      const at = (): PreviewBodyProps => A({ content: { kind: 'resource', url: `throng-preview://source/p1?rev=${rev}` } });
      const a = at();
      mount(a);
      await waitFor(() => expect(pageOf(a)).toBe(1));
      scrollTop = top;
      fireEvent.scroll(document.querySelector('.preview-pdf')!);
      await act(() => new Promise((done) => setTimeout(done, 50)));
      for (rev = 2; rev <= 4; rev++) {
        const next = at();
        show(next);
        await waitFor(() => expect(next.onDrawn).toHaveBeenCalled());
        await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(rev));
        await act(() => new Promise((done) => setTimeout(done, 20)));
        expect(scrollTop).toBeCloseTo(top, 3);
      }
    });

    it('keeps where the reader has scrolled to while the file was being read', async () => {
      const a = A();
      mount(a);
      await waitFor(() => expect(pageOf(a)).toBe(1));
      scrollTop = 700;
      let finish = (): void => {};
      const held = new Promise<void>((done) => (finish = done));
      const next = A({
        content: { kind: 'resource', url: 'throng-preview://source/p1?rev=2' },
        readSource: () => held.then(() => ({ ok: true as const, bytes: BYTES, mime: 'application/pdf' })),
      });
      show(next);
      scrollTop = 900;
      await act(async () => {
        finish();
        await new Promise((done) => setTimeout(done, 20));
      });
      expect(openPdf).toHaveBeenCalledTimes(2);
      expect(scrollTop).toBeCloseTo(900, 3);
    });
  });

  it('a file renamed in place (the same navigation) keeps the reader where they are', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    const renamed = A({ filePath: 'D:/proj/renamed.pdf', content: { kind: 'resource', url: 'throng-preview://source/p1?rev=2' } });
    show(renamed);
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(pageOf(renamed)).toBe(3));
  });

  it('the same file opened again from the explorer opens as a new file: at its top', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0.4 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    scrollTop = 1700;
    act(() => requestPlaceReset('p1'));
    await waitFor(() => expect(pageOf(a)).toBe(1));
    expect(scrollTop).toBe(0);
  });

  it('a reset asked of another panel moves nothing here', async () => {
    const a = A({ initialViewState: { page: 3, offset: 0 } });
    mount(a);
    await waitFor(() => expect(pageOf(a)).toBe(3));
    act(() => requestPlaceReset('another'));
    expect(pageOf(a)).toBe(3);
    void screen;
  });
});
