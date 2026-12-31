import { readlinkSync, realpathSync, statSync } from 'node:fs';
import { readlink, realpath, stat } from 'node:fs/promises';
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

async function realPathOrNull(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch (error) {
    logUnreadableCandidate(error);
    return null;
  }
}

/**
 * What the system knows a folder by, the same under each of its names: its volume and its number there. Null when that
 * cannot be read, or the volume numbers nothing.
 */
const identityOf = (info: { readonly dev: bigint; readonly ino: bigint }): string | null => (info.ino === 0n ? null : `${info.dev}:${info.ino}`);

function folderIdentity(path: string): string | null {
  try {
    return identityOf(statSync(path, { bigint: true }));
  } catch (error) {
    logUnreadableCandidate(error);
    return null;
  }
}

async function folderIdentityAsync(path: string): Promise<string | null> {
  try {
    return identityOf(await stat(path, { bigint: true }));
  } catch (error) {
    logUnreadableCandidate(error);
    return null;
  }
}

/** A skipped folder: its path with links followed, and its identity when it could be read. */
interface SkippedFolder {
  readonly path: string;
  readonly identity: string | null;
}

const pathsOf = (folders: readonly SkippedFolder[]): string[] => folders.map((f) => f.path);
const identitiesOf = (folders: readonly SkippedFolder[]): Set<string> => new Set(folders.flatMap((f) => (f.identity === null ? [] : [f.identity])));

const realPathAsync = async (path: string): Promise<string> => (await realPathOrNull(path)) ?? path;

/** An ordinary file or folder is not a link: EINVAL, or UNKNOWN for a Windows app alias, which Node cannot read as one. */
function logUnreadableLink(error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  if (code !== 'EINVAL' && code !== 'UNKNOWN') logUnreadableCandidate(error);
}

/** What a link holds, or null for anything else. */
function linkAt(path: string): string | null {
  try {
    return readlinkSync(path);
  } catch (error) {
    logUnreadableLink(error);
    return null;
  }
}

async function linkAtAsync(path: string): Promise<string | null> {
  try {
    return await readlink(path);
  } catch (error) {
    logUnreadableLink(error);
    return null;
  }
}

/** More links than any OS follows for one path. */
const MAX_LINKS = 64;

/**
 * Every file and folder `file` passes through, its links followed one at a time. The caller answers each with what the
 * link there holds, or null when it is not one.
 */
function* placesPassed(p: typeof nodePath.posix, file: string): Generator<string, void, string | null> {
  const split = (path: string): string[] => path.slice(p.parse(path).root.length).split(p.sep).filter((name) => name !== '' && name !== '.');
  const whole = p.normalize(file);
  let at = p.parse(whole).root;
  const left = split(whole);
  let links = 0;
  for (let name = left.shift(); name !== undefined; name = left.shift()) {
    if (name === '..') {
      at = p.dirname(at);
      continue;
    }
    const here = p.join(at, name);
    const link = yield here;
    if (link === null) {
      at = here;
      continue;
    }
    links += 1;
    if (links > MAX_LINKS) return;
    const target = p.sep === '\\' ? link.replaceAll('/', p.sep) : link;
    if (p.isAbsolute(target)) at = p.parse(p.resolve(at, target)).root;
    left.unshift(...split(target));
  }
}

/** How long a skipped folder has to answer. One on a mount whose server has gone never does. */
const ANSWER_MS = 1000;
/** How many late folders are waited on at once: each keeps one of the four threads Node reads files with. */
const MAX_LATE = 2;
/** The skipped folders being resolved, shared by every search, and those of them that are late. */
const resolving = new Map<string, Promise<SkippedFolder>>();
const late = new Set<string>();
/** Where each skipped folder last led, for a search that cannot wait for it to say so again. */
const lastKnown = new Map<string, SkippedFolder>();
const lastKnownOf = (dir: string): SkippedFolder => lastKnown.get(dir) ?? { path: dir, identity: null };

/**
 * {@link realPathAsync} for a folder nothing has read yet, such as the root of a project that is not open. One that
 * answers with an error, or not in time, is taken to lead where it last did, or compared as written when it never said.
 * A late one is not asked again until it has answered.
 */
