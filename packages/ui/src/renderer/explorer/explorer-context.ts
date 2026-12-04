/**
 * Context passing the row-level right-click handler down to react-arborist's
 * node renderer (TreeRow), which can't receive extra props directly (004, US3).
 */
import { createContext, useContext, type MouseEvent } from 'react';
import type { NodeApi } from 'react-arborist';
import type { TreeNodeData } from './use-explorer-data.js';

/** The File Explorer gesture that raised an open-file intent (067 FR-116). */
export type TreeOpenGesture = 'click' | 'dblclick' | 'dblclickUnsupportedOnly';

export interface ExplorerRowCtx {
  onContextMenu: (node: NodeApi<TreeNodeData>, event: MouseEvent) => void;
  /** Root-relative paths currently on the clipboard as a "cut" (shown greyed). */
  cutPaths: ReadonlySet<string>;
  /** Open-into-editor trigger (006, FR-009): single click, double click, or never
   *  (`none` — the file only opens via Enter or the Open In menu). */
  openOnClick: 'single' | 'double' | 'none';
  /**
   * Raise an open-file intent for the file at `relPath` → the last active editor. A pointer gesture names
   * itself (067 FR-116): `dblclickUnsupportedOnly` is the double click that follows a first click which
   * already opened the file, raised only so a file the editor refuses can still go to the OS.
   */
  onOpenFile: (relPath: string, gesture?: TreeOpenGesture) => void;
  /**
   * Root-relative paths of files with UNSAVED editor changes — the shared unsaved dot, on the file
   * itself. A user who has edited a file and looked away needs to see that from the place they think
   * about files, not only from the panel that happens to be holding it.
   */
  dirtyPaths: ReadonlySet<string>;
  /**
   * Root-relative path (lower-cased) of the file the active panel is showing, or null: the active
   * editor's file (#188) or the active preview's source (#794).
   *
   * Deliberately not the same thing as the selection. The selection highlight belongs to the active
   * pane and vanishes when the keyboard is elsewhere (explorer.css) — which is exactly when the user
   * most wants to know which file they are in, since being in the editor is what put it there. So
   * the active file carries its own quieter mark, shown while a panel has focus. While the tree's own pane is active the
   * stylesheet draws nothing for it, so only the user's selection is highlighted there (081 FR-061c, #800).
   *
   * Independent of `explorer.autoRevealActiveFile` as well: turning the follow-the-editor behaviour
   * off asks the tree not to MOVE on its own, not to stop saying what is open.
   */
  activeFilePath: string | null;
  /** Root-relative path (lower-cased) of the row a reveal just landed on, while its flash plays (#794); null otherwise. */
  flashPath: string | null;
  /** The folder an OS file drag over the tree would drop into (067 FR-004), highlighted like a tree drop; `null` when none. */
  inboundDropFolder: string | null;
  /** `explorer.popoverDelayMs`: how long the pointer rests on a row before its popover opens (069 FR-059). */
  popoverDelayMs: number;
  /**
   * #799 — whether the file called `name` at `relPath` opens in the OS default program rather than in throng
   * (`use-os-badge.ts`). Its row badges the icon.
   */
  opensInDefaultProgram: (name: string, relPath: string) => boolean;
  /** #799 — ask main whether a file its name does not decide is binary; the badge follows the answer. */
  requestOsCheck?: (name: string, relPath: string) => void;
}

export const ExplorerRowContext = createContext<ExplorerRowCtx | null>(null);

export function useExplorerRow(): ExplorerRowCtx | null {
  return useContext(ExplorerRowContext);
}
