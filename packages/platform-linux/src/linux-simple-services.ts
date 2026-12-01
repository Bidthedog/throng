import { execFile } from 'node:child_process';
import path from 'node:path';
import { NO_PROGRAMS, type IExternalProgramResolver, type IFontEnumeration, type IPlatformInfo, type IRefusedUriSchemes, type OsName } from '@throng/core';
import { logChildFailure } from '@throng/platform-node';

/**
 * Elevation, the directory lock, the holder lookup and the root refusal are the shared POSIX ones (070 R1), under the
 * names Linux has always imported.
 */
export {
  NoDeElevatedLauncher,
  PosixDirectoryLock as LinuxDirectoryLock,
  PosixElevation as LinuxElevation,
  posixLookupHolder as lookupHolder,
  posixStartupRefusal as startupRefusal,
} from '@throng/platform-node';

export class LinuxPlatformInfo implements IPlatformInfo {
  osName(): OsName {
    return 'linux';
  }

  pathSeparator(): string {
    return path.sep;
  }
}

/** Font families from fontconfig. A machine without it gets an empty list, which the picker already handles. */
export class LinuxFontEnumeration implements IFontEnumeration {
  constructor(private readonly programs: IExternalProgramResolver = NO_PROGRAMS) {}

  listInstalledFamilies(): Promise<string[]> {
    const resolved = this.programs.resolve('fcList');
    // Not set or missing: the picker lists no installed fonts, as on a machine without fontconfig.
    if (resolved.kind !== 'ok') return Promise.resolve([]);
    return new Promise((resolve) => {
      execFile(
        resolved.path,
        [':', 'family'],
        { timeout: 10_000, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => {
          if (error) {
            logChildFailure('fc-list', error, stderr);
            resolve([]);
            return;
          }
          // A line may list a family's aliases, comma-separated; the first is the name a font stack uses.
          const families = String(stdout)
            .split('\n')
            .map((line) => line.split(',')[0]?.replace(/\\-/g, '-').trim() ?? '')
            .filter((name) => name.length > 0);
          resolve([...new Set(families)].sort((a, b) => a.localeCompare(b)));
        },
      );
    });
  }
}

/** Schemes whose desktop handlers install or configure things: no allowlist may reach them (045 FR-159). */
const REFUSED: ReadonlySet<string> = new Set(['apt', 'appstream', 'snap', 'gnome-control-center', 'ghelp']);

export class LinuxRefusedUriSchemes implements IRefusedUriSchemes {
  refusedSchemes(): ReadonlySet<string> {
    return REFUSED;
  }
}