async function realSkippedFolder(dir: string): Promise<SkippedFolder> {
  if (late.has(dir) || late.size >= MAX_LATE) return lastKnownOf(dir);
  let answer = resolving.get(dir);
  if (answer === undefined) {
    answer = realPathOrNull(dir).then(async (path) => {
      if (path !== null) {
        // Where it leads is kept at once: the identity takes a second question, which the time limit can come before.
        const before = lastKnownOf(dir);
        const known = before.path === path ? before.identity : null;
        lastKnown.set(dir, { path, identity: known });
        lastKnown.set(dir, { path, identity: (await folderIdentityAsync(path)) ?? known });
      }
      resolving.delete(dir);
      late.delete(dir);
      return lastKnownOf(dir);
    });
    resolving.set(dir, answer);
  }
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<SkippedFolder>((resolve) => {
    // After a stall of this thread, timers run before the answers that came meanwhile; one more turn reads those first.
    timer = setTimeout(() => {
      setImmediate(() => {
        if (resolving.get(dir) === answer) late.add(dir);
        resolve(lastKnownOf(dir));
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
async function realSkippedFolders(dirs: readonly string[]): Promise<SkippedFolder[]> {
  const real: SkippedFolder[] = [];
  for (const dir of dirs) real.push(await realSkippedFolder(dir));
  return real;
}

/**
 * Finds a program by looking at files (082 FR-014a): the system candidates first, then absolute search-path entries.
 * It stats files and never runs one, and skips relative entries, the launch folder and every project root, because
 * a program found there is one a stranger can plant. A folder is skipped however it is spelled: the paths are compared
 * as written, and again with their links followed once a program is found. A program that is itself a link is skipped for
 * the folder it is in, for the one it leads to and for any its links pass through on the way, since whoever owns that
 * folder decides where the link leads next. On Linux and macOS a folder is also known by its identity, since a volume that
 * ignores letter case, or a second mount, gives it names that no link connects. It is returned under the name it was found by.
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
    let skipped: SkippedFolder[] | undefined;
    for (const file of this.places(entry, skip)) {
      if (!this.isProgram(file)) continue;
      skipped ??= foldersOf(skip).map((dir) => {
        const path = realPath(dir);
        return { path, identity: folderIdentity(path) };
      });
      const real = pathsOf(skipped);
      if (this.isInside(realPath(this.p.dirname(file)), real) || this.isInside(realPath(file), real)) continue;
      if (!this.passesThrough(file, [...foldersOf(skip), ...real], identitiesOf(skipped))) return file;
    }
    return null;
  }

  async detectAsync(entry: ProgramToFind, skip: Skips): Promise<string | null> {
    let skipped: SkippedFolder[] | undefined;
    for (const file of this.places(entry, skip)) {
      if (!(await this.isProgramAsync(file))) continue;
      skipped ??= await realSkippedFolders(foldersOf(skip));
      const real = pathsOf(skipped);
      if (this.isInside(await realPathAsync(this.p.dirname(file)), real) || this.isInside(await realPathAsync(file), real)) continue;
      if (!(await this.passesThroughAsync(file, [...foldersOf(skip), ...real], identitiesOf(skipped)))) return file;
    }
    return null;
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

  /**
   * Whether `file`, its links followed, goes through one of `folders` on its way. A link can name a folder by another of
   * its names, such as a short one on Windows, so the folder each step is in is compared by its real name and its identity too.
   */
  private passesThrough(file: string, folders: readonly string[], identities: ReadonlySet<string>): boolean {
    const seen = new Set<string>();
    const passed = placesPassed(this.p, file);
    for (let step = passed.next(); !step.done; step = passed.next(linkAt(step.value))) {
      const dir = realPath(this.p.dirname(step.value));
      if (this.isInside(step.value, folders) || this.isInside(dir, folders)) return true;
      for (const at of this.unseen(dir, seen, identities)) if (identities.has(folderIdentity(at) ?? '')) return true;
    }
    return false;
  }

  private async passesThroughAsync(file: string, folders: readonly string[], identities: ReadonlySet<string>): Promise<boolean> {
    const seen = new Set<string>();
    const passed = placesPassed(this.p, file);
    for (let step = passed.next(); !step.done; step = passed.next(await linkAtAsync(step.value))) {
      const dir = await realPathAsync(this.p.dirname(step.value));
      if (this.isInside(step.value, folders) || this.isInside(dir, folders)) return true;
      for (const at of this.unseen(dir, seen, identities)) if (identities.has((await folderIdentityAsync(at)) ?? '')) return true;
    }
    return false;
  }

  /**
   * `dir` and the folders it is in, without those in `seen`, which it adds to. None on Windows, where a folder's real path
   * is the same whichever name led to it, or when there is no identity to compare.
   */
  private unseen(dir: string, seen: Set<string>, identities: ReadonlySet<string>): string[] {
    const found: string[] = [];
    if (this.os === 'win32' || identities.size === 0) return found;
    for (let at = dir; !seen.has(at); at = this.p.dirname(at)) {
      seen.add(at);
      found.push(at);
    }
    return found;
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

  /**
   * The form paths are compared in. A volume on macOS can tell letter case apart, but the usual one does not; taking them
   * for the same there only leaves out more.
   */
  private normal(file: string): string {
    const resolved = this.p.resolve(file);
    if (this.os === 'darwin') return resolved.normalize('NFC').toLowerCase();
    return this.os === 'win32' ? resolved.toLowerCase() : resolved;
  }
}
