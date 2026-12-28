/**
 * #794 — a file the tree reveals (Follow the active file, Find in File
 * Explorer) lands in the MIDDLE of the pane once its folders are open, and its row flashes.
 *
 * Layer: component — the reveal is `revealInTree` in `use-explorer-data.ts` driving react-arborist and
 * react-window; jsdom has no layout, but react-window positions rows and sets the list's `scrollTop`
 * from its `height` prop, so where the row sits is arithmetic over attributes jsdom does hold. The
 * follow hook hands its path to this same `revealInTree` (`file-tree.tsx`), so the manual route's
 * event exercises the one code path every caller shares.
 *
 * Mutations that redden this file: drop `align: 'center'` from the reveal's select (the row lands at
 * the pane's bottom edge), and drop the flash state (no `tree-row--flash`).
 */
import { act, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  entry,
  installResizeObserver,
  mountExplorer,
  standardHost,
  uninstallResizeObserver,
} from './helpers/explorer-harness.js';
import { revealInFileExplorer } from '../../src/renderer/explorer/reveal-in-tree.js';

beforeAll(installResizeObserver);
afterAll(uninstallResizeObserver);
beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'throng');
});

const ROOT = 'C:/projects/demo';
const ROW = 24;

const files = Array.from({ length: 120 }, (_, i) => entry(`f${String(i).padStart(3, '0')}.md`, 'file'));
const listing = (): Record<string, ReturnType<typeof entry>[]> => ({
  '': [entry('Deep', 'folder'), entry('a.txt', 'file')],
  Deep: files,
});

/** How many rows fill this many panes of the harness's 600 px tree. */
const rowsIn = (panes: number): number => Math.round((panes * 600) / ROW);

const rowOf = (tree: HTMLElement, label: string): HTMLElement | undefined =>
  within(tree)
    .queryAllByRole('treeitem')
    .find((r) => r.querySelector('.tree-label')?.textContent === label);

/** The `.tree-row` inside the treeitem carries the row's classes. */
const classOf = (tree: HTMLElement, label: string): string =>
  rowOf(tree, label)?.querySelector('.tree-row')?.className ?? '';

/** The scrolling element react-window draws the rows in, and the row's wrapper that carries `top`. */
function geometry(row: HTMLElement): { top: number; list: HTMLElement; height: number } {
  let positioned: HTMLElement | null = row;
  while (positioned && positioned.style.position !== 'absolute') positioned = positioned.parentElement;
  let list: HTMLElement | null = positioned?.parentElement ?? null;
  while (list && list.style.overflow !== 'auto') list = list.parentElement;
  if (!positioned || !list) throw new Error('no react-window list around the row');
  return { top: Number.parseFloat(positioned.style.top), list, height: Number.parseFloat(list.style.height) };
}

/** The row sits on the pane's middle line: as many rows above it in view as below it. */
async function expectCentred(tree: HTMLElement, label: string): Promise<void> {
  await waitFor(() => expect(rowOf(tree, label)?.getAttribute('aria-selected')).toBe('true'));
  await waitFor(() => {
    const g = geometry(rowOf(tree, label)!);
    expect(Math.abs(g.top - g.list.scrollTop - (g.height - ROW) / 2)).toBeLessThanOrEqual(1);
  });
}

describe('a revealed file is centred and flashes (#794)', () => {
  it('opens the folders, then scrolls the row to the middle of the pane', async () => {
    const m = await mountExplorer(standardHost, { listing: listing() });

    act(() => revealInFileExplorer(`${ROOT}/Deep/f026.md`));

    await expectCentred(m.tree, 'f026.md');
  });

  // The #419 guard leaves a CLICKED row that is in full view where it is; a reveal centres it anyway, so
  // the revealed file is always on the middle line unless the list's top or bottom stops the scroll.
  it('centres a row that is already in full view, off the middle line', async () => {
    const m = await mountExplorer(standardHost, { listing: listing() });
    act(() => revealInFileExplorer(`${ROOT}/Deep/f060.md`));
    await expectCentred(m.tree, 'f060.md');
    // jsdom has no layout: give the list the real viewport the guard measures against.
    const { list, height } = geometry(rowOf(m.tree, 'f060.md')!);
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: height });
    expect(rowOf(m.tree, 'f066.md')).toBeDefined();

    act(() => revealInFileExplorer(`${ROOT}/Deep/f066.md`));

    await expectCentred(m.tree, 'f066.md');
  });

  /*
   * react-window's own 'center' averages two offsets it has already clamped to the list, and answers 0 when the average
   * is under half the pane. So in a pane nearly as tall as its list, revealing a file near the bottom sent the view to
   * the TOP, the file out of sight; and in a shorter pane a file near the end stopped short of the middle line.
   */
  it('shows a file below the fold of a pane nearly as tall as its list, not the top of the list', async () => {
    const m = await mountExplorer(standardHost, { listing: { '': files.slice(0, rowsIn(1.2)) } });
    const last = files[rowsIn(1.2) - 2]!.name;

    act(() => revealInFileExplorer(`${ROOT}/${last}`));

    await waitFor(() => {
      expect(rowOf(m.tree, last), 'the revealed file is drawn').toBeDefined();
      const g = geometry(rowOf(m.tree, last)!);
      expect(g.top + ROW - g.list.scrollTop).toBeLessThanOrEqual(g.height);
    });
  });

  it('centres a file near the end of the list while there is room to', async () => {
    const m = await mountExplorer(standardHost, { listing: { '': files.slice(0, rowsIn(2)) } });

    act(() => revealInFileExplorer(`${ROOT}/${files[rowsIn(1.4)]!.name}`));

    await expectCentred(m.tree, files[rowsIn(1.4)]!.name);
  });

  it('flashes the revealed row, and the flash ends', async () => {
    const m = await mountExplorer(standardHost, { listing: listing() });

    act(() => revealInFileExplorer(`${ROOT}/Deep/f010.md`));

    await waitFor(() => expect(classOf(m.tree, 'f010.md')).toContain('tree-row--flash'));
    expect(classOf(m.tree, 'a.txt')).not.toContain('tree-row--flash');
    // That it ends, not how fast: the 900 ms flash outlasted 2 s on a loaded macOS runner (run 52354445014).
    await waitFor(() => expect(classOf(m.tree, 'f010.md')).not.toContain('tree-row--flash'), {
      timeout: 10_000,
    });
  });
});
