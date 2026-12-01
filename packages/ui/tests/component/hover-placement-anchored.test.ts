import { render } from '@testing-library/react';
import { createElement, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAnchoredPosition } from '../../src/renderer/common/use-anchored-position.js';

/**
 * #757 / T319 — a hover popover near the window's right edge opens down-left at its full width; one that fits nowhere is
 * not shown. Layer: component — the shared hook over stubbed geometry (jsdom has no layout).
 */
const SIZE = { width: 300, height: 100 };

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

function Probe({ anchorRect, contentKey = 'text' }: { anchorRect: DOMRect; contentKey?: string }): ReactElement {
  const [anchor] = useState(() => {
    const el = document.createElement('button');
    el.getBoundingClientRect = () => anchorRect;
    return el;
  });
  const { ref, pos } = useAnchoredPosition<HTMLDivElement>(anchor, contentKey);
  return createElement('div', {
    ref,
    'data-testid': 'popover',
    style: { left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' },
  });
}

function mount(anchorRect: DOMRect): HTMLElement {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === 'popover' ? rect(0, 0, SIZE.width, SIZE.height) : rect(0, 0, 0, 0);
  });
  const view = render(createElement(Probe, { anchorRect }));
  return view.getByTestId('popover');
}

afterEach(() => vi.restoreAllMocks());

describe('a hover popover opens where it fits whole (#757)', () => {
  it('opens down-right in the open', () => {
    const el = mount(rect(100, 100, 20, 20));
    expect(el.style.left).toBe('100px');
    expect(el.style.visibility).toBe('visible');
  });

  it('near the right edge opens down-left, right-aligned to the anchor, with its full width on screen', () => {
    const anchor = rect(window.innerWidth - 30, 100, 20, 20);
    const el = mount(anchor);
    const left = parseFloat(el.style.left);
    expect(left).toBe(anchor.right - SIZE.width);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + SIZE.width).toBeLessThanOrEqual(window.innerWidth);
    expect(el.style.visibility).toBe('visible');
  });

  it('is not shown when it fits in none of the four', () => {
    const el = mount(rect(10, 10, window.innerWidth - 20, 20));
    // Wider than the room either side of a full-width anchor, and too tall above: nothing fits.
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === 'popover' ? rect(0, 0, window.innerWidth + 50, SIZE.height) : rect(0, 0, 0, 0);
    });
    const tooWide = render(createElement(Probe, { anchorRect: rect(10, 10, 20, 20) })).getAllByTestId('popover').at(-1)!;
    expect(tooWide.style.visibility).toBe('hidden');
    expect(el).toBeDefined();
  });

  // #757: a surface re-measured where it was last placed, near the right edge, is measured at its natural size.
  it('re-measures at its natural width when its content changes, so it is not squashed where it sat', () => {
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.testid !== 'popover') return rect(0, 0, 0, 0);
      const left = parseFloat(this.style.left || '0') || 0;
      const width = this.style.width === 'max-content' ? SIZE.width : Math.min(SIZE.width, Math.max(0, window.innerWidth - left));
      return rect(left, 0, width, SIZE.height);
    });
    const anchor = rect(window.innerWidth - 30, 100, 20, 20);
    const view = render(createElement(Probe, { anchorRect: anchor, contentKey: 'a' }));
    view.rerender(createElement(Probe, { anchorRect: anchor, contentKey: 'b' }));
    const el = view.getByTestId('popover');
    expect(parseFloat(el.style.left) + SIZE.width).toBeLessThanOrEqual(window.innerWidth);
    expect(el.style.visibility).toBe('visible');
  });
});
