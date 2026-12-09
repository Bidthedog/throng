/**
 * Where the File Explorer's keyboard lands after a delete (083 slice 1 row 7): the first shown row after the last
 * deleted one, else the last shown row before the first, skipping every row that goes with the deletion (a deleted
 * folder's contents included). Null when nothing is left to land on.
 *
 * `shown` is the tree's visible row ids in order; a row's id is its project-relative path.
 */
export function rowAfterDelete(shown: readonly string[], deleted: readonly string[]): string | null {
  const gone = (id: string): boolean => deleted.some((rel) => id === rel || id.startsWith(`${rel}/`));
  let last = -1;
  let first = -1;
  shown.forEach((id, i) => {
    if (!gone(id)) return;
    if (first === -1) first = i;
    last = i;
  });
  if (last === -1) return null;
  for (let i = last + 1; i < shown.length; i += 1) if (!gone(shown[i]!)) return shown[i]!;
  for (let i = first - 1; i >= 0; i -= 1) if (!gone(shown[i]!)) return shown[i]!;
  return null;
}
