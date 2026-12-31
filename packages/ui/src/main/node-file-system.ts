/**
 * NodeFileSystem — the UI-main concrete {@link IFileSystem} (004, T011, research
 * D1/D9). Reads/mutates/resolves filesystem entries with `fs.promises`; the OS
 * detail stays behind the IFileSystem abstraction (Principle II). The Recycle-Bin
 * `trash` call is injected (Electron `shell.trashItem` in the composition root)
 * so this stays testable without the Electron runtime.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { basename, dirname, join } from 'node:path';
import {
  cp,
  chmod,
  constants,
  lstat,
  lutimes,
  mkdir,
  open,
  opendir,
  readdir,
  readlink,
  realpath as fsRealpath,
  rm,
  stat,
} from 'node:fs/promises';
import { renameWithRetry, writeFileAtomic } from './atomic-file-replace.js';
import { logCaught, logExpected, type DirEntry, type IFileSystem, type IProtectionCopy } from '@throng/core';

/** Move a path to the OS Recycle Bin / Trash (Electron `shell.trashItem`). */
export type TrashItem = (path: string) => Promise<void>;

/**
 * Restore a trashed item to its original path (024 US3). Injected because there is no cross-platform
 * API — Windows uses PowerShell Recycle-Bin automation; other platforms may leave it unimplemented,
 * in which case it rejects and the undo degrades cleanly. Must reject when the item cannot be
 * recovered (purged).
 */
export type RestoreItem = (originalPath: string, deletedAt: number) => Promise<void>;

/**
 * Open a file for streaming read (050 R5). A seam only so a test can abort from the first chunk —
 * mid-copy by construction rather than by racing the disk. Production uses `createReadStream`.
 */
export type OpenRead = (path: string) => Readable;

export class NodeFileSystem implements IFileSystem {
  constructor(
    private readonly trashItem: TrashItem,
    restoreItem: RestoreItem | undefined,
    openRead: OpenRead | undefined,
    private readonly canRestoreItem: ((originalPath: string, deletedAt: number) => Promise<boolean>) | undefined,
    /** Carries a replaced file's permissions and access list onto its copy (082 FR-090a); the composition root binds the platform's. */
    private readonly protection: IProtectionCopy,
  ) {
    this.restoreItem = restoreItem ?? (() => Promise.reject(new Error('restore-from-trash is not supported on this platform')));
    this.openRead = openRead ?? ((path) => createReadStream(path));
  }

  private readonly restoreItem: RestoreItem;
  private readonly openRead: OpenRead;

  async list(dir: string): Promise<DirEntry[]> {
    const dirents = await readdir(dir, { withFileTypes: true });
    return Promise.all(
      dirents.map(async (d): Promise<DirEntry> => {
        const isSymlink = d.isSymbolicLink();
        const full = join(dir, d.name);
        let kind: 'file' | 'folder';
        let special = false;
        if (d.isDirectory()) kind = 'folder';
        else if (d.isFile()) kind = 'file';
        else if (isSymlink) {
          kind = await symlinkKind(full);
          // A link to a device or a pipe is as much one as the thing itself (082 FR-096).
          special = kind === 'file' && !(await resolvesToRegularFile(full));
        } else {
          kind = 'file';
          special = true;
        }
        const entry: DirEntry = { name: d.name, kind, isSymlink };
        if (special) entry.special = true;
        if (isSymlink) {
          const target = await linkTargetOf(full);
          if (target !== undefined) entry.linkTarget = target;
        }
        // Only peek into a real folder for the chevron hint; never follow a link
        // out of the tree (FR-037) and keep it cheap (one entry, not a full read).
        entry.hasChildren = kind === 'folder' && !isSymlink ? await folderHasChildren(full) : false;
        return entry;
      }),
    );
  }

  async mkdir(path: string): Promise<void> {
    await mkdir(path);
  }

  async stat(path: string): Promise<{ kind: 'file' | 'folder'; isSymlink: boolean; special?: boolean }> {
    const l = await lstat(path);
    const isSymlink = l.isSymbolicLink();
    if (isSymlink) {
      const kind = await symlinkKind(path);
      return { kind, isSymlink: true, ...(kind === 'file' && !(await resolvesToRegularFile(path)) ? { special: true } : {}) };
    }
    const special = !l.isDirectory() && !l.isFile();
    return { kind: l.isDirectory() ? 'folder' : 'file', isSymlink: false, ...(special ? { special } : {}) };
  }

  realpath(path: string): Promise<string> {
    return fsRealpath(path);
  }

  /*
   * Rename and move retry a transient hold (EBUSY, EPERM, EACCES) for up to a second, as the config store's writes do
   * (#75). On Windows a folder just read for the File Explorer, or one a scanner is looking at, refuses a rename for a
   * few milliseconds; without the retry the move of a folder expanded a moment ago failed as "could not be pasted".
   */
  async rename(path: string, newName: string): Promise<string> {
    const dest = join(dirname(path), newName);
    await renameWithRetry(path, dest);
    return dest;
  }

  async move(src: string, destDir: string): Promise<string> {
    const dest = join(destDir, basename(src));
    await renameWithRetry(src, dest);
    return dest;
  }

  async copy(src: string, destDir: string, newName?: string): Promise<string> {
    const dest = join(destDir, newName ?? basename(src));
    // Links are copied as links with their stored text: without it Node rewrites a relative target to an absolute one (#886).
    await cp(src, dest, { recursive: true, verbatimSymlinks: true });
    return dest;
  }

