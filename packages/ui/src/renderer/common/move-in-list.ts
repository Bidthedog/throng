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
