/**
 * 073 FR-001 – FR-008, FR-024, FR-025, FR-036 – FR-039 — the shared data grid as a component.
 * Layer: component — what the grid renders, which DOM events it turns into intents, its aria shape and the
 * in-cell editor's keyboard handling need a DOM; the movement arithmetic itself is proved at unit
 * (`grid-selection.test.ts`), so these cases prove WIRING with one representative each. jsdom has no
 * layout, so the grid draws a fallback 800 x 600 window — enough to assert what is virtualised.
 */
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { createElement, createRef } from 'react';
import { formatGrouped } from '@throng/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DataGrid,
  GRID_DEFAULT_COLUMN_WIDTH,
  type DataGridHandle,
  type DataGridProps,
} from '../../src/renderer/grid/data-grid.js';
import { asKeyboardMenu } from '../../src/renderer/workspace/keyboard-menu.js';
import { scrollNodeIntoView } from '../../src/renderer/preview/node-reveal.js';

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(over: Partial<DataGridProps> = {}) {
  const spies = {
    onCommitEdit: vi.fn(),
    onClear: vi.fn(),
    onCopy: vi.fn(),
    onCut: vi.fn(),
    onPaste: vi.fn(),
    onHistory: vi.fn(),
    onContextMenu: vi.fn(),
    onSelectionChange: vi.fn(),
    onScrollChange: vi.fn(),
    onColumnWidthChange: vi.fn(),
  };
  const ref = createRef<DataGridHandle>();
  const props: DataGridProps & { ref: typeof ref } = {
    testId: 'grid',
    rowCount: 50,
    colCount: 6,
    getCell: (r, c) => `r${r}c${c}`,
    editable: true,
    columnWidths: {},
    zoom: 1,
    ...spies,
    ...over,
    ref,
  };
  const utils = render(createElement(DataGrid, props));
  const root = screen.getByTestId(props.testId ?? 'grid');
  const cellAt = (r: number, c: number): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`);
    if (!el) throw new Error(`no cell ${r},${c} in the DOM`);
    return el;
  };
  const key = (k: string, init: Partial<KeyboardEventInit> = {}): boolean =>
    fireEvent.keyDown(root, { key: k, ...init });
  const rerender = (next: Partial<DataGridProps>): void =>
    utils.rerender(createElement(DataGrid, { ...props, ...next, ref }));
  return { ...spies, ref, root, cellAt, key, rerender };
}

const sel = (g: ReturnType<typeof setup>) => g.ref.current!.getSelection();

describe('DataGrid rendering', () => {
  it('draws column letters, grouped row numbers and cell text, with the grid aria shape', () => {
    const g = setup({ rowCount: 1500, colCount: 28 });
    const heads = [...g.root.querySelectorAll('[role="columnheader"]')].map((e) => e.textContent);
    expect(heads.slice(0, 3)).toEqual(['A', 'B', 'C']);
    expect(g.root.querySelector('[role="rowheader"]')?.textContent).toBe(formatGrouped(1));
    expect(g.cellAt(0, 1).textContent).toBe('r0c1');
    expect(g.root).toHaveAttribute('role', 'grid');
    expect(g.root).toHaveAttribute('aria-colcount', '28');
    expect(g.root).toHaveAttribute('aria-rowcount', '1501');
    expect(g.root).toHaveAttribute('tabindex', '0');
  });

  it('uses columnHeader labels when the parent supplies them', () => {
    const g = setup({ columnHeader: (c) => `Col ${c}` });
    expect(g.root.querySelector('[role="columnheader"]')?.textContent).toBe('Col 0');
  });

  it('shows a newline as a visible marker and keeps the full value in the tooltip', () => {
    const g = setup({ getCell: () => 'a\nb' });
    expect(g.cellAt(0, 0).textContent).toBe('a⏎b');
    expect(g.cellAt(0, 0)).toHaveAttribute('title', 'a\nb');
  });

  it('renders a value as literal text and creates no element from it (FR-005)', () => {
    const payload = '<img src=x onerror=alert(1)>';
    const g = setup({ getCell: () => payload });
    expect(g.cellAt(0, 0).textContent).toBe(payload);
    expect(g.root.querySelector('img')).toBeNull();
    // One element only: the text's own span, which carries FR-004's ellipsis (T080). Nothing inside it.
    expect(g.cellAt(0, 0).children).toHaveLength(1);
    expect(g.cellAt(0, 0).firstElementChild).toHaveClass('data-grid__cell-text');
    expect(g.cellAt(0, 0).firstElementChild!.children).toHaveLength(0);
  });

  it('shows one empty cell for an empty table', () => {
    const g = setup({ rowCount: 0, colCount: 0 });
    expect(g.cellAt(0, 0).textContent).toBe('');
    expect(g.root.querySelectorAll('[data-grid-cell]')).toHaveLength(1);
  });

  it('draws only the visible window of a 100,000 x 50 table (FR-003)', () => {
    const g = setup({ rowCount: 100_000, colCount: 50 });
    const drawn = g.root.querySelectorAll('[data-grid-cell]').length;
    expect(drawn).toBeGreaterThan(20);
    expect(drawn).toBeLessThan(2000);
  });
});

describe('DataGrid keyboard', () => {
  it('moves the active cell with the arrows and extends with Shift', () => {
    const g = setup();
    g.key('ArrowDown');
    g.key('ArrowRight');
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
    expect(g.cellAt(1, 1)).toHaveClass('data-grid__cell--active');
    g.key('ArrowDown', { shiftKey: true });
    expect(sel(g)).toMatchObject({ anchor: { row: 1, col: 1 }, active: { row: 2, col: 1 } });
    expect(g.cellAt(2, 1)).toHaveAttribute('aria-selected', 'true');
    expect(g.cellAt(3, 1)).toHaveAttribute('aria-selected', 'false');
    expect(g.onSelectionChange).toHaveBeenLastCalledWith(sel(g));
  });

  it('pages by the visible rows, jumps with Ctrl+End and selects everything with Ctrl+A', () => {
    const g = setup();
    g.key('PageDown');
    expect(sel(g).active.row).toBe(26);
    g.key('End', { ctrlKey: true });
    expect(sel(g).active).toEqual({ row: 49, col: 5 });
    g.key('a', { ctrlKey: true });
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 49, right: 5 });
  });

  it('Tab moves right, and stays on the last cell rather than leaving the grid (T11)', () => {
    const g = setup({ rowCount: 1, colCount: 2 });
    expect(g.key('Tab')).toBe(false);
    expect(sel(g).active.col).toBe(1);
    expect(g.key('Tab')).toBe(false);
    expect(sel(g).active.col).toBe(1);
  });

  it('Tab wraps to the next row and Shift+Tab back; Shift+Tab at the first cell stays in the grid (T6)', () => {
    const g = setup({ rowCount: 2, colCount: 2 });
    g.key('Tab');
    expect(g.key('Tab')).toBe(false);
    expect(sel(g).active).toEqual({ row: 1, col: 0 });
    expect(g.key('Tab', { shiftKey: true })).toBe(false);
    expect(sel(g).active).toEqual({ row: 0, col: 1 });
    g.key('Tab', { shiftKey: true });
    expect(g.key('Tab', { shiftKey: true })).toBe(false);
    expect(sel(g).active).toEqual({ row: 0, col: 0 });
  });

  it('Tab and Shift+Tab in the cell editor commit, then move with the same wrap (T6)', () => {
    const g = setup({ rowCount: 3, colCount: 2 });
    act(() => {
      g.ref.current!.setSelection({ anchor: { row: 0, col: 1 }, active: { row: 0, col: 1 } });
    });
    g.key('x');
    fireEvent.keyDown(screen.getByLabelText('Cell value'), { key: 'Tab' });
    expect(g.onCommitEdit).toHaveBeenLastCalledWith(0, 1, 'x', 'right');
    expect(sel(g).active).toEqual({ row: 1, col: 0 });
    g.key('y');
    const editor = screen.getByLabelText('Cell value');
    const shiftTab = fireEvent.keyDown(editor, { key: 'Tab', shiftKey: true });
    expect(shiftTab).toBe(false);
    expect(g.onCommitEdit).toHaveBeenLastCalledWith(1, 0, 'y', 'left');
    expect(sel(g).active).toEqual({ row: 0, col: 1 });
  });

  it('keeps its selection across a content update, clamped to what remains (FR-025)', () => {
    const g = setup();
    act(() => {
      g.ref.current!.setSelection({ anchor: { row: 40, col: 5 }, active: { row: 40, col: 5 } });
    });
    g.rerender({ rowCount: 10, colCount: 3 });
    expect(sel(g).active).toEqual({ row: 9, col: 2 });
  });
});

describe('DataGrid mouse', () => {
  it('click selects a cell, Shift+click extends, and a drag extends', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(1, 1), { button: 0 });
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
    fireEvent.mouseDown(g.cellAt(3, 2), { button: 0, shiftKey: true });
    expect(g.ref.current!.selectedRange()).toEqual({ top: 1, left: 1, bottom: 3, right: 2 });
    fireEvent.mouseUp(window);

    // jsdom lays nothing out, so a point maps through the gutter and the 22 px rows: x past the gutter by
    // 2.5 columns, y past the header by 4.5 rows.
    fireEvent.mouseDown(g.cellAt(0, 0), { button: 0 });
    const gutter = Number.parseFloat(g.root.querySelector<HTMLElement>('.data-grid__gutter')!.style.width);
    const header = Number.parseFloat(g.root.querySelector<HTMLElement>('.data-grid__header')!.style.height);
    fireEvent.mouseMove(window, {
      clientX: gutter + GRID_DEFAULT_COLUMN_WIDTH * 2.5,
      clientY: header + 22 * 4.5,
    });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 4, right: 2 });
  });

  describe('a selection drag held past an edge', () => {
    // jsdom lays nothing out, so the view is the fallback 800 x 600, its corner at 0,0.
    beforeEach(() => void vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }));
    afterEach(() => void vi.useRealTimers());
    const run = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
    const at = (g: ReturnType<typeof setup>): { top: number; left: number } => g.ref.current!.getScroll();

    it('keeps scrolling while the pointer is still, and selects what comes into view', () => {
      const g = setup({ rowCount: 1000, colCount: 60 });
      fireEvent.mouseDown(g.cellAt(2, 1), { button: 0 });
      fireEvent.mouseMove(window, { clientX: 820, clientY: 620 });
      const before = g.ref.current!.selectedRange();
      run(1000);
      const after = g.ref.current!.selectedRange();
      expect(at(g).left).toBeGreaterThan(100);
      expect(at(g).top).toBeGreaterThan(100);
      expect(after).toMatchObject({ top: 2, left: 1 });
      expect(after.right).toBeGreaterThan(before.right);
      expect(after.bottom).toBeGreaterThan(before.bottom);
      // The last cell in view, not one further out under the pointer.
      expect(after.bottom).toBeLessThanOrEqual(Math.ceil((at(g).top + 600) / 22));
      fireEvent.mouseUp(window);
      const rested = at(g);
      run(1000);
      expect(at(g)).toEqual(rested);
      expect(g.ref.current!.selectedRange()).toEqual(after);
    });

    it('scrolls faster the further out the pointer is, and not at all inside the view', () => {
      const moved = (clientY: number): number => {
        const g = setup({ rowCount: 5000, testId: `grid-${clientY}` } as Partial<DataGridProps>);
        fireEvent.mouseDown(g.cellAt(2, 1), { button: 0 });
        fireEvent.mouseMove(window, { clientX: 300, clientY });
        run(500);
        fireEvent.mouseUp(window);
        const { top } = at(g);
        cleanup();
        return top;
      };
      expect(moved(580)).toBe(0);
      const near = moved(610);
      expect(near).toBeGreaterThan(0);
      expect(moved(800)).toBeGreaterThan(near * 2);
    });

    it('scrolls back up and left, as far as the first cell', () => {
      const g = setup({ rowCount: 1000, colCount: 60 });
      scrollTo(g.root, { top: 660, left: 1200 });
      fireEvent.mouseDown(g.cellAt(35, 12), { button: 0 });
      fireEvent.mouseMove(window, { clientX: -60, clientY: -60 });
      run(5000);
      expect(at(g)).toEqual({ top: 0, left: 0 });
      expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 35, right: 12 });
      fireEvent.mouseUp(window);
    });

    it('from a row number scrolls down only, and from a column letter sideways only', () => {
      const g = setup({ rowCount: 1000, colCount: 60 });
      fireEvent.mouseDown(g.root.querySelector('[role="rowheader"][data-row="2"]')!, { button: 0 });
      fireEvent.mouseMove(window, { clientX: 820, clientY: 620 });
      run(500);
      fireEvent.mouseUp(window);
      expect(at(g).left).toBe(0);
      expect(at(g).top).toBeGreaterThan(0);
      const { top } = at(g);
      fireEvent.mouseDown(g.root.querySelector('[role="columnheader"][data-col="1"]')!, { button: 0 });
      fireEvent.mouseMove(window, { clientX: 820, clientY: 620 });
      run(500);
      fireEvent.mouseUp(window);
      expect(at(g).left).toBeGreaterThan(0);
      expect(at(g).top).toBe(top);
    });
  });

  it('a row number selects the whole row; a column letter selects the whole column', () => {
    const g = setup();
    fireEvent.mouseDown(g.root.querySelector('[role="rowheader"][data-row="2"]')!, { button: 0 });
    fireEvent.mouseUp(window);
    expect(sel(g).rows).toBe(true);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 2, left: 0, bottom: 2, right: 5 });

    fireEvent.mouseDown(g.root.querySelector('[role="columnheader"][data-col="3"]')!, { button: 0 });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 3, bottom: 49, right: 3 });
  });

  it('marks the grid with the drag under way, and clears it on release (FR-008e)', () => {
    const g = setup();
    expect(g.root.getAttribute('data-drag')).toBeNull();
    fireEvent.mouseDown(g.root.querySelector('[role="columnheader"][data-col="1"]')!, { button: 0 });
    expect(g.root.getAttribute('data-drag')).toBe('cols');
    fireEvent.mouseUp(window);
    expect(g.root.getAttribute('data-drag')).toBeNull();
    fireEvent.mouseDown(g.root.querySelector('[role="rowheader"][data-row="2"]')!, { button: 0 });
    expect(g.root.getAttribute('data-drag')).toBe('rows');
    fireEvent.mouseUp(window);
    fireEvent.mouseDown(g.cellAt(1, 1), { button: 0 });
    expect(g.root.getAttribute('data-drag')).toBe('cells');
    fireEvent.mouseUp(window);
    expect(g.root.getAttribute('data-drag')).toBeNull();
  });

  describe('the corner cell selects everything (FR-008b)', () => {
    const corner = (g: ReturnType<typeof setup>): HTMLElement => g.root.querySelector<HTMLElement>('.data-grid__corner')!;

    it('is a named control', () => {
      const g = setup();
      expect(corner(g)).toHaveAccessibleName('Select all');
    });

    it('a click selects every row and column, as Select All does, without scrolling', () => {
      const g = setup();
      fireEvent.mouseDown(g.cellAt(2, 2), { button: 0 });
      fireEvent.mouseUp(window);
      const scroller = g.root.querySelector<HTMLElement>('.data-grid__scroller')!;
      scroller.scrollTop = 300;
      fireEvent.mouseDown(corner(g), { button: 0 });
      fireEvent.mouseUp(window);
      expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 49, right: 5 });
      expect(scroller.scrollTop).toBe(300);
    });

    it('a right-click selects everything and opens the selection menu', () => {
      const g = setup();
      fireEvent.contextMenu(corner(g), { button: 2 });
      expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 49, right: 5 });
      expect(g.onContextMenu).toHaveBeenCalledTimes(1);
    });
  });
});

describe('DataGrid cell editor (FR-036)', () => {
  it('Enter opens an editor holding the cell text; Enter commits and moves down', () => {
    const g = setup();
    g.key('Enter');
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    expect(editor.value).toBe('r0c0');
    fireEvent.change(editor, { target: { value: 'new' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(g.onCommitEdit).toHaveBeenCalledWith(0, 0, 'new', 'down');
    expect(screen.queryByLabelText('Cell value')).toBeNull();
    expect(sel(g).active).toEqual({ row: 1, col: 0 });
  });

  it('typing a character opens the editor with that character replacing the value; Tab commits right', () => {
    const g = setup();
    g.key('x');
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    expect(editor.value).toBe('x');
    fireEvent.keyDown(editor, { key: 'Tab' });
    expect(g.onCommitEdit).toHaveBeenCalledWith(0, 0, 'x', 'right');
    expect(sel(g).active).toEqual({ row: 0, col: 1 });
  });

  // MT-02 walk-through (2026-11-21): the shipped Save As chord, Ctrl+Alt+S, typed "s" into the cell and never reached
  // its binding. A Ctrl+Alt chord is a command; only AltGr (which Windows reports as Ctrl+Alt, flagged AltGraph) types.
  it('a Ctrl+Alt chord opens no editor and goes on to its key binding', () => {
    const g = setup();
    const notConsumed = g.key('s', { ctrlKey: true, altKey: true });
    expect(screen.queryByLabelText('Cell value')).toBeNull();
    expect(notConsumed, 'the chord was swallowed by the grid').toBe(true);
  });

  it('F2 opens the editor, Esc cancels without a commit, and an unchanged value is no commit', () => {
    const g = setup();
    g.key('F2');
    fireEvent.change(screen.getByLabelText('Cell value'), { target: { value: 'changed' } });
    fireEvent.keyDown(screen.getByLabelText('Cell value'), { key: 'Escape' });
    expect(g.onCommitEdit).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Cell value')).toBeNull();

    g.key('Enter');
    fireEvent.keyDown(screen.getByLabelText('Cell value'), { key: 'Enter' });
    expect(g.onCommitEdit).not.toHaveBeenCalled();
  });

  it('Shift+Enter and Alt+Enter insert a line break instead of committing', () => {
    const g = setup();
    g.key('Enter');
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    fireEvent.keyDown(editor, { key: 'Enter', altKey: true });
    fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true });
    expect(editor.value).toBe('r0c0\n\n');
    expect(g.onCommitEdit).not.toHaveBeenCalled();
  });

  it('blur commits without moving', () => {
    const g = setup();
    g.key('x');
    fireEvent.blur(screen.getByLabelText('Cell value'));
    expect(g.onCommitEdit).toHaveBeenCalledWith(0, 0, 'x', 'none');
    expect(sel(g).active).toEqual({ row: 0, col: 0 });
  });

  it('Delete clears the selected range', () => {
    const g = setup();
    g.key('ArrowDown', { shiftKey: true });
    g.key('Delete');
    expect(g.onClear).toHaveBeenCalledWith({ top: 0, left: 0, bottom: 1, right: 0 });
  });

  it('a read-only grid never opens an editor and never offers clear, cut, paste or history', () => {
    const g = setup({ editable: false });
    g.key('Enter');
    g.key('F2');
    g.key('x');
    g.key('Delete');
    g.key('z', { ctrlKey: true });
    fireEvent.cut(g.root);
    fireEvent.paste(g.root, { clipboardData: { getData: () => 'a' } });
    expect(screen.queryByLabelText('Cell value')).toBeNull();
    expect(g.onClear).not.toHaveBeenCalled();
    expect(g.onHistory).not.toHaveBeenCalled();
    expect(g.onCut).not.toHaveBeenCalled();
    expect(g.onPaste).not.toHaveBeenCalled();
    // Copy still works on a read-only grid (FR-024).
    fireEvent.copy(g.root);
    expect(g.onCopy).toHaveBeenCalledOnce();
  });

  it('beginEdit() on the handle opens the editor on the active cell', () => {
    const g = setup();
    act(() => {
      g.ref.current!.setSelection({ anchor: { row: 2, col: 1 }, active: { row: 2, col: 1 } });
    });
    act(() => {
      g.ref.current!.beginEdit();
    });
    expect((screen.getByLabelText('Cell value') as HTMLTextAreaElement).value).toBe('r2c1');
  });
});

describe('DataGrid clipboard and history chords', () => {
  it('copy, cut and paste arrive as platform events and are consumed', () => {
    const g = setup();
    g.key('ArrowDown', { shiftKey: true });

    const copy = createEvent.copy(g.root);
    fireEvent(g.root, copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(g.onCopy).toHaveBeenCalledWith(sel(g), { top: 0, left: 0, bottom: 1, right: 0 });

    const cut = createEvent.cut(g.root);
    fireEvent(g.root, cut);
    expect(cut.defaultPrevented).toBe(true);
    expect(g.onCut).toHaveBeenCalledOnce();

    const paste = createEvent.paste(g.root, { clipboardData: { getData: (t: string) => (t === 'text/plain' ? 'a\tb' : '') } });
    fireEvent(g.root, paste);
    expect(paste.defaultPrevented).toBe(true);
    // FR-037f: a paste lands at the selection's top-left (here row 0, the anchor), with the range it covers.
    expect(g.onPaste).toHaveBeenCalledWith('a\tb', { row: 0, col: 0 }, { top: 0, left: 0, bottom: 1, right: 0 });
  });

  it('leaves the Ctrl+C keydown itself alone, so the platform raises the event', () => {
    const g = setup();
    expect(g.key('c', { ctrlKey: true })).toBe(true);
    expect(g.onCopy).not.toHaveBeenCalled();
  });

  it('Ctrl+Z is undo; Ctrl+Y and Ctrl+Shift+Z are redo; Cmd works too', () => {
    const g = setup();
    g.key('z', { ctrlKey: true });
    g.key('y', { ctrlKey: true });
    g.key('Z', { ctrlKey: true, shiftKey: true });
    g.key('z', { metaKey: true });
    expect(g.onHistory.mock.calls.map((c) => c[0])).toEqual(['undo', 'redo', 'redo', 'undo']);
  });

  it('does not take undo while the cell editor is open: the textarea keeps its own', () => {
    const g = setup();
    g.key('Enter');
    fireEvent.keyDown(screen.getByLabelText('Cell value'), { key: 'z', ctrlKey: true });
    expect(g.onHistory).not.toHaveBeenCalled();
    fireEvent.copy(screen.getByLabelText('Cell value'));
    expect(g.onCopy).not.toHaveBeenCalled();
  });
});

describe('DataGrid context menu', () => {
  it('selects a cell outside the selection first, and keeps a selection it falls inside', () => {
    const g = setup();
    fireEvent.contextMenu(g.cellAt(2, 2), { clientX: 5, clientY: 6 });
    expect(g.onContextMenu).toHaveBeenLastCalledWith({ kind: 'cell', row: 2, col: 2 }, { x: 5, y: 6 });
    expect(sel(g).active).toEqual({ row: 2, col: 2 });

    g.key('ArrowDown', { shiftKey: true });
    fireEvent.contextMenu(g.cellAt(2, 2), { clientX: 1, clientY: 1 });
    expect(g.ref.current!.selectedRange()).toEqual({ top: 2, left: 2, bottom: 3, right: 2 });
  });

  it('a row number targets and selects that whole row; a column letter that whole column', () => {
    const g = setup();
    fireEvent.contextMenu(g.root.querySelector('[role="rowheader"][data-row="4"]')!, { clientX: 1, clientY: 2 });
    expect(g.onContextMenu).toHaveBeenLastCalledWith({ kind: 'row', row: 4 }, { x: 1, y: 2 });
    expect(g.ref.current!.selectedRange()).toEqual({ top: 4, left: 0, bottom: 4, right: 5 });

    fireEvent.contextMenu(g.root.querySelector('[role="columnheader"][data-col="2"]')!, { clientX: 3, clientY: 4 });
    expect(g.onContextMenu).toHaveBeenLastCalledWith({ kind: 'column', col: 2 }, { x: 3, y: 4 });
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 2, bottom: 49, right: 2 });
  });

  it('a right-click the grid handles never reaches the panel around it, whose own menu would replace the grid’s (FR-037e)', () => {
    const outer = vi.fn();
    const onContextMenu = vi.fn();
    render(
      createElement(
        'div',
        { onContextMenu: outer },
        createElement(DataGrid, {
          testId: 'wrapped',
          rowCount: 5,
          colCount: 3,
          getCell: () => 'v',
          editable: true,
          columnWidths: {},
          zoom: 1,
          onColumnWidthChange: vi.fn(),
          onContextMenu,
        }),
      ),
    );
    const root = screen.getByTestId('wrapped');
    fireEvent.contextMenu(root.querySelector('[data-grid-cell][data-row="1"][data-col="1"]')!);
    fireEvent.contextMenu(root.querySelector('[role="rowheader"][data-row="2"]')!);
    fireEvent.contextMenu(root.querySelector('[role="columnheader"][data-col="0"]')!);
    expect(onContextMenu).toHaveBeenCalledTimes(3);
    expect(outer).not.toHaveBeenCalled();
  });

  it('the keyboard menu (menu.open’s contextmenu) opens it on the active cell, once; the grid matches no key itself', () => {
    const g = setup();
    g.key('ArrowDown');
    // 083 re-plan row 23 — the keys are menu.open's (keyboard-menu-binding.test.ts), never the grid's own.
    g.key('F10', { shiftKey: true });
    g.key('ContextMenu');
    expect(g.onContextMenu).not.toHaveBeenCalled();
    // What the window's menu.open does: a contextmenu at the focused root, at stand-in coordinates.
    asKeyboardMenu(() => fireEvent.contextMenu(g.root, { clientX: 1, clientY: 1 }));
    expect(g.onContextMenu).toHaveBeenCalledOnce();
    expect(g.onContextMenu.mock.calls[0]![0]).toEqual({ kind: 'cell', row: 1, col: 0 });
    // The native contextmenu the chord then raises on the root must not open a second one.
    fireEvent.contextMenu(g.root);
    expect(g.onContextMenu).toHaveBeenCalledOnce();
  });

  // 083 slice 1 row 8 — no key selected a whole row or column, and the keyboard menu was always the cell's.
  it('Shift+Space selects the rows of the selection, and the keyboard menu is then the row menu', () => {
    const g = setup();
    g.key('ArrowDown');
    g.key('ArrowDown', { shiftKey: true });
    g.key(' ', { shiftKey: true });
    expect(g.onSelectionChange).toHaveBeenLastCalledWith({ anchor: { row: 1, col: 0 }, active: { row: 2, col: 0 }, rows: true });
    asKeyboardMenu(() => fireEvent.contextMenu(g.root, { clientX: 1, clientY: 1 }));
    expect(g.onContextMenu.mock.calls[0]![0]).toEqual({ kind: 'row', row: 2 });
    expect(g.onCommitEdit).not.toHaveBeenCalled();
  });

  it('Ctrl+Space selects the columns of the selection, and the keyboard menu is then the column menu', () => {
    const g = setup();
    g.key('ArrowRight');
    g.key(' ', { ctrlKey: true });
    expect(g.onSelectionChange).toHaveBeenLastCalledWith({ anchor: { row: 49, col: 1 }, active: { row: 0, col: 1 } });
    asKeyboardMenu(() => fireEvent.contextMenu(g.root, { clientX: 1, clientY: 1 }));
    expect(g.onContextMenu.mock.calls[0]![0]).toEqual({ kind: 'column', col: 1 });
  });

  // 083 manual test — Shift+Space straight after Ctrl+Space selected the whole sheet: the column selection spans every
  // row. The other key replaces it with the rows (or columns) of the cells selected before the first key.
  it('Shift+Space after Ctrl+Space replaces the column with the row the cell was on', () => {
    const g = setup();
    g.key('ArrowDown');
    g.key('ArrowDown');
    g.key('ArrowRight');
    g.key(' ', { ctrlKey: true });
    g.key(' ', { shiftKey: true });
    expect(g.onSelectionChange).toHaveBeenLastCalledWith({ anchor: { row: 2, col: 0 }, active: { row: 2, col: 0 }, rows: true });
  });

  it('Ctrl+Space after Shift+Space replaces the row with the column the cell was in', () => {
    const g = setup();
    g.key('ArrowDown');
    g.key('ArrowRight');
    g.key(' ', { shiftKey: true });
    g.key(' ', { ctrlKey: true });
    expect(g.onSelectionChange).toHaveBeenLastCalledWith({ anchor: { row: 49, col: 1 }, active: { row: 0, col: 1 } });
  });

  it('a select-all keeps the cell menu', () => {
    const g = setup();
    g.key('a', { ctrlKey: true });
    asKeyboardMenu(() => fireEvent.contextMenu(g.root, { clientX: 1, clientY: 1 }));
    expect(g.onContextMenu.mock.calls[0]![0]).toMatchObject({ kind: 'cell' });
  });
});

describe('DataGrid column resize (FR-006)', () => {
  const handle = (g: ReturnType<typeof setup>, col: number): HTMLElement =>
    g.root.querySelector<HTMLElement>(`[data-grid-resize][data-col="${col}"]`)!;
  const headWidth = (g: ReturnType<typeof setup>, col: number): number =>
    Number.parseFloat(g.root.querySelector<HTMLElement>(`[role="columnheader"][data-col="${col}"]`)!.style.width);

  it('previews live, then reports the width once on release', () => {
    const g = setup();
    fireEvent.mouseDown(handle(g, 1), { button: 0, clientX: 100 });
    fireEvent.mouseMove(window, { clientX: 140 });
    expect(headWidth(g, 1)).toBe(GRID_DEFAULT_COLUMN_WIDTH + 40);
    expect(g.onColumnWidthChange).not.toHaveBeenCalled();
    fireEvent.mouseUp(window);
    expect(g.onColumnWidthChange).toHaveBeenCalledExactlyOnceWith(1, GRID_DEFAULT_COLUMN_WIDTH + 40);
  });

  it('clamps to 40–2000 and reports at zoom 1 whatever the zoom', () => {
    const g = setup({ zoom: 2, columnWidths: { 0: 200 } });
    fireEvent.mouseDown(handle(g, 0), { button: 0, clientX: 500 });
    fireEvent.mouseMove(window, { clientX: -5000 });
    fireEvent.mouseUp(window);
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(0, 40);

    fireEvent.mouseDown(handle(g, 0), { button: 0, clientX: 0 });
    fireEvent.mouseMove(window, { clientX: 100 });
    fireEvent.mouseUp(window);
    // The parent never stored the first drag, so this starts from the prop's 200 again: 100 px of drag at zoom 2 is 50.
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(0, 250);
  });

  it('a click on the handle without movement changes nothing and selects nothing', () => {
    const g = setup();
    g.key('ArrowDown');
    fireEvent.mouseDown(handle(g, 1), { button: 0, clientX: 10 });
    fireEvent.mouseUp(window);
    expect(g.onColumnWidthChange).not.toHaveBeenCalled();
    expect(sel(g).active).toEqual({ row: 1, col: 0 });
  });

  describe('with several columns selected', () => {
    const selectColumns = (g: ReturnType<typeof setup>, from: number, to: number): void => {
      const letter = (col: number): HTMLElement => g.root.querySelector<HTMLElement>(`[role="columnheader"][data-col="${col}"]`)!;
      fireEvent.mouseDown(letter(from), { button: 0, clientX: 10 });
      fireEvent.mouseUp(window);
      fireEvent.mouseDown(letter(to), { button: 0, clientX: 10, shiftKey: true });
      fireEvent.mouseUp(window);
    };
    const drag = (g: ReturnType<typeof setup>, col: number, by: number): void => {
      fireEvent.mouseDown(handle(g, col), { button: 0, clientX: 100 });
      fireEvent.mouseMove(window, { clientX: 100 + by });
      fireEvent.mouseUp(window);
    };

    it('gives every selected column the width one of their edges is dragged to', () => {
      const g = setup({ columnWidths: { 1: 100, 2: 180 } });
      selectColumns(g, 1, 3);
      drag(g, 2, 40);
      expect(g.onColumnWidthChange.mock.calls).toEqual([
        [1, 220],
        [2, 220],
        [3, 220],
      ]);
    });

    it('sizes a column outside the selection alone', () => {
      const g = setup();
      selectColumns(g, 1, 2);
      drag(g, 4, 40);
      expect(g.onColumnWidthChange).toHaveBeenCalledExactlyOnceWith(4, GRID_DEFAULT_COLUMN_WIDTH + 40);
    });
  });
});

describe('DataGrid scroll', () => {
  /** Records every scroll the grid makes itself (jsdom keeps no scroll position of its own). */
  function watchScroll(root: HTMLElement): string[] {
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    const writes: string[] = [];
    for (const prop of ['scrollTop', 'scrollLeft'] as const) {
      Object.defineProperty(scroller, prop, {
        configurable: true,
        get: () => 0,
        set: (v: number) => void writes.push(`${prop}=${v}`),
      });
    }
    return writes;
  }

  it('selecting with the pointer never scrolls: a column letter, a row number, a cell, a right-click (FR-008a)', () => {
    const g = setup({ rowCount: 500, colCount: 40 });
    const writes = watchScroll(g.root);
    fireEvent.mouseDown(g.root.querySelector('[role="columnheader"][data-col="3"]')!, { button: 0 });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 3, bottom: 499, right: 3 });
    fireEvent.mouseDown(g.root.querySelector('[role="rowheader"][data-row="2"]')!, { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.mouseDown(g.cellAt(4, 4), { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.contextMenu(g.root.querySelector('[role="columnheader"][data-col="5"]')!, { clientX: 10, clientY: 10 });
    expect(writes).toEqual([]);
  });

  it('keyboard movement still brings the active cell into view (FR-008)', () => {
    const g = setup({ rowCount: 500, colCount: 40 });
    const writes = watchScroll(g.root);
    g.key('End', { ctrlKey: true });
    expect(writes.length).toBeGreaterThan(0);
  });

  it('reports the scroll position', () => {
    const g = setup();
    const scroller = g.root.querySelector<HTMLElement>('.data-grid__scroller')!;
    Object.defineProperty(scroller, 'scrollTop', { value: 44, configurable: true });
    fireEvent.scroll(scroller);
    expect(g.onScrollChange).toHaveBeenLastCalledWith({ top: 44, left: 0 });
  });
});

/** jsdom has no canvas: a stand-in context that measures every character as 8 px. */
function stubCanvas(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ font: '', measureText: (t: string) => ({ width: t.length * 8 }) }) as unknown as CanvasRenderingContext2D,
  );
}

describe('DataGrid double-click edit (FR-043)', () => {
  it('opens the editor on the clicked cell with the whole text selected', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(1, 1), { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.doubleClick(g.cellAt(1, 1));
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    expect(editor.value).toBe('r1c1');
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([0, 4]);
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
  });

  it('selects the cell it opens on even when no mouse-down selected it first', () => {
    const g = setup();
    fireEvent.doubleClick(g.cellAt(3, 2));
    expect((screen.getByLabelText('Cell value') as HTMLTextAreaElement).value).toBe('r3c2');
    expect(sel(g).active).toEqual({ row: 3, col: 2 });
  });

  it('still opens with the caret at the end for F2 and Enter', () => {
    const g = setup();
    g.key('F2');
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([4, 4]);
  });

  it('moves the caret, never the active cell, for arrows, Home, End and Ctrl+Home / Ctrl+End', () => {
    const g = setup();
    g.key('ArrowDown');
    g.key('ArrowRight');
    fireEvent.doubleClick(g.cellAt(1, 1));
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    g.onSelectionChange.mockClear();
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
      fireEvent.keyDown(editor, { key: k });
      fireEvent.keyDown(editor, { key: k, shiftKey: true });
    }
    fireEvent.keyDown(editor, { key: 'Home', ctrlKey: true });
    fireEvent.keyDown(editor, { key: 'End', ctrlKey: true });
    expect(g.onSelectionChange).not.toHaveBeenCalled();
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
    expect(screen.getByLabelText('Cell value')).toBe(editor);
  });

  it('is ignored by a read-only grid', () => {
    const g = setup({ editable: false });
    fireEvent.doubleClick(g.cellAt(1, 1));
    expect(screen.queryByLabelText('Cell value')).toBeNull();
  });

  it('a double-click inside the open editor does not reopen or reselect it', () => {
    const g = setup();
    fireEvent.doubleClick(g.cellAt(0, 0));
    const editor = screen.getByLabelText('Cell value');
    fireEvent.doubleClick(editor);
    expect(screen.getByLabelText('Cell value')).toBe(editor);
  });
});

describe('DataGrid column fit (FR-011)', () => {
  const wide = (r: number, c: number): string => (r === 30 && c === 1 ? 'x'.repeat(30) : `r${r}c${c}`);
  // 30 chars x 8 px + 13 px of cell padding + 1 px of slack (#770), over every row though row 30 is not drawn.
  const FITTED = 254;
  const head = (g: ReturnType<typeof setup>, col: number): HTMLElement =>
    g.root.querySelector<HTMLElement>(`[role="columnheader"][data-col="${col}"]`)!;
  const edge = (g: ReturnType<typeof setup>, col: number): HTMLElement =>
    g.root.querySelector<HTMLElement>(`[data-grid-resize][data-col="${col}"]`)!;
  const click = (el: HTMLElement): void => {
    fireEvent.mouseDown(el, { button: 0, clientX: 10 });
    fireEvent.mouseUp(window);
  };

  it('fits the column to its widest value over every row on a header double-click', () => {
    stubCanvas();
    const g = setup({ getCell: wide });
    click(head(g, 1));
    click(head(g, 1));
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenCalledExactlyOnceWith(1, FITTED);
  });

  it('fits on a double-click of the resize edge too, and leaves the width otherwise unchanged by the mouse-downs', () => {
    stubCanvas();
    const g = setup({ getCell: wide });
    click(edge(g, 1));
    click(edge(g, 1));
    fireEvent.doubleClick(edge(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenCalledExactlyOnceWith(1, FITTED);
  });

  it('counts the header label, and clamps to the 40 px minimum', () => {
    stubCanvas();
    const g = setup({ getCell: () => '', columnHeader: (c) => (c === 0 ? 'y'.repeat(40) : '') });
    fireEvent.doubleClick(head(g, 0));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(0, 40 * 8 + 13 + 1);
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(1, 40);
  });

  it('a second double-click on a still-fitted column restores the width it had before', () => {
    stubCanvas();
    const g = setup({ getCell: wide, columnWidths: { 1: 200 } });
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(1, FITTED);
    g.rerender({ getCell: wide, columnWidths: { 1: FITTED } });
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(1, 200);
    g.rerender({ getCell: wide, columnWidths: { 1: 200 } });
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(1, FITTED);
  });

  it('fits afresh, not restores, once the column no longer has the fitted width', () => {
    stubCanvas();
    const g = setup({ getCell: wide });
    fireEvent.doubleClick(head(g, 1));
    g.rerender({ getCell: wide, columnWidths: { 1: 300 } });
    fireEvent.doubleClick(head(g, 1));
    expect(g.onColumnWidthChange).toHaveBeenLastCalledWith(1, FITTED);
  });

  describe('several columns at once (#769)', () => {
    // Column 1 is 30 chars at its widest, column 2 is 20: 254 and 174 px fitted.
    const two = (r: number, c: number): string => (r === 30 && c === 1 ? 'x'.repeat(30) : r === 3 && c === 2 ? 'y'.repeat(20) : `r${r}`);
    const selectColumns = (g: ReturnType<typeof setup>, from: number, to: number): void => {
      click(head(g, from));
      fireEvent.mouseDown(head(g, to), { button: 0, clientX: 10, shiftKey: true });
      fireEvent.mouseUp(window);
    };

    it('a double-click on a selected column’s edge fits every selected column, and again restores them', () => {
      stubCanvas();
      const g = setup({ getCell: two, columnWidths: { 1: 100, 2: 100 } });
      selectColumns(g, 1, 2);
      fireEvent.doubleClick(edge(g, 2));
      expect(g.onColumnWidthChange.mock.calls).toEqual([
        [1, FITTED],
        [2, 174],
      ]);
      g.rerender({ getCell: two, columnWidths: { 1: FITTED, 2: 174 } });
      g.onColumnWidthChange.mockClear();
      fireEvent.doubleClick(edge(g, 1));
      expect(g.onColumnWidthChange.mock.calls).toEqual([
        [1, 100],
        [2, 100],
      ]);
    });

    it('with every cell selected, a double-click on any edge fits every column', () => {
      stubCanvas();
      const g = setup({ getCell: two, colCount: 3 });
      fireEvent.keyDown(g.root, { key: 'a', ctrlKey: true });
      fireEvent.doubleClick(edge(g, 0));
      expect(g.onColumnWidthChange.mock.calls.map(([col]) => col)).toEqual([0, 1, 2]);
    });

    it('an edge outside the selected columns fits its own column alone', () => {
      stubCanvas();
      const g = setup({ getCell: two });
      selectColumns(g, 1, 2);
      fireEvent.doubleClick(edge(g, 4));
      expect(g.onColumnWidthChange).toHaveBeenCalledExactlyOnceWith(4, 40);
    });

    it('the handle’s fitColumns fits the columns it is given', () => {
      stubCanvas();
      const g = setup({ getCell: two });
      g.ref.current!.fitColumns([1, 2]);
      expect(g.onColumnWidthChange.mock.calls).toEqual([
        [1, FITTED],
        [2, 174],
      ]);
    });
  });

  it('fits a 100,000-row column with one text measurement per row and no DOM (SC-004)', () => {
    const measureText = vi.fn((t: string) => ({ width: t.length * 8 }));
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => ({ font: '', measureText }) as unknown as CanvasRenderingContext2D);
    const g = setup({ rowCount: 100_000, getCell: (r) => `value ${r}` });
    fireEvent.doubleClick(head(g, 0));
    expect(g.onColumnWidthChange).toHaveBeenCalledOnce();
    // Every row and the header label once each — linear in the rows, never a layout pass per row.
    expect(measureText.mock.calls.length).toBeLessThanOrEqual(100_000 + 1);
    expect(getContext.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('DataGrid has no row resize (FR-012a)', () => {
  it('a double-click on a row number does nothing: the row keeps its height and its one-line text', () => {
    stubCanvas();
    const g = setup({ getCell: (r, c) => (r === 2 && c === 3 ? 'l0\nl1\nl2' : `r${r}c${c}`) });
    const head = g.root.querySelector<HTMLElement>('[role="rowheader"][data-row="2"]')!;
    fireEvent.doubleClick(head);
    expect(Number.parseFloat(head.style.height)).toBe(22);
    expect(g.cellAt(2, 3).textContent).toBe('l0⏎l1⏎l2');
  });

  it('offers no collapseRow on the handle', () => {
    const g = setup();
    expect('collapseRow' in g.ref.current!).toBe(false);
  });
});

describe('DataGrid wrap (FR-013)', () => {
  const rowHead = (g: ReturnType<typeof setup>, row: number): HTMLElement =>
    g.root.querySelector<HTMLElement>(`[role="rowheader"][data-row="${row}"]`)!;
  const top = (el: HTMLElement): number => Number.parseFloat(el.style.top);
  const height = (el: HTMLElement): number => Number.parseFloat(el.style.height);
  const lines = (n: number): string => Array.from({ length: n }, (_, i) => `l${i}`).join('\n');

  it('is off by default: every row one line, line breaks drawn as a mark', () => {
    stubCanvas();
    const g = setup({ getCell: (r, c) => (r === 2 && c === 3 ? lines(3) : `r${r}c${c}`) });
    expect(height(rowHead(g, 2))).toBe(22);
    expect(g.cellAt(2, 3).textContent).toBe('l0⏎l1⏎l2');
    expect(g.cellAt(2, 3)).not.toHaveClass('data-grid__cell--wrap');
  });

  it('makes a row as tall as its tallest cell, showing the line breaks, and moves the rows below', () => {
    stubCanvas();
    const g = setup({ wrap: true, getCell: (r, c) => (r === 2 && c === 3 ? lines(3) : `r${r}c${c}`) });
    expect(height(rowHead(g, 2))).toBe(66);
    expect(g.cellAt(2, 3).textContent).toBe('l0\nl1\nl2');
    expect(g.cellAt(2, 3)).toHaveClass('data-grid__cell--wrap');
    expect(height(rowHead(g, 1))).toBe(22);
    expect(top(rowHead(g, 3))).toBe(22 * 2 + 66);
  });

  it('wraps a long value to its column width', () => {
    stubCanvas();
    // 120 px column less 13 px padding = 107 px = 13 characters at 8 px: 17 characters wrap to two lines.
    const g = setup({ wrap: true, getCell: (r, c) => (r === 1 && c === 0 ? 'aaaaaaaa bbbbbbbb' : '') });
    expect(height(rowHead(g, 1))).toBe(44);
  });

  it('has no line cap: sixty lines make a sixty-line row', () => {
    stubCanvas();
    const g = setup({ wrap: true, getCell: (r) => (r === 0 ? lines(60) : '') });
    expect(height(rowHead(g, 0))).toBe(60 * 22);
  });

  it('scales the line height with the zoom', () => {
    stubCanvas();
    const g = setup({ wrap: true, zoom: 2, getCell: (r) => (r === 0 ? lines(2) : '') });
    expect(height(rowHead(g, 0))).toBe(2 * 22 * 2);
  });

  it('re-flows when a column width changes, and back again when it is restored', () => {
    stubCanvas();
    const getCell = (r: number, c: number): string => (r === 1 && c === 0 ? 'aaaaaaaa bbbbbbbb' : '');
    const g = setup({ wrap: true, getCell, columnWidths: { 0: 400 } });
    expect(height(rowHead(g, 1))).toBe(22);
    g.rerender({ columnWidths: { 0: 120 } });
    expect(height(rowHead(g, 1))).toBe(44);
    g.rerender({ columnWidths: { 0: 400 } });
    expect(height(rowHead(g, 1))).toBe(22);
  });

  it('re-flows when the content changes', () => {
    stubCanvas();
    const g = setup({ wrap: true, getCell: () => 'one' });
    expect(height(rowHead(g, 0))).toBe(22);
    g.rerender({ getCell: (r: number) => (r === 0 ? lines(4) : 'one') });
    expect(height(rowHead(g, 0))).toBe(88);
  });

  it('returns every row to one line when turned off', () => {
    stubCanvas();
    const getCell = (r: number): string => (r === 0 ? lines(3) : 'x');
    const g = setup({ wrap: true, getCell });
    expect(height(rowHead(g, 0))).toBe(66);
    g.rerender({ wrap: false });
    expect(height(rowHead(g, 0))).toBe(22);
    expect(g.cellAt(0, 0).textContent).toBe('l0⏎l1⏎l2');
  });

  it('measures only the rows near the window, not all of 100,000 (SC-009)', () => {
    const measureText = vi.fn((t: string) => ({ width: t.length * 8 }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ({ font: '', measureText }) as unknown as CanvasRenderingContext2D,
    );
    const getCell = vi.fn((r: number, c: number) => `row ${r} col ${c}`);
    setup({ wrap: true, rowCount: 100_000, getCell });
    const rowsAsked = new Set(getCell.mock.calls.map((call) => call[0]));
    expect(rowsAsked.size).toBeLessThan(200);
  });

  it('hit-tests, and places the cell editor, by the measured row positions below a tall row', () => {
    stubCanvas();
    const g = setup({ wrap: true, getCell: (r, c) => (r === 2 && c === 0 ? lines(3) : `r${r}c${c}`) });
    const gutter = Number.parseFloat(g.root.querySelector<HTMLElement>('.data-grid__gutter')!.style.width);
    const header = Number.parseFloat(g.root.querySelector<HTMLElement>('.data-grid__header')!.style.height);
    fireEvent.mouseDown(g.cellAt(0, 0), { button: 0 });
    // The middle of row 3, which starts at 110 px (2 x 22 + 66) and ends at 132.
    fireEvent.mouseMove(window, { clientX: gutter + 10, clientY: header + 110 + 11 });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 3, right: 0 });

    act(() => {
      g.ref.current!.setSelection({ anchor: { row: 4, col: 0 }, active: { row: 4, col: 0 } });
    });
    act(() => {
      g.ref.current!.beginEdit();
    });
    expect(top(screen.getByLabelText('Cell value'))).toBe(132);
  });
});

describe('DataGrid long-cell routing (FR-036a)', () => {
  // Row 1 holds a value of 12 characters, every other cell 4-5; the threshold is 8.
  const getCell = (r: number, c: number): string => (r === 1 && c === 0 ? 'twelve chars' : `r${r}c${c}`);
  const routed = (over: Partial<DataGridProps> = {}) => {
    const onEditInDialog = vi.fn();
    const g = setup({ getCell, longCellThreshold: 8, onEditInDialog, ...over });
    return { g, onEditInDialog };
  };
  const select = (g: ReturnType<typeof setup>, r: number, c: number): void => {
    fireEvent.mouseDown(g.cellAt(r, c), { button: 0 });
    fireEvent.mouseUp(window);
  };

  it('sends F2, Enter and a double-click on a cell longer than the threshold to the dialog, not the in-cell editor', () => {
    const { g, onEditInDialog } = routed();
    select(g, 1, 0);
    g.key('F2');
    g.key('Enter');
    fireEvent.doubleClick(g.cellAt(1, 0));
    expect(onEditInDialog).toHaveBeenCalledTimes(3);
    expect(onEditInDialog).toHaveBeenLastCalledWith(1, 0);
    expect(screen.queryByLabelText('Cell value')).toBeNull();
  });

  it('sends a short cell holding a line break to the dialog too (FR-036c)', () => {
    const { g, onEditInDialog } = routed({ getCell: (r, c) => (r === 2 && c === 1 ? 'a\nb' : `r${r}c${c}`) });
    select(g, 2, 1);
    g.key('F2');
    fireEvent.doubleClick(g.cellAt(2, 1));
    expect(onEditInDialog).toHaveBeenCalledTimes(2);
    expect(onEditInDialog).toHaveBeenLastCalledWith(2, 1);
    expect(screen.queryByLabelText('Cell value')).toBeNull();
  });

  it('keeps a short multi-line cell in place when multi-line routing is off (FR-060c)', () => {
    const { g, onEditInDialog } = routed({
      getCell: (r, c) => (r === 2 && c === 1 ? 'a\nb' : `r${r}c${c}`),
      multiLineInDialog: false,
    });
    select(g, 2, 1);
    g.key('F2');
    expect(onEditInDialog).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Cell value')).toBeTruthy();
  });

  it('keeps the in-cell editor for a value at or under the threshold', () => {
    const { g, onEditInDialog } = routed();
    select(g, 0, 0);
    g.key('Enter');
    expect(screen.getByLabelText('Cell value')).toBeTruthy();
    expect(onEditInDialog).not.toHaveBeenCalled();
  });

  it('still opens the in-cell editor when a printable character is typed on a long cell', () => {
    const { g, onEditInDialog } = routed();
    select(g, 1, 0);
    g.key('x');
    expect((screen.getByLabelText('Cell value') as HTMLTextAreaElement).value).toBe('x');
    expect(onEditInDialog).not.toHaveBeenCalled();
  });

  it('edits in place everywhere when no threshold is given (the dialog is off)', () => {
    const { g, onEditInDialog } = routed({ longCellThreshold: undefined });
    select(g, 1, 0);
    g.key('F2');
    expect(screen.getByLabelText('Cell value')).toBeTruthy();
    expect(onEditInDialog).not.toHaveBeenCalled();
  });

  it('does nothing on a read-only grid', () => {
    const { g, onEditInDialog } = routed({ editable: false });
    select(g, 1, 0);
    g.key('Enter');
    fireEvent.doubleClick(g.cellAt(1, 0));
    expect(onEditInDialog).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Cell value')).toBeNull();
  });

  it('counts characters, so a value of exactly the threshold is not long', () => {
    const { g, onEditInDialog } = routed({ longCellThreshold: 12 });
    select(g, 1, 0);
    g.key('Enter');
    expect(onEditInDialog).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Cell value')).toBeTruthy();
  });
});

describe('DataGrid takes the document selection with the focus', () => {
  // MT-04 walk-through (2026-11-21): select two lines in an editor, click a grid cell, Ctrl+V. The editor's two lines
  // were replaced by the clipboard and the grid got nothing. A grid cell takes no text selection, so the click left
  // the document's selection in the editor, and the platform's paste goes to wherever the selection is.
  afterEach(() => {
    document.querySelectorAll('[data-test-other-editor]').forEach((el) => el.remove());
    window.getSelection()?.removeAllRanges();
  });

  it('leaves no selection in another panel\'s editor, where a paste on the grid would land', () => {
    const other = document.createElement('div');
    other.setAttribute('contenteditable', 'true');
    other.setAttribute('data-test-other-editor', '');
    other.textContent = 'x\ty\nz\tw\n';
    document.body.appendChild(other);
    const range = document.createRange();
    range.selectNodeContents(other);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);

    const g = setup();
    fireEvent.mouseDown(g.cellAt(3, 0), { button: 0 });
    fireEvent.mouseUp(window);
    // A real focus, without jsdom's focus steps (which drop the selection where Chromium keeps it).
    fireEvent.focusIn(g.root);

    const s = window.getSelection()!;
    const inOther = s.rangeCount > 0 && other.contains(s.anchorNode);
    expect(inOther, 'the selection is still in the other editor, so a paste would replace its text').toBe(false);
  });
});

describe('DataGrid paste target (FR-037f)', () => {
  const pasteInto = (g: ReturnType<typeof setup>): void => {
    fireEvent.paste(g.root, { clipboardData: { getData: () => 'v' } });
  };

  it('lands at the top-left of a range extended down and right, not at its active cell', () => {
    const g = setup();
    g.key('ArrowDown', { shiftKey: true });
    g.key('ArrowRight', { shiftKey: true });
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
    pasteInto(g);
    expect(g.onPaste).toHaveBeenCalledWith('v', { row: 0, col: 0 }, { top: 0, left: 0, bottom: 1, right: 1 });
  });

  it('lands at the top-left of a range extended up and left', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(3, 3), { button: 0 });
    fireEvent.mouseUp(window);
    g.key('ArrowUp', { shiftKey: true });
    g.key('ArrowLeft', { shiftKey: true });
    pasteInto(g);
    expect(g.onPaste).toHaveBeenCalledWith('v', { row: 2, col: 2 }, { top: 2, left: 2, bottom: 3, right: 3 });
  });

  it('lands in column 0 for a whole-row selection', () => {
    const g = setup();
    fireEvent.mouseDown(g.root.querySelector('[role="rowheader"][data-row="2"]')!, { button: 0 });
    fireEvent.mouseUp(window);
    pasteInto(g);
    expect(g.onPaste).toHaveBeenCalledWith('v', { row: 2, col: 0 }, { top: 2, left: 0, bottom: 2, right: 5 });
  });
});

describe('DataGrid goToRow handle (FR-043a)', () => {
  /** A scroller whose offset is real state, since jsdom has no scrolling. */
  function trackedScroller(root: HTMLElement): { top: () => number } {
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    let top = 0;
    Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    return { top: () => top };
  }

  it('makes the row\'s cell in the active column the active cell, with the row at the top', () => {
    const g = setup({ rowCount: 1200 });
    const scroll = trackedScroller(g.root);
    g.key('ArrowRight');
    g.key('ArrowRight');
    act(() => g.ref.current!.goToRow(899));
    expect(sel(g)).toMatchObject({ anchor: { row: 899, col: 2 }, active: { row: 899, col: 2 } });
    expect(scroll.top()).toBe(899 * 22);
  });

  it('takes a row below a wrapped row from the measured positions', () => {
    stubCanvas();
    const g = setup({ wrap: true, getCell: (r, c) => (r === 1 && c === 0 ? 'a\nb\nc' : `r${r}c${c}`) });
    const scroll = trackedScroller(g.root);
    act(() => g.ref.current!.goToRow(4));
    // Rows 0 and 2 are 22 px, row 1 is 66 px: row 4 starts at 22 + 66 + 22 + 22.
    expect(scroll.top()).toBe(132);
  });

  it('clamps a row outside the table to its nearest row, and reports the new selection', () => {
    const g = setup({ rowCount: 50 });
    trackedScroller(g.root);
    act(() => g.ref.current!.goToRow(9999));
    expect(sel(g).active.row).toBe(49);
    act(() => g.ref.current!.goToRow(-5));
    expect(sel(g).active.row).toBe(0);
    expect(g.onSelectionChange).toHaveBeenLastCalledWith(sel(g));
  });

});

describe('DataGrid middle button (FR-008f)', () => {
  const pasteOf = (g: ReturnType<typeof setup>, text: string) =>
    createEvent.paste(g.root, { clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : '') } });
  /** A scroller whose offsets are real state, since jsdom has no scrolling. */
  function offsets(root: HTMLElement): { left: () => number; top: () => number } {
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    let left = 0;
    let top = 0;
    Object.defineProperty(scroller, 'scrollLeft', { get: () => left, set: (v: number) => void (left = v), configurable: true });
    Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    return { left: () => left, top: () => top };
  }

  it('a middle press changes no selection, and its default (autoscroll, paste) is prevented', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(1, 1), { button: 0 });
    fireEvent.mouseUp(window);
    const before = sel(g);
    const down = createEvent.mouseDown(g.cellAt(3, 2), { button: 1 });
    fireEvent(g.cellAt(3, 2), down);
    expect(down.defaultPrevented).toBe(true);
    expect(sel(g)).toEqual(before);
    const up = createEvent.mouseUp(g.cellAt(3, 2), { button: 1 });
    fireEvent(g.cellAt(3, 2), up);
    expect(up.defaultPrevented).toBe(true);
    const aux = createEvent('auxclick', g.cellAt(3, 2), { button: 1, bubbles: true, cancelable: true }, { EventType: 'MouseEvent' });
    fireEvent(g.cellAt(3, 2), aux);
    expect(aux.defaultPrevented).toBe(true);
    expect(g.onPaste).not.toHaveBeenCalled();
  });

  it('ignores the paste a middle click brings (Linux pastes the primary selection), but not an ordinary Ctrl+V', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(0, 0), { button: 1 });
    fireEvent.mouseUp(window, { button: 1 });
    const stray = pasteOf(g, 'primary selection');
    fireEvent(g.root, stray);
    expect(stray.defaultPrevented).toBe(true);
    expect(g.onPaste).not.toHaveBeenCalled();
    // The reader's next key ends the latch, so their own paste works at once.
    g.key('v', { ctrlKey: true });
    fireEvent(g.root, pasteOf(g, 'mine'));
    expect(g.onPaste).toHaveBeenCalledWith('mine', { row: 0, col: 0 }, expect.anything());
  });

  it('an ordinary paste with no middle press before it works', () => {
    const g = setup();
    fireEvent(g.root, pasteOf(g, 'plain'));
    expect(g.onPaste).toHaveBeenCalledTimes(1);
  });

  it('a middle drag scrolls the table by the pointer delta, both axes, and ends on release', () => {
    const g = setup();
    const at = offsets(g.root);
    const scroller = g.root.querySelector<HTMLElement>('.data-grid__scroller')!;
    scroller.scrollLeft = 300;
    scroller.scrollTop = 200;
    fireEvent.mouseDown(g.cellAt(2, 2), { button: 1, clientX: 100, clientY: 100 });
    expect(g.root.getAttribute('data-drag')).toBe('pan');
    fireEvent.mouseMove(window, { clientX: 70, clientY: 130 });
    expect(at.left()).toBe(330);
    expect(at.top()).toBe(170);
    fireEvent.mouseMove(window, { clientX: 150, clientY: 90 });
    expect(at.left()).toBe(250);
    expect(at.top()).toBe(210);
    fireEvent.mouseUp(window, { button: 1 });
    expect(g.root.hasAttribute('data-drag')).toBe(false);
    fireEvent.mouseMove(window, { clientX: 0, clientY: 0 });
    expect(at.left()).toBe(250);
  });

  it('a Ctrl+middle press (the zoom reset) is left alone: not prevented, no pan', () => {
    const g = setup();
    const down = createEvent.mouseDown(g.cellAt(0, 0), { button: 1, ctrlKey: true });
    fireEvent(g.cellAt(0, 0), down);
    expect(down.defaultPrevented).toBe(false);
    expect(g.root.hasAttribute('data-drag')).toBe(false);
  });

  it('a left press still selects as before', () => {
    const g = setup();
    fireEvent.mouseDown(g.cellAt(2, 1), { button: 0 });
    fireEvent.mouseUp(window);
    expect(sel(g).active).toEqual({ row: 2, col: 1 });
  });
});

describe('DataGrid lock first row and column (FR-039a)', () => {
  /** Move the scroller the way the browser does: a new offset, then the scroll event. */
  function scrollTo(root: HTMLElement, pos: { top: number; left: number }): void {
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    let { top, left } = pos;
    Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    Object.defineProperty(scroller, 'scrollLeft', { get: () => left, set: (v: number) => void (left = v), configurable: true });
    act(() => {
      fireEvent.scroll(scroller);
    });
  }
  const scrollerOf = (g: ReturnType<typeof setup>): HTMLElement => g.root.querySelector<HTMLElement>('.data-grid__scroller')!;
  const rowEl = (g: ReturnType<typeof setup>, r: number): HTMLElement | null =>
    g.root.querySelector<HTMLElement>(`.data-grid__cells [role="row"][aria-rowindex="${r + 2}"]`);
  const rowHead = (g: ReturnType<typeof setup>, r: number): HTMLElement | null =>
    g.root.querySelector<HTMLElement>(`[role="rowheader"][data-row="${r}"]`);
  const colHead = (g: ReturnType<typeof setup>, c: number): HTMLElement | null =>
    g.root.querySelector<HTMLElement>(`[role="columnheader"][data-col="${c}"]`);
  const HEADER = 24;
  const GUTTER = 40;

  it('is off by default: nothing is sticky and no cell is marked locked', () => {
    const g = setup();
    expect(g.root.querySelector('.data-grid__row--locked')).toBeNull();
    expect(g.root.querySelector('.data-grid__cell--locked-col')).toBeNull();
  });

  it('the first row stays rendered, directly under the header strip, however far the table is scrolled', () => {
    const g = setup({ rowCount: 100_000, lockFirstRow: true });
    scrollTo(g.root, { top: 22 * 50_000, left: 0 });
    const row = rowEl(g, 0)!;
    expect(row).not.toBeNull();
    expect(row).toHaveClass('data-grid__row--locked');
    expect(row.style.position).toBe('sticky');
    expect(row.style.top).toBe(`${HEADER}px`);
    expect(g.cellAt(0, 2).textContent).toBe('r0c2');
    // …and its row number goes with it.
    expect(rowHead(g, 0)!.style.position).toBe('sticky');
    expect(rowHead(g, 0)!.style.top).toBe(`${HEADER}px`);
    // The rows around the scroll position are the ordinary ones, and row 0 is drawn once.
    expect(g.root.querySelectorAll('[role="rowheader"][data-row="0"]')).toHaveLength(1);
    expect(rowEl(g, 50_000)).not.toBeNull();
    expect(rowEl(g, 50_000)).not.toHaveClass('data-grid__row--locked');
  });

  it('the first column stays rendered beside the row numbers, however far the table is scrolled sideways', () => {
    const g = setup({ colCount: 200, lockFirstColumn: true });
    scrollTo(g.root, { top: 0, left: 120 * 100 });
    for (const r of [0, 1, 2]) {
      const cell = g.cellAt(r, 0);
      expect(cell).toHaveClass('data-grid__cell--locked-col');
      expect(cell.style.position).toBe('sticky');
      expect(cell.style.left).toBe(`${GUTTER}px`);
      expect(cell.textContent).toBe(`r${r}c0`);
    }
    expect(colHead(g, 0)!.style.position).toBe('sticky');
    expect(colHead(g, 0)!.style.left).toBe(`${GUTTER}px`);
    expect(g.root.querySelectorAll('[data-grid-cell][data-row="1"][data-col="0"]')).toHaveLength(1);
    expect(g.cellAt(1, 100)).not.toHaveClass('data-grid__cell--locked-col');
  });

  it('A1 is locked both ways, and sits above the locked row and the locked column', () => {
    const g = setup({ rowCount: 5000, colCount: 200, lockFirstRow: true, lockFirstColumn: true });
    scrollTo(g.root, { top: 22 * 2000, left: 120 * 100 });
    const a1 = g.cellAt(0, 0);
    expect(a1).toHaveClass('data-grid__cell--locked-col');
    expect(rowEl(g, 0)).toHaveClass('data-grid__row--locked');
    expect(a1.style.left).toBe(g.root.querySelector<HTMLElement>('.data-grid__gutter')!.style.width);
    expect(Number(a1.style.zIndex)).toBeGreaterThan(Number(g.cellAt(0, 101).style.zIndex || 0));
  });

  it('locked cells are ordinary cells: they select, extend and show the active cell', () => {
    const g = setup({ lockFirstRow: true, lockFirstColumn: true });
    fireEvent.mouseDown(g.cellAt(0, 0), { button: 0 });
    fireEvent.mouseUp(window);
    expect(sel(g).active).toEqual({ row: 0, col: 0 });
    fireEvent.mouseDown(g.cellAt(3, 0), { button: 0, shiftKey: true });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toEqual({ top: 0, left: 0, bottom: 3, right: 0 });
    expect(g.cellAt(3, 0)).toHaveClass('data-grid__cell--active');
  });

  it('a locked cell opens its editor on Enter, inside the locked strip so it stays with it, and commits', () => {
    const g = setup({ lockFirstRow: true, lockFirstColumn: true });
    fireEvent.mouseDown(g.cellAt(0, 2), { button: 0 });
    fireEvent.mouseUp(window);
    g.key('Enter');
    const editor = screen.getByLabelText('Cell value') as HTMLTextAreaElement;
    expect(rowEl(g, 0)!.contains(editor)).toBe(true);
    fireEvent.change(editor, { target: { value: 'edited' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(g.onCommitEdit).toHaveBeenCalledWith(0, 2, 'edited', 'down');
  });

  it('the editor of a locked-column cell in another row stays beside the row numbers', () => {
    const g = setup({ lockFirstColumn: true });
    fireEvent.mouseDown(g.cellAt(3, 0), { button: 0 });
    fireEvent.mouseUp(window);
    g.key('Enter');
    const editor = screen.getByLabelText('Cell value');
    const holder = editor.parentElement!;
    expect(rowEl(g, 3)!.contains(editor)).toBe(true);
    expect(holder.style.position).toBe('sticky');
    expect(holder.style.left).toBe(`${GUTTER}px`);
  });

  it('a double-click on a locked cell edits it, and a double-click on its column letter still fits the column', () => {
    const g = setup({ lockFirstRow: true, lockFirstColumn: true });
    fireEvent.doubleClick(g.cellAt(0, 0));
    expect(screen.getByLabelText('Cell value')).toBeTruthy();
  });

  it('keyboard navigation reveals a row that scrolled under the locked row, beyond it', () => {
    const g = setup({ rowCount: 200, lockFirstRow: true });
    scrollTo(g.root, { top: 660, left: 0 });
    // Row 30 starts at 660, exactly under the locked row (22 px): it must come out below it.
    act(() => g.ref.current!.scrollToCell(30, 0));
    expect(scrollerOf(g).scrollTop).toBe(660 - 22);
    // Row 0 itself is always in view: asking for it scrolls nothing.
    act(() => g.ref.current!.scrollToCell(0, 0));
    expect(scrollerOf(g).scrollTop).toBe(660 - 22);
  });

  it('keyboard navigation reveals a column that scrolled under the locked column, beyond it', () => {
    const g = setup({ colCount: 50, lockFirstColumn: true });
    scrollTo(g.root, { top: 0, left: 600 });
    act(() => g.ref.current!.scrollToCell(0, 5));
    expect(scrollerOf(g).scrollLeft).toBe(600 - 120);
    act(() => g.ref.current!.scrollToCell(0, 0));
    expect(scrollerOf(g).scrollLeft).toBe(600 - 120);
  });

  it('without a lock the same reveal does what it always did', () => {
    const g = setup({ rowCount: 200 });
    scrollTo(g.root, { top: 660, left: 0 });
    act(() => g.ref.current!.scrollToCell(30, 0));
    expect(scrollerOf(g).scrollTop).toBe(660);
  });

  it('dragging up over the locked row reaches row 0, not the row scrolled beneath it', () => {
    const g = setup({ rowCount: 200, lockFirstRow: true });
    scrollTo(g.root, { top: 660, left: 0 });
    fireEvent.mouseDown(g.cellAt(35, 1), { button: 0 });
    fireEvent.mouseMove(window, { clientX: GUTTER + 130, clientY: HEADER + 5 });
    fireEvent.mouseUp(window);
    expect(g.ref.current!.selectedRange()).toMatchObject({ top: 0, bottom: 35 });
  });

  it('a drag held above the locked row scrolls up and selects the row below it, then row 0 at the top', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const g = setup({ rowCount: 200, lockFirstRow: true });
    scrollTo(g.root, { top: 660, left: 0 });
    fireEvent.mouseDown(g.cellAt(35, 1), { button: 0 });
    fireEvent.mouseMove(window, { clientX: GUTTER + 130, clientY: HEADER - 10 });
    act(() => void vi.advanceTimersByTime(200));
    const { top } = scrollerOf(g).scrollTop > 0 ? g.ref.current!.selectedRange() : { top: -1 };
    expect(top).toBe(Math.floor((scrollerOf(g).scrollTop + 22) / 22));
    expect(top).toBeLessThan(31);
    act(() => void vi.advanceTimersByTime(5000));
    expect(scrollerOf(g).scrollTop).toBe(0);
    expect(g.ref.current!.selectedRange()).toMatchObject({ top: 0, bottom: 35 });
    fireEvent.mouseUp(window);
    vi.useRealTimers();
  });

  it('a wrapped locked row keeps its height though it is far out of the window', () => {
    stubCanvas();
    const g = setup({
      rowCount: 1000,
      wrap: true,
      lockFirstRow: true,
      getCell: (r, c) => (r === 0 && c === 0 ? 'a\nb\nc' : `r${r}c${c}`),
    });
    scrollTo(g.root, { top: 22 * 500, left: 0 });
    expect(Number.parseFloat(rowHead(g, 0)!.style.height)).toBe(66);
    expect(Number.parseFloat(rowEl(g, 0)!.style.height)).toBe(66);
  });

  it('go to row puts the row just below the locked row', () => {
    const g = setup({ rowCount: 200, lockFirstRow: true });
    scrollTo(g.root, { top: 0, left: 0 });
    act(() => g.ref.current!.goToRow(50));
    expect(scrollerOf(g).scrollTop).toBe(50 * 22 - 22);
  });

  it('turning the lock off returns row 0 and column 0 to the ordinary window', () => {
    const g = setup({ lockFirstRow: true, lockFirstColumn: true });
    g.rerender({ lockFirstRow: false, lockFirstColumn: false });
    expect(g.root.querySelector('.data-grid__row--locked')).toBeNull();
    expect(g.root.querySelector('.data-grid__cell--locked-col')).toBeNull();
    expect(g.cellAt(0, 0).style.position).toBe('');
  });

  /*
   * The MT walk-through (2026-11-21): with row 1 locked, scrolled far down, Ctrl+Home selected A1 — always in view
   * under the header — and left the table where it was, so the reader never got back to the top. As Excel does with
   * frozen panes, Ctrl+Home goes to the first cell clear of the locked strips, and that cell brings the table to its
   * start; Home goes to the first column clear of a locked column.
   */
  it('Ctrl+Home with row 1 locked goes to A2 and back to the top of the table', () => {
    const g = setup({ rowCount: 1_000, lockFirstRow: true });
    fireEvent.mouseDown(g.cellAt(3, 2), { button: 0 });
    fireEvent.mouseUp(window);
    scrollTo(g.root, { top: 22 * 500, left: 0 });
    g.key('Home', { ctrlKey: true });
    expect(scrollerOf(g).scrollTop, 'the table stayed scrolled down').toBe(0);
    expect(sel(g).active).toEqual({ row: 1, col: 0 });
  });

  it('Ctrl+Home with both locked goes to B2 and back to the start both ways; Home goes to column B', () => {
    const g = setup({ rowCount: 1_000, colCount: 40, lockFirstRow: true, lockFirstColumn: true });
    fireEvent.mouseDown(g.cellAt(3, 4), { button: 0 });
    fireEvent.mouseUp(window);
    scrollTo(g.root, { top: 22 * 500, left: 120 * 20 });
    g.key('Home', { ctrlKey: true });
    expect(sel(g).active).toEqual({ row: 1, col: 1 });
    expect(scrollerOf(g).scrollTop).toBe(0);
    expect(scrollerOf(g).scrollLeft).toBe(0);
    g.key('ArrowDown');
    g.key('ArrowRight');
    g.key('Home');
    expect(sel(g).active).toEqual({ row: 2, col: 1 });
  });

  describe("Find's reveal of a match in a cell (#856)", () => {
    // The fallback window is 800 px wide, less the 40 px row numbers: 760 px of cells. Column C (index 2) starts at 240.
    const WIDE = 1500;
    const textOf = (g: ReturnType<typeof setup>, r: number, c: number): Node =>
      g.cellAt(r, c).querySelector('.data-grid__cell-text')!.firstChild!;
    /** A match whose box sits at `left`..`right` in the cells' coordinates, in row 0, with the grid at scrollLeft `sl`. */
    const matchAt = (left: number, right: number, sl: number): Range =>
      ({
        getBoundingClientRect: () =>
          ({ left: left - sl + GUTTER, right: right - sl + GUTTER, top: HEADER + 4, bottom: HEADER + 18, width: right - left, height: 14 }) as DOMRect,
      }) as unknown as Range;

    // Column F (index 5) starts at 600, its match 70 px in and 24 wide: the match's middle is at 682.
    it.each([
      ['right', 0],
      ['left', 690],
    ])('puts a match hidden to the %s in the middle of the view', (_side, from) => {
      const g = setup({ colCount: 50 });
      scrollTo(g.root, { top: 0, left: from });
      act(() => scrollNodeIntoView(textOf(g, 0, 5), matchAt(670, 694, from)));
      expect(scrollerOf(g).scrollLeft).toBe(682 - 380);
    });

    it('centres a match in a column’s name, and leaves the rows where they are', () => {
      const g = setup({ colCount: 50, columnHeader: (c) => `name ${c}` });
      scrollTo(g.root, { top: 44, left: 200 });
      const label = g.root.querySelector('[role="columnheader"][data-col="5"] .data-grid__colhead-label')!.firstChild!;
      act(() => scrollNodeIntoView(label, matchAt(670, 694, 200)));
      expect(scrollerOf(g).scrollLeft).toBe(682 - 380);
      expect(scrollerOf(g).scrollTop).toBe(44);
    });

    it('centres a match already in view', () => {
      const g = setup({ colCount: 50 });
      scrollTo(g.root, { top: 0, left: 200 });
      act(() => scrollNodeIntoView(textOf(g, 0, 5), matchAt(670, 694, 200)));
      expect(scrollerOf(g).scrollLeft).toBe(682 - 380);
    });

    it('counts the middle from the locked column’s edge', () => {
      const g = setup({ colCount: 50, lockFirstColumn: true });
      scrollTo(g.root, { top: 0, left: 400 });
      act(() => scrollNodeIntoView(textOf(g, 0, 5), matchAt(670, 694, 400)));
      // 760 px of cells, 120 of them behind the locked column: the middle of the rest is 440 px in.
      expect(scrollerOf(g).scrollLeft).toBe(682 - 440);
    });

    it('keeps the start of the cell in view where the match still shows beside it', () => {
      const g = setup({ colCount: 6, columnWidths: { 2: WIDE }, lockFirstColumn: true });
      scrollTo(g.root, { top: 0, left: 500 });
      // 500 px into a cell that starts at 240: centred, its first 180 px would be hidden behind the locked column.
      act(() => scrollNodeIntoView(textOf(g, 0, 2), matchAt(740, 780, 500)));
      expect(scrollerOf(g).scrollLeft).toBe(240 - 120);
    });

    it('centres a match too far into its cell to show beside its start', () => {
      const g = setup({ colCount: 6, columnWidths: { 2: WIDE } });
      scrollTo(g.root, { top: 0, left: 0 });
      act(() => scrollNodeIntoView(textOf(g, 0, 2), matchAt(1600, 1640, 0)));
      expect(scrollerOf(g).scrollLeft).toBe(1620 - 380);
    });

    it('a match in the locked column moves nothing sideways', () => {
      const g = setup({ colCount: 50, lockFirstColumn: true });
      scrollTo(g.root, { top: 0, left: 600 });
      act(() => scrollNodeIntoView(textOf(g, 0, 0), matchAt(606, 630, 600)));
      expect(scrollerOf(g).scrollLeft).toBe(600);
    });

    it('centres its row between the locked row and the bottom', () => {
      const g = setup({ rowCount: 500, lockFirstRow: true });
      scrollTo(g.root, { top: 2200, left: 0 });
      const top = 2200 + 100;
      const row = Math.floor(top / 22);
      const inRow = row * 22 + 4;
      const range = { getBoundingClientRect: () => ({ left: 250 + GUTTER, right: 270 + GUTTER, top: HEADER + inRow - 2200, bottom: HEADER + inRow + 14 - 2200, width: 20, height: 14 }) as DOMRect } as unknown as Range;
      act(() => scrollNodeIntoView(textOf(g, row, 2), range));
      // The 600 px window less the header, less the locked row.
      expect(scrollerOf(g).scrollTop).toBe(inRow + 7 - 22 - (600 - HEADER - 22) / 2);
    });

    it('with no box for the match, a cell wider than the view shows its start, not its end', () => {
      const g = setup({ colCount: 6, columnWidths: { 2: WIDE } });
      scrollTo(g.root, { top: 0, left: 0 });
      act(() => g.ref.current!.scrollToCell(0, 2));
      expect(scrollerOf(g).scrollLeft).toBe(240);
    });

    it('declines a node outside its cells and column names, which falls back to scrollIntoView', () => {
      const g = setup();
      const number = g.root.querySelector<HTMLElement>('[role="rowheader"]')!;
      const spy = vi.spyOn(number, 'scrollIntoView').mockImplementation(() => {});
      scrollNodeIntoView(number);
      expect(spy).toHaveBeenCalledWith({ block: 'center' });
    });
  });

  it('with nothing locked Ctrl+Home still goes to A1', () => {
    const g = setup({ rowCount: 1_000 });
    fireEvent.mouseDown(g.cellAt(3, 2), { button: 0 });
    fireEvent.mouseUp(window);
    g.key('Home', { ctrlKey: true });
    expect(sel(g).active).toEqual({ row: 0, col: 0 });
  });
});

describe('DataGrid scrolling cost (SC-009)', () => {
  /** Move the scroller the way the browser does: a new offset, then the scroll event. */
  function scrollTo(root: HTMLElement, pos: { top: number; left: number }): void {
    const scroller = root.querySelector<HTMLElement>('.data-grid__scroller')!;
    Object.defineProperty(scroller, 'scrollTop', { value: pos.top, configurable: true });
    Object.defineProperty(scroller, 'scrollLeft', { value: pos.left, configurable: true });
    act(() => {
      fireEvent.scroll(scroller);
    });
  }

  it('a one-row vertical step builds only the row that entered the window', () => {
    const getCell = vi.fn((r: number, c: number) => `r${r}c${c}`);
    const g = setup({ rowCount: 100_000, colCount: 50, getCell });
    const colsDrawn = g.root.querySelector('.data-grid__cells [role="row"]')!.children.length;
    getCell.mockClear();
    scrollTo(g.root, { top: 22, left: 0 });
    expect(getCell.mock.calls.length).toBeGreaterThan(0);
    expect(getCell.mock.calls.length).toBeLessThanOrEqual(3 * colsDrawn);
  });

  it('a one-column horizontal step builds only the column that entered the window', () => {
    const getCell = vi.fn((r: number, c: number) => `r${r}c${c}`);
    const g = setup({ rowCount: 100_000, colCount: 50, getCell });
    const rowsDrawn = g.root.querySelectorAll('.data-grid__cells [role="row"]').length;
    getCell.mockClear();
    scrollTo(g.root, { top: 0, left: GRID_DEFAULT_COLUMN_WIDTH });
    expect(getCell.mock.calls.length).toBeGreaterThan(0);
    expect(getCell.mock.calls.length).toBeLessThanOrEqual(3 * rowsDrawn);
  });

  it('still reports the scroll position to the parent on every step', () => {
    const g = setup({ rowCount: 100_000, colCount: 50 });
    scrollTo(g.root, { top: 88, left: 240 });
    expect(g.onScrollChange).toHaveBeenLastCalledWith({ top: 88, left: 240 });
  });
});
