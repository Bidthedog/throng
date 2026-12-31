/**
 * Replace a file's content all-or-nothing: stage the bytes in a temp sibling, then rename it over the
 * target. Shared by the config store (settings, themes, key bindings) and the editor save (#706), so a
 * write that fails part-way — a full disk, a dropped share — leaves the file exactly as it was.
 *
 * What a rename does NOT keep, and every caller accepts: the file gets a new inode, so a hard link to
 * the old one no longer sees the change, and identity beyond the mode bits (owner, ACLs, xattrs, a
 * creation time on some filesystems) is the new file's, not the old one's.
 */
import { access, constants, lstat, open, realpath, rename, rm, stat, type FileHandle } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { logCaught, logExpected, type IProtectionCopy } from '@throng/core';

/**
 * Rename failures that are worth retrying (issue #75).
 *
 * On Windows a replace-rename fails with EPERM/EACCES/EBUSY while ANOTHER process holds a
 * handle on the target without share-delete — Defender, the search indexer, or our own
 * watcher reading the file it was just told changed. The handle is released milliseconds later,
 * so the operation is not really failing, it is arriving early. Every other errno (a missing
 * source, a bad path) is a real fault and is reported at once rather than retried into a stall.
 */
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** Ceiling on the retry window. Comfortably longer than a scanner's handle (tens of ms), and
 *  far short of any caller's patience — a write that has not landed in a second has really failed. */
const RENAME_RETRY_BUDGET_MS = 1_000;
const RENAME_RETRY_INTERVAL_MS = 20;

