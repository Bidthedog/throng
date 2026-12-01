import { describe, expect, it } from 'vitest';
import { FORCE_IN_WINDOW_ENV, opensDialogsInWindow, runsOnNativeWayland, type DisplayBackendInputs } from '../../src/main/in-window-dialogs.js';

/**
 * 082 FR-169, FR-170 — when Preferences and About are drawn inside the main window. Native Wayland only: the platform
 * the app actually runs on (the switches Chromium got), not the session alone, and XWayland counts as X11.
 *
 * Layer: unit — the pure decision.
 */
const base: DisplayBackendInputs = { platform: 'linux', env: {}, ozonePlatform: '', ozoneHint: '', nativeWaylandSetting: false };
const wayland = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' };

describe('native Wayland (FR-169)', () => {
  it.each<[string, Partial<DisplayBackendInputs>, boolean]>([
    ['a Wayland session, throng on XWayland by default (ozone-platform=x11)', { env: wayland, ozonePlatform: 'x11' }, false],
    ['a Wayland session with the Native Wayland setting on and no switch', { env: wayland, nativeWaylandSetting: true }, true],
    ['a Wayland session, setting off, no switch', { env: wayland }, false],
    ['ozone-platform=wayland on the command line', { ozonePlatform: 'wayland' }, true],
    ['ozone-platform-hint=wayland', { ozoneHint: 'wayland' }, true],
    ['ozone-platform-hint=auto in a Wayland session', { env: wayland, ozoneHint: 'auto' }, true],
    ['ozone-platform-hint=auto in an X11 session', { env: { XDG_SESSION_TYPE: 'x11' }, ozoneHint: 'auto' }, false],
    ['the setting on, but an X11 session', { env: { XDG_SESSION_TYPE: 'x11' }, nativeWaylandSetting: true }, false],
    ['ozone-platform=x11 beats a hint of wayland', { ozonePlatform: 'x11', ozoneHint: 'wayland' }, false],
    ['Windows', { platform: 'win32', env: wayland, ozonePlatform: 'wayland' }, false],
    ['macOS', { platform: 'darwin', env: wayland }, false],
  ])('%s', (_name, over, expected) => {
    expect(runsOnNativeWayland({ ...base, ...over })).toBe(expected);
  });
});

describe('in-window dialogs', () => {
  it('follow native Wayland', () => {
    expect(opensDialogsInWindow({ ...base, ozonePlatform: 'wayland' })).toBe(true);
    expect(opensDialogsInWindow({ ...base, env: wayland, ozonePlatform: 'x11' })).toBe(false);
  });

  it('are forced on any platform by the test hook, and by nothing else', () => {
    expect(opensDialogsInWindow({ ...base, platform: 'win32', env: { [FORCE_IN_WINDOW_ENV]: '1' } })).toBe(true);
    expect(opensDialogsInWindow({ ...base, env: { [FORCE_IN_WINDOW_ENV]: '0' } })).toBe(false);
    expect(opensDialogsInWindow({ ...base, env: { [FORCE_IN_WINDOW_ENV]: 'yes' } })).toBe(false);
  });
});
