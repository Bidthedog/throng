/**
 * What a delete leaves to record (082 FR-086, FR-087): the items that reached the bin or were removed.
 *
 * A fully successful delete covers every item. A delete in which some items failed answers with the
 * items it did remove, so the window records one undo entry for those and clears their language
 * overrides. An answer that names none covers none.
 */
export function deleteOutcome(items: readonly string[], res: unknown): { removed: string[]; failed: boolean } {
  if (typeof res !== 'object' || res === null || !('error' in res)) return { removed: [...items], failed: false };
  const removed = (res as { removed?: unknown }).removed;
  return { removed: Array.isArray(removed) ? removed.filter((r): r is string => typeof r === 'string') : [], failed: true };
}
