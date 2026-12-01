/**
 * 082 FR-169, FR-170 — whether Preferences and About open inside the main window instead of as windows of their own.
 *
 * Measured: Electron 45.5.0 on a Wayland session never sends `xdg_toplevel.set_parent`, for `parent`, `modal: true` or
 * `setParentWindow`, so no compositor can keep a separate Preferences window above throng. Under NATIVE Wayland, then,
 * both are drawn in the main window. XWayland is X11 as far as windows go, and keeps the separate windows.
 *
 * "Native" is what the app actually runs on, decided once from the switches Chromium was given, not from the session
 * alone: throng starts under XWayland by default on Linux (062 FR-028) even in a Wayland session.
 */

export interface DisplayBackendInputs {
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  /** The `ozone-platform` switch as the command line holds it, `''` when absent. */
  ozonePlatform: string;
  /** The `ozone-platform-hint` switch, `''` when absent. */
  ozoneHint: string;
  /** The Window › Native Wayland setting (062 FR-028): when on, throng adds no `ozone-platform=x11` switch. */
  nativeWaylandSetting: boolean;
}

/** Whether this process draws its windows through a Wayland compositor directly. */
export function runsOnNativeWayland(i: DisplayBackendInputs): boolean {
  if (i.platform !== 'linux') return false;
  if (i.ozonePlatform === 'x11') return false;
  if (i.ozonePlatform === 'wayland' || i.ozoneHint === 'wayland') return true;
  const waylandSession = i.env.XDG_SESSION_TYPE === 'wayland' || (i.env.WAYLAND_DISPLAY ?? '') !== '';
  if (!waylandSession) return false;
  // `auto` picks the session's own backend; with no switch at all the setting is what asked for it.
  return i.ozoneHint === 'auto' || (i.ozonePlatform === '' && i.nativeWaylandSetting);
}

/**
 * The test hook: `THRONG_FORCE_INWINDOW_PREFS=1` takes the in-window path on any platform, so the harness can drive
 * it on the X11 session it runs on. Nothing sets it in the shipped app.
 */
export const FORCE_IN_WINDOW_ENV = 'THRONG_FORCE_INWINDOW_PREFS';

/** Whether Preferences and About open inside the main window. */
export function opensDialogsInWindow(i: DisplayBackendInputs): boolean {
  return i.env[FORCE_IN_WINDOW_ENV] === '1' || runsOnNativeWayland(i);
}
