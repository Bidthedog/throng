import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * 082 FR-061, SC-026 — a PDF page's drawing never exceeds `PDF_PAGE_PIXEL_MAX` pixels, whatever the page box, the view
 * zoom, the panel zoom and the display density; a page that would is painted at the highest resolution inside the bound
 * and stretched to its laid-out size (the canvas's CSS box is the page's, so a smaller bitmap stretches).
 *
 * Layer: unit — the library door with a fake PDF engine, so the bound is read off the canvas the engine is asked to
 * paint into.
 */
interface FakeCanvas {
  width: number;
  height: number;
  getContext: () => { drawImage: () => void };
}

const painted: Array<{ width: number; height: number }> = [];

vi.mock('../../../src/renderer/preview/pdf-library.js', () => ({
  loadPdfJs: async () => ({
    worker: {},
    lib: {
      AnnotationMode: { ENABLE: 1 },
      getDocument: ({ data }: { data: Uint8Array }) => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => {
            const box = JSON.parse(new TextDecoder().decode(data)) as { w: number; h: number };
            return {
              getViewport: ({ scale }: { scale: number }) => ({
                width: box.w * scale,
                height: box.h * scale,
                convertToViewportPoint: () => [0, 0],
              }),
              render: ({ canvas }: { canvas: FakeCanvas }) => {
                painted.push({ width: canvas.width, height: canvas.height });
                return { promise: Promise.resolve(), cancel: () => undefined };
              },
            };
          },
        }),
        destroy: async () => undefined,
      }),
    },
  }),
}));

// The font and CMap URLs resolve against the page's `document`, which this node test has none of; they play no part
// in the bound (`pdf-resources.test.ts` covers them).
vi.mock('../../../src/renderer/preview/pdf-resources.js', () => ({
  pdfResourceParams: () => ({ standardFontDataUrl: 'file:///r/pdfjs/standard_fonts/', cMapUrl: 'file:///r/pdfjs/cmaps/', cMapPacked: true }),
}));

import { PDF_PAGE_PIXEL_MAX, openPdf } from '../../../src/renderer/preview/providers/pdf/pdf-renderer.js';

const canvases = (): FakeCanvas => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => undefined }) });

async function paint(box: { w: number; h: number }, scale: number, pixelRatio: number): Promise<{ width: number; height: number }> {
  const opened = await openPdf(new TextEncoder().encode(JSON.stringify(box)));
  if (!opened.ok) throw new Error('the fake engine opens');
  const page = await opened.doc.page(1);
  const shown = canvases();
  vi.stubGlobal('document', { createElement: canvases });
  painted.length = 0;
  await page.render(shown as unknown as HTMLCanvasElement, scale, pixelRatio);
  return painted[0]!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a page paint stays inside the pixel bound (FR-061)', () => {
  it('names the bound', () => {
    expect(PDF_PAGE_PIXEL_MAX).toBe(16_777_216);
  });

  it.each([
    [{ w: 612, h: 792 }],
    [{ w: 14_400, h: 14_400 }],
    [{ w: 200_000, h: 100 }],
    [{ w: 50_000, h: 50_000 }],
  ])('for the page box %j at every zoom and density', async (box) => {
    for (const scale of [0.25, 1, 4, 10, 80]) {
      for (const pixelRatio of [1, 1.5, 2, 3, 4]) {
        const drawn = await paint(box, scale, pixelRatio);
        expect(drawn.width * drawn.height, `${scale} x ${pixelRatio}`).toBeLessThanOrEqual(PDF_PAGE_PIXEL_MAX);
        expect(drawn.width).toBeLessThanOrEqual(32_767);
        expect(drawn.height).toBeLessThanOrEqual(32_767);
        expect(drawn.width).toBeGreaterThanOrEqual(1);
        expect(drawn.height).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('paints at the highest resolution inside the bound, keeping the page’s proportions', async () => {
    const drawn = await paint({ w: 612, h: 792 }, 80, 2);
    expect(drawn.width * drawn.height).toBeGreaterThan(PDF_PAGE_PIXEL_MAX * 0.99);
    expect(drawn.width / drawn.height).toBeCloseTo(612 / 792, 2);
  });

  it('leaves a page that fits at the resolution it was asked for', async () => {
    const drawn = await paint({ w: 612, h: 792 }, 1.5, 2);
    expect(drawn).toEqual({ width: Math.floor(612 * 3), height: Math.floor(792 * 3) });
  });
});
