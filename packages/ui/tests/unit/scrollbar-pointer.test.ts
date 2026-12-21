/**
 * #862 — where a point falls on a scroller's scrollbar, where its thumb is drawn, and where Ctrl+click and a drag of
 * our own scroll to. What the handler does with real elements is in `tests/component/scrollbar-pointer.test.ts`.
 *
 * Layer: unit — pure geometry, and the stylesheet and entry file read as text.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCROLLBAR_MIN_THUMB, barAt, dragScroll, jumpScroll, onThumb, type ScrollerBox } from '../../src/renderer/common/scrollbar-pointer.js';

/** A 400 × 300 scroller at (100, 50) with 12px bars, holding 1,600 × 30,000 px of content. */
const box = (over: Partial<ScrollerBox> = {}): ScrollerBox => ({
  left: 100,
  top: 50,
  right: 500,
  bottom: 350,
  borderLeft: 0,
  borderTop: 0,
  borderRight: 0,
  borderBottom: 0,
  clientWidth: 388,
  clientHeight: 288,
  scrollWidth: 1600,
  scrollHeight: 30000,
  scrollLeft: 0,
  scrollTop: 0,
  barX: true,
  barY: true,
  ...over,
});

describe('barAt', () => {
  it('finds the horizontal bar down to the scroller\'s outer edge, where Chromium starts no drag', () => {
    expect(barAt(box(), 150, 338)?.axis).toBe('x');
    expect(barAt(box(), 150, 349.9)?.axis).toBe('x');
    expect(barAt(box(), 150, 350)?.axis).toBe('x');
    expect(barAt(box(), 150, 337.9)).toBeNull();
  });

  it('finds the vertical bar to the right of the content', () => {
    const p = barAt(box(), 495, 200);
    expect(p?.axis).toBe('y');
    expect(p?.along).toBe(150);
    expect(barAt(box(), 487, 200)).toBeNull();
  });

  it('leaves the corner, a bar with nothing to scroll, and a hidden overflow alone', () => {
    expect(barAt(box(), 495, 345)).toBeNull();
    expect(barAt(box({ scrollWidth: 388 }), 150, 345)).toBeNull();
    expect(barAt(box({ barX: false }), 150, 345)).toBeNull();
  });

  it('stops at the border', () => {
    const bordered = box({ borderBottom: 2, clientHeight: 286 });
    expect(barAt(bordered, 150, 347)?.axis).toBe('x');
    expect(barAt(bordered, 150, 349)).toBeNull();
  });

  it('draws the thumb at its length in proportion, never shorter than the minimum', () => {
    const h = barAt(box(), 150, 345)!;
    expect(h.thumbLength).toBeCloseTo((388 * 388) / 1600);
    const v = barAt(box(), 495, 100)!;
    expect(v.thumbLength).toBe(SCROLLBAR_MIN_THUMB);
  });

  it('places the thumb by the scroll position', () => {
    const end = barAt(box({ scrollLeft: 1212 }), 150, 345)!;
    expect(end.thumbStart + end.thumbLength).toBeCloseTo(388);
    expect(onThumb(end)).toBe(false);
    expect(onThumb(barAt(box({ scrollLeft: 1212 }), 480, 345)!)).toBe(true);
  });
});

describe('jumpScroll', () => {
  it('centres the thumb on the point, and stops at either end', () => {
    const p = barAt(box(), 100 + 194, 345)!;
    expect(jumpScroll(p)).toBeCloseTo(606);
    expect(jumpScroll(barAt(box(), 101, 345)!)).toBe(0);
    expect(jumpScroll(barAt(box(), 487, 345)!)).toBe(1212);
  });
});

describe('dragScroll', () => {
  it('moves the content by the thumb\'s travel, and stops at either end', () => {
    const p = barAt(box(), 120, 345)!;
    const free = 388 - p.thumbLength;
    expect(dragScroll(p, 0, free / 2)).toBeCloseTo(606);
    expect(dragScroll(p, 0, -50)).toBe(0);
    expect(dragScroll(p, 1000, free)).toBe(1212);
  });
});

describe('wiring', () => {
  const renderer = join(__dirname, '../../src/renderer');

  it('draws the thumb no shorter than the minimum the geometry assumes', () => {
    const css = readFileSync(join(renderer, 'theme.css'), 'utf8');
    const rule = /\n::-webkit-scrollbar-thumb \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(rule).toContain(`min-width: ${SCROLLBAR_MIN_THUMB}px;`);
    expect(rule).toContain(`min-height: ${SCROLLBAR_MIN_THUMB}px;`);
    expect(css).toMatch(/\[data-scrollbar-hover='x'\] \{\s*cursor: ew-resize/);
    expect(css).toMatch(/\[data-scrollbar-hover='y'\] \{\s*cursor: ns-resize/);
  });

  it('is installed at the entry every window shares', () => {
    expect(readFileSync(join(renderer, 'main.tsx'), 'utf8')).toContain('installScrollbarPointer(window);');
  });
});
