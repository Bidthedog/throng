import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_PIXELS } from '../../../src/renderer/preview/blocks/picture.js';
import { rasterSize, rasteriseSvg, registerRasterSource } from '../../../src/renderer/preview/diagram/rasterise.js';

/**
 * 082 FR-062, SC-027 — Copy Image and a rich copy of a selection holding a picture or diagram produce an image no larger
 * than the picture pixel bound, a picture over it scaled down inside it with its aspect ratio kept.
 *
 * Layer: unit — the sizing rule, and the rasteriser over a fake canvas and bitmap (node has no canvas).
 */
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the size a picture is drawn at when it is copied (FR-062)', () => {
  it('keeps the natural size of a picture inside the bound', () => {
    expect(rasterSize(4000, 3000)).toEqual({ width: 4000, height: 3000 });
  });

  it('keeps a picture exactly at the bound', () => {
    expect(rasterSize(10_000, 10_000)).toEqual({ width: 10_000, height: 10_000 });
  });

  it.each([
    [20_000, 10_000],
    [10_001, 10_000],
    [60_000, 60_000],
    [1_000_000, 200],
    [100, 3_000_000],
  ])('fits %i x %i inside the bound, keeping its aspect ratio', (width, height) => {
    const fit = rasterSize(width, height);
    expect(fit.width * fit.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(fit.width).toBeGreaterThanOrEqual(1);
    expect(fit.height).toBeGreaterThanOrEqual(1);
    // Rounding to whole pixels moves the ratio by at most one pixel in the shorter side.
    if (fit.width > 100 && fit.height > 100) expect(Math.abs(fit.width / fit.height / (width / height) - 1)).toBeLessThan(0.02);
  });

  it('uses most of the bound for a picture over it', () => {
    const fit = rasterSize(20_000, 10_000);
    expect(fit.width * fit.height).toBeGreaterThan(MAX_IMAGE_PIXELS * 0.99);
  });
});

describe('an SVG is decoded at the bounded size, before any bitmap is allocated (FR-062, T248)', () => {
  const canvas = () => ({ width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => 'data:image/png;base64,AAAA' });

  it('a registered SVG blob asks for a bitmap no larger than the bound', async () => {
    const bitmaps: Array<{ w?: number; h?: number }> = [];
    class FakeImage {
      naturalWidth = 40_000;
      naturalHeight = 40_000;
      src = '';
      decode = async () => undefined;
    }
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    vi.stubGlobal('createImageBitmap', async (_source: unknown, options?: { resizeWidth?: number; resizeHeight?: number }) => {
      bitmaps.push({ w: options?.resizeWidth, h: options?.resizeHeight });
      const w = options?.resizeWidth ?? 40_000;
      const h = options?.resizeHeight ?? 40_000;
      return { width: w, height: h, close: () => undefined };
    });
    const svg = { ownerDocument: { createElement: canvas } } as unknown as SVGSVGElement;
    registerRasterSource(svg, async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }));
    await rasteriseSvg(svg);
    expect(bitmaps).toHaveLength(1);
    expect((bitmaps[0]!.w ?? 40_000) * (bitmaps[0]!.h ?? 40_000)).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
  });

  it('a diagram SVG is loaded as an image at the bounded size', async () => {
    const images: Array<{ w?: number; h?: number }> = [];
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(w?: number, h?: number) {
        images.push({ w, h });
      }
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    vi.stubGlobal('XMLSerializer', class { serializeToString = () => '<svg/>'; });
    const attrs: Record<string, string> = { width: '40000', height: '40000' };
    const copy = { setAttribute: (k: string, v: string) => void (attrs[k] = v) };
    const svg = {
      ownerDocument: { createElement: canvas },
      getAttribute: (k: string) => attrs[k] ?? null,
      cloneNode: () => copy,
    } as unknown as SVGSVGElement;
    await rasteriseSvg(svg);
    expect((images[0]!.w ?? 0) * (images[0]!.h ?? 0)).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(Number(attrs.width) * Number(attrs.height)).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
  });
});

describe('the rasteriser draws no larger than the bound (FR-062)', () => {
  it('scales a picture whose natural size is over the bound before it draws', async () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => 'data:image/png;base64,AAAA' };
    const doc = { createElement: () => canvas };
    const svg = { ownerDocument: doc } as unknown as SVGSVGElement;
    registerRasterSource(svg, async () => new Blob(['x'], { type: 'image/png' }));
    vi.stubGlobal('createImageBitmap', async () => ({ width: 20_000, height: 10_000, close: () => undefined }));
    await rasteriseSvg(svg);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(canvas.width / canvas.height).toBeCloseTo(2, 1);
  });
});
