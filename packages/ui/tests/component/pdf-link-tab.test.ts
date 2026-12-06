/**
 * Tab through a PDF's links in Panel Body Mode reaches links on pages not drawn yet: the view draws the next page's
 * links and focuses the first, Shift+Tab goes back, and past the last link Tab wraps to the view's first control.
 *
 * Layer: component — the PDF body over a fake engine, as `pdf-release.test.ts` does. No page is ever painted here (the
 * observer reports nothing), so every link Tab reaches was found by looking ahead.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfLink, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';

/** Page 1 has two links, page 4 one; pages 2, 3 and 5 none. */
const LINKS: Record<number, readonly PdfLink[]> = {
  1: [
    { rect: [10, 10, 50, 10], target: { kind: 'url', url: 'https://example.com/a' } },
    { rect: [10, 40, 50, 10], target: { kind: 'url', url: 'https://example.com/b' } },
  ],
  4: [{ rect: [10, 10, 50, 10], target: { kind: 'page', page: 1 } }],
};

function fakeDoc(): PdfDocument {
  return {
    pageCount: 5,
    page: (n) =>
      Promise.resolve({
        width: 600,
        height: 800,
        render: () => Promise.resolve(),
        renderText: () => Promise.resolve(() => undefined),
        links: () => Promise.resolve(LINKS[n] ?? []),
        release: () => undefined,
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
  readSource: () => Promise.resolve({ ok: true as const, bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), mime: 'application/pdf' }),
});

beforeEach(() => {
  openPdf.mockReset();
  vi.stubGlobal('IntersectionObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const controls = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.preview-pdf__toolbar button:not(:disabled)')];
const scroller = (): HTMLElement => document.querySelector<HTMLElement>('[data-testid="preview-pdf-p1"]')!;
/** Which link holds focus, as `page.index`, or what else does. */
function focused(): string {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !a.matches('.preview-pdf__link')) return a?.className ?? 'none';
  const page = a.closest<HTMLElement>('[data-pdf-page]')!;
  return `${page.dataset.pdfPage}.${[...page.querySelectorAll('.preview-pdf__link')].indexOf(a)}`;
}
const tab = (shift = false): void => {
  act(() => {
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: shift });
  });
};

describe('Tab through a PDF’s links', () => {
  it('reaches links on pages not drawn yet, goes back with Shift+Tab, and wraps past the last', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc() });
    render(createElement(PdfBody, props()));
    await waitFor(() => expect(document.querySelectorAll('[data-pdf-page]')).toHaveLength(5));
    expect(document.querySelectorAll('.preview-pdf__link')).toHaveLength(0);

    act(() => scroller().focus());
    tab();
    await waitFor(() => expect(focused()).toBe('1.0'));
    tab();
    await waitFor(() => expect(focused()).toBe('1.1'));
    tab();
    await waitFor(() => expect(focused()).toBe('4.0'));
    tab(true);
    await waitFor(() => expect(focused()).toBe('1.1'));
    tab();
    await waitFor(() => expect(focused()).toBe('4.0'));
    tab();
    // Past the last link: the view's first control.
    await waitFor(() => expect(document.activeElement).toBe(controls()[0]));
  });

  it('loops through the view controls and the links both ways: past the controls to the first link, back to the last', async () => {
    openPdf.mockResolvedValue({ ok: true, doc: fakeDoc() });
    render(createElement(PdfBody, props()));
    await waitFor(() => expect(controls().length).toBeGreaterThan(1));

    act(() => controls()[0]!.focus());
    tab(true);
    await waitFor(() => expect(focused()).toBe('4.0'));
    tab();
    await waitFor(() => expect(document.activeElement).toBe(controls()[0]));

    act(() => controls()[controls().length - 1]!.focus());
    tab();
    await waitFor(() => expect(focused()).toBe('1.0'));
    tab(true);
    await waitFor(() => expect(document.activeElement).toBe(controls()[controls().length - 1]));
  });
});
