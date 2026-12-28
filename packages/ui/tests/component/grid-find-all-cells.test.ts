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
import { createPreviewSearchController, type HighlightPainter, type MatchFrame } from '../../src/renderer/preview/preview-search.js';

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

const px = (el: Element | null, prop: 'width' | 'height'): number => Number.parseFloat((el as HTMLElement).style[prop]);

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

    // Previous goes back to the first, which no scroll can centre: the grid stops at its left edge.
    act(() => {
      g.controller.findPrevious();
    });
    g.settle();
    expect(g.pos.left).toBe(0);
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

/**
 * A match's outline is drawn in a layer above the grid, so a cell that scrolls behind a part the grid holds still has its
 * outline cut there. jsdom lays nothing out: each cell's text is given the box the grid's own sizes put it at.
 */
describe('match outlines behind the parts a grid holds still', () => {
  const COL = 120;

  function outlined(over: Partial<DataGridProps>, scroll: (rowH: number) => { top: number; left: number }) {
    const { container } = render(
      createElement('div', null, createElement(DataGrid, {
        testId: 'grid', rowCount: 60, colCount: 40, getCell: () => 'needle', editable: false, columnWidths: {}, onColumnWidthChange: () => {}, zoom: 1, ...over,
      })),
    );
    const root = screen.getByTestId('grid');
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    const corner = root.querySelector('[data-grid-corner]');
    const gutterW = px(corner, 'width');
    const headerH = px(corner, 'height');
    const rowH = px(root.querySelector('[data-grid-cell][data-row="1"]')!.closest('[role="row"]'), 'height');
    const pos = scroll(rowH);
    Object.defineProperty(scroller, 'scrollTop', { get: () => pos.top, set: () => {}, configurable: true });
    Object.defineProperty(scroller, 'scrollLeft', { get: () => pos.left, set: () => {}, configurable: true });
    Object.defineProperty(scroller, 'clientWidth', { get: () => 800, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { get: () => 600, configurable: true });
    scroller.style.overflowX = 'auto';
    scroller.style.overflowY = 'auto';
    act(() => void fireEvent.scroll(scroller));
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => '' });
    // A cell's text fills its row's height and starts 10 px into its column, 30 px wide.
    rangeProto['getClientRects'] = function (this: Range) {
      const cell = this.startContainer.parentElement!.closest<HTMLElement>('[data-grid-cell]')!;
      const [row, col] = [Number(cell.dataset['row']), Number(cell.dataset['col'])];
      const left = gutterW + 10 + (over.lockFirstColumn && col === 0 ? 0 : col * COL - pos.left);
      const top = headerH + (over.lockFirstRow && row === 0 ? 0 : row * rowH - pos.top);
      return [{ left, top, right: left + 30, bottom: top + rowH, width: 30, height: rowH, x: left, y: top }];
    };
    let frames: MatchFrame[] = [];
    const controller = createPreviewSearchController({
      host: () => container as HTMLElement,
      painter: recordingPainter(),
      frames: { paint: (f) => void (frames = f), clear: () => void (frames = []) },
    });
    controller.restore('needle', MODES, null);
    /** The outlines, measured from the first row and column's place. */
    return { rowH, frames: frames.map((f) => ({ x: f.left - gutterW, y: f.top - headerH, width: f.width, height: f.height, cut: f.cut })) };
  }

  afterEach(() => {
    delete rangeProto['getClientRects'];
  });

  it('draws none over the locked first column, cuts one at its edge, and keeps the column’s own', () => {
    const { frames } = outlined({ lockFirstColumn: true }, () => ({ top: 0, left: 145 }));
    const row = frames.filter((f) => f.y === 0).sort((a, b) => a.x - b.x);
    // Column B (x -15) is gone; column C's text (x 105 to 135) shows from the locked column's edge at 120.
    expect(row.slice(0, 3)).toEqual([
      { x: 10, y: 0, width: 30, height: expect.any(Number), cut: undefined },
      { x: 120, y: 0, width: 15, height: expect.any(Number), cut: { left: true } },
      { x: 225, y: 0, width: 30, height: expect.any(Number), cut: undefined },
    ]);
  });

  it('draws none over the locked first row, cuts one at its edge, and keeps the row’s own', () => {
    const { rowH, frames } = outlined({ lockFirstRow: true }, (h) => ({ top: h * 1.5, left: 0 }));
    const col = frames.filter((f) => f.x === 10).sort((a, b) => a.y - b.y);
    expect(col.slice(0, 3)).toEqual([
      { x: 10, y: 0, width: 30, height: rowH, cut: undefined },
      { x: 10, y: rowH, width: 30, height: rowH / 2, cut: { top: true } },
      { x: 10, y: rowH * 1.5, width: 30, height: rowH, cut: undefined },
    ]);
  });

  it('draws none over the column letters or the row numbers, with nothing locked', () => {
    const { rowH, frames } = outlined({}, (h) => ({ top: h / 2, left: 20 }));
    expect(Math.min(...frames.map((f) => f.x))).toBe(0);
    expect(Math.min(...frames.map((f) => f.y))).toBe(0);
    expect(frames.find((f) => f.x === 0 && f.y === 0)).toEqual({ x: 0, y: 0, width: 20, height: rowH / 2, cut: { left: true, top: true } });
  });
});

