/**
 * A recursive directory watch built from one non-recursive watch per directory (#585).
 *
 * WHY THIS EXISTS. On Linux, Node's `fs.watch(dir, { recursive: true })` is not native: it is a
 * JavaScript emulation (`internal/fs/recursive_watch`) that opens one inotify watch and one `stat`
 * for EVERY FILE under the root, and on every deletion scans its whole map of watched paths for
 * children of the deleted one. Deleting N entries from a tree of N therefore costs O(N²) on the
 * thread hosting the watch — measured at 1.6 s of event-loop stall for a 12,000-entry tree and
 * minutes for a 40,000-entry `node_modules`, during which the whole UI is frozen. It also spends an
 * inotify watch per file, so two watches over one `node_modules` approach the per-user limit.
 *
 * This watch keeps the same observable contract — `(event, filename-relative-to-root)` for every
 * change anywhere under the root — but:
 *
 * - **watches directories only.** inotify on a directory already reports creates, deletes and
 *   writes of its direct children, so a file needs no watch of its own;
 * - **indexes its watches as a tree.** A directory knows its watched child directories, so removing
 *   one costs the size of the subtree removed — never a scan of everything watched.
 *
 * Each event costs at most one `lstat`, and only for a `rename` of a name not already known to be a
 * watched directory (to learn whether a directory appeared).
 *
 * **It does not descend into a folder its caller ignores (062 FR-051).** A project's `node_modules` and `.git` hold
 * most of its folders, and nothing in throng shows or indexes them unless the user unignores them; reading and
 * watching every one of them cost a `readdir` and an inotify watch apiece, on every project opened. Such a folder's
 * own appearance, rename and removal are still reported, by its parent's watch. `rescope()` follows a changed answer
 * without reopening the watch: folders now ignored are let go, folders no longer ignored are walked and watched.
 *
 * **It works in pieces (#922).** Watching 15,000 folders in one go held UI main, and with it every window, for half a
 * second with the disk already warm. The root is watched before the call returns; the folders below it, and a changed
 * answer about them, are worked through a few milliseconds at a time. A folder changed before the walk reached it reports
 * its entries as it is reached, and `ensure` follows a folder a reader cannot wait for.
 */
import { lstatSync, readdirSync, watch, type FSWatcher } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { logCaught, logExpected, SliceQueue, type SliceOptions } from '@throng/core';

/** What a watch over a tree reports: the event and the changed path, relative to the root. */
export type TreeWatchListener = (event: string, filename: string | null) => void;

/** A live recursive watch. Closing it is idempotent. */
export interface TreeWatch {
  close(): void;
  /** Re-ask which folders are ignored (062 FR-051). Absent on a watch that cannot leave folders out. */
  rescope?(): void;
  /** Follow `dir` (absolute) and the folders above it now, ahead of the walk. Absent on a watch that has no walk. */
  ensure?(dir: string): void;
  /** Let go of every folder now ignored before returning, where `rescope` works in pieces. */
  narrowNow?(): void;
  /** How many folders are watched right now. */
  watched?(): number;
}

/** A folder the walk has still to reach. */
interface ToFollow {
  dir: string;
  announce: boolean;
}

/** The modified time a file system records can lag the clock by one of its steps; a folder this recent counts as changed. */
const CLOCK_STEP_MS = 50;


interface WatchedDir {
  watcher: FSWatcher;
  /** Names of the child directories that are themselves watched. */
  children: Set<string>;
}

const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException)?.code;

/**
 * Watches `root` and everything below it.
 *
 * Throws synchronously, as `fs.watch` does, when the root itself cannot be watched (an `ENOENT`
 * for a root that is not there). A failure that happens later — the root removed, the machine's
 * watch limit reached while following a new directory — is reported once through `onError`, after
 * which the watch reports nothing more and should be closed.
 */
