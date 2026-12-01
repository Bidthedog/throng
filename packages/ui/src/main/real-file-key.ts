import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { logExpected, type IVolumeRoots } from '@throng/core';

/**
 * The identity of the file a path names (082 FR-099, data-model.md "Document identity").
 *
 * Every spelling of one real file resolves to one key: a path through a symbolic link, through a linked
 * folder, or with different letter case on a case-insensitive volume. The open-document registry compares
 * these keys instead of the spellings the user typed or a tree row carried.
 *
 * A path that does not resolve (missing file, dangling link) keeps its own leaf: the nearest folder that
 * exists is resolved and the rest is appended, so a document whose file vanished still matches the key it
 * was registered under.
 *
 * Resolving asks the volume, and a share that does not answer would hold the main process for as long as it
 * stays silent. So a path on a network volume is its own key (a link on a share is not followed), and a
 * resolved key is remembered, so the registry's many lookups of one open document ask once.
 */
export interface RealFileKeyOptions {
  /** What a volume is on this platform; absent, every path is treated as local. */
  readonly volumes?: IVolumeRoots;
  /** The resolver, for a test; the native one by default. */
  readonly realpath?: (path: string) => string;
}

/** The most keys remembered; the table is emptied when it fills, as a stale key costs only one more resolve. */
const REMEMBERED_MAX = 4096;

/** The key function, with the way to drop what it remembers about a path whose folder reported a change (082 FR-099, FR-100). */
export type RealFileKey = ((absPath: string) => string) & {
  forget(absPath: string): void;
  /** Remember the key of a path while something watches its folders: an open document's spelling. */
  pin(absPath: string): void;
  /** Stop remembering a path that nothing watches any more. */
  release(absPath: string): void;
};

export function makeRealFileKey(options: RealFileKeyOptions = {}): RealFileKey {
  const { volumes } = options;
  const resolve = options.realpath ?? ((p: string) => realpathSync.native(p));
  const remembered = new Map<string, string>();
  // Only a path some watch is on is remembered: a change under any other would go unseen and leave a stale answer.
  const pinned = new Set<string>();

  const resolveNow = (absPath: string): string => {
    try {
      return resolve(absPath);
    } catch (error) {
      logExpected('real-file-key: resolve path', 'a path that does not resolve keeps its own leaf under the nearest folder that does', error);
    }
    const tail: string[] = [];
    let here = absPath;
    for (;;) {
      const parent = dirname(here);
      if (parent === here) return absPath;
      tail.unshift(basename(here));
      try {
        return join(resolve(parent), ...tail);
      } catch (error) {
        logExpected('real-file-key: resolve parent', 'a folder that does not exist yet is skipped; the nearest one that does is resolved', error);
        here = parent;
      }
    }
  };

  const key = (absPath: string): string => {
    if (volumes?.isNetwork(volumes.rootOf(absPath))) return absPath;
    const known = remembered.get(absPath);
    if (known !== undefined) return known;
    const resolved = resolveNow(absPath);
    if (!pinned.has(absPath)) return resolved;
    if (remembered.size >= REMEMBERED_MAX) remembered.clear();
    remembered.set(absPath, resolved);
    return resolved;
  };
  // A link retargeted, a file replaced by a link or a folder renamed changes what a path resolves to; the next
  // lookup of it, or of anything under it, asks again.
  key.forget = (absPath: string): void => {
    for (const path of [...remembered.keys()]) {
      if (path === absPath || path.startsWith(absPath + '/') || path.startsWith(absPath + '\\')) remembered.delete(path);
    }
  };
  key.pin = (absPath: string): void => {
    pinned.add(absPath);
  };
  key.release = (absPath: string): void => {
    pinned.delete(absPath);
    remembered.delete(absPath);
  };
  return key;
}
