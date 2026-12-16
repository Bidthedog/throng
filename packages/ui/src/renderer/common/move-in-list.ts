import { truncateGraphemes, wasTruncated } from '@throng/core';

/**
 * The order after Move Up or Move Down (Left or Right on a tab): the item at `index` swaps with its neighbour `step`
 * away. A step past either end returns the order unchanged. The menus' keyboard route to the order a drag sets (083).
 */
export function movedBy<T>(order: readonly T[], index: number, step: -1 | 1): T[] {
  const next = [...order];
  const to = index + step;
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to] as T, next[index] as T];
  return next;
}

/** The longest name a Move row shows before it ends in an ellipsis; menu rows never wrap. */
export const MOVE_LABEL_NAME_LIMIT = 30;

/**
 * A Move row's label, naming what it moves in single quotes: "Move 'api' Left", "Move 'Backend' Up" (083 manual
 * test). A long name is cut to `MOVE_LABEL_NAME_LIMIT` characters and ends in an ellipsis, so the menu stays its usual
 * width.
 */
export function moveLabel(name: string, direction: 'Up' | 'Down' | 'Left' | 'Right'): string {
  const shown = wasTruncated(name, MOVE_LABEL_NAME_LIMIT) ? `${truncateGraphemes(name, MOVE_LABEL_NAME_LIMIT)}…` : name;
  return `Move '${shown}' ${direction}`;
}
