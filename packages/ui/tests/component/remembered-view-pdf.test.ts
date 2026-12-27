/**
 * 082 FR-178 — a PDF preview records its zoom and page layout for its type and a new one starts from them; a PDF that is
 * already open keeps its own view, and with the setting off nothing is recorded and a new one opens at the default.
 *
 * Layer: component — the PDF body over the fake PDF.js seam `pdf-preview.test.ts` uses, and the real remembered-view store.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import type { PdfDocument, PdfOpenResult } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const openPdf = vi.hoisted(() => vi.fn<(bytes: Uint8Array) => Promise<PdfOpenResult>>());
vi.mock('../../src/renderer/preview/providers/pdf/pdf-renderer.js', () => ({ openPdf }));

import { PdfBody } from '../../src/renderer/preview/providers/pdf/pdf-body.js';
import { loadRememberedViews, recordRememberedView, rememberedViewOf, resetRememberedViewsForTest } from '../../src/renderer/preview/remembered-view-store.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

const fakeDoc = (pageCount: number): PdfDocument => ({
  pageCount,
  page: () =>
    Promise.resolve({
      width: 600,
      height: 800,
      render: () => Promise.resolve(),
      renderText: () => Promise.resolve(() => undefined), text: () => Promise.resolve(''),
      links: () => Promise.resolve([]),
    }),
  destroy: vi.fn(),
});

const props = (panelId: string, remembering = true): PreviewBodyProps => ({
  panelId,
  content: { kind: 'resource', url: `throng-preview://source/${panelId}?rev=1` },
  filePath: `D:/proj/${panelId}.pdf`,
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true, ...(remembering ? {} : { rememberView: false }) },
  initialViewState: undefined,
  onViewStateCapture: vi.fn(),
  onFollow: vi.fn(),
  onNotice: vi.fn(),
  onDrawn: vi.fn(),
  onBodyFailure: vi.fn(),
  onStatusReadout: vi.fn(),
  readSource: () => Promise.resolve({ ok: true as const, bytes: BYTES, mime: 'application/pdf' }),
});

function mount(p: PreviewBodyProps) {
  const host = document.createElement('div');
  host.style.setProperty('--throng-zoom-preview', '1');
  host.setAttribute('data-panel-host', p.panelId);
  document.body.appendChild(host);
  return render(createElement(PdfBody, p), { container: host });
}

const lastReadout = (p: PreviewBodyProps): string => String((p.onStatusReadout as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] ?? '');
const layoutPressed = (panelId: string, layout: 'single' | 'two' | 'wrap'): boolean =>
  screen.getByTestId(`pdf-layout-${layout}-${panelId}`).getAttribute('aria-pressed') === 'true';

beforeEach(async () => {
  resetRememberedViewsForTest();
  Reflect.set(window, 'throng', { previewViews: { get: () => Promise.resolve({}), set: vi.fn(() => Promise.resolve(true)) } });
  await loadRememberedViews();
  openPdf.mockReset();
  openPdf.mockImplementation(() => Promise.resolve({ ok: true, doc: fakeDoc(3) }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'throng');
});

describe('a PDF preview remembers its zoom and page layout (FR-178)', () => {
  it('records the last zoom and layout set in panel A; a new panel B opens at them; the open panel C is not moved', async () => {
    const pc = props('c');
    const c = mount(pc);
    await waitFor(() => screen.getByTestId('pdf-layout-two-c'));
    expect(layoutPressed('c', 'single')).toBe(true);

    const pa = props('a');
    const a = mount(pa);
    await waitFor(() => screen.getByTestId('pdf-layout-two-a'));
    fireEvent.click(screen.getByTestId('pdf-zoom-actual-a'));
    fireEvent.click(screen.getByTestId('pdf-zoom-in-a'));
    fireEvent.click(screen.getByTestId('pdf-layout-two-a'));
    await waitFor(() => expect(rememberedViewOf('pdf')).toMatchObject({ layout: 'two', fit: false, scale: 1.25 }));
    a.unmount();

    const pb = props('b');
    mount(pb);
    await waitFor(() => screen.getByTestId('pdf-layout-two-b'));
    expect(layoutPressed('b', 'two')).toBe(true);
    await waitFor(() => expect(lastReadout(pb)).toContain('125%'));

    expect(layoutPressed('c', 'single'), 'the open panel kept its layout').toBe(true);
    expect(lastReadout(pc)).not.toContain('125%');
    c.unmount();
  });

  it('a PDF opened from the remembered view records nothing of its own', async () => {
    recordRememberedView('pdf', { fit: false, scale: 2, layout: 'wrap' });
    const p = props('b');
    mount(p);
    await waitFor(() => screen.getByTestId('pdf-layout-wrap-b'));
    expect(rememberedViewOf('pdf')).toEqual({ fit: false, scale: 2, layout: 'wrap' });
  });

  it('with the setting off, records nothing, and a new PDF opens at the default', async () => {
    recordRememberedView('pdf', { fit: false, scale: 2, layout: 'two' });
    const p = props('b', false);
    mount(p);
    await waitFor(() => screen.getByTestId('pdf-layout-two-b'));
    expect(layoutPressed('b', 'single')).toBe(true);
    fireEvent.click(screen.getByTestId('pdf-layout-wrap-b'));
    fireEvent.click(screen.getByTestId('pdf-zoom-in-b'));
    expect(rememberedViewOf('pdf')).toEqual({ fit: false, scale: 2, layout: 'two' });
  });

  it('Fit is remembered as Fit', async () => {
    const pa = props('a');
    const a = mount(pa);
    await waitFor(() => screen.getByTestId('pdf-layout-two-a'));
    fireEvent.click(screen.getByTestId('pdf-zoom-actual-a'));
    fireEvent.click(screen.getByTestId('pdf-fit-a'));
    await waitFor(() => expect(rememberedViewOf('pdf')).toMatchObject({ fit: true }));
    expect(rememberedViewOf('pdf')?.scale).toBeUndefined();
    a.unmount();
  });

  it('a body that remounts for the same file comes back to its own view, not to what was remembered since', async () => {
    const p = props('a');
    const first = mount(p);
    await waitFor(() => screen.getByTestId('pdf-layout-two-a'));
    fireEvent.click(screen.getByTestId('pdf-layout-two-a'));
    first.unmount();
    recordRememberedView('pdf', { layout: 'wrap' });
    mount(p);
    await waitFor(() => screen.getByTestId('pdf-layout-two-a'));
    expect(layoutPressed('a', 'two')).toBe(true);
  });
});

void act;
