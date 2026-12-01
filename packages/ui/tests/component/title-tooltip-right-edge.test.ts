/**
 * #757 / T319 — a title tooltip near the window's right edge is placed at its NATURAL width, not squashed against the edge.
 *
 * The mechanism: an absolutely positioned box measured while its `left` sits near the right edge shrink-to-fits to the room
 * left of it, so a measurement taken there is already squashed and "fits". Placement measures the box at its natural size
 * (left 0, top 0, max-content) and only then moves it. jsdom has no layout, so the box's width is modelled the way a
 * browser gives it: the natural width, cut to the room right of its `left` unless it is sized `max-content`.
 *
 * Layer: component — the real host and the real pointer events; only the geometry is modelled.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TITLE_TOOLTIP_DELAY_MS, TitleTooltipHost, installTitleTooltips } from '../../src/renderer/common/title-tooltips.js';

const NATURAL = 300;
let uninstall: (() => void) | undefined;
let target: HTMLButtonElement;

/** What a browser measures for the tooltip: its natural width, unless `left` leaves less room and the width is not max-content. */
function modelledWidth(el: HTMLElement): number {
  if (el.getAttribute('role') !== 'tooltip') return 0;
  if (el.style.width === 'max-content') return NATURAL;
  const left = parseFloat(el.style.left || '0') || 0;
  return Math.min(NATURAL, Math.max(0, window.innerWidth - left));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return modelledWidth(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tooltip' ? 40 : 0;
  });
  render(createElement(TitleTooltipHost));
  uninstall = installTitleTooltips();
  target = document.createElement('button');
  target.title = 'A setting’s explanation, as long as a sentence can be';
  document.body.append(target);
});

afterEach(() => {
  uninstall?.();
  target.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a tooltip near the right edge (#757)', () => {
  it('is placed at its natural width, wholly inside the window', () => {
    fireEvent.pointerOver(target, { clientX: window.innerWidth - 12, clientY: 30 });
    act(() => vi.advanceTimersByTime(TITLE_TOOLTIP_DELAY_MS));
    const tip = screen.getByRole('tooltip');
    const left = parseFloat(tip.style.left);
    expect(tip.style.visibility).toBe('visible');
    // Not squashed: the box is as wide as its content, and all of it is on screen.
    expect(modelledWidth(tip)).toBe(NATURAL);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + modelledWidth(tip)).toBeLessThanOrEqual(window.innerWidth);
  });
});
