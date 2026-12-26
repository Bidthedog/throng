/**
 * MT-02 (#442): a hover title on the Help window's toolbar is drawn where it can be seen. The window's own document
 * runs the full height of the window, but main lays the guide's view over everything below the toolbar, so a tooltip
 * drawn below the pointer on a toolbar button sat under the guide, unseen (Open in browser seemed to have no title).
 * Layer: component — the real Help document and the real tooltip host; jsdom has no layout, so the toolbar's bottom
 * edge and the tooltip's size are modelled.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpApp } from '../../src/renderer/help/help-app.js';
import { TITLE_TOOLTIP_DELAY_MS, TitleTooltipHost, installTitleTooltips } from '../../src/renderer/common/title-tooltips.js';

const TOOLBAR_BOTTOM = 72;
const TIP_HEIGHT = 26;
let uninstall: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tooltip' ? 120 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tooltip' ? TIP_HEIGHT : 0;
  });
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'help-toolbar') return { top: 34, bottom: TOOLBAR_BOTTOM, left: 0, right: window.innerWidth, width: window.innerWidth, height: 38, x: 0, y: 34, toJSON: () => ({}) };
    return realRect.call(this);
  });
  Object.defineProperty(window, 'throng', {
    configurable: true,
    value: {
      help: {
        back: vi.fn(),
        forward: vi.fn(),
        openInBrowser: vi.fn(),
        layout: vi.fn(),
        ready: vi.fn(),
        onState: () => () => undefined,
      },
    },
  });
  render(createElement(Fragment, null, createElement(HelpApp), createElement(TitleTooltipHost)));
  uninstall = installTitleTooltips();
});

afterEach(() => {
  uninstall?.();
  Reflect.deleteProperty(window, 'throng');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the Help window toolbar's hover titles", () => {
  it('Open in browser names its action in a tooltip that ends above the guide (MT-02, #442)', () => {
    const open = screen.getByTestId('help-open-in-browser');
    expect(open.getAttribute('title')).toBe('Open in browser');
    fireEvent.pointerOver(open, { clientX: window.innerWidth - 30, clientY: 53 });
    act(() => vi.advanceTimersByTime(TITLE_TOOLTIP_DELAY_MS));
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toBe('Open in browser');
    expect(tip.style.visibility).toBe('visible');
    expect(parseFloat(tip.style.top) + TIP_HEIGHT).toBeLessThanOrEqual(TOOLBAR_BOTTOM);
  });
});
