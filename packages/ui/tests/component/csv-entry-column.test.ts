/**
 * 081 FR-085 – FR-088 (#791) — the CSV Preview Editor's entry column: one empty, unlettered column after the last
 * one that the document does not hold until a value is written into it. The column twin of the entry row
 * (`csv-entry-row.test.ts`).
 *
 * Layer: component — what the grid draws and which operations it sends. The bridge stands in for main by resolving
 * each grid operation against the current text with the same core resolver main uses, one operation to one history
 * step; the widening rule itself is `csv-edit.test.ts`'s.
 */
import { createElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCsvChanges, resolveGridOperation, type CsvGridOperation } from '@throng/core/csv';
import { CsvBody } from '../../src/renderer/preview/providers/csv/csv-body.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { DataGrid } from '../../src/renderer/grid/data-grid.js';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import { __resetCopiedBlock } from '../../src/renderer/grid/copied-block.js';
import { __resetColumnWidthCache } from '../../src/renderer/preview/providers/csv/column-widths.js';
import { __resetPreviewStore } from '../../src/renderer/preview/preview-store.js';
import { openSubmenu } from './helpers/expand-submenus.js';

const FILE = 'D:/proj/data.csv';

const props = (text: string): PreviewBodyProps => ({
  panelId: 'p1',
  content: { kind: 'text', text },
  filePath: FILE,
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true },
  initialViewState: undefined,
  onViewStateCapture: () => {},
  onFollow: () => {},
  onNotice: () => {},
  onDrawn: () => {},
  onBodyFailure: () => {},
});

const view = (text: string) => createElement(ContextMenuProvider, { children: createElement(CsvBody, props(text)) });

/** A document whose grid edits and undo behave as main's do: one operation, one undo step. */
function mountDocument(initial: string) {
  const history: string[] = [];
  let text = initial;
  const h = render(view(text));
  const show = (next: string): void => {
    text = next;
    h.rerender(view(text));
  };
  const gridEdit = vi.fn(async ({ operation }: { operation: CsvGridOperation }) => {
    const resolved = resolveGridOperation(text, operation);
    if (!('changes' in resolved) || resolved.changes.length === 0) return { ok: false, reason: 'unchanged' };
    history.push(text);
    show(applyCsvChanges(text, resolved.changes));
    return { ok: true, dirty: true };
  });
  const gridUndo = vi.fn(async () => {
    const before = history.pop();
    if (before !== undefined) show(before);
    return { ok: true };
  });
  const clipboard = { write: vi.fn(async () => {}), writeRich: vi.fn(async () => {}), paste: vi.fn(async () => ({ text: '' })) };
  window.throng = {
    preview: { gridEdit, gridUndo, gridRedo: vi.fn(async () => ({ ok: true })), gridSave: vi.fn(async () => ({ ok: true })) },
    clipboard,
  } as unknown as typeof window.throng;
  return { gridEdit, gridUndo, clipboard, text: () => text };
}

