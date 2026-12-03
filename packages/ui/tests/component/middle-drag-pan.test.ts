/**
 * #788 (004 FR-019a) — holding the middle button and dragging scrolls a given box with the pointer, on each axis
 * that overflows.
 *
 * Layer: component — which axes move, by how much, the cursor class and which presses are left alone are all in what
 * the handlers do to the DOM. jsdom lays nothing out, so the scroll extent is stubbed on the element.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement, useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { MIDDLE_DRAG_PAN_CLASS, useMiddleDragPan } from '../../src/renderer/common/use-middle-drag-scroll.js';

/** A body whose child box scrolls; the drag starts anywhere in the body. */
function Body() {
  const scroller = useRef<HTMLDivElement | null>(null);
  const pan = useMiddleDragPan(() => scroller.current);
  return createElement(
    'div',
    { 'data-testid': 'body', ...pan },
    createElement('div', { 'data-testid': 'scroller', ref: scroller }, createElement('p', { 'data-testid': 'row' }, 'row')),
  );
}

/** Give `el` a scroll extent: larger than its box on each axis named. */
function overflow(el: HTMLElement, axes: { x: boolean; y: boolean }): void {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: axes.x ? 1500 : 400 });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: axes.y ? 2000 : 500 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 500 });
}

function mount(axes: { x: boolean; y: boolean }) {
  render(createElement(Body));
  const body = screen.getByTestId('body');
  const scroller = screen.getByTestId('scroller');
  overflow(scroller, axes);
  scroller.scrollLeft = 100;
  scroller.scrollTop = 300;
  return { body, scroller, row: screen.getByTestId('row') };
}

const press = (el: HTMLElement, init: Record<string, unknown> = {}): boolean =>
  fireEvent.pointerDown(el, { button: 1, buttons: 4, clientX: 200, clientY: 200, pointerId: 1, ...init });
/** Testing Library has no `auxClick` helper; this is the event Chromium sends after a middle release. */
const auxClick = (el: HTMLElement): boolean =>
  fireEvent(el, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
const move = (el: HTMLElement, x: number, y: number, pointerId = 1): void => {
  fireEvent.pointerMove(el, { buttons: 4, clientX: x, clientY: y, pointerId });
};

describe('middle-button drag pans a box', () => {
  it('scrolls both axes with the pointer when both overflow, with the grabbing cursor while it lasts', () => {
    const { body, scroller, row } = mount({ x: true, y: true });
    expect(press(row)).toBe(false); // prevented: no autoscroll, no focus, no selection
    expect(body).toHaveClass(MIDDLE_DRAG_PAN_CLASS);
    move(body, 170, 120);
    // The content follows the pointer: dragged left 30 and up 80, the scroll moves right 30 and down 80.
    expect(scroller.scrollLeft).toBe(130);
    expect(scroller.scrollTop).toBe(380);
  });

  it('moves only the axis that overflows', () => {
    const { body, scroller, row } = mount({ x: false, y: true });
    press(row);
    move(body, 170, 120);
    expect(scroller.scrollLeft).toBe(100);
    expect(scroller.scrollTop).toBe(380);
  });

  it('moves only the horizontal axis when only it overflows', () => {
    const { body, scroller, row } = mount({ x: true, y: false });
    press(row);
    move(body, 170, 120);
    expect(scroller.scrollLeft).toBe(130);
    expect(scroller.scrollTop).toBe(300);
  });

  it('leaves the press alone when neither axis overflows', () => {
    const { body, scroller, row } = mount({ x: false, y: false });
    expect(press(row)).toBe(true);
    expect(body).not.toHaveClass(MIDDLE_DRAG_PAN_CLASS);
    move(body, 170, 120);
    expect(scroller.scrollLeft).toBe(100);
    expect(scroller.scrollTop).toBe(300);
    expect(auxClick(row)).toBe(true);
  });

  it('swallows the compatibility mousedown and the auxclick of a press it took', () => {
    const { row } = mount({ x: true, y: true });
    press(row);
    expect(fireEvent.mouseDown(row, { button: 1 })).toBe(false);
    expect(auxClick(row)).toBe(false);
  });

  it('ends on the middle button release', () => {
    const { body, scroller, row } = mount({ x: true, y: true });
    press(row);
    fireEvent.pointerUp(body, { button: 1, pointerId: 1 });
    expect(body).not.toHaveClass(MIDDLE_DRAG_PAN_CLASS);
    move(body, 0, 0);
    expect(scroller.scrollLeft).toBe(100);
    expect(scroller.scrollTop).toBe(300);
  });

  it.each([
    ['the pointer capture is lost', (body: HTMLElement) => fireEvent.lostPointerCapture(body, { pointerId: 1 })],
    ['Escape is pressed', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['the window loses focus', () => fireEvent.blur(window)],
  ])('ends when %s', (_why, end) => {
    const { body, scroller, row } = mount({ x: true, y: true });
    press(row);
    end(body);
    expect(body).not.toHaveClass(MIDDLE_DRAG_PAN_CLASS);
    move(body, 0, 0);
    expect(scroller.scrollTop).toBe(300);
  });

  it('does nothing new for a left-button drag', () => {
    const { body, scroller, row } = mount({ x: true, y: true });
    expect(press(row, { button: 0, buttons: 1 })).toBe(true);
    expect(body).not.toHaveClass(MIDDLE_DRAG_PAN_CLASS);
    fireEvent.pointerMove(body, { buttons: 1, clientX: 0, clientY: 0, pointerId: 1 });
    expect(scroller.scrollLeft).toBe(100);
    expect(scroller.scrollTop).toBe(300);
  });

  it('leaves Ctrl+middle-click to the zoom reset', () => {
    const { body, row } = mount({ x: true, y: true });
    expect(press(row, { ctrlKey: true })).toBe(true);
    expect(body).not.toHaveClass(MIDDLE_DRAG_PAN_CLASS);
  });
});
