/**
 * 083 slice 2 hand-test feedback on toasts (the maintainer, 2026-12-07), superseding the rule that Tab leaves a toast:
 *
 *  - Ctrl+Shift+Alt+V moved focus to the toast with no visible ring. What the keyboard focuses in a toast is marked
 *    (`data-keyboard-focus`), and the stylesheet rings the marked element, whatever the browser's own heuristic says.
 *  - Inside a toast, Tab and the arrows move between its stops (the list, its controls, Copy, Dismiss) and wrap. Up and
 *    Down on the affected list stay the list's, which they scroll.
 *  - Esc returns to the element focused before the chord (unchanged; `notice-focus.test.ts`).
 */
import { act, render, screen } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushUntil } from './helpers/flush-until.js';
import { NotificationProvider, useNotify, focusMostRecentNotice, type NoticeInput } from '../../src/renderer/common/notification.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { __resetSettledFocus } from '../../src/renderer/common/settled-focus.js';

beforeEach(() => {
  __resetSettledFocus();
  (window as unknown as { throng: unknown }).throng = {
    notices: { log: () => {} },
    config: { get: () => Promise.resolve({ settings: { version: 1 } }) },
  };
});

afterEach(() => {
  delete (window as unknown as { throng?: unknown }).throng;
});

interface Probe {
  notify?: (input: NoticeInput) => void;
  loaded?: boolean;
}

function ProbeView({ into }: { into: Probe }): ReactElement {
  into.notify = useNotify().notify;
  into.loaded = useConfigLoaded();
  return createElement('button', { 'data-testid': 'origin' }, 'origin');
}

async function mount(): Promise<Probe> {
  const probe: Probe = {};
  render(createElement(ConfigProvider, null, createElement(NotificationProvider, null, createElement(ProbeView, { into: probe, key: 'probe' }))));
  await flushUntil(() => probe.loaded === true);
  return probe;
}

const withList: NoticeInput = {
  severity: 'error',
  message: 'That file is too large to open in an editor.',
  subject: { kind: 'project', name: 'Alpha' },
  testId: 'n-a',
  groupKey: 'op:n-a::p1',
  affected: [{ subject: 'Alpha.bin', reason: 'too-large', displayPath: 'Alpha.bin' }],
};

const plain: NoticeInput = {
  severity: 'warning',
  message: 'The watcher stopped.',
  subject: { kind: 'project', name: 'Bravo' },
  testId: 'n-p',
  groupKey: 'op:n-p',
};

const key = (k: string, init: KeyboardEventInit = {}): void => {
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });
};

const list = (): HTMLElement => screen.getByTestId('n-a').querySelector<HTMLElement>('[data-testid="notice-affected"]')!;
const testIdOfFocus = (): string | null => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;

describe('the chord draws its focus', () => {
  it('marks the element it focuses, and the mark goes when focus leaves', async () => {
    const probe = await mount();
    act(() => probe.notify!(plain));
    screen.getByTestId('origin').focus();
    act(() => focusMostRecentNotice());
    const card = screen.getByTestId('n-p');
    expect(document.activeElement).toBe(card);
    expect(card).toHaveAttribute('data-keyboard-focus');
    act(() => screen.getByTestId('origin').focus());
    expect(card).not.toHaveAttribute('data-keyboard-focus');
  });
});

describe('Tab and the arrows move round the toast', () => {
  it('Tab walks the list, Copy and Dismiss, and wraps back to the list', async () => {
    const probe = await mount();
    act(() => probe.notify!(withList));
    screen.getByTestId('origin').focus();
    act(() => focusMostRecentNotice());
    expect(document.activeElement).toBe(list());
    key('Tab');
    expect(testIdOfFocus()).toBe('n-a-copy');
    expect(document.activeElement).toHaveAttribute('data-keyboard-focus');
    key('Tab');
    expect(testIdOfFocus()).toBe('n-a-dismiss');
    key('Tab');
    expect(document.activeElement).toBe(list());
  });

  it('Shift+Tab goes the other way, wrapping from the first stop to the last', async () => {
    const probe = await mount();
    act(() => probe.notify!(withList));
    act(() => focusMostRecentNotice());
    key('Tab', { shiftKey: true });
    expect(testIdOfFocus()).toBe('n-a-dismiss');
  });

  it('Right and Left move along the stops and wrap; Up and Down on the list stay the list’s', async () => {
    const probe = await mount();
    act(() => probe.notify!(withList));
    act(() => focusMostRecentNotice());
    key('ArrowDown');
    expect(document.activeElement).toBe(list());
    key('ArrowRight');
    expect(testIdOfFocus()).toBe('n-a-copy');
    key('ArrowDown');
    expect(testIdOfFocus()).toBe('n-a-dismiss');
    key('ArrowRight');
    expect(document.activeElement).toBe(list());
    key('ArrowLeft');
    expect(testIdOfFocus()).toBe('n-a-dismiss');
  });

  it('from a card with no list, Tab goes to its first control', async () => {
    const probe = await mount();
    act(() => probe.notify!(plain));
    act(() => focusMostRecentNotice());
    key('Tab');
    expect(testIdOfFocus()).toBe('n-p-copy');
  });

  it('Esc from a control returns to where the chord was pressed', async () => {
    const probe = await mount();
    act(() => probe.notify!(withList));
    const origin = screen.getByTestId('origin');
    origin.focus();
    act(() => focusMostRecentNotice());
    key('Tab');
    key('Escape');
    expect(document.activeElement).toBe(origin);
  });
});
