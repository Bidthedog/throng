import { realpathSync, statSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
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

/** The folders a search leaves out. */
interface Skips {
  readonly launchDir: string;
  readonly projectRoots: readonly string[];
}

/** What a search needs of a program. */
export type ProgramToFind = Pick<ExternalProgram, 'candidates' | 'searchName'>;

const foldersOf = (skip: Skips): string[] => [skip.launchDir, ...skip.projectRoots].filter((d) => d.length > 0);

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

/** A path with its links followed, or as written when it cannot be resolved. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    logUnreadableCandidate(error);
    return path;
  }
}

async function realPathAsync(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    logUnreadableCandidate(error);
    return path;
  }
}

/** How long a skipped folder has to answer. One on a mount whose server has gone never does. */
const ANSWER_MS = 1000;
/** How many late folders are waited on at once: each keeps one of the four threads Node reads files with. */
const MAX_LATE = 2;
/** The skipped folders being resolved, shared by every search, and those of them that are late. */
const resolving = new Map<string, Promise<string>>();
const late = new Set<string>();
/** Where each skipped folder last led, for a search that cannot wait for it to say so again. */
const lastKnown = new Map<string, string>();

/**
 * {@link realPathAsync} for a folder nothing has read yet, such as the root of a project that is not open. One that
 * does not answer in time is taken to lead where it last did, or compared as written when it never answered, and is
 * not asked again until it has answered.
 */
async function realSkippedFolder(dir: string): Promise<string> {
  if (late.has(dir) || late.size >= MAX_LATE) return lastKnown.get(dir) ?? dir;
  let answer = resolving.get(dir);
  if (answer === undefined) {
    answer = realPathAsync(dir).then((real) => {
      resolving.delete(dir);
      late.delete(dir);
      lastKnown.set(dir, real);
      return real;
    });
    resolving.set(dir, answer);
  }
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<string>((resolve) => {
    // After a stall of this thread, timers run before the answers that came meanwhile; one more turn reads those first.
    timer = setTimeout(() => {
      setImmediate(() => {
        if (resolving.get(dir) === answer) late.add(dir);
        resolve(lastKnown.get(dir) ?? dir);
      });
    }, ANSWER_MS);
  });
  try {
    return await Promise.race([answer, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** One at a time, so that no more than {@link MAX_LATE} threads are ever kept. */
async function realSkippedFolders(dirs: readonly string[]): Promise<string[]> {
  const real: string[] = [];
  for (const dir of dirs) real.push(await realSkippedFolder(dir));
  return real;
}

/**
 * Finds a program by looking at files (082 FR-014a): the system candidates first, then absolute search-path entries.
 * It stats files and never runs one, and skips relative entries, the launch folder and every project root, because
 * a program found there is one a stranger can plant. A folder is skipped however it is spelled: the paths are compared
 * as written, and again with their links followed once a program is found. A program that is itself a link is skipped for
 * the folder it is in and for the one it leads to, and is returned under the name it was found by.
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

  /** Holds the process while it reads the disk. In the app, use {@link detectAsync}. */
  detect(entry: ProgramToFind, skip: Skips): string | null {
    let skipped: string[] | undefined;
    for (const file of this.places(entry, skip)) {
      if (!this.isProgram(file)) continue;
      skipped ??= foldersOf(skip).map(realPath);
      if (!this.isInside(realPath(this.p.dirname(file)), skipped) && !this.isInside(realPath(file), skipped)) return file;
    }
    return null;
  }

  async detectAsync(entry: ProgramToFind, skip: Skips): Promise<string | null> {
    let skipped: string[] | undefined;
    for (const file of this.places(entry, skip)) {
      if (!(await this.isProgramAsync(file))) continue;
      skipped ??= await realSkippedFolders(foldersOf(skip));
      if (!this.isInside(await realPathAsync(this.p.dirname(file)), skipped) && !this.isInside(await realPathAsync(file), skipped)) return file;
    }
    return null;
  }

  /** Whether a skipped folder has yet to answer, in any search of this process: the question keeps a thread until it does. */
  hasUnansweredFolder(): boolean {
    return resolving.size > 0;
  }

  /** Where to look, in order: the system candidates, then the absolute search-path entries; the skipped folders left out. */
  private places(entry: ProgramToFind, skip: Skips): string[] {
    const skipped = foldersOf(skip);
    const allowed = (file: string): boolean => !this.isInside(file, skipped);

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

  /** Whether `path` is one of `folders` or anything under one, by the paths as given. */
  private isInside(path: string, folders: readonly string[]): boolean {
    const n = this.normal(path);
    return folders.some((folder) => {
      const dir = this.normal(folder);
      return n === dir || n.startsWith(dir.endsWith(this.p.sep) ? dir : dir + this.p.sep);
    });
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
