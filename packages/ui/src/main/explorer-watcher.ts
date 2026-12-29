/**
 * ExplorerWatcher — watches each loaded project's root folder via the IFileWatcher
 * seam and emits a debounced `files.changed` signal so the renderer re-reads the
 * affected tree. The renderer is sandboxed, so the watch + push live in UI main.
 *
 * ONE WATCH PER LOADED PROJECT, KEPT WHILE IT IS LOADED (#922). It used to follow the shown project only, so every
 * switch closed one watch and built another, reading every folder of the project each time, on the process that
 * delivers every window's input. What that costs the machine is bounded: where the OS limits how many folders a user
 * may follow, the projects not shown hold a share of it, and the one unseen longest goes first.
 */
import { dirname, relative, sep } from 'node:path';
import { normaliseForCompare, rescopeWatch, type IFileWatcher, type RescopableWatch, type WatchBatch } from '@throng/core';

/**
 * What `throng:files:changed` carries.
 *
 * `relDir` is the directory of the report's last path, exactly as it always was. `relDirs` is every
 * directory the report touched (#482) — present only when the watcher could name them all, and only
 * when there are few enough to be worth sending. Its absence means "re-read whatever you hold",
 * which is what every signal used to mean.
 */
export interface FilesChangedEvent {
  relDir: string;
  relDirs?: string[];
}

/** Past this many directories a report goes out without `relDirs`, and readers re-read everything. */
const MAX_WIRE_DIRS = 1000;

export interface KeptWatchOptions {
  /** How many folders the projects not shown may follow between them; null for no limit. */
  inactiveFolders?: number | null;
  /** A root's watch was given up: whatever else is kept for it only because it was watched goes too. */
  onReleased?: (absRoot: string) => void;
}

interface Kept {
  root: string;
  handle: Partial<RescopableWatch> & { dispose(): void };
}

export class ExplorerWatcher {
  /** The watches held, by comparable root, the one shown longest ago first. */
  private readonly kept = new Map<string, Kept>();

  /** Comparable form of the root being shown. */
  private active: string | null = null;

  /** Comparable roots of the projects loaded in the main window. */
  private loaded: ReadonlySet<string> = new Set();

  constructor(
    private readonly watcher: IFileWatcher,
    /**
     * One directory changed under the watched root.
     *
     * `absRoot` rides beside the event rather than inside it, and that is 043 FR-045d's whole cost:
     * the Find in Files scan is a SECOND consumer of this one watch (research R6), and it holds
     * results per project, so a root-relative directory with no root is unattributable. Keeping it
     * out of the payload keeps `throng:files:changed` on the wire exactly as it was — the broadcast
     * site passes `evt` on unchanged and uses the root for itself.
     *
     * `relPaths` is every root-relative path the report named, or null when the watcher could not
     * name them all (#482). It stays off the wire too: only the Find in Files scan needs it.
     *
     * `active` is whether `absRoot` is the project being shown. Only its changes are the windows' business, since
     * `throng:files:changed` names no root; a project shown again lists its tree afresh.
     */
    private readonly emit: (
      evt: FilesChangedEvent,
      absRoot: string,
      relPaths: readonly string[] | null,
      active: boolean,
    ) => void,
    /**
     * The watch on the active root failed and could not be re-established (026 / #186, FR-010a).
     *
     * Optional so the two existing tests construct this unchanged. When absent the tree simply
     * stops updating — which is the behaviour this feature exists to stop being silent about, so
     * production must supply it.
     */
    private readonly onFailed?: (root: string, reason: string) => void,
    /**
     * 062 FR-051 — the folders this watch may leave out under `absRoot`, asked live; absent, it states nothing. A
     * changed answer reaches the watch through `rescope()`.
     */
    private readonly leavesOut?: (absRoot: string) => (relPath: string) => boolean,
    private readonly options: KeptWatchOptions = {},
  ) {}

  /** The answer to "which folders may this watch leave out?" changed: follow it without reopening the watch. */
  rescope(): void {
    for (const { handle } of this.kept.values()) rescopeWatch(handle);
  }

  /** Is a watch held on `absRoot`? */
  keeps(absRoot: string): boolean {
    return this.kept.has(normaliseForCompare(absRoot));
  }

  /** Show `absRoot` (or nothing, when null). The one shown before keeps its watch while its project is loaded. */
  setRoot(absRoot: string | null): void {
    const key = absRoot ? normaliseForCompare(absRoot) : null;
    const before = this.active;
    this.active = key;
    if (before !== null && before !== key && !this.loaded.has(before)) this.release(before);
    if (absRoot && key !== null) {
      const held = this.kept.get(key);
      this.kept.delete(key); // re-inserted last: the map runs from the one shown longest ago
      if (held) this.kept.set(key, held);
      else this.open(absRoot, key);
    }
    this.keepWithinLimit();
  }