const grid = (): HTMLElement => screen.getByTestId('csv-grid-p1');
const colHead = (c: number): HTMLElement | null => document.querySelector<HTMLElement>(`[role="columnheader"][data-col="${c}"]`);
const cellAt = (r: number, c: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`);

function click(row: number, col: number): void {
  fireEvent.mouseDown(cellAt(row, col)!, { button: 0 });
  fireEvent.mouseUp(window);
}

/** Type `value` into cell (row, col): the first character opens the in-cell editor, Enter commits. */
function typeInto(row: number, col: number, value: string): void {
  click(row, col);
  fireEvent.keyDown(grid(), { key: value[0] });
  const editor = screen.getByLabelText('Cell value');
  fireEvent.change(editor, { target: { value } });
  fireEvent.keyDown(editor, { key: 'Enter' });
}

beforeEach(() => {
  const range = Range.prototype as unknown as Record<string, unknown>;
  range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
  range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  __resetCopiedBlock();
  __resetPreviewStore();
  __resetColumnWidthCache();
  delete window.throng;
});

describe('the CSV entry column (#791)', () => {
  it('shows one empty, unlettered column after the last, and writes nothing (FR-085)', () => {
    const doc = mountDocument('a,b,c\n1,2,3\n');
    expect(colHead(2)?.textContent).toBe('C');
    const entry = colHead(3);
    expect(entry).not.toBeNull();
    expect(entry?.textContent).toBe('');
    expect(entry?.getAttribute('data-entry-column')).toBe('');
    expect(cellAt(0, 3)?.textContent).toBe('');
    expect(cellAt(1, 3)?.textContent).toBe('');
    expect(colHead(4)).toBeNull();
    expect(doc.gridEdit).not.toHaveBeenCalled();
  });

  it('writes nothing when the entry column is clicked, tabbed into, moved through or cleared (FR-086)', () => {
    const doc = mountDocument('a,b\n1,2\n');
    click(0, 1);
    fireEvent.keyDown(grid(), { key: 'Tab' });
    expect(cellAt(0, 2)).toHaveClass('data-grid__cell--active');
    fireEvent.keyDown(grid(), { key: 'ArrowDown' });
    fireEvent.keyDown(grid(), { key: 'Delete' });
    fireEvent.keyDown(grid(), { key: 'Home' });
    fireEvent.keyDown(grid(), { key: 'End' });
    expect(cellAt(1, 2)).toHaveClass('data-grid__cell--active');
    fireEvent.mouseDown(colHead(2)!, { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.keyDown(grid(), { key: 'Delete' });
    expect(doc.gridEdit).not.toHaveBeenCalled();
    expect(doc.text()).toBe('a,b\n1,2\n');
  });

  it('adds the column to every row as one edit when a value is typed, and shows a new entry column (FR-087)', async () => {
    const doc = mountDocument('a,b\n1,2\n3,4\n');
    typeInto(1, 2, 'x');
    await waitFor(() => expect(doc.text()).toBe('a,b,\n1,2,x\n3,4,\n'));
    expect(doc.gridEdit).toHaveBeenCalledTimes(1);
    expect(colHead(2)?.textContent).toBe('C');
    expect(colHead(3)?.getAttribute('data-entry-column')).toBe('');
  });

  it('keeps the file\'s delimiter and quotes a value that needs it', async () => {
    const doc = mountDocument('a;b\n1;2\n');
    typeInto(0, 2, 'x;y');
    await waitFor(() => expect(doc.text()).toBe('a;b;"x;y"\n1;2;\n'));
  });

  it('removes the column and the value together on one undo (FR-087)', async () => {
    const doc = mountDocument('a,b\n1,2\n');
    typeInto(0, 2, 'x');
    await waitFor(() => expect(doc.text()).toBe('a,b,x\n1,2,\n'));
    fireEvent.keyDown(grid(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(doc.text()).toBe('a,b\n1,2\n'));
    expect(doc.gridUndo).toHaveBeenCalledTimes(1);
    expect(colHead(2)?.getAttribute('data-entry-column')).toBe('');
    expect(colHead(3)).toBeNull();
  });

  it('adds a row and a column at once when the entry row\'s cell in the entry column is typed into', async () => {
    const doc = mountDocument('a,b\n1,2\n');
    typeInto(2, 2, 'x');
    await waitFor(() => expect(doc.text()).toBe('a,b,\n1,2,\n,,x\n'));
    expect(doc.gridEdit).toHaveBeenCalledTimes(1);
  });

  it('adds the column for a paste into it (FR-087)', async () => {
    const doc = mountDocument('a,b\n1,2\n');
    click(1, 2);
    fireEvent.paste(grid(), { clipboardData: { getData: () => 'p' } });
    await waitFor(() => expect(doc.text()).toBe('a,b,\n1,2,p\n'));
  });

  it('copies no entry column with a range that reaches into it (FR-088)', async () => {
    const doc = mountDocument('a,b\n1,2\n');
    click(0, 1);
    fireEvent.mouseDown(cellAt(1, 2)!, { button: 0, shiftKey: true });
    fireEvent.mouseUp(window);
    fireEvent.copy(grid());
    // The shipped copy format is rich: the same text, plus an HTML table.
    await waitFor(() => expect(doc.clipboard.writeRich).toHaveBeenCalledTimes(1));
    expect(doc.clipboard.writeRich).toHaveBeenCalledWith(expect.objectContaining({ text: 'b\n2' }));
  });

  it('draws Cut, Insert Column Left and Delete Column disabled on the entry column\'s letter (FR-088)', async () => {
    mountDocument('a,b\n1,2\n');
    fireEvent.contextMenu(colHead(2)!, { clientX: 5, clientY: 5 });
    expect((await screen.findByTestId('menu-item-Cut')).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('menu-item-Delete Column').getAttribute('aria-disabled')).toBe('true');
    openSubmenu('Insert');
    expect(screen.getByTestId('menu-item-Insert Column Left').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('menu-item-Insert Column Right').getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('a read-only grid', () => {
  it('shows no entry column, whatever it is asked for', () => {
    render(
      createElement(DataGrid, {
        testId: 'ro',
        rowCount: 2,
        colCount: 2,
        getCell: () => 'v',
        editable: false,
        entryColumn: true,
        columnWidths: {},
        onColumnWidthChange: () => {},
        zoom: 1,
      }),
    );
    expect(document.querySelector('[data-entry-column]')).toBeNull();
    expect(colHead(2)).toBeNull();
  });
});