/**
 * The grid can move its cells without drawing different ones: a column sized, the grid zoomed. The fill follows its text
 * by itself; the outline is drawn apart from it and must be drawn again where the text now is.
 */
describe('match outlines as the grid moves its cells', () => {
  const props: DataGridProps = {
    testId: 'grid', rowCount: 5, colCount: 5, getCell: (r, c) => (r === 1 && c === 2 ? 'needle' : 'x'), editable: false, columnWidths: {}, onColumnWidthChange: () => {}, zoom: 1,
  };

  function mounted() {
    const tree = (over: Partial<DataGridProps> = {}) => createElement('div', null, createElement(DataGrid, { ...props, ...over }));
    const { container, rerender } = render(tree());
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => '' });
    // Cells stand side by side in their row: a cell starts where the widths before it end.
    rangeProto['getClientRects'] = function (this: Range) {
      let left = 0;
      for (let el = this.startContainer.parentElement!.closest('[data-grid-cell]')!.previousElementSibling; el !== null; el = el.previousElementSibling) {
        left += px(el, 'width');
      }
      return [{ left, top: 0, right: left + 30, bottom: 20, width: 30, height: 20, x: left, y: 0 }];
    };
    let frames: MatchFrame[] = [];
    const controller = createPreviewSearchController({
      host: () => container as HTMLElement,
      painter: recordingPainter(),
      frames: { paint: (f) => void (frames = f), clear: () => void (frames = []) },
    });
    controller.setQuery('needle', MODES);
    return { lefts: () => frames.map((f) => f.left), rerender: (over: Partial<DataGridProps>) => rerender(tree(over)) };
  }

  afterEach(() => {
    delete rangeProto['getClientRects'];
  });

  it('follows its cell while a column edge is dragged, before the button is released', () => {
    const g = mounted();
    expect(g.lefts()).toEqual([240]);
    fireEvent.mouseDown(screen.getByTestId('grid').querySelector('[data-grid-resize][data-col="0"]')!, { button: 0, clientX: 100 });
    fireEvent.mouseMove(window, { clientX: 150 });
    expect(g.lefts()).toEqual([290]);
    fireEvent.mouseMove(window, { clientX: 80 });
    expect(g.lefts()).toEqual([220]);
    fireEvent.mouseUp(window);
  });

  it('follows its cell when the widths or the zoom change by any other route', () => {
    const g = mounted();
    g.rerender({ columnWidths: { 0: 200 } });
    expect(g.lefts()).toEqual([320]);
    g.rerender({ columnWidths: { 0: 200 }, zoom: 2 });
    expect(g.lefts()).toEqual([640]);
  });
});

/**
 * A column can be too narrow to show where in its text a match is. The current match is always shown: its cell's text
 * starts part way in, with an ellipsis for what is cut from each end. jsdom lays nothing out, so each character here is
 * 8 px wide, a text is its column less 13 px, and an ellipsis takes 10.
 */
