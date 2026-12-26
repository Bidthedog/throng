/**
 * Open a file in a NEW tab of this window, from outside the tab strip.
 *
 * The tab strip owns the action: a tree file dropped on its + makes the tab, waits for the layout to hold
 * it and fills the tab's one empty panel with the file (`dropFileOnNewTab` in `tab-group.tsx`). The File
 * Explorer's Open In ▸ Tab ▸ New Tab, a Find in Files result's and a file link's run that same function,
 * through this registration, for the reason `tab-rename.ts` gives: a menu has no route into the strip's
 * state. One strip per window registers.
 *
 * `view` says what the panel becomes. `'default'` is the drop's rule (the file's default open action: a
 * preview or an editor); `'editor'` is the Open In editor group's, whose every row opens an editor.
 */
import type { RevealTarget } from '../editor/reveal-range.js';

export interface FileInNewTabOptions {
  readonly view: 'default' | 'editor';
  /** Flash the panel the file lands in, as the File Explorer's other Open In rows do. */
  readonly flash?: boolean;
  /** A place inside the file to select once the editor holds it (a result row, a link's position). */
  readonly range?: RevealTarget;
}

type Opener = (absPath: string, options: FileInNewTabOptions) => void;

let opener: Opener | null = null;

/** Register (or clear, with `null`) how this window opens a file in a new tab. */
export function registerFileInNewTab(open: Opener | null): void {
  opener = open;
}

/** Open `absPath` in a new tab. Returns whether a tab strip was listening; none mounted is a no-op. */
export function requestFileInNewTab(absPath: string, options: FileInNewTabOptions): boolean {
  if (!opener) return false;
  opener(absPath, options);
  return true;
}
