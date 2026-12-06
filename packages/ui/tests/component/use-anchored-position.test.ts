/**
 * `useAnchoredPosition` — the placement the tab popover and the attention popover share: measured in a
 * layout effect from the anchor's rect and the surface's own size, run through `clampToViewport`, held
 * as `null` (so the caller keeps the surface invisible) until it has been placed, and not re-set for a
 * sub-half-pixel change.
 *
 * Layer: component — a hook over `getBoundingClientRect` and `innerWidth/innerHeight`, which a DOM can be
 * told the answers to. The clamp's own arithmetic is `clamp-to-viewport.test.ts`'s.
 *
 * ANTI-VACUITY CONTROL: skip the measurement in the hook and the "placed" tests stay at `null`; drop the
 * `GAP` and the gap test fails.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement, useState, type ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ANCHOR_GAP, useAnchoredPosition } from '../../src/renderer/common/use-anchored-position.js';

type Rect = { left: number; right: number; top: number; bottom: number; width: number; height: number };
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as Rect as DOMRect;

let anchorRect = rect(100, 100, 20, 20);
let surfaceRect = rect(0, 0, 200, 50);
let placements = 0;

function Probe({ anchor, contentKey }: { anchor: HTMLElement | null; contentKey: string }): ReactElement {
  const { ref, pos } = useAnchoredPosition<HTMLDivElement>(anchor, contentKey);
  placements++;
  return createElement('div', {
    ref,
    'data-testid': 'surface',
    'data-placed': pos === null ? 'no' : `${pos.left},${pos.top}`,
  });
}

function Host(): ReactElement {
  const [key, setKey] = useState('a');
  return createElement('div', null,
    createElement('button', { 'data-testid': 'change', onClick: () => setKey('b') }),
    createElement(Probe, { anchor: document.getElementById('anchor'), contentKey: key }));
}

function mountWith(): void {
  const el = document.createElement('div');
  el.id = 'anchor';
  el.getBoundingClientRect = () => anchorRect;
  document.body.append(el);
  render(createElement(Host));
}

afterEach(() => {
  document.getElementById('anchor')?.remove();
  anchorRect = rect(100, 100, 20, 20);
  surfaceRect = rect(0, 0, 200, 50);
  placements = 0;
});

// jsdom answers zeroes for every element, so the surface (the only element the Probe measures besides the
// anchor, which has its own) is told its size through the prototype for the length of this file.
const original = HTMLElement.prototype.getBoundingClientRect;
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.dataset['testid'] === 'surface' ? surfaceRect : original.call(this);
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = original;
});

describe('useAnchoredPosition', () => {
  it('places the surface under the anchor, with the shared gap, before the caller paints it', () => {
    window.innerWidth = 1000;
    window.innerHeight = 800;
    mountWith();
    // Opens at the anchor's left, below its bottom edge plus the gap.
    expect(screen.getByTestId('surface')).toHaveAttribute('data-placed', `100,${120 + ANCHOR_GAP}`);
  });

  it('flips above the anchor when there is no room below', () => {
    window.innerWidth = 1000;
    window.innerHeight = 140;
    mountWith();
    const [, top] = screen.getByTestId('surface').getAttribute('data-placed')!.split(',').map(Number);
    expect(top).toBeLessThan(100);
  });

  it('re-places when the content key changes, and not otherwise', () => {
    window.innerWidth = 1000;
    window.innerHeight = 800;
    mountWith();
    const first = screen.getByTestId('surface').getAttribute('data-placed');
    surfaceRect = rect(0, 0, 200, 90);
    anchorRect = rect(100, 300, 20, 20);
    act(() => screen.getByTestId('change').click());
    expect(screen.getByTestId('surface').getAttribute('data-placed')).not.toBe(first);
  });

  it('does not set state again for a change under half a pixel', () => {
    window.innerWidth = 1000;
    window.innerHeight = 800;
    mountWith();
    const before = placements;
    anchorRect = rect(100.2, 100, 20, 20);
    act(() => screen.getByTestId('change').click());
    // One render for the key change itself; the 0.2px shift must not cost a second.
    expect(placements - before).toBe(1);
  });

  // #803 follow-up — a File Explorer row scrolled sideways runs past its pane and the window. Placed beside the WHOLE
  // row, a 350px surface fitted on neither side and was never shown; placed beside the part the user can see, it fits.
  it('places beside the visible part of an anchor that runs past its clipping pane and the window', () => {
    window.innerWidth = 1280;
    window.innerHeight = 800;
    surfaceRect = rect(0, 0, 350, 40);
    const pane = document.createElement('div');
    pane.style.overflowX = 'auto';
    pane.getBoundingClientRect = () => rect(960, 90, 320, 600);
    const row = document.createElement('div');
    row.id = 'anchor';
    row.getBoundingClientRect = () => anchorRect;
    anchorRect = rect(965, 100, 700, 20); // ends at 1665, far past the window's 1280
    pane.append(row);
    document.body.append(pane);
    render(createElement(Host));
    const placed = screen.getByTestId('surface').getAttribute('data-placed');
    expect(placed).not.toBe('no');
    const [left] = placed!.split(',').map(Number);
    expect(left + 350).toBeLessThanOrEqual(1280);
    pane.remove();
  });

  it('stays unplaced with no anchor', () => {
    render(createElement(Probe, { anchor: null, contentKey: 'a' }));
    expect(screen.getByTestId('surface')).toHaveAttribute('data-placed', 'no');
  });
});
