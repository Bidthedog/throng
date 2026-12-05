/**
 * PDF.js is told where the app's copies of its standard fonts and CMaps are, by both places that open a PDF: the
 * PDF Preview (`openPdf`) and the PDF print path (`drawPdfPages`). Without `standardFontDataUrl` PDF.js warns on
 * every page that names a non-embedded standard font and draws a fallback.
 *
 * Also: the explorer's empty drag image loads from a `blob:` URL, which the renderer CSP's `img-src` allows, where
 * the drag library's own loaded a `data:` URI the CSP blocks.
 *
 * Layer: component — both modules need a DOM (`document.baseURI`, `Image`); PDF.js is stood in for, since the
 * question is only what `getDocument` is handed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const getDocument = vi.hoisted(() =>
  vi.fn((_params: Record<string, unknown>) => ({
    promise: Promise.reject(Object.assign(new Error('not a PDF'), { name: 'InvalidPDFException' })),
    destroy: () => Promise.resolve(),
  })),
);

vi.mock('../../src/renderer/preview/pdf-library.js', () => ({
  loadPdfJs: () => Promise.resolve({ worker: {}, lib: { getDocument } }),
}));

import { openPdf } from '../../src/renderer/preview/providers/pdf/pdf-renderer.js';
import { drawPdfPages } from '../../src/renderer/preview/print/pdf-printable.js';
import { pdfResourceParams } from '../../src/renderer/preview/pdf-resources.js';
import { getEmptyImage } from '../../src/renderer/explorer/empty-drag-image.js';

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

afterEach(() => {
  getDocument.mockClear();
  vi.restoreAllMocks();
});

describe("PDF.js's font and CMap data", () => {
  it('resolves beside the renderer page, each URL ending in a slash as PDF.js requires', () => {
    expect(pdfResourceParams('file:///app/packages/ui/dist/renderer/index.html?about=1')).toEqual({
      standardFontDataUrl: 'file:///app/packages/ui/dist/renderer/pdfjs/standard_fonts/',
      cMapUrl: 'file:///app/packages/ui/dist/renderer/pdfjs/cmaps/',
      cMapPacked: true,
    });
  });

  it('is handed to getDocument by the PDF Preview', async () => {
    await expect(openPdf(BYTES)).resolves.toMatchObject({ ok: false });
    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(getDocument.mock.calls[0]![0]).toMatchObject(pdfResourceParams());
  });

  it('is handed to getDocument when a PDF is drawn for printing', async () => {
    await expect(drawPdfPages(BYTES)).rejects.toThrow('not a PDF');
    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(getDocument.mock.calls[0]![0]).toMatchObject(pdfResourceParams());
  });
});

describe("the explorer's empty drag image", () => {
  it('loads from a blob: URL, never a data: URI, and is one shared element', () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:file:///empty-gif');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });

    const image = getEmptyImage();
    expect(image).toBeInstanceOf(HTMLImageElement);
    expect(image.src).toBe('blob:file:///empty-gif');
    expect(createObjectURL.mock.calls[0]![0].type).toBe('image/gif');
    expect(getEmptyImage()).toBe(image);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
