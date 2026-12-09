/**
 * The Help window's keyboard (083 slice 1 row 3): the toolbar's document and the guide's view hand the keyboard to each
 * other at their edges, and Esc closes the window. Layer: component — keys in a rendered toolbar document; the guide's
 * half (`site/assets/site.js`) has its own file, `help-guide-keys.test.ts`, and main's reading of it is unit-tested in
 * `help-window-model.test.ts`.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpApp } from '../../src/renderer/help/help-app.js';

interface Bridge {
  focusGuide: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  toToolbar: (edge: 'first' | 'last') => void;
}

function mount(): Bridge {
  let toToolbar: (edge: 'first' | 'last') => void = () => undefined;
  const focusGuide = vi.fn();
  const close = vi.fn();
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
        focusGuide,
        close,
        onFocusToolbar: (cb: (edge: 'first' | 'last') => void) => {
          toToolbar = cb;
          return () => undefined;
        },
      },
    },
  });
  render(createElement(HelpApp));
  return { focusGuide, close, toToolbar: (edge) => act(() => toToolbar(edge)) };
}

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(e);
  });
  return e;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

describe("the Help window toolbar's keys", () => {
  it('Tab past the last stop hands the keyboard to the guide, at its first stop', () => {
    const { focusGuide } = mount();
    const open = screen.getByTestId('help-open-in-browser');
    open.focus();
    const e = key(open, { key: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(focusGuide).toHaveBeenCalledWith('first');
  });

  it('Shift+Tab before the first stop hands it to the guide, at its last stop', () => {
    const { focusGuide } = mount();
    const first = document.querySelectorAll<HTMLElement>('button:not([disabled])')[0]!;
    first.focus();
    key(first, { key: 'Tab', shiftKey: true });
    expect(focusGuide).toHaveBeenCalledWith('last');
  });

  it('Tab between stops stays in the toolbar', () => {
    const { focusGuide } = mount();
    const first = document.querySelectorAll<HTMLElement>('button:not([disabled])')[0]!;
    first.focus();
    const e = key(first, { key: 'Tab' });
    expect(e.defaultPrevented).toBe(false);
    expect(focusGuide).not.toHaveBeenCalled();
  });

  it('Esc closes the window', () => {
    const { close } = mount();
    const open = screen.getByTestId('help-open-in-browser');
    open.focus();
    key(open, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('the guide handing the keyboard back lands on the first or last stop', () => {
    const { toToolbar } = mount();
    const stops = [...document.querySelectorAll<HTMLElement>('button:not([disabled])')];
    toToolbar('last');
    expect(document.activeElement).toBe(stops[stops.length - 1]);
    toToolbar('first');
    expect(document.activeElement).toBe(stops[0]);
  });
});