  /**
   * Stream one file to `dest`, stoppable mid-copy (050 R5). On ANY failure — an abort included —
   * the partial `dest` is removed before rejecting, so a cancelled paste never leaves a half-written
   * item. An already-aborted signal is refused before `dest` is created.
   */
  async copyFileCancellable(
    src: string,
    dest: string,
    signal: AbortSignal,
    onBytes?: (copied: number) => void,
  ): Promise<void> {
    signal.throwIfAborted();
    try {
      // Owner-only while it fills, then the source's own mode: a private file is never briefly readable, and an
      // executable stays one (082 FR-092).
      const sourceMode = process.platform === 'win32' ? undefined : (await stat(src)).mode & 0o7777;
      const write = createWriteStream(dest, { flags: 'wx', ...(sourceMode === undefined ? {} : { mode: sourceMode & 0o700 }) });
      if (onBytes) {
        // Counted as each chunk passes on to the write: at most a chunk or two ahead of the disk.
        let copied = 0;
        const count = new Transform({
          transform(chunk: Buffer, _enc, done) {
            copied += chunk.length;
            onBytes(copied);
            done(null, chunk);
          },
        });
        await pipeline(this.openRead(src), count, write, { signal });
      } else {
        await pipeline(this.openRead(src), write, { signal });
      }
      if (sourceMode !== undefined) await chmod(dest, sourceMode);
    } catch (error) {
      // `wx` refused an existing dest: that file is not ours to remove.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        await rm(dest, { force: true, maxRetries: 5, retryDelay: 20 }).catch((rmError: unknown) => {
          logCaught('node-file-system: remove partial copy', rmError);
        });
      }
      throw error;
    }
  }

  /** Give `dest` and everything under it the modified times of `src`'s tree, so a move done as copy-then-remove reads as a move (082 FR-093). */
  async keepTimes(src: string, dest: string): Promise<void> {
    const info = await lstat(src);
    if (info.isDirectory() && !info.isSymbolicLink()) {
      for (const name of await readdir(src)) await this.keepTimes(join(src, name), join(dest, name));
    }
    await lutimes(dest, info.atime, info.mtime);
  }

  async delete(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
  }

  async trash(path: string): Promise<void> {
    await this.trashItem(path);
  }

  async restoreFromTrash(originalPath: string, deletedAt: number): Promise<void> {
    await this.restoreItem(originalPath, deletedAt);
  }

  async canRestoreFromTrash(originalPath: string, deletedAt: number): Promise<boolean> {
    return this.canRestoreItem ? this.canRestoreItem(originalPath, deletedAt) : true;
  }

  async exists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      logExpected('node-file-system: exists', 'an existence probe answers false for a path that is not there', error);
      return false;
    }
  }

  async readBytes(path: string): Promise<Uint8Array> {
    // Opened without blocking and checked before the first read: a pipe with no writer would hold the open for ever,
    // and a device never ends. Only a regular file is read (082 FR-097, FR-098). A Node Buffer IS a Uint8Array.
    const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      if (!(await handle.stat()).isFile()) throw Object.assign(new Error(`"${basename(path)}" is not a regular file.`), { code: 'ENOTREG' });
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  /**
   * All-or-nothing (#706): staged beside the real target and renamed over it, so a write that fails part-way (a full
   * disk, a dropped share) leaves the file exactly as it was. A symlink is followed and its target replaced; the mode is
   * kept. The rename gives the file a new inode, so a hard link to it no longer shares the edit.
   */
  async writeBytes(path: string, bytes: Uint8Array, options?: { checked?: boolean }): Promise<void> {
    await writeFileAtomic(this.protection, path, bytes, undefined, options?.checked);
  }

  async size(path: string): Promise<number> {
    return (await stat(path)).size;
  }

  /**
   * 043 FR-045a — the per-file staleness stamp, from ONE `stat`.
   *
   * `stat` and not `lstat`: what changed is the CONTENT the scan read, and reading through a
   * symlink means the target's content. `lstat` would report the link's own timestamp, which does
   * not move when the file it points at is edited.
   */
  async modifiedAt(path: string): Promise<{ mtimeMs: number; size: number }> {
    const s = await stat(path);
    return { mtimeMs: s.mtimeMs, size: s.size };
  }
}

/** Whether a link's target, followed, is a regular file. */
async function resolvesToRegularFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    logExpected('node-file-system: resolve link target', 'a broken link has no target; it is not a regular file', error);
    return false;
  }
}

/**
 * #803 — where a link points, for the File Explorer's popover: the fully resolved path, else (a broken link) the target
 * text the link stores, else nothing. Read only; the tree never follows a link (FR-037).
 */
async function linkTargetOf(path: string): Promise<string | undefined> {
  try {
    return await fsRealpath(path);
  } catch (error) {
    logExpected('node-file-system: resolve a link target', 'a broken link has no target to resolve; its stored text is shown instead', error);
  }
  try {
    return await readlink(path);
  } catch (error) {
    logExpected('node-file-system: read a link target', 'the link went away or cannot be read; the popover shows no target', error);
    return undefined;
  }
}

/** Resolve a symlink's target kind (following it) for the icon; broken → file. */
async function symlinkKind(path: string): Promise<'file' | 'folder'> {
  try {
    const s = await stat(path);
    return s.isDirectory() ? 'folder' : 'file';
  } catch (error) {
    logExpected('node-file-system: resolve symlink kind', 'a broken symlink has no target to stat; it shows as a file', error);
    return 'file';
  }
}

/** Cheaply test whether a directory has at least one entry (reads one dirent). */
async function folderHasChildren(path: string): Promise<boolean> {
  try {
    const dh = await opendir(path);
    try {
      const first = await dh.read();
      return first !== null;
    } finally {
      await dh.close();
    }
  } catch (error) {
    logExpected('node-file-system: probe folder children', 'a folder may be unreadable or gone between list and probe; it shows no expander', error);
    return false;
  }
}