export function watchDirectoryTree(
  rootPath: string,
  listener: TreeWatchListener,
  onError: (error: NodeJS.ErrnoException) => void,
  /** A folder the caller ignores, root-relative and POSIX-separated: not descended into (062 FR-051). Asked live. */
  excluded?: (relPath: string) => boolean,
  /** How long each piece of work may take, injected by tests; and who to tell, between pieces, that the watch has grown. */
  { onGrew, ...slices }: Pick<SliceOptions, 'budgetMs'> & { onGrew?: () => void } = {},
): TreeWatch {
  /** Resolved once: children are keyed by `join`, which would not match a root spelled with a trailing separator. */
  const root = resolve(rootPath);
  const dirs = new Map<string, WatchedDir>();
  /** Folders left unwatched because they are ignored, so `rescope` can find them again without listing anything. */
  const skipped = new Set<string>();
  let closed = false;
  const openedAt = Date.now();
  /** True once the walk has given the thread a turn: a folder may have changed before it was reached. */
  let turned = false;

  const sliced = <T>(what: string, work: (item: T) => void, onError: (error: unknown) => void = () => undefined): SliceQueue<T> =>
    new SliceQueue(work, (error) => {
      logCaught(`directory-tree-watch: ${what}`, error);
      onError(error);
    }, {
      ...slices,
      defer: (resume) => {
        turned = true;
        setImmediate(() => {
          onGrew?.(); // may close this watch, which leaves nothing to resume
          resume();
        });
      },
    });

  /** Folders found and not yet followed. Following one adds the folders inside it. */
  const walk = sliced<ToFollow>('follow the folders below', ({ dir, announce }) => {
    // Before the walk came to it, its parent may have been let go again, or the folder itself come to be ignored.
    if (closed || !dirs.has(dirname(dir))) return;
    if (isExcluded(dir)) skipped.add(dir);
    else addDir(dir, announce);
  }, (error) => fail(error as NodeJS.ErrnoException));

  /** The steps of following a changed answer about ignored folders. */
  const scoping = sliced<() => void>('re-ask which folders are ignored', (step) => step());

  const isExcluded = (dir: string): boolean =>
    excluded !== undefined && dir !== root && excluded(relative(root, dir).split(sep).join('/'));

  /** Have the walk watch `dir` — unless it is ignored, in which case remember it and leave it be. */
  const follow = (dir: string, announce: boolean): void => {
    if (isExcluded(dir)) {
      skipped.add(dir);
      return;
    }
    skipped.delete(dir);
    walk.add([{ dir, announce }]);
  };

  const fail = (error: NodeJS.ErrnoException): void => {
    if (closed) return;
    close();
    onError(error);
  };

  /** Stops watching `dir` and every directory under it. Costs the size of that subtree. */
  const unwatch = (dir: string): void => {
    const node = dirs.get(dir);
    if (!node) return;
    for (const child of node.children) unwatch(join(dir, child));
    node.watcher.close();
    dirs.delete(dir);
    dirs.get(dirname(dir))?.children.delete(basename(dir));
  };

  /**
   * Is `path` a directory right now? lstat, so a symlinked directory is not followed.
   *
   * A missing path is the ordinary answer here — a bulk delete asks about thousands of them — so
   * it comes back as `undefined` rather than as a thrown error, and costs no exception and no log
   * line. Anything else (a permission refusal, say) is recorded once per call and read as "no".
   */
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
    } catch (error) {
      logExpected('directory-tree-watch: probe', 'an unreadable entry cannot be watched into, so it is treated as not a folder', error);
      return false;
    }
  };

  /**
   * Renamed names that may be directories needing a watch, by the directory they were renamed in.
   *
   * Checked once per turn of the event loop rather than per event. A bulk delete delivers its
   * events in large batches, and by the time the batch has been handed out most of the directories
   * it touched are already gone and unwatched — so their names cost nothing, where checking each
   * name as it arrived would cost a syscall per deleted file.
   */
  const pending = new Map<string, Set<string>>();
  let flushScheduled = false;

  const flush = (): void => {
    flushScheduled = false;
    const batch = [...pending];
    pending.clear();
    for (const [dir, names] of batch) {
      if (closed) return;
      if (!dirs.has(dir)) continue; // removed since: nothing under it can need watching
      for (const name of names) {
        const child = join(dir, name);
        if (dirs.has(child)) {
          // A watched directory was renamed or deleted (or replaced). Drop its branch if so.
          if (!isDirectory(child)) unwatch(child);
        } else if (isDirectory(child)) {
          follow(child, true); // a directory appeared
        } else {
          skipped.delete(child); // an ignored folder that has gone
        }
      }
    }
    walk.run();
  };

  const queue = (dir: string, name: string): void => {
    let names = pending.get(dir);
    if (!names) {
      names = new Set();
      pending.set(dir, names);
    }
    names.add(name);
    if (!flushScheduled) {
      flushScheduled = true;
      setImmediate(flush);
    }
  };

  const onDirEvent = (dir: string, event: string, name: string | Buffer | null): void => {
    if (closed) return;
    if (name === null || name === undefined) {
      listener(event, relative(root, dir) || null);
      return;
    }
    const entry = name.toString();
    if (dir !== root && event === 'rename' && entry === basename(dir) && !isDirectory(dir)) {
      // The directory's OWN removal: inotify reports it on the directory's watch, named by the
      // directory's basename, which reads as `<dir>/<dir-name>` — a path that never existed. Its
      // parent's watch reports the real path; this one only ends the branch. (A real child of the
      // same name is told apart by asking whether the directory is still there.)
      unwatch(dir);
      return;
    }
    const child = join(dir, entry);
    if (dir === root && event === 'rename' && !isDirectory(root)) {
      // The root itself went away. inotify reports that on the root's own watch as a `rename`
      // naming the root's basename, which a child may share, so the disk is asked rather than the
      // name trusted. It is an absence, reported as one, so the caller can wait for it to return.
      fail(
        Object.assign(new Error(`ENOENT: watched directory removed, ${root}`), {
          code: 'ENOENT',
        }) as NodeJS.ErrnoException,
      );
      return;
    }
    listener(event, relative(root, child));
    if (event === 'rename') queue(dir, entry);
  };

  /**
   * Starts watching `dir` and walks into its subdirectories.
   *
   * `announce` reports every entry found by the walk. A directory created after the watch began
   * (`mkdir -p a/b && touch a/b/x`) may already hold entries by the time its watch is armed; no
   * event will ever describe them, so the walk does.
   */
  function addDir(dir: string, announce: boolean): void {
    if (closed || dirs.has(dir)) return;
    let watcher: FSWatcher;
    try {
      watcher = watch(dir, { persistent: true }, (event, name) => onDirEvent(dir, event, name));
    } catch (error) {
      if (dir === root) throw error;
      // The machine's watch limit is a failure of the whole watch, never a silent gap in it.
      if (errnoOf(error) === 'ENOSPC') {
        fail(error as NodeJS.ErrnoException);
        return;
      }
      return; // gone again already, or unreadable: nothing under it can be watched
    }
    const node: WatchedDir = { watcher, children: new Set() };
    dirs.set(dir, node);
    if (dir !== root) dirs.get(dirname(dir))?.children.add(basename(dir));
    /*
     * Nothing was watching this folder between the start of the walk and now, and whoever listed it may have done so
     * before it changed. A file added or removed moves the folder's own modified time, so its entries are reported.
     */
    const news = announce || (turned && dir !== root && changedSince(dir, openedAt - CLOCK_STEP_MS));
    watcher.on('error', (error: NodeJS.ErrnoException) => {
      if (dir === root) {
        fail(error);
        return;
      }
      unwatch(dir); // a subdirectory's watch failing (usually: it was removed) ends that branch only
    });

    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === root) {
        fail(error as NodeJS.ErrnoException);
        return;
      }
      logExpected('directory-tree-watch: read folder', 'a folder removed or locked as it was reached ends only its own branch', error);
      unwatch(dir);
      return;
    }
    // Emptied since: no entry is left to report, so a name in it is, as inotify names a folder's own removal. Readers
    // re-read the folder a reported path is in.
    if (news && entries.length === 0) listener('rename', relative(root, join(dir, basename(dir))));
    for (const entry of entries) {
      if (closed) return;
      const child = join(dir, entry.name);
      if (news) listener('rename', relative(root, child));
      if (entry.isDirectory()) follow(child, announce);
    }
  }

  /** True when `dir` was modified at or after `time`. A folder that cannot be asked is not news: its watch says so. */
  function changedSince(dir: string, time: number): boolean {
    try {
      return (lstatSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= time;
    } catch (error) {
      logExpected('directory-tree-watch: read a modified time', 'an unreadable folder ends its own branch when it is listed', error);
      return false;
    }
  }

  function close(): void {
    if (closed) return;
    closed = true;
    // In one go: closing costs a few milliseconds for thousands of folders, unlike opening, which reads each one.
    for (const node of dirs.values()) node.watcher.close();
    dirs.clear();
    skipped.clear();
    walk.clear();
    scoping.clear();
  }

  function ensure(target: string): void {
    const rel = relative(root, resolve(target));
    if (closed || rel === '' || rel.startsWith('..')) return;
    let dir = root;
    for (const segment of rel.split(sep)) {
      dir = join(dir, segment);
      if (dirs.has(dir)) continue;
      if (isExcluded(dir) || !isDirectory(dir)) return;
      skipped.delete(dir);
      addDir(dir, false);
      if (!dirs.has(dir)) break; // closed by a failure, or gone again
    }
    walk.run();
  }

  const letGo = (dir: string): void => {
    if (!dirs.has(dir) || !isExcluded(dir)) return; // gone with an ancestor already let go, or still wanted
    unwatch(dir);
    skipped.add(dir);
  };

  function narrowNow(): void {
    if (closed || excluded === undefined) return;
    for (const dir of [...dirs.keys()]) letGo(dir);
  }

  /**
   * Follow a changed answer to "is this folder ignored?" (062 FR-051). Costs one question per folder watched or
   * skipped, plus the walk of any folder now included; nothing already watched is listed again.
   */
  function rescope(): void {
    if (closed || excluded === undefined) return;
    const takeUp = (dir: string): void => {
      if (!dirs.has(dirname(dir))) {
        skipped.delete(dir); // its parent is no longer followed; the parent's own walk will ask again
        return;
      }
      if (isExcluded(dir)) return;
      skipped.delete(dir);
      if (!isDirectory(dir)) return;
      addDir(dir, false);
      walk.run();
    };
    // A newer answer replaces the work on an older one. First what to let go, then what that leaves skipped.
    scoping.clear();
    scoping.add([...dirs.keys()].map((dir) => () => letGo(dir)));
    scoping.add([() => scoping.add([...skipped].map((dir) => () => takeUp(dir)))]);
    scoping.run();
  }

  addDir(root, false);
  walk.run();
  return { close, rescope, ensure, narrowNow, watched: () => dirs.size };
}
