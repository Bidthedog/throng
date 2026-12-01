import { describe, expect, it } from 'vitest';
import { placeHover } from '../../src/renderer/common/hover-placement.js';

/**
 * #757 / T319 — a hover popover opens where it fits whole: down-right, else down-left, else up-right, else up-left, else
 * it does not show. Layer: unit — the function is pure.
 */
const VIEW = { width: 1000, height: 800 };
const SIZE = { width: 300, height: 120 };
const anchorAt = (left: number, top: number, w = 20, h = 20) => ({ left, top, right: left + w, bottom: top + h });

describe('placeHover (#757)', () => {
  it('opens down-right of the anchor when it fits', () => {
    expect(placeHover(anchorAt(100, 100), SIZE, VIEW)).toEqual({ placement: 'down-right', left: 100, top: 120 });
  });

  it('opens down-left near the right edge, right-aligned to the anchor, at its full width', () => {
    const p = placeHover(anchorAt(960, 100), SIZE, VIEW);
    expect(p).toEqual({ placement: 'down-left', left: 980 - 300, top: 120 });
  });

  it('opens up-right near the bottom edge', () => {
    expect(placeHover(anchorAt(100, 760), SIZE, VIEW)).toEqual({ placement: 'up-right', left: 100, top: 760 - 120 });
  });

  it('opens up-left in the bottom-right corner', () => {
    expect(placeHover(anchorAt(960, 760), SIZE, VIEW)).toEqual({ placement: 'up-left', left: 980 - 300, top: 760 - 120 });
  });

  it('does not show at all when it fits in none of the four', () => {
    expect(placeHover(anchorAt(500, 400), { width: 1200, height: 100 }, VIEW)).toBeNull();
    expect(placeHover(anchorAt(500, 400), { width: 100, height: 900 }, VIEW)).toBeNull();
    // Wider than the room either side of a centred anchor.
    expect(placeHover(anchorAt(300, 400, 400, 20), { width: 900, height: 100 }, VIEW)).toBeNull();
  });

  it('places nothing from an anchor that is itself outside the viewport', () => {
    expect(placeHover(anchorAt(1400, 100), SIZE, VIEW)).toBeNull();
    expect(placeHover(anchorAt(100, 1200), SIZE, VIEW)).toBeNull();
  });

  it('counts a popover that exactly fills the room as fitting', () => {
    expect(placeHover(anchorAt(700, 100), { width: 300, height: 100 }, VIEW)?.placement).toBe('down-right');
  });
});
