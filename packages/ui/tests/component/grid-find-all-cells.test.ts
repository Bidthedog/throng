/**
 * #875 — Find in a grid (a CSV Preview, a spreadsheet preview) searches the grid's data, not only the cells the
 * virtualiser has drawn, and Next / Previous bring a match outside the drawn window into view.
 *
 * Layer: component — the preview's find controller over a mounted `DataGrid`: what the grid draws (its virtualised
 * window) needs React and a DOM; jsdom's 800 x 600 fallback window draws about 15 of 40 columns. jsdom keeps no
 * scroll position, so the grid's scroller is given one that the test moves the way a browser does (an offset, then
 * the scroll event).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid, type DataGridProps } from '../../src/renderer/grid/data-grid.js';
import { createPreviewSearchController, type HighlightPainter } from '../../src/renderer/preview/preview-search.js';

const MODES = { caseSensitive: false, wholeWord: false };

function recordingPainter(): HighlightPainter & { calls: { texts: string[]; current: number }[] } {
  const calls: { texts: string[]; current: number }[] = [];
  return {
    calls,
    paint(ranges, current) {
      calls.push({ texts: ranges.map((r) => r.toString()), current });
    },
    clear() {
      calls.push({ texts: [], current: -1 });
    },
  };
}

/** A 40 x 60 grid of `r<row>c<col>` with `needles` placed at the given cells. */
function mountGrid(needles: ReadonlyArray<[number, number]>, over: Partial<DataGridProps> = {}) {
  const at = new Set(needles.map(([r, c]) => `${r}:${c}`));
  const props: DataGridProps = {
    testId: 'grid',
    rowCount: 60,
    colCount: 40,
    getCell: (r, c) => (at.has(`${r}:${c}`) ? 'needle' : `r${r}c${c}`),
    editable: false,
    columnWidths: {},
    onColumnWidthChange: () => {},
    zoom: 1,
    ...over,
  };
  const { container } = render(createElement('div', { className: 'body' }, createElement(DataGrid, props)));
  const root = screen.getByTestId('grid');
  const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
  const pos = { top: 0, left: 0 };
  Object.defineProperty(scroller, 'scrollTop', { get: () => pos.top, set: (v: number) => void (pos.top = v), configurable: true });
  Object.defineProperty(scroller, 'scrollLeft', { get: () => pos.left, set: (v: number) => void (pos.left = v), configurable: true });
  /** What the browser does after the grid writes a scroll offset: the scroll event, and the redraw it brings. */
  const settle = (): void =>
    act(() => {
      fireEvent.scroll(scroller);
    });
  const drawn = (r: number, c: number): boolean => root.querySelector(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`) !== null;
  const painter = recordingPainter();
  const controller = createPreviewSearchController({ host: () => container as HTMLElement, painter });
  return { root, pos, settle, drawn, painter, controller };
}

const rangeProto = Range.prototype as unknown as Record<string, unknown>;
const hadRect = 'getBoundingClientRect' in Range.prototype;

beforeEach(() => {
  // jsdom has no text geometry: a match has no box, so the grid reveals its whole cell.
  rangeProto['getBoundingClientRect'] = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  if (!hadRect) delete rangeProto['getBoundingClientRect'];
});

describe('Find in a grid searches every cell, drawn or not (#875)', () => {
  it('counts a match in a column the grid has not drawn', () => {
    const g = mountGrid([[5, 34]]);
    expect(g.drawn(5, 34)).toBe(false);
    const count = g.controller.setQuery('needle', MODES);
    expect(count).toEqual({ current: 1, total: 1 });
  });

  it('counts matches in rows the grid has not drawn, in reading order', () => {
    const g = mountGrid([
      [2, 1],
      [55, 3],
      [58, 30],
    ]);
    expect(g.drawn(55, 3)).toBe(false);
    expect(g.controller.setQuery('needle', MODES)).toEqual({ current: 1, total: 3 });
  });

  it('Next scrolls the grid to a match outside the drawn window, then paints it as the current match', () => {
    const g = mountGrid([
      [1, 1],
      [5, 34],
    ]);
    g.controller.setQuery('needle', MODES);
    expect(g.pos.left).toBe(0);

    act(() => {
      g.controller.findNext();
    });
    // The grid scrolled right to bring column 35 in, and drew it once the scroll landed.
    expect(g.pos.left).toBeGreaterThan(0);
    g.settle();
    expect(g.drawn(5, 34)).toBe(true);
    const last = g.painter.calls.at(-1)!;
    expect(last.current).toBeGreaterThanOrEqual(0);
    expect(last.texts[last.current]).toBe('needle');

    // Previous goes back to the first, scrolling the grid back left the least distance that shows column B (120 px in).
    act(() => {
      g.controller.findPrevious();
    });
    g.settle();
    expect(g.pos.left).toBe(120);
    expect(g.painter.calls.at(-1)!.current).toBeGreaterThanOrEqual(0);
  });

  it('paints a match as soon as a scroll of the grid draws its cell', () => {
    const g = mountGrid([
      [1, 1],
      [5, 34],
    ]);
    g.controller.setQuery('needle', MODES);
    expect(g.painter.calls.at(-1)!.texts).toEqual(['needle']);
    g.pos.left = 3000;
    g.settle();
    expect(g.drawn(5, 34)).toBe(true);
    // The first match's cell left the window; the second's arrived and is painted, though not the current match.
    expect(g.painter.calls.at(-1)).toEqual({ texts: ['needle'], current: -1 });
  });

  it('searches the cells, not the row numbers or column letters the grid draws around them', () => {
    const g = mountGrid([], { getCell: () => 'x' });
    expect(g.controller.setQuery('7', MODES)).toEqual({ current: 0, total: 0 });
    expect(g.controller.setQuery('B', MODES)).toEqual({ current: 0, total: 0 });
  });

  it('finds a header label the file supplies, as the grid draws it', () => {
    const g = mountGrid([], { columnHeader: (c) => (c === 30 ? 'Revenue' : `h${c}`) });
    expect(g.controller.setQuery('revenue', MODES)).toEqual({ current: 1, total: 1 });
  });

  it('a match cannot span two cells', () => {
    const g = mountGrid([], { getCell: (r, c) => (r === 0 && c === 0 ? 'ab' : r === 0 && c === 1 ? 'cd' : 'x') });
    expect(g.controller.setQuery('bc', MODES)).toEqual({ current: 0, total: 0 });
  });
});
