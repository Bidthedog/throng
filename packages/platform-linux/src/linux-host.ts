import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { linuxHostTraits, type HostTraits, type IUserDirectories } from '@throng/core';
import { PosixRuntimeDir, ensureOwnerOnlyDir, resolveIpcDirectory } from '@throng/platform-node';

export { ensureOwnerOnlyDir, resolveIpcDirectory };

type Env = Readonly<Record<string, string | undefined>>;

const usable = (value: string | undefined): value is string => value !== undefined && value.startsWith('/');

/** The owner-only folder sockets live in: the session's runtime directory, or a per-user one under the temp folder. */
export function ipcDirectory(env: Env = process.env, uid: number | undefined = process.getuid?.()): string {
  const runtime = env.XDG_RUNTIME_DIR;
  return usable(runtime) ? join(runtime, 'throng') : join(tmpdir(), `throng-${uid ?? 'user'}`);
}

/**
 * Where the socket folder may be, best first (082 FR-031): the session's runtime folder, a per-user folder under the temp
 * folder, then one under the user's own cache. Each is tried in turn, so a runtime folder that is missing, unwritable or
 * not the user's does not stop throng from starting.
 */
export function ipcDirectoryCandidates(env: Env = process.env, uid: number | undefined = process.getuid?.(), home: string = homedir()): string[] {
  const preferred = ipcDirectory(env, uid);
  return [...new Set([preferred, join(tmpdir(), `throng-${uid ?? 'user'}`), join(home, '.cache', 'throng-run')])];
}

/** The `RuntimeDir` seam on Linux (082 FR-031). */
export class LinuxRuntimeDir extends PosixRuntimeDir {
  constructor(env: Env = process.env, uid: number | undefined = process.getuid?.(), home: string = homedir()) {
    super(() => ipcDirectoryCandidates(env, uid, home), uid);
  }
}

/** This process's traits, with the socket folder ready. Called once, at the composition root. */
export function linuxTraitsForThisProcess(env: Env = process.env): HostTraits {
  return linuxHostTraits(new LinuxRuntimeDir(env).ipcDirectory());
}

/** The XDG folders (062 FR-013). `-dev` keeps a source run apart from an installed build (FR-005). */
export class LinuxUserDirectories implements IUserDirectories {
  constructor(
    private readonly env: Env = process.env,
    private readonly home: () => string = homedir,
  ) {}

  configRoot(devMode: boolean): string {
    const base = usable(this.env.XDG_CONFIG_HOME) ? this.env.XDG_CONFIG_HOME : join(this.home(), '.config');
    return join(base, devMode ? 'throng-dev' : 'throng');
  }

  dataDir(devMode: boolean): string {
    const base = usable(this.env.XDG_DATA_HOME) ? this.env.XDG_DATA_HOME : join(this.home(), '.local', 'share');
    return join(base, devMode ? 'throng-dev' : 'throng');
  }

  prepare(dir: string): void {
    ensureOwnerOnlyDir(dir);
  }
}
