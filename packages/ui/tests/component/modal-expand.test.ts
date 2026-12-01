/**
 * 082 FR-176 — a dialog expands from the control that opened it: the modal sets its transform-origin to that control's
 * centre and plays the expansion; with no trigger, or under reduced motion, it opens as it always did.
 *
 * Layer: component — the shared Modal; jsdom has no layout, so the boxes are fed through a getBoundingClientRect stand-in.
 * That the expansion looks right on screen is the CSS's; that it is applied, from where, and when it is skipped is here.
 *
 * ANTI-VACUITY: the three negative cases each assert the class is absent while the positive one asserts it present, so a
 * Modal that always animated, or never did, fails one side.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '../../src/renderer/common/modal.js';
import { cogRect } from '../../src/renderer/common/expand-from.js';

const BOX = { left: 300, top: 200, width: 400, height: 300 };
const rect = (r: { left: number; top: number; width: number; height: number }): DOMRect =>
  ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => ({}) }) as DOMRect;
const TRIGGER = rect({ left: 40, top: 10, width: 20, height: 20 }); // centre (50, 20)

let reduced = false;

beforeEach(() => {
  reduced = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('throng-modal')) return rect(BOX);
    if (this.getAttribute('data-testid') === 'a-button') return TRIGGER;
    if (this.getAttribute('data-testid') === 'title-bar-cog') return rect({ left: 900, top: 4, width: 30, height: 30 });
    return rect({ left: 0, top: 0, width: 0, height: 0 });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = (props: Record<string, unknown> = {}) =>
  render(createElement(Modal, { scope: 'app', testId: 'm', onDismiss: () => undefined, ...props }, 'body'));

describe('a dialog expands from where it was opened (FR-176)', () => {
  it('given an origin, sets the transform-origin to its centre, relative to the box, and plays the expansion', () => {
    open({ origin: TRIGGER });
    const box = screen.getByTestId('m');
    expect(box.classList.contains('throng-expand-in')).toBe(true);
    // (50 - 300, 20 - 200): the trigger's centre, measured from the box's top left.
    expect(box.style.transformOrigin).toBe('-250px -180px');
  });

  it('with no trigger, opens without animation', () => {
    open();
    expect(screen.getByTestId('m').classList.contains('throng-expand-in')).toBe(false);
    expect(screen.getByTestId('m').style.transformOrigin).toBe('');
  });

  it('an explicit null origin opens without animation, whatever was pressed', () => {
    const button = createElement('button', { 'data-testid': 'a-button' }, 'x');
    render(button);
    open(); // installs the recorder
    cleanup();
    render(button);
    fireEvent.pointerDown(screen.getByTestId('a-button'));
    open({ origin: null });
    expect(screen.getByTestId('m').classList.contains('throng-expand-in')).toBe(false);
  });

  it('with reduced motion, skips the animation', () => {
    reduced = true;
    open({ origin: TRIGGER });
    expect(screen.getByTestId('m').classList.contains('throng-expand-in')).toBe(false);
    expect(screen.getByTestId('m').style.transformOrigin).toBe('');
  });

  it('takes the control the user just pressed as its origin, once', () => {
    open(); // installs the recorder; this one has no press behind it
    cleanup();
    render(createElement('button', { 'data-testid': 'a-button' }, 'x'));
    fireEvent.pointerDown(screen.getByTestId('a-button'));
    act(() => undefined);
    const first = render(createElement(Modal, { scope: 'app', testId: 'one', onDismiss: () => undefined }, 'body'));
    const box = screen.getByTestId('one');
    expect(box.classList.contains('throng-expand-in')).toBe(true);
    expect(box.style.transformOrigin).toBe('-250px -180px');
    first.unmount();
    // The same press does not open a second dialog from the same place.
    render(createElement(Modal, { scope: 'app', testId: 'two', onDismiss: () => undefined }, 'body'));
    expect(screen.getByTestId('two').classList.contains('throng-expand-in')).toBe(false);
  });

  it('the cog is where About and Preferences expand from', () => {
    render(createElement('button', { 'data-testid': 'title-bar-cog' }, 'cog'));
    expect(cogRect()).toMatchObject({ left: 900, top: 4, width: 30, height: 30 });
  });

  it('keeps the animation off once it has ended, so the modal sits as before', () => {
    open({ origin: TRIGGER });
    const box = screen.getByTestId('m');
    fireEvent.animationEnd(box);
    expect(box.classList.contains('throng-expand-in')).toBe(false);
    expect(box.style.transformOrigin).toBe('');
  });
});
