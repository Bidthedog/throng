/**
 * The operating system ending the session (082 FR-111, FR-112).
 *
 * Logging out or shutting down gives throng a few seconds and nobody to answer a prompt. Each platform says so
 * its own way: Windows tells the window (`query-session-end`, then `session-end`); Linux and macOS tell the
 * power monitor (`shutdown`). Every route does the same two things in the same order, once: save the window's
 * geometry, then run the save-on-quit that closes the workspace without asking.
 */

/** The slice of an event source this needs (Electron's `BrowserWindow` and `powerMonitor` both fit). */
export interface SessionEndSource {
  on(event: string, listener: () => void): unknown;
}

export interface SessionEndDeps {
  os: 'windows' | 'linux' | 'macos';
  window: SessionEndSource;
  powerMonitor: SessionEndSource;
  saveGeometry: () => void;
  saveOnQuit: () => void;
}

export function wireSessionEnd(deps: SessionEndDeps): { ending: () => boolean } {
  let done = false;
  const end = (): void => {
    if (done) return;
    // Set before anything else runs: a quit the system sends next must find the session already ending.
    done = true;
    deps.saveGeometry();
    deps.saveOnQuit();
  };
  if (deps.os === 'windows') {
    deps.window.on('query-session-end', end);
    deps.window.on('session-end', end);
  } else {
    deps.powerMonitor.on('shutdown', end);
  }
  return { ending: () => done };
}
