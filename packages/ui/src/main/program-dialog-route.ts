/**
 * 082 FR-014ac — where the program dialog opens when it is asked for from inside throng: the Preferences window, as a
 * modal over it like the glob exclusions' list editor, never the main window or a sub-workspace. Main opens or focuses
 * Preferences at External programs and tells that window one thing: look for the request. A window that is still loading
 * takes the request itself when it mounts, so a push it misses costs nothing.
 */

/** The slice of a BrowserWindow the push needs. */
interface PushableWindow {
  isDestroyed(): boolean;
  webContents: { isDestroyed(): boolean; send(channel: string, payload: unknown): void };
}

/** The Settings row the Preferences window scrolls to: the External programs entry. */
export const PROGRAMS_SETTING_KEY = 'externalPrograms.paths';

export function routeProgramDialogToPreferences(openPreferencesAt: (settingKey: string) => PushableWindow, programId: string | null): void {
  const win = openPreferencesAt(PROGRAMS_SETTING_KEY);
  if (win.isDestroyed() || win.webContents.isDestroyed()) return;
  // Literal, as the bridge-parity guard reads main's source for each channel the preload speaks.
  win.webContents.send('throng:externalPrograms:openRequested', { programId });
}
