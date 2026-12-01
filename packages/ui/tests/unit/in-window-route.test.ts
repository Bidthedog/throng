import { describe, expect, it, vi } from 'vitest';
import {
  ABOUT_PANEL_CHANNEL,
  PREFERENCES_PANEL_CHANNEL,
  createDialogRouter,
  type RoutedWindow,
} from '../../src/main/in-window-route.js';

/**
 * 082 FR-169, FR-170 — every request for Preferences or About is routed in one place: into the main window where the
 * dialogs open there, to the existing separate window everywhere else.
 *
 * Layer: unit — the router over fake windows.
 */
function fakeWindow(over: Partial<{ destroyed: boolean; minimised: boolean }> = {}) {
  const win = {
    isDestroyed: () => over.destroyed ?? false,
    isMinimized: () => over.minimised ?? false,
    restore: vi.fn(),
    focus: vi.fn(),
    webContents: { isDestroyed: () => false, send: vi.fn() },
  } satisfies RoutedWindow;
  return win;
}

function build(inWindow: boolean, main: ReturnType<typeof fakeWindow> | null) {
  const separate = fakeWindow();
  const openPreferencesWindow = vi.fn(() => separate);
  const openAboutWindow = vi.fn(() => separate);
  const router = createDialogRouter({ inWindow, mainWindow: () => main, openPreferencesWindow, openAboutWindow });
  return { router, separate, openPreferencesWindow, openAboutWindow };
}

describe('where Preferences opens', () => {
  it('in the main window, when the dialogs open there: one push, the window brought forward, no separate window', () => {
    const main = fakeWindow({ minimised: true });
    const { router, openPreferencesWindow } = build(true, main);
    expect(router.preferences('themes', 'colours')).toBe(main);
    expect(main.webContents.send).toHaveBeenCalledExactlyOnceWith(PREFERENCES_PANEL_CHANNEL, { tab: 'themes', section: 'colours' });
    expect(main.restore).toHaveBeenCalled();
    expect(main.focus).toHaveBeenCalled();
    expect(openPreferencesWindow).not.toHaveBeenCalled();
  });

  it('keeps the request for a host that mounts after the push, and hands it over once', () => {
    const { router } = build(true, fakeWindow());
    router.preferences('settings', 'externalPrograms.paths');
    expect(router.takePreferencesRequest()).toEqual({ tab: 'settings', section: 'externalPrograms.paths' });
    expect(router.takePreferencesRequest()).toBeNull();
  });

  it('says no section for a blank one', () => {
    const { router } = build(true, fakeWindow());
    router.preferences('settings', '  ');
    expect(router.takePreferencesRequest()).toEqual({ tab: 'settings' });
  });

  it('is the existing separate window elsewhere, and never pushes anything', () => {
    const main = fakeWindow();
    const { router, separate, openPreferencesWindow } = build(false, main);
    expect(router.preferences('settings', 'x')).toBe(separate);
    expect(openPreferencesWindow).toHaveBeenCalledWith('settings', 'x');
    expect(main.webContents.send).not.toHaveBeenCalled();
    expect(router.takePreferencesRequest()).toBeNull();
  });

  it('falls back to the separate window when there is no main window to draw it in', () => {
    const { router, separate } = build(true, null);
    expect(router.preferences('settings')).toBe(separate);
    expect(build(true, fakeWindow({ destroyed: true })).router.preferences('settings')).toBeDefined();
  });
});

describe('where About opens', () => {
  it('in the main window when the dialogs open there', () => {
    const main = fakeWindow();
    const { router, openAboutWindow } = build(true, main);
    expect(router.about()).toBe(main);
    expect(main.webContents.send).toHaveBeenCalledExactlyOnceWith(ABOUT_PANEL_CHANNEL, null);
    expect(openAboutWindow).not.toHaveBeenCalled();
  });

  it('is the app-modal window elsewhere', () => {
    const { router, separate, openAboutWindow } = build(false, fakeWindow());
    expect(router.about()).toBe(separate);
    expect(openAboutWindow).toHaveBeenCalledTimes(1);
  });
});
