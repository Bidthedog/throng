import { dirname } from 'node:path';
import { lstat } from 'node:fs/promises';
import { logExpected, type IVolumeRoots } from '@throng/core';

/**
 * The folders to watch so a link on the way to a document's file is noticed when it is retargeted (082 FR-099, FR-100):
 * the parent of each linked folder above the opened path. Found with asynchronous `lstat`, one folder at a time, so a
 * share that does not answer holds nothing but this walk; and a path on a network volume is not walked at all, as
 * `makeRealFileKey` does not resolve one (Principle XII).
 */
export interface LinkedAncestorDeps {
  readonly volumes?: IVolumeRoots;
  /** The question asked of each folder; the real one by default. */
  readonly isLink?: (path: string) => Promise<boolean>;
}

const defaultIsLink = async (path: string): Promise<boolean> => {
  try {
    return (await lstat(path)).isSymbolicLink();
  } catch (error) {
    logExpected('linked-ancestors: inspect folder', 'a folder that cannot be read has no link to watch', error);
    return false;
  }
};

export async function linkedAncestorParents(target: string, deps: LinkedAncestorDeps = {}): Promise<string[]> {
  const { volumes } = deps;
  if (volumes?.isNetwork(volumes.rootOf(target))) return [];
  const isLink = deps.isLink ?? defaultIsLink;
  const parents: string[] = [];
  for (let here = dirname(target); dirname(here) !== here; here = dirname(here)) {
    const parent = dirname(here);
    // A link at the top of a volume (macOS's `/var` and `/tmp`) is the system's, and its parent is the whole volume:
    // that is never watched.
    if (dirname(parent) === parent) continue;
    if (await isLink(here)) parents.push(parent);
  }
  return parents;
}