describe('the current match in a column too narrow for it', () => {
  const CH = 8;
  const VALUE = `${'a'.repeat(40)}needle${'b'.repeat(40)}`;
  const END = `${'c'.repeat(40)}needle`;
  const props: DataGridProps = {
    testId: 'grid', rowCount: 6, colCount: 3, editable: false, columnWidths: {}, onColumnWidthChange: () => {}, zoom: 1,
    getCell: (r, c) => (c !== 1 ? 'x' : r === 1 ? VALUE : r === 2 ? END : r === 3 ? 'needle at the start of a long value' : 'x'),
  };
  const originals = { rect: Element.prototype.getBoundingClientRect, scrollLeft: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')! };
  /** A cell's text scrolls within it, as a browser's does: never past the end of the text. */
  let scrolled = new WeakMap<Element, number>();
  const textRect = (el: HTMLElement): { left: number; width: number } => {
    const lead = el.parentElement!.hasAttribute('data-text-from-middle') ? 10 : 0;
    return { left: lead, width: Number.parseFloat(el.style.width) || px(el.parentElement, 'width') - 13 - lead };
  };

  beforeEach(() => {
    scrolled = new WeakMap();
    Object.defineProperty(Element.prototype, 'scrollLeft', {
      configurable: true,
      get(this: HTMLElement) {
        if (!this.classList.contains('data-grid__cell-text')) return scrolled.get(this) ?? 0;
        return Math.max(0, Math.min(scrolled.get(this) ?? 0, this.textContent!.length * CH - textRect(this).width));
      },
      set(this: Element, v: number) {
        scrolled.set(this, v);
      },
    });
    const rect = (left: number, width: number): DOMRect => ({ left, right: left + width, width, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => '' });
    Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (!this.classList.contains('data-grid__cell-text')) return originals.rect.call(this);
      const t = textRect(this);
      return rect(t.left, t.width);
    };
    rangeProto['getBoundingClientRect'] = function (this: Range) {
      const el = this.startContainer.parentElement!;
      const left = textRect(el).left - el.scrollLeft;
      return rect(left + this.startOffset * CH, (this.endOffset - this.startOffset) * CH);
    };
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = originals.rect;
    Object.defineProperty(Element.prototype, 'scrollLeft', originals.scrollLeft);
  });

  function mounted() {
    const tree = (over: Partial<DataGridProps> = {}) => createElement('div', null, createElement(DataGrid, { ...props, ...over }));
    const { container, rerender } = render(tree());
    const controller = createPreviewSearchController({ host: () => container as HTMLElement, painter: recordingPainter() });
    const text = (r: number): HTMLElement => container.querySelector<HTMLElement>(`[data-grid-cell][data-row="${r}"][data-col="1"] .data-grid__cell-text`)!;
    /** The characters of row `r`'s text on show, whether it starts part way in, and whether it has an ellipsis after it too. */
    const shown = (r: number): { from: number; to: number; cut: boolean; both: boolean } => {
      const el = text(r);
      const from = el.scrollLeft / CH;
      const mark = el.parentElement!.getAttribute('data-text-from-middle');
      return { from, to: from + textRect(el).width / CH, cut: mark !== null, both: mark === 'both' };
    };
    return { controller, shown, rerender: (over: Partial<DataGridProps>) => rerender(tree(over)) };
  }
  const WHOLE = { from: 0, cut: false };

  it('brings the match into the cell, about its middle, cut at both ends', () => {
    const g = mounted();
    g.controller.setQuery('needle', MODES);
    const s = g.shown(1);
    expect(s.cut).toBe(true);
    expect(s.from).toBeLessThan(40);
    expect(s.to).toBeGreaterThan(46);
    expect(s.both).toBe(true);
    expect(Math.abs(40 - s.from - (s.to - 46))).toBeLessThanOrEqual(2);
    // Whole characters at both ends, and room for both ellipses.
    expect([s.from % 1, s.to % 1]).toEqual([0, 0]);
    expect((s.to - s.from) * CH + 20).toBeLessThanOrEqual(120 - 13);
  });

  it('goes no further than the end of the text', () => {
    const g = mounted();
    g.controller.setQuery('needle', MODES);
    g.controller.findNext();
    const s = g.shown(2);
    expect(s.cut).toBe(true);
    expect(s.from).toBeLessThan(40);
    expect(s.to).toBeGreaterThanOrEqual(46);
    expect(s.to).toBeLessThan(48);
    expect(s.both).toBe(false);
  });

  it('leaves a match its cell already shows, and puts the last one’s cell back', () => {
    const g = mounted();
    g.controller.setQuery('needle', MODES);
    g.controller.findNext();
    expect(g.shown(1)).toMatchObject(WHOLE);
    g.controller.findNext();
    expect(g.shown(2)).toMatchObject(WHOLE);
    expect(g.shown(3)).toMatchObject(WHOLE);
  });

  it('shows the start of a match wider than its column', () => {
    const g = mounted();
    g.rerender({ columnWidths: { 1: 40 } });
    g.controller.setQuery('needle', MODES);
    expect(g.shown(1)).toMatchObject({ from: 40, cut: true });
  });

  it('gives up the ellipsis after the text where it would cover the end of the match', () => {
    const g = mounted();
    // 57 px for the text once the leading ellipsis is drawn: the match's 48 fit, but not beside a second ellipsis.
    g.rerender({ columnWidths: { 1: 80 } });
    g.controller.setQuery('needle', MODES);
    expect(g.shown(1)).toMatchObject({ from: 40, cut: true, both: false });
    g.rerender({ columnWidths: { 1: 120 } });
    expect(g.shown(1).both).toBe(true);
  });

  it('keeps the match in the cell as its column is sized, and shows the whole text once it fits', () => {
    const g = mounted();
    g.controller.setQuery('needle', MODES);
    g.rerender({ columnWidths: { 1: 80 } });
    expect(g.shown(1).from).toBeLessThanOrEqual(40);
    expect(g.shown(1).to).toBeGreaterThanOrEqual(46);
    g.rerender({ columnWidths: { 1: 1000 } });
    expect(g.shown(1)).toMatchObject(WHOLE);
  });

  it('puts the cell back when Find closes or finds nothing', () => {
    const g = mounted();
    g.controller.setQuery('needle', MODES);
    g.controller.setQuery('nowhere', MODES);
    expect(g.shown(1)).toMatchObject(WHOLE);
    g.controller.setQuery('needle', MODES);
    expect(g.shown(1).cut).toBe(true);
    g.controller.close();
    expect(g.shown(1)).toMatchObject(WHOLE);
  });

  it('leaves wrapped cells alone: they show all their text', () => {
    const g = mounted();
    g.rerender({ wrap: true });
    g.controller.setQuery('needle', MODES);
    expect(g.shown(1)).toMatchObject(WHOLE);
  });
});