  /**
   * The folders of every project loaded in the main window, the whole set each time. The one shown goes with the rest
   * once it is unloaded, since the file tree that asked for it is gone and asks for nothing in its place; one the set has
   * yet to name is only just being opened.
   */
  setLoadedRoots(absRoots: readonly string[]): void {
    const before = this.loaded;
    this.loaded = new Set(absRoots.map(normaliseForCompare));
    if (this.active !== null && before.has(this.active) && !this.loaded.has(this.active)) this.active = null;
    for (const key of [...this.kept.keys()]) if (key !== this.active && !this.loaded.has(key)) this.release(key);
  }

  /**
   * The watch on `dir` was refused because the machine follows no more folders. Give up every project not shown, unless
   * `dir` is in one of those. True when that freed anything.
   */
  makeRoom(dir: string): boolean {
    const asking = normaliseForCompare(dir);
    const others = [...this.kept.keys()].filter((key) => key !== this.active);
    if (others.some((key) => asking === key || asking.startsWith(`${key}/`))) return false;
    for (const key of others) this.release(key);
    return others.length > 0;
  }

  dispose(): void {
    this.active = null;
    for (const key of [...this.kept.keys()]) this.release(key);
  }

  private release(key: string): void {
    const held = this.kept.get(key);
    if (!held) return;
    this.kept.delete(key);
    held.handle.dispose();
    this.options.onReleased?.(held.root);
  }

  private keepWithinLimit(): void {
    const limit = this.options.inactiveFolders;
    if (limit === null || limit === undefined) return;
    const inactive = [...this.kept].filter(([key]) => key !== this.active);
    let total = inactive.reduce((sum, [, { handle }]) => sum + (handle.watched?.() ?? 0), 0);
    for (const [key, { handle }] of inactive) {
      if (total <= limit) return;
      total -= handle.watched?.() ?? 0;
      this.release(key);
    }
  }

  private open(absRoot: string, key: string): void {
    const kept: Kept = { root: absRoot, handle: { dispose: () => undefined } };
    // Before the watch is opened: it can fail before it returns.
    this.kept.set(key, kept);
    const handle = this.watcher.watch(
      absRoot,
      (changedPath, batch) => {
        const active = key === this.active;
        const relDir = toRelDir(absRoot, changedPath);
        const relPaths = batch?.complete ? toRelPaths(absRoot, batch) : null;
        if (relPaths === null) {
          this.emit({ relDir }, absRoot, null, active);
          return;
        }
        const relDirs = [...new Set(batch!.paths.map((p) => toRelDir(absRoot, p)))];
        this.emit(relDirs.length <= MAX_WIRE_DIRS ? { relDir, relDirs } : { relDir }, absRoot, relPaths, active);
      },
      // Bound to THIS watch by the closure, so a handle already given up can never raise a notice.
      {
        onFailed: (reason) => this.failed(key, kept, reason),
        excluded: this.leavesOut ? (rel) => this.leavesOut!(absRoot)(rel) : undefined,
        // Left before its walk was done, a project was counted while it followed next to nothing.
        onGrew: () => {
          if (key !== this.active) this.keepWithinLimit();
        },
      },
    );
    if (this.kept.get(key) === kept) kept.handle = handle;
    else handle.dispose();
  }

  private failed(key: string, kept: Kept, reason: string): void {
    if (this.kept.get(key) !== kept) return;
    if (key !== this.active) {
      // Nobody is looking at it. The watcher has logged why; it is opened afresh when the project is next shown.
      this.release(key);
      return;
    }
    // Forgotten, so the project has a new watch the next time it is shown.
    this.kept.delete(key);
    kept.handle.dispose();
    this.onFailed?.(kept.root, reason);
  }
}

/** Every path a complete batch named, root-relative POSIX, or null if any lies outside the root. */
function toRelPaths(root: string, batch: WatchBatch): string[] | null {
  const out: string[] = [];
  for (const p of batch.paths) {
    const rel = relative(root, p).split(sep).join('/');
    if (rel === '' || rel.startsWith('..')) return null; // the root itself: everything is news
    out.push(rel);
  }
  return out;
}

/** Root-relative POSIX path of the directory containing the changed entry. */
function toRelDir(root: string, changedPath: string): string {
  const rel = relative(root, dirname(changedPath));
  return rel.split(sep).join('/'); // '' when the change is directly under the root
}
