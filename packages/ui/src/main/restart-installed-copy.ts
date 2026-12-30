import type { InstalledCopy, ProgramResolution } from '@throng/core';

/**
 * 063 FR-010 — the installed-version notice's Restart: start the installed copy, once this one has gone.
 *
 * ══ WHY NOT `app.relaunch` ON LINUX (#610) ══
 *
 * Electron's Linux relauncher starts the new process with Chromium's `LaunchProcess` default, which sets
 * `no_new_privs`, and the flag can never be cleared. Everything throng then starts carries it, and the
 * kernel ignores file capabilities and setuid bits for all of them: a snap browser's `snap-confine` refuses
 * to run, so every Ctrl+click was logged as opened and no browser appeared. Started from the desktop none
 * of this happens, which is why only a restart showed it.
 *
 * So Linux starts the launcher itself. It waits for this process to go because 058 FR-018 makes a second
 * launch hand over to the running instance and exit, which is the wait Electron's relauncher also does. A
 * zombie counts as gone: it holds no instance lock, and may never be reaped.
 *
 * `grep` and `sleep` are looked for in the absolute folders of the session's search path only, as the launcher looks for
 * its own tools. The launcher gets the search path as it was.
 */
export const WAIT_THEN_START = `session=$PATH; own=; rest=$PATH:; while [ -n "$rest" ]; do entry=\${rest%%:*}; rest=\${rest#*:}; case "$entry" in /*) own=\${own:+$own:}$entry ;; esac; done; PATH=\${own:-/usr/local/bin:/usr/bin:/bin}; while [ -d "/proc/$1" ] && ! grep -q '^State:.*Z' "/proc/$1/status" 2>/dev/null; do sleep 0.1; done; PATH=$session; exec "$2"`;

/** The slice of a started process this needs. */
export interface StartedProcess {
  on(event: 'error', listener: (error: Error) => void): unknown;
  unref(): void;
}

export interface RestartDeps {
  readonly platform: NodeJS.Platform;
  readonly pid: number;
  /** This process's environment, which Electron's relaunch passes on as it is at the call. */
  readonly env: NodeJS.ProcessEnv;
  /** The search path the user's session set, for the copy started in place of this one. */
  readonly sessionPath: { readonly PATH?: string };
  relaunch(launcher: string): void;
  quit(): void;
  spawnDetached(file: string, args: readonly string[]): StartedProcess;
  log(line: string): void;
  /** Where a program is: the confirmed path (082 FR-014). */
  programs(id: string): ProgramResolution;
}

/** Electron's relaunch takes no environment, so the session's search path is put back just for the call. */
function relaunchThroughElectron(copy: InstalledCopy, deps: RestartDeps): void {
  const own = deps.env.PATH;
  Object.assign(deps.env, deps.sessionPath);
  try {
    deps.relaunch(copy.launcher);
  } finally {
    if (deps.sessionPath.PATH !== undefined) deps.env.PATH = own;
  }
}

export function restartIntoInstalledCopy(copy: InstalledCopy, deps: RestartDeps): void {
  const sh = deps.platform === 'linux' ? deps.programs('sh') : null;
  if (sh !== null && sh.kind !== 'ok') {
    // The shell is not set or no longer exists: Electron's own relaunch, which starts no program.
    deps.log(`restart: sh is ${sh.kind === 'missing' ? `missing (${sh.path})` : 'not set'}, using Electron's relaunch`);
    relaunchThroughElectron(copy, deps);
  } else if (sh !== null) {
    const started = deps.spawnDetached(sh.path, ['-c', WAIT_THEN_START, 'throng-restart', String(deps.pid), copy.launcher]);
    // A restart with the flag still beats no restart at all, and the failure is left in the log.
    started.on('error', (error) => {
      deps.log(`restart: could not start the installed copy's launcher, using Electron's relaunch: ${error.message}`);
      relaunchThroughElectron(copy, deps);
    });
    started.unref();
  } else {
    relaunchThroughElectron(copy, deps);
  }
  deps.quit();
}
