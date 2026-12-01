/**
 * 082 FR-066 — a stored column width stays with its column when a column is inserted or deleted, and again when the
 * file's text returns to what it was before the edit (undo) or after it (redo).
 *
 * Layer: component — the body, the width hook it shares with the file's other grids, and the bridge call; the re-index
 * itself is `csv-width-steps.test.ts`'s.
 */
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CsvBody } from '../../src/renderer/preview/providers/csv/csv-body.js';
import { __resetColumnWidthCache, useGridColumnWidths } from '../../src/renderer/preview/providers/csv/column-widths.js';
import { runCsvGridCommand } from '../../src/renderer/grid/grid-commands.js';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { __resetPreviewStore } from '../../src/renderer/preview/preview-store.js';

vi.mock('../../src/renderer/state/projects-store.js', () => ({
  useProjectsOptional: () => ({ projects: [{ id: 'proj', rootFolder: 'D:/proj' }] }),
}));

const FILE = 'D:/proj/data.csv';
const BEFORE = 'a,b,c\n1,2,3\n';
const AFTER = 'a,,b,c\n1,,2,3\n';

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
const body = (text: string) => createElement(ContextMenuProvider, { children: createElement(CsvBody, props(text)) });

let gridEdit: ReturnType<typeof vi.fn>;

beforeEach(() => {
  const range = Range.prototype as unknown as Record<string, unknown>;
  range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
  range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
  gridEdit = vi.fn(async () => ({ ok: true, dirty: true }));
  window.throng = { preview: { gridEdit, gridUndo: vi.fn(), gridRedo: vi.fn(), gridSave: vi.fn() } } as unknown as typeof window.throng;
});

afterEach(() => {
  __resetPreviewStore();
  __resetColumnWidthCache();
});

describe('column widths follow their columns (FR-066)', () => {
  it('moves a width with its column on insert, and back and forth with undo and redo', async () => {
    const view = render(body(BEFORE));
    const widths = renderHook(() => useGridColumnWidths('D:/proj', FILE));
    act(() => widths.result.current.setWidth(1, 222));

    act(() => {
      runCsvGridCommand('p1', 'grid.insertColumnLeft');
    });
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 2: 222 }));

    // The edit's text arrives, then an undo returns the file to what it was, then a redo.
    view.rerender(body(AFTER));
    expect(widths.result.current.widths).toEqual({ 2: 222 });
    view.rerender(body(BEFORE));
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 1: 222 }));
    view.rerender(body(AFTER));
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 2: 222 }));
  });

  // T145 / T289: a cut of columns is a delete — the widths of the columns after it move left, and undo brings them back.
  it('moves widths left when the first column is cut, and restores them on undo and redo', async () => {
    const CUT = 'b,c\n2,3\n';
    const view = render(body(BEFORE));
    const widths = renderHook(() => useGridColumnWidths('D:/proj', FILE));
    act(() => {
      widths.result.current.setWidth(0, 111);
      widths.result.current.setWidth(1, 222);
    });
    act(() => {
      runCsvGridCommand('p1', 'grid.deleteColumns');
    });
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    expect(gridEdit.mock.calls[0]![0].operation).toMatchObject({ kind: 'deleteColumns', from: 0, count: 1 });
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 0: 222 }));
    view.rerender(body(CUT));
    view.rerender(body(BEFORE));
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 0: 111, 1: 222 }));
    view.rerender(body(CUT));
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 0: 222 }));
  });

  // FR-066: widths survive a restart as the file's stored state, so a structural edit's re-indexed widths are what is stored.
  it('stores the re-indexed widths, so a restart reads them back where the columns now are', async () => {
    const stored = vi.fn(async () => ({}));
    const getState = vi.fn(async () => null as { gridColumnWidths: Record<number, number> } | null);
    const services = { documents: { getState, setGridColumnWidths: stored } } as unknown as import('../../src/renderer/composition-root.js').Services;
    const { ServicesProvider } = await import('../../src/renderer/composition-root.js');
    const wrap = ({ children }: { children: import('react').ReactNode }) => createElement(ServicesProvider, { services, children });
    render(body(BEFORE));
    const widths = renderHook(() => useGridColumnWidths('D:/proj', FILE), { wrapper: wrap });
    act(() => widths.result.current.setWidth(1, 222));
    act(() => {
      runCsvGridCommand('p1', 'grid.insertColumnLeft');
    });
    await waitFor(() => expect(widths.result.current.widths).toEqual({ 2: 222 }));
    // The window's shutdown drain writes what waited out its debounce.
    const { settleLayoutSaves } = await import('../../src/renderer/state/layout-saves.js');
    await act(async () => {
      await settleLayoutSaves();
    });
    expect(stored).toHaveBeenLastCalledWith('proj', 'data.csv', { 2: 222 });
    // A restart: nothing cached, the stored map read back.
    __resetColumnWidthCache();
    getState.mockResolvedValue({ gridColumnWidths: { 2: 222 } });
    const restarted = renderHook(() => useGridColumnWidths('D:/proj', FILE), { wrapper: wrap });
    await waitFor(() => expect(restarted.result.current.widths).toEqual({ 2: 222 }));
  });

  it('leaves widths alone when the edit is refused', async () => {
    gridEdit.mockResolvedValue({ ok: false, reason: 'stale' });
    render(body(BEFORE));
    const widths = renderHook(() => useGridColumnWidths('D:/proj', FILE));
    act(() => widths.result.current.setWidth(1, 222));
    act(() => {
      runCsvGridCommand('p1', 'grid.insertColumnLeft');
    });
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    expect(widths.result.current.widths).toEqual({ 1: 222 });
  });

  it('does not touch widths for a cell edit', async () => {
    render(body(BEFORE));
    const widths = renderHook(() => useGridColumnWidths('D:/proj', FILE));
    act(() => widths.result.current.setWidth(1, 222));
    act(() => {
      runCsvGridCommand('p1', 'grid.insertRowAbove');
    });
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    expect(widths.result.current.widths).toEqual({ 1: 222 });
  });
});
