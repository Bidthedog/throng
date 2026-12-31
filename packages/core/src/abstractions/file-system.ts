/**
 * IFileSystem (Principle II) — reads, mutates, and resolves filesystem entries
 * for the File Explorer tree (004). The abstract contract only; the concrete
 * fs.promises-backed implementation lives in the UI main process (research D1/D9).
 * Paths are absolute, OS-form. No OS calls here.
 */

/** One immediate child of a directory. */
export interface DirEntry {
  /** Leaf name (no separators). */
  name: string;
  kind: 'file' | 'folder';
  /** Shown with an indicator; never followed out of the project root (FR-037). */
  isSymlink: boolean;
  /**
   * #803 — links only: where the link points, as the File Explorer's popover shows it. The fully resolved absolute path,
   * or the link's stored target text when that does not resolve (a broken link). Absent when neither can be read.
   */
  linkTarget?: string;
  /** Folders only — cheap hint so a chevron can show without reading grandchildren. */
  hasChildren?: boolean;
  /**
   * Files only: the entry is not a regular file (a pipe, socket or device) or is a link that resolves to one
   * (082 FR-096). Reading it can block or never end.
   */
  special?: boolean;
}

export interface IFileSystem {
  /** Immediate children of `dir` (no recursion; sorting is the caller's job). */
  list(dir: string): Promise<DirEntry[]>;
  /** Create a directory at `path` (its parent must exist). */
  mkdir(path: string): Promise<void>;
  /** Lightweight stat; rejects if the path is gone. */
  stat(path: string): Promise<{ kind: 'file' | 'folder'; isSymlink: boolean; special?: boolean }>;
  /** Canonical real path (follows symlinks) — used for root-confinement checks. */
  realpath(path: string): Promise<string>;
  /** Rename a leaf in place (same parent); returns the new absolute path. */
  rename(path: string, newName: string): Promise<string>;
  /** Move `src` INTO `destDir` (keeps name); returns the new absolute path. */
  move(src: string, destDir: string): Promise<string>;
  /** Copy `src` INTO `destDir`, optionally under `newName`; recursive for folders. */
  copy(src: string, destDir: string, newName?: string): Promise<string>;
  /**
   * Copy ONE file from `src` to the full path `dest`, stoppable mid-copy (050, research R5).
   *
   * `copy` is a single recursive OS call with no way to stop it, so Cancel on a large paste would
   * wait for the whole file. This streams, and on `signal` abort it removes the partial `dest` before
   * rejecting — Cancel never leaves a half-written item (spec Assumptions). An already-aborted signal
   * copies nothing.
   *
   * `onBytes`, when given, is called as the copy proceeds with the bytes of THIS file copied so far
   * (cumulative) — what a paste's progress bar fills by within a large file (050 FR-039, R23).
   */
  copyFileCancellable(src: string, dest: string, signal: AbortSignal, onBytes?: (copied: number) => void): Promise<void>;
  /**
   * Give `dest` and everything under it the modified times of `src`'s tree (082 FR-093). Absent means the
   * implementation cannot, and a move done as copy-then-remove then carries the copy's own times.
   */
  keepTimes?(src: string, dest: string): Promise<void>;
  /** Permanent, irreversible delete (deleteMode = "permanent" only). */
  delete(path: string): Promise<void>;
  /** Move to the OS Recycle Bin / Trash (deleteMode = "recycle", default). */
  trash(path: string): Promise<void>;
  /**
   * Restore a previously-trashed item back to its original path (024 US3, #85 — undo of a delete).
   * `deletedAt` (epoch-ms) disambiguates when the recycle bin holds several entries with the same
   * original path — the closest match at or before that time is restored. Rejects when the item can
   * no longer be recovered (purged) or the platform seam is unimplemented, so the caller turns it
   * into the FR-008 refusal and changes nothing.
   */
  restoreFromTrash(originalPath: string, deletedAt: number): Promise<void>;
  /**
   * Whether the trash still holds an item that `restoreFromTrash` could bring back, asked without restoring
   * (082 FR-083). Absent means the implementation cannot say, and the caller finds out when it restores.
   */
  canRestoreFromTrash?(originalPath: string, deletedAt: number): Promise<boolean>;
  exists(path: string): Promise<boolean>;
  /** Raw bytes of a file (editor load, 006). Rejects if the path is gone. */
  readBytes(path: string): Promise<Uint8Array>;
  /**
   * Overwrite `path` with raw bytes (editor save, 006); creates it if absent. A write that fails leaves an existing
   * file exactly as it was (#706), and a symlink's target is written, not the link.
   *
   * `checked`: `path` is the real path the caller checked against where it may write. No link is followed from it, and
   * the write is refused when one has taken the place of the file or its folder since.
   */
  writeBytes(path: string, bytes: Uint8Array, options?: { checked?: boolean }): Promise<void>;
  /** File size in bytes (editor large-file guard, 006 FR-062). */
  size(path: string): Promise<number>;
  /**
   * Last-write time (epoch ms) AND size, from one stat. Rejects if the path is gone.
   *
   * 043 FR-045a — a per-file "has this changed since I read it" stamp. Both halves, deliberately:
   * an edit that swaps one word for another of the same length moves only the time, and a coarse
   * filesystem clock can leave two writes inside the same tick, where only the size differs. Either
   * alone lets a real change look like no change.
   *
   * Distinct from {@link size} rather than folded into {@link stat}, because the two answer
   * different questions: `stat` says WHAT an entry is (and follows the tree's symlink rules), this
   * says WHEN its content last moved. One call rather than two so the pair cannot be read either
   * side of a write.
   */
  modifiedAt(path: string): Promise<{ mtimeMs: number; size: number }>;
}