describe('a search starts from the selection', () => {
  const NEEDLES: [number, number][] = [[1, 1], [2, 5], [4, 0], [4, 3], [6, 2]];
  const cellAt = (g: ReturnType<typeof mountGrid>, r: number, c: number): Element => g.root.querySelector(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`)!;
  const pick = (el: Element): void => {
    fireEvent.mouseDown(el, { button: 0 });
    fireEvent.mouseUp(window);
  };
  const currentOf = (g: ReturnType<typeof mountGrid>): number => g.controller.setQuery('needle', MODES).current;

  it('finds in the selected cell first, then on from it and round to the start', () => {
    const g = mountGrid(NEEDLES);
    pick(cellAt(g, 4, 3));
    expect(currentOf(g)).toBe(4);
    expect(g.controller.findNext().current).toBe(5);
    expect(g.controller.findNext().current).toBe(1);
    expect(g.controller.findPrevious().current).toBe(5);
  });

  it('goes to the next match after a selected cell without one, and back before it with Previous', () => {
    const g = mountGrid(NEEDLES);
    pick(cellAt(g, 3, 2));
    expect(currentOf(g)).toBe(3);
    expect(g.controller.findPrevious().current).toBe(2);
  });

  it('wraps to the first match when the selection is past the last', () => {
    const g = mountGrid(NEEDLES);
    pick(cellAt(g, 8, 8));
    expect(currentOf(g)).toBe(1);
  });

  const pickColumn = (g: ReturnType<typeof mountGrid>, c: number): void => pick(g.root.querySelector(`[data-grid-colheader][data-col="${c}"]`)!);

  it('starts at the first cell of a selected row', () => {
    const g = mountGrid(NEEDLES);
    pick(cellAt(g, 4, 3));
    pick(g.root.querySelector('[role="rowheader"][data-row="4"]')!);
    expect(currentOf(g)).toBe(3);
  });

  it('finds a selected column’s own first match, past matches in the rows above it, then goes on from there', () => {
    const g = mountGrid(NEEDLES);
    pickColumn(g, 3);
    expect(currentOf(g)).toBe(4);
    expect(g.controller.findNext().current).toBe(5);
    pickColumn(g, 2);
    expect(currentOf(g)).toBe(5);
  });

  it('starts at the top of a selected column that has no match', () => {
    const g = mountGrid(NEEDLES);
    pickColumn(g, 4);
    expect(currentOf(g)).toBe(1);
  });

  it('finds a selected column’s name before its cells, and no other column’s', () => {
    const g = mountGrid(NEEDLES, { columnHeader: (c) => (c === 0 || c === 3 ? 'needle name' : `h${c}`) });
    pickColumn(g, 3);
    expect(currentOf(g)).toBe(2);
    pickColumn(g, 2);
    expect(currentOf(g)).toBe(7);
  });

  it('finds the first match inside a selected block before one beside it', () => {
    const g = mountGrid(NEEDLES);
    fireEvent.mouseDown(cellAt(g, 2, 2), { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.mouseDown(cellAt(g, 5, 3), { button: 0, shiftKey: true });
    fireEvent.mouseUp(window);
    expect(currentOf(g)).toBe(4);
  });

  it('starts each change of the search there, and leaves Next and Previous alone when the selection moves', () => {
    const g = mountGrid(NEEDLES);
    pick(cellAt(g, 4, 0));
    expect(g.controller.setQuery('need', MODES).current).toBe(3);
    expect(currentOf(g)).toBe(3);
    pick(cellAt(g, 1, 0));
    expect(g.controller.findNext().current).toBe(4);
  });

  it('searches a sheet’s column names first when its first cell is selected', () => {
    const g = mountGrid(NEEDLES, { columnHeader: (c) => (c === 2 ? 'needle name' : `h${c}`) });
    expect(currentOf(g)).toBe(1);
    pick(cellAt(g, 1, 1));
    expect(currentOf(g)).toBe(2);
  });
});
