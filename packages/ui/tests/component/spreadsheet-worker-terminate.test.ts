/**
 * 082 FR-070 — closing a Spreadsheet preview, showing another file in it, or starting a newer parse of its file stops the
 * earlier parse at once: its worker is terminated, so it uses no more CPU or memory.
 *
 * Layer: component — the body starts and stops workers through the grid worker factory, faked here with workers that
 * never answer, so a parse is only ever stopped by the body.
 */
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpreadsheetBody } from '../../src/renderer/preview/providers/spreadsheet/spreadsheet-body.js';
import { setGridWorkerFactory, type GridWorker } from '../../src/renderer/grid/worker-factory.js';
import type { PreviewBodyProps } from '../../src/renderer/preview/provider-view.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';

const props = (url: string, filePath = 'D:/proj/book.xlsx'): PreviewBodyProps => ({
  panelId: 's1',
  content: { kind: 'resource', url },
  filePath,
  projectRoot: 'D:/proj',
  providerSettings: { enabled: true, firstRowHeader: false, maxPreviewBytes: 25 * 1024 * 1024 },
  initialViewState: undefined,
  onViewStateCapture: () => {},
  onFollow: () => {},
  onNotice: () => {},
  onDrawn: () => {},
  onBodyFailure: () => {},
  readSource: () => Promise.resolve({ ok: true as const, bytes: new Uint8Array([1, 2, 3]), mime: 'application/octet-stream' }),
});

const body = (url: string, filePath?: string) => createElement(ContextMenuProvider, { children: createElement(SpreadsheetBody, props(url, filePath)) });

let started: Array<{ terminate: ReturnType<typeof vi.fn> }>;

beforeEach(() => {
  started = [];
  setGridWorkerFactory(() => {
    const terminate = vi.fn();
    started.push({ terminate });
    const worker: GridWorker = { onmessage: null, onerror: null, terminate, postMessage: () => {} };
    return worker;
  });
});

afterEach(() => setGridWorkerFactory(null));

const parsing = async (count: number): Promise<void> => {
  const until = Date.now() + 2000;
  while (started.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(started).toHaveLength(count);
};

describe('a parse in flight is stopped (FR-070)', () => {
  it('when the preview closes', async () => {
    const view = render(body('throng-preview://source/s1?rev=1'));
    await parsing(1);
    expect(started[0]!.terminate).not.toHaveBeenCalled();
    view.unmount();
    expect(started[0]!.terminate).toHaveBeenCalled();
  });

  it('when the preview shows another file', async () => {
    const view = render(body('throng-preview://source/s1?rev=1'));
    await parsing(1);
    view.rerender(body('throng-preview://source/s1?rev=2', 'D:/proj/other.xlsx'));
    expect(started[0]!.terminate).toHaveBeenCalled();
    await parsing(2);
    expect(started[1]!.terminate).not.toHaveBeenCalled();
  });

  it('when a newer parse of the same file starts', async () => {
    const view = render(body('throng-preview://source/s1?rev=1'));
    await parsing(1);
    view.rerender(body('throng-preview://source/s1?rev=2'));
    expect(started[0]!.terminate).toHaveBeenCalled();
    await parsing(2);
    expect(started[1]!.terminate).not.toHaveBeenCalled();
  });
});
