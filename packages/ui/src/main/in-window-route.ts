/**
 * 082 FR-169, FR-170 — where a request for Preferences or About goes.
 *
 * Every caller (the cog menu, the key binding, a notice's cog, the program dialog route, a setting's deep link) reaches
 * main through the same two functions, so the choice is made here once. Where the dialogs open in the main window
 * (`in-window-dialogs.ts`), main hands that window the request over a channel and focuses it; elsewhere the existing
 * separate window opens, unchanged. A request main sends before the window has mounted its host waits here, and the
 * host takes it when it mounts, so a push it misses costs nothing.
 */

/** The slice of a BrowserWindow the route needs. */
export interface RoutedWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  focus(): void;
  webContents: { isDestroyed(): boolean; send(channel: string, payload: unknown): void };
}

export interface PreferencesRequest {
  tab: 'settings' | 'keybindings' | 'themes';
  section?: string;
}

export interface DialogRouterDeps<W extends RoutedWindow> {
  /** Whether the dialogs open inside the main window. */
  inWindow: boolean;
  /** The main window, or null when none is open. */
  mainWindow(): W | null;
  /** The separate Preferences window (opens or focuses it). */
  openPreferencesWindow(tab: PreferencesRequest['tab'], section?: string): W;
  /** The separate About window (opens or focuses it). */
  openAboutWindow(): W;
}

export interface DialogRouter<W extends RoutedWindow> {
  /** Open Preferences at a tab and, optionally, a Settings section. Returns the window that shows it. */
  preferences(tab: PreferencesRequest['tab'], section?: string): W;
  /** Open About. */
  about(): W;
  /** The Preferences request main is holding for the main window's panel host, taken once. */
  takePreferencesRequest(): PreferencesRequest | null;
}

/** Literal here too: the bridge-parity guard reads main's source for each channel the preload speaks. */
export const PREFERENCES_PANEL_CHANNEL = 'throng:preferences:panelRequested';
export const ABOUT_PANEL_CHANNEL = 'throng:about:panelRequested';

export function createDialogRouter<W extends RoutedWindow>(deps: DialogRouterDeps<W>): DialogRouter<W> {
  let pending: PreferencesRequest | null = null;

  const usableMain = (): W | null => {
    if (!deps.inWindow) return null;
    const main = deps.mainWindow();
    return main && !main.isDestroyed() && !main.webContents.isDestroyed() ? main : null;
  };
  const bringForward = (main: W): void => {
    if (main.isMinimized()) main.restore();
    main.focus();
  };

  return {
    preferences(tab, section) {
      const main = usableMain();
      if (!main) return deps.openPreferencesWindow(tab, section);
      const request: PreferencesRequest = { tab, ...(section !== undefined && section.trim() !== '' ? { section } : {}) };
      pending = request;
      main.webContents.send(PREFERENCES_PANEL_CHANNEL, request);
      bringForward(main);
      return main;
    },
    about() {
      const main = usableMain();
      if (!main) return deps.openAboutWindow();
      main.webContents.send(ABOUT_PANEL_CHANNEL, null);
      bringForward(main);
      return main;
    },
    takePreferencesRequest() {
      const request = pending;
      pending = null;
      return request;
    },
  };
}