/** Did this fail because the path does not exist? */
export function isAbsent(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run `op`, retrying it while it fails with a transient sharing violation, within a bounded budget.
 * Any other failure, or one that outlasts the budget, is thrown at once.
 */
export async function withTransientRetry<R>(op: () => Promise<R>): Promise<R> {
  const deadline = Date.now() + RENAME_RETRY_BUDGET_MS;
  for (;;) {
    try {
      return await op();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (!TRANSIENT_RENAME_CODES.has(code) || Date.now() >= deadline) throw err;
      await delay(RENAME_RETRY_INTERVAL_MS);
    }
  }
}

/**
 * `rename`, retried while the target is transiently locked (issue #75). Bounded so a genuinely stuck
 * handle surfaces as a failure instead of hanging the write.
 */
export async function renameWithRetry(from: string, to: string): Promise<void> {
  await withTransientRetry(() => rename(from, to));
}

/**
 * What an atomic replace should rename onto. A rename onto a symlink replaces the link, which on Linux is how a file
 * kept in a dotfiles repository would quietly stop being kept there (062 FR-023). So a link is followed, and the
 * temp file is staged beside the real file, because a rename cannot cross filesystems.
 */
export async function replaceTarget(path: string): Promise<string> {
  const info = await lstat(path).catch((e: unknown) => {
    if (isAbsent(e)) logExpected('atomic-replace: inspect write target', 'a file written for the first time does not exist yet', e);
    else logCaught('atomic-replace: inspect write target', e);
    return null;
  });
  return info?.isSymbolicLink() ? realpath(path) : path;
}

/** Folder refusals that leave an in-place write as the only way to save a writable file in it. */
const STAGING_REFUSED_CODES = new Set(['EACCES', 'EPERM']);

/**
 * Refuse unless `handle` is the file named `path` in the folder that `path` spells, with no link on the way. Asked of an
 * open handle before anything is written through it: what replaces the path afterwards is not what the handle writes to.
 */
async function refuseMoved(handle: FileHandle, path: string): Promise<void> {
  const opened = await handle.stat({ bigint: true });
  const named = await lstat(path, { bigint: true });
  if (opened.ino === named.ino && (await realpath(dirname(path))) === dirname(path)) return;
  throw new Error(`The path changed while it was being written: '${path}'`);
}

let stageSeq = 0;

/** The steps of a save, in the order they ran, for a test to read (082 FR-090, FR-091). */
export type SaveStep = 'create' | 'protect' | 'write' | 'sync' | 'rename' | 'syncDir' | 'inPlace';

/**
 * The failure a save into a folder raises on every platform: the errno a POSIX rename gives, so the failure cause and its
 * notice ("is a folder, not a file") are the same wherever the save ran.
 */
function folderTargetError(target: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(`EISDIR: illegal operation on a directory, rename '${target}'`);
  error.code = 'EISDIR';
  error.syscall = 'rename';
  error.path = target;
  return error;
}

/** Whether `target` exists. Throws for a folder, and (off Windows) for a file this account may not write. */
async function refuseReadOnly(target: string): Promise<boolean> {
  const info = await stat(target).catch((e: unknown) => {
    if (isAbsent(e)) logExpected('atomic-replace: inspect write target', 'a file written for the first time does not exist yet', e);
    else logCaught('atomic-replace: inspect write target', e);
    return null;
  });
  if (info === null) return false;
  // A folder is refused before anything else touches it: capturing its protection, staging a copy and falling back to an
  // in-place write each fail differently per platform, and the in-place write is the one fallback a folder must never reach.
  if (info.isDirectory()) throw folderTargetError(target);
  // A read-only file is refused: on Windows the rename fails, but a POSIX rename replaces it without asking (FR-018).
  if (process.platform !== 'win32') await access(target, constants.W_OK);
  return true;
}

/**
 * Create `tmp`, give it the target's protection before it holds a byte, write `data`, and make it durable.
 * False (with `tmp` removed) when the platform cannot reproduce the target's protection on a new file.
 */
async function stageProtected(
  protection: IProtectionCopy,
  target: string,
  tmp: string,
  data: Uint8Array,
  observe?: (step: SaveStep) => void,
  checked = false,
): Promise<boolean> {
  const existed = await refuseReadOnly(target);
  const captured = existed ? await protection.capture(target) : null;
  // Nothing captured from a file that exists (a platform with no protection to copy): the replacement still takes the
  // file's permission bits, so a 0755 script is not saved as 0600.
  const originalMode = existed && process.platform !== 'win32' ? (await stat(target)).mode & 0o7777 : null;
  // Owner-only from the first instant: nobody else can read what is written before the real protection is on (FR-090).
  const handle = await open(tmp, 'wx', existed ? 0o600 : 0o666);
  observe?.('create');
  try {
    if (checked) await refuseMoved(handle, tmp);
    if (captured !== null && captured !== undefined) {
      const reproduced = await protection.applyTo(tmp, captured);
      observe?.('protect');
      if (!reproduced) {
        await handle.close();
        await removeStaged(tmp);
        return false;
      }
    }
    await handle.writeFile(data);
    observe?.('write');
    if ((captured === null || captured === undefined) && originalMode !== null) await handle.chmod(originalMode);
    await handle.sync();
    observe?.('sync');
  } catch (err) {
    await handle.close().catch((e: unknown) => logCaught('atomic-replace: close staged temp', e));
    await removeStaged(tmp);
    throw err;
  }
  await handle.close();
  return true;
}

/** The in-place writes still running. Ending the process during one leaves the file with part of its new text. */
const inPlace = new Set<Promise<void>>();

/** Resolves once no in-place write is running, whether they succeeded or not. */
export async function inPlaceWritesEnded(): Promise<void> {
  while (inPlace.size > 0) await Promise.allSettled(inPlace);
}

/** The failures of a write in place that left the file holding part of the new text. */
const partWritten = new WeakSet<object>();

/** Whether `err` is a write in place that failed and could not put the file back: it holds neither the old text nor the new. */
export function leftPartWritten(err: unknown): boolean {
  return typeof err === 'object' && err !== null && partWritten.has(err);
}

/**
 * Write into the file where it is, under the protection it has: the way to save when a copy cannot carry it. When the
 * write fails part-way, what the file held is put back; {@link leftPartWritten} tells a failure where that failed too.
 * `checked` is {@link writeFileAtomic}'s.
 */
export function writeInPlace(target: string, data: Uint8Array, observe?: (step: SaveStep) => void, checked = false): Promise<void> {
  const write = overwrite(target, data, observe, checked).finally(() => inPlace.delete(write));
  inPlace.add(write);
  return write;
}

async function overwrite(target: string, data: Uint8Array, observe: ((step: SaveStep) => void) | undefined, checked: boolean): Promise<void> {
  const handle = await open(target, 'r+');
  let failed = true;
  try {
    if (checked) await refuseMoved(handle, target);
    const before = await heldBy(handle);
    let touched = false;
    try {
      await fill(handle, data, () => (touched = true));
    } catch (err) {
      if (touched) await putBack(handle, before, err);
      throw err;
    }
    failed = false;
  } finally {
    // The write's own failure is the one to report: it says what the file holds.
    await handle.close().catch((err: unknown) => {
      if (!failed) throw err;
      logCaught('atomic-replace: close after a failed in-place write', err);
    });
  }
  observe?.('inPlace');
}

/** What the open file holds, or null when that cannot be read: the save goes on, and only cannot be taken back. */
async function heldBy(handle: FileHandle): Promise<Uint8Array | null> {
  try {
    // Reading a pipe or a device can wait for ever, and neither holds a text to put back.
    return (await handle.stat()).isFile() ? await handle.readFile() : null;
  } catch (e) {
    logCaught('atomic-replace: read what an in-place write replaces', e);
    return null;
  }
}

/** Make `data` all the open file holds. `onTouch` is called once the file may differ from what it held. */
async function fill(handle: FileHandle, data: Uint8Array, onTouch?: () => void): Promise<void> {
  // A write can take only part of the text and not fail, as on a disk with little room left. The next one is then refused.
  for (let done = 0; done < data.length; ) {
    done += (await handle.write(data, done, data.length - done, done)).bytesWritten;
    onTouch?.();
  }
  await handle.truncate(data.length);
  onTouch?.();
  await handle.sync();
}

/** After `failure`, give the file back what it held. A full disk allows it: the file still has the room for that text. */
async function putBack(handle: FileHandle, before: Uint8Array | null, failure: unknown): Promise<void> {
  try {
    if (before === null) throw new Error('what the file held could not be read');
    await fill(handle, before);
  } catch (e) {
    logCaught('atomic-replace: put back what a failed in-place write replaced', e);
    if (typeof failure === 'object' && failure !== null) partWritten.add(failure);
  }
}

/** Make a rename durable: the folder holds the new name only once the folder itself is synced (POSIX; Windows has no such call). */
export async function syncFolder(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  try {
    const handle = await open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (e) {
    logExpected('atomic-replace: sync folder', 'a filesystem that cannot sync a folder keeps the rename as durable as it makes it', e);
  }
}

/**
 * Stage `data` in `tmp` beside `target`, protected and synced, ready to rename over it. False when the target's
 * protection cannot be reproduced; the caller then uses {@link writeInPlace}. For callers that commit several files
 * together (the config store's multi-file write).
 */
export async function stageFile(protection: IProtectionCopy, target: string, tmp: string, data: Uint8Array): Promise<boolean> {
  try {
    return await stageProtected(protection, target, tmp, data);
  } catch (err) {
    await removeStaged(tmp);
    const code = (err as NodeJS.ErrnoException).code ?? '';
    // A writable file in a folder that takes no new files cannot be staged; the caller writes it where it is.
    if (STAGING_REFUSED_CODES.has(code) && (await stat(target).then(() => true, () => false))) {
      logExpected('atomic-replace: stage temp', 'the folder refuses new files; the writable file is written in place', err);
      return false;
    }
    throw err;
  }
}

/**
 * Write `data` to `path` all-or-nothing (#706): staged in a hidden temp sibling of the real target (a symlink is
 * followed, so the link survives and its target is replaced), then renamed over it with the transient-lock retry. On
 * any failure the temp is removed and the target is untouched.
 *
 * The temp is owner-only when it is created and takes the target's protection (permission bits, group, ACL) before
 * the first byte is written, so no account the file refuses can read the new content at any moment of the save
 * (082 FR-090, FR-090a). The content is synced before the rename, and the folder after it, so a crash leaves the old
 * file or the new one and never an empty one (FR-091). When the protection cannot be reproduced on a new file, the
 * content is written into the existing file instead.
 *
 * One more fallback: a writable file in a folder the user cannot create files in cannot be staged at all, and is
 * written in place too. Neither in-place write is atomic: one that fails puts the old content back where it can.
 *
 * `checked`: `path` is a real path that was checked against where the caller may write. It is not resolved again, and the
 * write is refused when a link has taken the place of the file or its folder.
 */
export async function writeFileAtomic(
  protection: IProtectionCopy,
  path: string,
  data: Uint8Array,
  observe?: (step: SaveStep) => void,
  checked = false,
): Promise<void> {
  const target = await replaceTarget(path);
  if (checked && target !== path) throw new Error(`The path changed while it was being written: '${path}'`);
  stageSeq += 1;
  const tmp = join(dirname(target), `.${basename(target)}.${process.pid}.${stageSeq}.tmp`);
  let staged: boolean;
  try {
    staged = await stageProtected(protection, target, tmp, data, observe, checked);
  } catch (err) {
    await removeStaged(tmp);
    const code = (err as NodeJS.ErrnoException).code ?? '';
    if (STAGING_REFUSED_CODES.has(code) && (await stat(target).then(() => true, () => false))) {
      logExpected('atomic-replace: stage temp', 'the folder refuses new files; the writable file is written in place', err);
      await writeInPlace(target, data, observe, checked);
      return;
    }
    throw err;
  }
  if (!staged) {
    await writeInPlace(target, data, observe, checked);
    return;
  }
  try {
    await renameWithRetry(tmp, target);
    observe?.('rename');
  } catch (err) {
    await removeStaged(tmp);
    throw err;
  }
  await syncFolder(dirname(target));
  observe?.('syncDir');
}

async function removeStaged(tmp: string): Promise<void> {
  await rm(tmp, { force: true }).catch((e: unknown) => logCaught('atomic-replace: remove staged temp', e));
}
