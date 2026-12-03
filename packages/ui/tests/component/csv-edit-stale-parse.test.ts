/**
 * 082 FR-065, SC-029 — a CSV grid edit applies to the records and fields the grid showed when the user made it. While
 * the grid still shows an older reading of the file (a re-parse is held), the edit is refused with one notice rather
 * than sent for a position the file no longer has; once the grid shows the current file, edits go through.
 *
 * Layer: component — the body's rendering and what it sends across the bridge; main's resolution of an operation is
 * `csv-grid-service.integration.test.ts`'s.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BannerSlotWrapper } from './helpers/banner-slot.js';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCsv, textFingerprint } from '@throng/core';
import { CsvBody, CSV_WORKER_THRESHOLD } from '../../src/renderer/preview/providers/csv/csv-body.js';
import { handleCsvParse, type CsvParseRequest } from '../../src/renderer/preview/providers/csv/csv-parse-handler.js';
import { setGridWorkerFactory, type GridWorker } from '../../src/renderer/grid/worker-factory.js';
import { __resetColumnWidthCache } from '../../src/renderer/preview/providers/csv/column-widths.js';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { __resetPreviewStore } from '../../src/renderer/preview/preview-store.js';

const FILE = 'D:/proj/data.csv';
const ROWS = Math.ceil(CSV_WORKER_THRESHOLD / 4) + 1;
const BEFORE = 'a,b\n'.repeat(ROWS);
const AFTER = 'x,y\n'.repeat(ROWS);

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

function cellAt(r: number, c: number): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`);
  if (!el) throw new Error(`no cell ${r},${c}`);
  return el;
}

let gridEdit: ReturnType<typeof vi.fn>;
/** Parses reply when told to, in the order asked, so a test holds a re-parse open. */
let replies: Array<() => void>;

beforeEach(() => {
  const range = Range.prototype as unknown as Record<string, unknown>;
  range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
  range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
  gridEdit = vi.fn(async () => ({ ok: true, dirty: true }));
  window.throng = { preview: { gridEdit, gridUndo: vi.fn(), gridRedo: vi.fn(), gridSave: vi.fn() } } as unknown as typeof window.throng;
  replies = [];
  setGridWorkerFactory(() => {
    const worker: GridWorker = {
      onmessage: null,
      onerror: null,
      terminate: () => {},
      postMessage: (message) => {
        const { reply } = handleCsvParse(message as CsvParseRequest, parseCsv);
        replies.push(() => worker.onmessage?.({ data: reply } as MessageEvent));
      },
    };
    return worker;
  });
});

afterEach(() => {
  setGridWorkerFactory(null);
  __resetPreviewStore();
  __resetColumnWidthCache();
});

function typeInto(row: number, col: number, value: string): void {
  fireEvent.mouseDown(cellAt(row, col));
  const grid = screen.getByTestId('csv-grid-p1');
  fireEvent.keyDown(grid, { key: 'Enter' });
  const editor = screen.getByLabelText('Cell value');
  fireEvent.change(editor, { target: { value } });
  fireEvent.keyDown(editor, { key: 'Enter' });
}

describe('an edit while the grid shows an older reading of the file (FR-065)', () => {
  it('is refused with one notice, and sent for no position', async () => {
    const view = render(body(BEFORE), { wrapper: BannerSlotWrapper });
    act(() => replies.shift()!());
    await waitFor(() => expect(cellAt(0, 0).textContent).toBe('a'));

    // The file changes; its re-parse is still running, so the grid still shows `a`.
    view.rerender(body(AFTER));
    expect(cellAt(0, 0).textContent).toBe('a');

    typeInto(0, 0, 'new');
    await waitFor(() => expect(screen.getByTestId('csv-stale-p1')).toBeInTheDocument());
    expect(gridEdit).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('csv-stale-p1')).toHaveLength(1);
    // #779 — a warning banner with no controls, in the panel's banner slot rather than the body.
    const stale = screen.getByTestId('csv-stale-p1');
    expect(stale).toHaveClass('panel-failure', 'panel-failure--warning');
    expect(stale.querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByTestId('csv-body-p1').contains(stale)).toBe(false);

    // A second try while it is still held leaves one notice, not two.
    typeInto(0, 0, 'again');
    expect(screen.getAllByTestId('csv-stale-p1')).toHaveLength(1);
    expect(gridEdit).not.toHaveBeenCalled();
  });

  it('takes the edit once the grid shows the current file, and the notice goes', async () => {
    const view = render(body(BEFORE), { wrapper: BannerSlotWrapper });
    act(() => replies.shift()!());
    await waitFor(() => expect(cellAt(0, 0).textContent).toBe('a'));
    view.rerender(body(AFTER));
    typeInto(0, 0, 'new');
    await waitFor(() => expect(screen.getByTestId('csv-stale-p1')).toBeInTheDocument());

    act(() => replies.shift()!());
    await waitFor(() => expect(cellAt(0, 0).textContent).toBe('x'));
    expect(screen.queryByTestId('csv-stale-p1')).toBeNull();

    typeInto(0, 0, 'new');
    await waitFor(() =>
      expect(gridEdit).toHaveBeenCalledWith({
        panelId: 'p1',
        filePath: FILE,
        operation: { kind: 'setCells', cells: [{ row: 0, col: 0, value: 'new' }] },
        textFingerprint: textFingerprint(AFTER),
      }),
    );
  });

  // 082 FR-065 (T254) — main is the one that knows the document's text, so the grid names the text it shows.
  it('names the text it shows with each edit, and shows the one notice when main answers stale', async () => {
    render(body(BEFORE), { wrapper: BannerSlotWrapper });
    act(() => replies.shift()!());
    await waitFor(() => expect(cellAt(0, 0).textContent).toBe('a'));
    gridEdit.mockResolvedValueOnce({ ok: false, reason: 'stale' });
    typeInto(0, 1, 'v');
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    expect(gridEdit.mock.calls[0]![0]).toMatchObject({ textFingerprint: textFingerprint(BEFORE) });
    await waitFor(() => expect(screen.getByTestId('csv-stale-p1')).toBeInTheDocument());
  });

  it('sends an edit made while the grid shows the current file', async () => {
    render(body(BEFORE), { wrapper: BannerSlotWrapper });
    act(() => replies.shift()!());
    await waitFor(() => expect(cellAt(0, 0).textContent).toBe('a'));
    typeInto(0, 1, 'v');
    await waitFor(() => expect(gridEdit).toHaveBeenCalledOnce());
    expect(screen.queryByTestId('csv-stale-p1')).toBeNull();
  });
});
