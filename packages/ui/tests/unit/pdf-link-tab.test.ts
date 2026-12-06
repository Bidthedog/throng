/**
 * Tab through a PDF's links in Panel Body Mode reaches every link in the document, not only those on the pages drawn
 * so far: past the last known link it looks ahead page by page, loading a page's links when they are not yet known.
 *
 * Layer: unit — the traversal over page link lists, with the loader counted.
 */
import { describe, expect, it } from 'vitest';
import { nextLinkSlot } from '../../src/renderer/preview/providers/pdf/pdf-link-tab.js';

/** Links per page, 1-based: page 1 has two, pages 2–4 none, page 5 one, page 6 none. */
const LINKS: Record<number, number> = { 1: 2, 2: 0, 3: 0, 4: 0, 5: 1, 6: 0 };

function setup(knownPages: number[]) {
  const loads: number[] = [];
  const list = (n: number): readonly string[] => Array.from({ length: LINKS[n] ?? 0 }, (_, i) => `${n}.${i}`);
  return {
    loads,
    known: (n: number) => (knownPages.includes(n) ? list(n) : undefined),
    load: async (n: number) => {
      loads.push(n);
      return list(n);
    },
  };
}

describe('the next link for Tab in a PDF', () => {
  it('moves along a page’s own links first', async () => {
    const s = setup([1]);
    expect(await nextLinkSlot({ page: 1, index: 0 }, 1, 6, s.known, s.load)).toEqual({ page: 1, index: 1 });
    expect(s.loads).toEqual([]);
  });

  it('past a page’s last link, finds the next page with links, loading the pages not yet drawn', async () => {
    const s = setup([1, 2]);
    expect(await nextLinkSlot({ page: 1, index: 1 }, 1, 6, s.known, s.load)).toEqual({ page: 5, index: 0 });
    expect(s.loads).toEqual([3, 4, 5]);
  });

  it('Shift+Tab goes back to the last link of the nearest earlier page with links', async () => {
    const s = setup([5]);
    expect(await nextLinkSlot({ page: 5, index: 0 }, -1, 6, s.known, s.load)).toEqual({ page: 1, index: 1 });
    expect(s.loads).toEqual([4, 3, 2, 1]);
  });

  it('from the pages themselves, starts with the current page’s first link', async () => {
    const s = setup([]);
    expect(await nextLinkSlot({ page: 2, index: -1 }, 1, 6, s.known, s.load)).toEqual({ page: 5, index: 0 });
  });

  it('answers null past the last link or before the first', async () => {
    const s = setup([1, 2, 3, 4, 5, 6]);
    expect(await nextLinkSlot({ page: 5, index: 0 }, 1, 6, s.known, s.load)).toBeNull();
    expect(await nextLinkSlot({ page: 1, index: 0 }, -1, 6, s.known, s.load)).toBeNull();
  });
});
