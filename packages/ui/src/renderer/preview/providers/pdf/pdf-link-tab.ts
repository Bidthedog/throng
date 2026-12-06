/**
 * Tab through a PDF's links in Panel Body Mode reaches every link in the document. Pages are drawn only near the view,
 * and a page's links only once it is drawn, so the browser's own Tab stops at the last drawn link. This finds the
 * next link in reading order instead, loading a page's links when they are not yet known.
 */

/** A link by its page (1-based) and its place among that page's links. */
export interface LinkSlot {
  readonly page: number;
  readonly index: number;
}

/**
 * The link after (`step` 1) or before (-1) `from`, or `null` when there is none. `from.index` -1 with `step` 1 starts
 * at the page's first link. `known` answers a page's links where they are already held; `load` fetches them.
 */
export async function nextLinkSlot<T>(
  from: LinkSlot,
  step: 1 | -1,
  pageCount: number,
  known: (page: number) => readonly T[] | undefined,
  load: (page: number) => Promise<readonly T[]>,
): Promise<LinkSlot | null> {
  const linksOf = async (page: number): Promise<readonly T[]> => known(page) ?? (await load(page));
  const own = await linksOf(from.page);
  const next = from.index + step;
  if (next >= 0 && next < own.length) return { page: from.page, index: next };
  for (let page = from.page + step; page >= 1 && page <= pageCount; page += step) {
    const links = await linksOf(page);
    if (links.length > 0) return { page, index: step === 1 ? 0 : links.length - 1 };
  }
  return null;
}
