import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import nodePath from 'node:path';
import type { ExternalProgram, ProgramDetection, ProgramPlatform } from '@throng/core';
import { isAbsoluteProgramPath, logExpected } from '@throng/core';

export interface NodeProgramDetectionOptions {
  readonly os: ProgramPlatform;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The search path to use instead of `env.PATH`. Entries are taken as written; a relative one is skipped. */
  readonly searchPath?: readonly string[];
  /** Whether `absPath` is a regular file a user may run. Replaced by tests. */
  readonly isProgram?: (absPath: string) => boolean;
  /** The same question without blocking. Replaced by tests. */
  readonly isProgramAsync?: (absPath: string) => Promise<boolean>;
}

/** What a search needs of a program. */
export type ProgramToFind = Pick<ExternalProgram, 'candidates' | 'searchName'>;

/** Windows looks a bare name up with these extensions only; a script on the search path is not a program to run. */
const WINDOWS_EXTENSIONS = ['.exe', '.com'] as const;

/**
 * Absent is the ordinary result of a probe, so a candidate that is not there is not logged (082 FR-165). A candidate
 * that is there but cannot be read is a condition, logged once per path.
 */
function logUnreadableCandidate(error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return;
  logExpected('program-detection: probe a candidate', 'an unreadable candidate is simply not offered', error);
}

function isRunnableFile(os: ProgramPlatform, absPath: string): boolean {
  try {
    const stat = statSync(absPath);
    if (!stat.isFile()) return false;
    return os === 'win32' || (stat.mode & 0o111) !== 0;
  } catch (error) {
    logUnreadableCandidate(error);
    return false;
  }
}

async function isRunnableFileAsync(os: ProgramPlatform, absPath: string): Promise<boolean> {
  try {
    const info = await stat(absPath);
    if (!info.isFile()) return false;
    return os === 'win32' || (info.mode & 0o111) !== 0;
  } catch (error) {
    logUnreadableCandidate(error);
    return false;
  }
}

/**
 * Finds a program by looking at files (082 FR-014a): the system candidates first, then absolute search-path entries.
 * It stats files and never runs one, and skips relative entries, the launch folder and every project root, because
 * a program found there is one a stranger can plant.
 */
export class NodeProgramDetection implements ProgramDetection {
  private readonly os: ProgramPlatform;
  private readonly env: Readonly<Record<string, string | undefined>>;
  private readonly searchPath: readonly string[];
  private readonly isProgram: (absPath: string) => boolean;
  private readonly isProgramAsync: (absPath: string) => Promise<boolean>;
  private readonly p: typeof nodePath.posix;

  constructor(options: NodeProgramDetectionOptions) {
    this.os = options.os;
    this.env = options.env ?? process.env;
    this.p = (options.os === 'win32' ? nodePath.win32 : nodePath.posix) as typeof nodePath.posix;
    this.searchPath = options.searchPath ?? (this.env.PATH ?? this.env.Path ?? '').split(this.p.delimiter);
    this.isProgram = options.isProgram ?? ((abs) => isRunnableFile(options.os, abs));
    this.isProgramAsync = options.isProgramAsync ?? (options.isProgram ? (abs) => Promise.resolve(this.isProgram(abs)) : (abs) => isRunnableFileAsync(options.os, abs));
  }

  detect(entry: ProgramToFind, skip: { readonly launchDir: string; readonly projectRoots: readonly string[] }): string | null {
    for (const file of this.places(entry, skip)) if (this.isProgram(file)) return file;
    return null;
  }

  async detectAsync(entry: ProgramToFind, skip: { readonly launchDir: string; readonly projectRoots: readonly string[] }): Promise<string | null> {
    for (const file of this.places(entry, skip)) if (await this.isProgramAsync(file)) return file;
    return null;
  }

  /** Where to look, in order: the system candidates, then the absolute search-path entries; the skipped folders left out. */
  private places(entry: ProgramToFind, skip: { readonly launchDir: string; readonly projectRoots: readonly string[] }): string[] {
    const skipped = [skip.launchDir, ...skip.projectRoots].filter((d) => d.length > 0).map((d) => this.normal(d));
    const allowed = (file: string): boolean => {
      const n = this.normal(file);
      return !skipped.some((dir) => n === dir || n.startsWith(dir.endsWith(this.p.sep) ? dir : dir + this.p.sep));
    };

    const places: string[] = [];
    for (const candidate of entry.candidates) {
      const expanded = this.expand(candidate);
      if (expanded !== null && isAbsoluteProgramPath(expanded) && allowed(expanded)) places.push(expanded);
    }
    const names = this.os === 'win32' ? WINDOWS_EXTENSIONS.map((ext) => entry.searchName + ext) : [entry.searchName];
    for (const dir of this.searchPath) {
      if (!isAbsoluteProgramPath(dir)) continue;
      for (const name of names) {
        const file = this.p.join(dir, name);
        if (allowed(file)) places.push(file);
      }
    }
    return places;
  }

  /** `%Name%` from the environment; null when a name is unset, so a candidate never resolves from nothing. */
  private expand(candidate: string): string | null {
    let missing = false;
    const out = candidate.replace(/%([^%]+)%/g, (_all, name: string) => {
      const value = this.env[name] ?? Object.entries(this.env).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
      if (value === undefined || value === '') missing = true;
      return value ?? '';
    });
    return missing ? null : out;
  }

  private normal(file: string): string {
    const resolved = this.p.resolve(file);
    return this.os === 'win32' ? resolved.toLowerCase() : resolved;
  }
}
