/**
 * The list a right-click on Back or Forward opens (#847): that side of the panel's history, nearest entry first, each
 * row the file's icon and full path. A long path loses whole folders from its left, never its last folders or its file
 * name; the row's hover title then has all of it.
 *
 * One file can be in a history more than once (opened again later, or a preview's heading jumps), so a row is
 * identified by its entry's index, not by its label.
 */
import { shortenPathStart, toDisplayPath, type NavigationHistory, type OsName } from '@throng/core';
import { fileIconToken } from '../explorer/tree-icons.js';
import type { MenuAction } from '../workspace/context-menu.js';
import type { HistoryDirection } from './navigate-history.js';

/** The longest path a row draws in full, in characters. */
export const HISTORY_PATH_LIMIT = 60;

export function historyMenu(
  history: NavigationHistory | undefined,
  dir: HistoryDirection,
  os: OsName,
  open: (target: { index: number; filePath: string }) => void,
): MenuAction[] {
  if (history === undefined) return [];
  const entries = history.entries.map(({ filePath }, index) => ({ index, filePath }));
  const side = dir === 'back' ? entries.slice(0, Math.max(0, history.index)).reverse() : entries.slice(history.index + 1);
  return side.map((target) => {
    const path = toDisplayPath(target.filePath, os);
    const label = shortenPathStart(path, HISTORY_PATH_LIMIT);
    return {
      label,
      ...(label === path ? {} : { title: path }),
      icon: fileIconToken(path.split(/[\\/]/).at(-1) ?? path),
      section: 'navigate',
      testId: `history-${dir}-${target.index}`,
      onClick: () => open(target),
    };
  });
}
