/**
 * 082 FR-169 — Preferences as a panel inside the main window (native Wayland): it opens for every caller, floats above
 * the content without blocking it, is dragged by its title bar and kept inside the window, remembers where it was left,
 * and closes by its X and by Esc. What it shows is the Preferences shell itself, not a copy.
 *
 * Layer: component — the host over the providers the main window mounts, and a stand-in for main's pushes.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_KEYBINDINGS, THRONG_THEME } from '@throng/core';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { PreferencesPanelHost } from '../../src/renderer/preferences/preferences-panel-host.js';

type Request = { tab: 'settings' | 'keybindings' | 'themes'; section?: string };

let push: ((request: Request) => void) | null = null;
let held: Request | null = null;
const behind = vi.fn();

beforeEach(() => {
  push = null;
  held = null;
  behind.mockClear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  Reflect.set(window, 'throng', {
    config: {
      get: () => Promise.resolve({ settings: { ...DEFAULT_APP_SETTINGS, appearance: { theme: 'throng' } }, theme: THRONG_THEME, keybindings: DEFAULT_KEYBINDINGS }),
      onChange: () => () => undefined,
    },
    onPreferencesPanel: (cb: (request: Request) => void) => {
      push = cb;
      return () => {
        push = null;
      };
    },
    takePreferencesPanelRequest: () => {
      const request = held;
      held = null;
      return Promise.resolve(request);
    },
    openHelp: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'throng');
});

const mount = () =>
  render(
    createElement(
      ConfigProvider,
      null,
      createElement(
        NotificationProvider,
        null,
        createElement(
          ConfirmProvider,
          null,
          createElement(
            ContextMenuProvider,
            null,
            createElement('button', { 'data-testid': 'behind', onClick: behind }, 'main content'),
            createElement(PreferencesPanelHost),
          ),
        ),
      ),
    ),
  );

const ask = async (request: Request = { tab: 'settings' }) => {
  await act(async () => push?.(request));
  return screen.findByTestId('prefs-panel');
};

const place = (el: HTMLElement) => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top), width: parseFloat(el.style.width), height: parseFloat(el.style.height) });

const dragBy = (dx: number, dy: number) => {
  const handle = screen.getByTestId('prefs-panel-drag');
  const start = place(screen.getByTestId('prefs-panel'));
  fireEvent.pointerDown(handle, { button: 0, clientX: start.left + 20, clientY: start.top + 10, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: start.left + 20 + dx, clientY: start.top + 10 + dy, pointerId: 1 });
  fireEvent.pointerUp(handle, { pointerId: 1 });
};

describe('Preferences as a panel in the main window (FR-169)', () => {
  it('is not there until asked for, and then shows the Preferences shell at the tab asked for', async () => {
    mount();
    await act(async () => undefined);
    expect(screen.queryByTestId('prefs-panel')).toBeNull();
    const panel = await ask({ tab: 'keybindings' });
    await waitFor(() => expect(panel.querySelector('[data-testid="preferences-window"]')).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId('prefs-panel-keybindings')).toBeInTheDocument());
  });

  it('opens for a request main made before this host mounted', async () => {
    held = { tab: 'themes' };
    mount();
    await screen.findByTestId('prefs-panel');
    await waitFor(() => expect(screen.getByTestId('prefs-panel-themes')).toBeInTheDocument());
  });

  it('floats without blocking: the content behind it is still clickable, and there is no scrim', async () => {
    mount();
    await ask();
    fireEvent.click(screen.getByTestId('behind'));
    expect(behind).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('prefs-panel-overlay')).toBeNull();
    expect(screen.getByTestId('behind').closest('[inert]')).toBeNull();
  });

  it('is dragged by its title bar', async () => {
    mount();
    const panel = await ask();
    const before = place(panel);
    dragBy(100, 50);
    const after = place(screen.getByTestId('prefs-panel'));
    expect(after.left).toBe(before.left + 100);
    expect(after.top).toBe(before.top + 50);
  });

  it('is kept inside the window wherever it is dragged', async () => {
    mount();
    await ask();
    dragBy(-5000, -5000);
    let at = place(screen.getByTestId('prefs-panel'));
    expect([at.left, at.top]).toEqual([0, 0]);
    dragBy(9000, 9000);
    at = place(screen.getByTestId('prefs-panel'));
    expect(at.left + at.width).toBe(1200);
    expect(at.top + at.height).toBe(900);
  });

  it('is put back inside a window that shrinks', async () => {
    mount();
    await ask();
    dragBy(9000, 9000);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    act(() => window.dispatchEvent(new Event('resize')));
    const at = place(screen.getByTestId('prefs-panel'));
    expect(at.left + at.width).toBeLessThanOrEqual(700);
    expect(at.top + at.height).toBeLessThanOrEqual(500);
  });

  it('closes by its X, and reopens where it was left', async () => {
    mount();
    await ask();
    dragBy(40, 30);
    const left = place(screen.getByTestId('prefs-panel'));
    fireEvent.click(screen.getByTestId('prefs-panel-close'));
    expect(screen.queryByTestId('prefs-panel')).toBeNull();
    const reopened = place(await ask());
    expect([reopened.left, reopened.top]).toEqual([left.left, left.top]);
  });

  it('closes by Esc', async () => {
    mount();
    await ask();
    fireEvent.keyDown(screen.getByTestId('preferences-window'), { key: 'Escape' });
    expect(screen.queryByTestId('prefs-panel')).toBeNull();
  });

  it('hands focus back to the control it was opened from when it closes', async () => {
    mount();
    const opener = screen.getByTestId('behind');
    opener.focus();
    await ask();
    act(() => screen.getByTestId('preferences-window').focus());
    fireEvent.keyDown(screen.getByTestId('preferences-window'), { key: 'Escape' });
    expect(screen.queryByTestId('prefs-panel')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  // Opened from a menu, the request can arrive while focus is still on the menu's item, which is gone by the close:
  // focus goes back to the control focused before the menu, the menu's own button.
  it('hands focus back past a menu item it was opened from, to the control before the menu', async () => {
    mount();
    const opener = screen.getByTestId('behind');
    opener.focus();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(menu);
    item.focus();
    await ask();
    menu.remove();
    fireEvent.keyDown(screen.getByTestId('preferences-window'), { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });

  it('names its guide section so F1 opens it, and draws its (?)', async () => {
    mount();
    await ask();
    expect(screen.getByTestId('prefs-panel-help')).toBeInTheDocument();
    // 082 FR-181: the open tab names its page; F1 itself is `preferences-panel-help-key.test.ts`.
    expect(screen.getByTestId('prefs-panel-settings').getAttribute('data-help-url')).toMatch(/preferences/);
  });

  it('is asked again while open: it stays one panel and moves to the tab asked for', async () => {
    mount();
    await ask();
    await act(async () => push?.({ tab: 'themes' }));
    expect(screen.getAllByTestId('prefs-panel')).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId('prefs-panel-themes')).toBeInTheDocument());
  });
});

describe('the keyboard stays in Preferences until it closes', () => {
  // jsdom has no layout; Tab stops are found only while shown, so every element reports a box.
  const original = HTMLElement.prototype.getClientRects;
  beforeEach(() => {
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  });
  afterEach(() => {
    HTMLElement.prototype.getClientRects = original;
  });

  const stops = (): HTMLElement[] =>
    Array.from(
      screen.getByTestId('preferences-window').querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]'),
    ).filter((el) => el.tabIndex >= 0);

  it('Tab past the last control wraps to the first, and Shift+Tab past the first to the last', async () => {
    mount();
    await ask();
    await waitFor(() => expect(stops().length).toBeGreaterThan(2));
    const all = stops();
    const first = all[0]!;
    const last = all[all.length - 1]!;
    act(() => last.focus());
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    expect(screen.getByTestId('behind')).not.toBe(document.activeElement);
  });

  it('Left and Right move along the title bar’s buttons, wrapping, as in the main window', async () => {
    mount();
    await ask();
    const help = screen.getByTestId('prefs-panel-help');
    const close = screen.getByTestId('prefs-panel-close');
    act(() => help.focus());
    fireEvent.keyDown(help, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(help);
    fireEvent.keyDown(help, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(close);
  });
});
