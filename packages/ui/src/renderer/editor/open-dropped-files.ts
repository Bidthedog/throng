/**
 * A drop of several files on an editor panel (082 FR-129, FR-131).
 *
 * The first file goes to the panel it landed on, through the one in-place flow, so an editor with unsaved changes
 * raises its prompt once, naming that first file, and the answer applies to it alone. Every further file opens in a
 * new editor in the same tab, in the order dropped, after the first has settled: its prompt is answered before
 * anything else opens, and a Cancel there does not stop the others.
 */
import { logCaught } from '@throng/core';

export interface DroppedFileOpeners {
  /** Open `absPath` into the panel the drop landed on. */
  first(absPath: string): Promise<void>;
  /** Open `absPath` in a new editor panel in the same tab; an already-open file is focused instead. */
  further(absPath: string): Promise<void>;
}

export async function openDroppedFiles(paths: readonly string[], open: DroppedFileOpeners): Promise<void> {
  const [head, ...rest] = paths;
  if (head === undefined) return;
  try {
    await open.first(head);
  } catch (error) {
    logCaught('open-dropped-files: first file', error);
    // A first file that could not open (a cancelled prompt, a failed save) says so itself; the rest still open.
  }
  for (const absPath of rest) {
    try {
      await open.further(absPath);
    } catch (error) {
      logCaught('open-dropped-files: further file', error);
      // One file's failure is that file's own to report; the next still opens.
    }
  }
}
