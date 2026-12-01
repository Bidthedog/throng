import { describe, expect, it } from 'vitest';
import { createStaticDisplayInfo, WINDOW_TITLE_BAR_HEIGHT } from '../../../src/display/static-display-info.js';
import type { DisplayDescriptor } from '../../../src/abstractions/display-info.js';

/**
 * 082 FR-126 — a window counts as visible only when its whole title bar lies on connected displays; one that fails
 * moves the shortest distance that puts the bar on a display, and shrinks to fit a display it is larger than, never
 * below the minimum size.
 */
const BAR = WINDOW_TITLE_BAR_HEIGHT;
const LIMITS = { minWidth: 600, minHeight: 400 };

const single = (): DisplayDescriptor[] => [{ id: 'a', bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
const pair = (): DisplayDescriptor[] => [
  { id: 'a', bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 'b', bounds: { x: 1920, y: 0, width: 1280, height: 1024 } },
];

describe('a window is visible only with its whole title bar on a display', () => {
  it('is visible when the whole window is on a display', () => {
    const di = createStaticDisplayInfo(single());
    expect(di.isVisible({ x: 100, y: 100, width: 800, height: 600 })).toBe(true);
  });

  it('is not visible when its body shows but its title bar sits above the display', () => {
    const di = createStaticDisplayInfo(single());
    expect(di.isVisible({ x: 100, y: -BAR + 4, width: 800, height: 600 })).toBe(false);
  });

  it('is not visible when the window controls at the right end hang off the display', () => {
    const di = createStaticDisplayInfo(single());
    expect(di.isVisible({ x: 1920 - 400, y: 50, width: 800, height: 600 })).toBe(false);
  });

  it('is visible when the title bar crosses from one connected display to the next', () => {
    const di = createStaticDisplayInfo(pair());
    expect(di.isVisible({ x: 1500, y: 50, width: 800, height: 600 })).toBe(true);
  });

  it('is not visible when the title bar crosses a gap between displays', () => {
    const di = createStaticDisplayInfo([
      { id: 'a', bounds: { x: 0, y: 0, width: 1000, height: 800 } },
      { id: 'b', bounds: { x: 1200, y: 0, width: 1000, height: 800 } },
    ]);
    expect(di.isVisible({ x: 800, y: 50, width: 600, height: 400 })).toBe(false);
  });

  it('is visible with the body below the display, so long as the whole title bar is on it', () => {
    const di = createStaticDisplayInfo(single());
    expect(di.isVisible({ x: 100, y: 1080 - BAR, width: 800, height: 600 })).toBe(true);
  });
});

describe('a window that fails moves the shortest distance', () => {
  it('leaves a visible window exactly as it is', () => {
    const di = createStaticDisplayInfo(single());
    const bounds = { x: 100, y: 100, width: 800, height: 600 };
    expect(di.clampToVisible(bounds, LIMITS)).toEqual(bounds);
  });

  it('moves a title bar that is above the display down by exactly the missing amount', () => {
    const di = createStaticDisplayInfo(single());
    const moved = di.clampToVisible({ x: 100, y: -20, width: 800, height: 600 }, LIMITS);
    expect(moved).toMatchObject({ x: 100, y: 0, width: 800, height: 600 });
  });

  it('moves a window hanging off the right edge left by exactly the overhang', () => {
    const di = createStaticDisplayInfo(single());
    const moved = di.clampToVisible({ x: 1700, y: 50, width: 800, height: 600 }, LIMITS);
    expect(moved).toMatchObject({ x: 1920 - 800, y: 50, width: 800, height: 600 });
  });

  it('moves a window left on a disconnected monitor to the nearest connected display, not the primary', () => {
    const di = createStaticDisplayInfo(pair());
    const moved = di.clampToVisible({ x: 5000, y: 100, width: 800, height: 600 }, LIMITS);
    expect(moved.displayId).toBe('b');
    expect(di.isVisible(moved)).toBe(true);
    expect(moved.x).toBe(3200 - 800);
  });

  it('keeps every result visible', () => {
    const di = createStaticDisplayInfo(pair());
    for (const bounds of [
      { x: -9000, y: -9000, width: 900, height: 700 },
      { x: 9000, y: 9000, width: 900, height: 700 },
      { x: 1900, y: -10, width: 900, height: 700 },
      { x: 3100, y: 1000, width: 900, height: 700 },
    ]) {
      expect(di.isVisible(di.clampToVisible(bounds, LIMITS)), JSON.stringify(bounds)).toBe(true);
    }
  });
});

describe('a window larger than the display it lands on shrinks to fit', () => {
  it('takes the display size, at the display origin', () => {
    const di = createStaticDisplayInfo([{ id: 'small', bounds: { x: 0, y: 0, width: 1280, height: 720 } }]);
    const moved = di.clampToVisible({ x: -200, y: -200, width: 2000, height: 1200 }, LIMITS);
    expect(moved).toMatchObject({ x: 0, y: 0, width: 1280, height: 720 });
  });

  it('never goes below the minimum window size', () => {
    const di = createStaticDisplayInfo([{ id: 'tiny', bounds: { x: 0, y: 0, width: 500, height: 300 } }]);
    const moved = di.clampToVisible({ x: 900, y: 900, width: 2000, height: 1200 }, LIMITS);
    expect(moved.width).toBeGreaterThanOrEqual(LIMITS.minWidth);
    expect(moved.height).toBeGreaterThanOrEqual(LIMITS.minHeight);
  });
});
