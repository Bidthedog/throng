import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isWithinRoot, logExpected } from '@throng/core';

/**
 * What an OS drag came to. `outside` names (as the project-relative path the explorer sent) the first item whose real
 * location lies beyond the project; with it, nothing was handed over (082 FR-013). `unresolved` names the first item (or,
 * when the project's own root cannot be resolved, the first item dragged) whose place could not be determined: a different
 * condition, worded as such (082 FR-013, T282).
 */
export type OsDragOutcome = { started: true } | { started: false; outside?: string; unresolved?: string; refused?: 'root' | 'noProject' };

/**
 * Start a drag of real files out to the OS (067 FR-005, research D4), confined to the active project. A copy on every
 * OS: Electron's file drag offers copy and link only.
 *
 * 082 FR-013: an item is judged by where it REALLY is, every link resolved, against the project root's own real
 * location, so a link inside the project that leads out of it cannot carry its target away. One item outside, or one
 * that cannot be resolved, hands over nothing. `realpath` is the file system's own resolution, injected so the rule is
 * testable; the default is the production one.
 */
export function startOsDrag(
  relPaths: readonly string[],
  activeRoot: string | null,
  start: (absPaths: string[]) => void,
  realpath: (path: string) => string = realpathSync,
): OsDragOutcome {
  if (relPaths.length === 0) return { started: false };
  // 082 FR-013, US24: these are refused drags too, and each is reported rather than ignored.
  if (activeRoot === null) return { started: false, refused: 'noProject' };
  if (relPaths.includes('')) return { started: false, refused: 'root' };
  const absPaths = relPaths.map((rel) => join(activeRoot, rel));
  // The spelling first: a path that climbs out of the root is refused before any link is read.
  const climbing = absPaths.findIndex((abs) => !isWithinRoot(activeRoot, abs));
  if (climbing >= 0) return { started: false, outside: relPaths[climbing] as string };
  let realRoot: string;
  try {
    realRoot = realpath(activeRoot);
  } catch (error) {
    logExpected('os-drag: resolve the project root', 'a root that cannot be resolved confines nothing, so nothing is dragged', error);
    return { started: false, unresolved: relPaths[0] as string };
  }
  for (let i = 0; i < absPaths.length; i += 1) {
    let real: string;
    try {
      real = realpath(absPaths[i] as string);
    } catch (error) {
      logExpected('os-drag: resolve an item', 'an item that cannot be resolved cannot be placed, so nothing is dragged', error);
      return { started: false, unresolved: relPaths[i] as string };
    }
    if (!isWithinRoot(realRoot, real)) return { started: false, outside: relPaths[i] as string };
  }
  start(absPaths);
  return { started: true };
}
