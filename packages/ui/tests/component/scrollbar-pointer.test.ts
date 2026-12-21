/**
 * #862 — with the window's scrollbar handling installed (as `main.tsx` installs it), a press on a scroller's bar where
 * Chromium starts no drag still drags, Ctrl+click jumps, and the bar under the pointer marks its scroller for the
 * resize cursor. jsdom lays nothing out, so the scroller's box is given to it; Chromium's own drag is not here, and a
 * move that reaches the window stands for one it did not take.
 *
 * Layer: component — a real element and the handler as the entry installs it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WINDOWS_HOST_TRAITS, configureHostTraits } from '@throng/core';
import { SCROLLBAR_HOVER, installScrollbarPointer } from '../../src/renderer/common/scrollbar-pointer.js';

let uninstall: (() => void) | undefined;
let scroller: HTMLDivElement;

/** A 400 × 300 scroller at (100, 50) with 12px bars, holding 1,600 × 30,000 px of content. */
function makeScroller(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.overflowX = 'auto';
  el.style.overflowY = 'auto';
  const sizes: Record<string, number> = { clientWidth: 388, clientHeight: 288, scrollWidth: 1600, scrollHeight: 30000 };
  for (const [k, v] of Object.entries(sizes)) Object.defineProperty(el, k, { value: v });
  // jsdom keeps no scroll position; Chromium clamps one to the content.
  for (const [k, max] of [['scrollLeft', 1600 - 388], ['scrollTop', 30000 - 288]] as const) {
    let v = 0;
    Object.defineProperty(el, k, { get: () => v, set: (n: number) => { v = Math.min(max, Math.max(0, n)); } });
  }
  el.getBoundingClientRect = () => new DOMRect(100, 50, 400, 300);
  const child = document.createElement('div');
  el.append(child);
  document.body.append(el);
  return el;
}

const fire = (target: Element, type: string, init: PointerEventInit): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', ...init }));
};

beforeEach(() => {
  configureHostTraits(WINDOWS_HOST_TRAITS);
  uninstall = installScrollbarPointer(window);
  scroller = makeScroller();
});
afterEach(() => {
  uninstall?.();
  document.body.replaceChildren();
});

describe('a press on the bar that Chromium did not take', () => {
  it('drags the thumb with the moves that reach the page, and stops on release', () => {
    fire(scroller, 'pointerdown', { button: 0, buttons: 1, clientX: 120, clientY: 349.8 });
    fire(scroller, 'pointermove', { buttons: 1, clientX: 170, clientY: 349.8 });
    const after = scroller.scrollLeft;
    expect(after).toBeGreaterThan(150);
    fire(scroller, 'pointerup', { button: 0, buttons: 0, clientX: 170, clientY: 349.8 });
    fire(scroller, 'pointermove', { buttons: 1, clientX: 300, clientY: 349.8 });
    expect(scroller.scrollLeft).toBe(after);
  });

  it('leaves a press on the track beside the thumb to Chromium', () => {
    fire(scroller, 'pointerdown', { button: 0, buttons: 1, clientX: 400, clientY: 349.8 });
    fire(scroller, 'pointermove', { buttons: 1, clientX: 450, clientY: 349.8 });
    expect(scroller.scrollLeft).toBe(0);
  });

  it('leaves a press on the content alone', () => {
    fire(scroller.firstElementChild!, 'pointerdown', { button: 0, buttons: 1, clientX: 120, clientY: 340 });
    fire(scroller, 'pointermove', { buttons: 1, clientX: 170, clientY: 340 });
    expect(scroller.scrollLeft).toBe(0);
  });
});

describe('Ctrl+click on a bar', () => {
  it('scrolls so the thumb is centred on the pointer, on either bar', () => {
    fire(scroller, 'pointerdown', { button: 0, buttons: 1, ctrlKey: true, clientX: 294, clientY: 345 });
    expect(scroller.scrollLeft).toBeCloseTo(606);
    fire(scroller, 'pointerup', { button: 0, buttons: 0, clientX: 294, clientY: 345 });
    fire(scroller, 'pointerdown', { button: 0, buttons: 1, ctrlKey: true, clientX: 495, clientY: 194 });
    expect(scroller.scrollTop).toBeCloseTo((30000 - 288) / 2, -1);
  });

  it('does nothing on the content', () => {
    fire(scroller.firstElementChild!, 'pointerdown', { button: 0, buttons: 1, ctrlKey: true, clientX: 294, clientY: 200 });
    expect(scroller.scrollLeft).toBe(0);
  });
});

describe('the cursor over a bar', () => {
  it('marks the scroller with the bar\'s direction, and clears it off the bar', () => {
    fire(scroller, 'pointermove', { buttons: 0, clientX: 200, clientY: 345 });
    expect(scroller.getAttribute(SCROLLBAR_HOVER)).toBe('x');
    fire(scroller, 'pointermove', { buttons: 0, clientX: 495, clientY: 200 });
    expect(scroller.getAttribute(SCROLLBAR_HOVER)).toBe('y');
    fire(scroller.firstElementChild!, 'pointermove', { buttons: 0, clientX: 200, clientY: 200 });
    expect(scroller.hasAttribute(SCROLLBAR_HOVER)).toBe(false);
  });
});
