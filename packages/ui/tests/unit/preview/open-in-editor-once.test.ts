/**
 * 082 FR-068 — Open in Editor asked twice for one preview and file places one editor: the second request joins the first,
 * and the join is held until main reports the new editor's document registered (a request made before that would be told
 * `open` again, and place a second editor). Once registered, a new request is a new request, and `openInto` answers it.
 *
 * Layer: unit — the route's own state; the bridge and the workspace are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markEditorLoadFailed, clearEditorLoadFailed } from '../../../src/renderer/editor/editor-load-failures.js';
import { openPreviewInEditor, type PreviewEditorRouteArgs } from '../../../src/renderer/preview/open-in-editor.js';

function setup() {
  const pending: Array<(answer: { action: 'open' }) => void> = [];
  const openInto = vi.fn(
    () =>
      new Promise<{ action: 'open' }>((resolve) => {
        pending.push(resolve);
      }),
  );
  // Main reports a document open for the file only once the new editor's load has reached it.
  const registered = { value: false };
  const isOpen = vi.fn(async () => registered.value);
  const children: Array<{ type: 'panel'; id: string; kind: string }> = [{ type: 'panel', id: 'prev', kind: 'preview' }];
  const ws = {
    layout: { activeTabId: 't1', tabs: [{ id: 't1', root: { type: 'split', children } }] },
    addPanelBeside: vi.fn(() => {
      children.push({ type: 'panel', id: 'ed1', kind: 'editor' });
      return 'ed1';
    }),
    setPanelType: vi.fn(),
    setActiveTab: vi.fn(),
    setActivePanel: vi.fn(),
  };
  const args = (over: Partial<PreviewEditorRouteArgs> = {}): PreviewEditorRouteArgs =>
    ({ ws, bridge: { openInto, isOpen }, previewPanelId: 'prev', filePath: '/p/a.md', projectId: 'P', ...over }) as unknown as PreviewEditorRouteArgs;
  const closeEditor = (): void => {
    children.splice(1);
  };
  return { ws, openInto, isOpen, registered, closeEditor, args, release: (a: { action: 'open' }) => pending.splice(0).forEach((r) => r(a)) };
}

describe('the shipped bridge supplies the registration question (FR-068)', () => {
  it('preload, main and the renderer types all carry editor isOpen on the one channel', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
    expect(read('../../../src/preload/preload.cts')).toContain("isOpen: (absPath: string) => ipcRenderer.invoke('throng:editor:isOpen', absPath)");
    expect(read('../../../src/main/editor-ipc.ts')).toContain("ipcMain.handle('throng:editor:isOpen'");
    expect(read('../../../src/renderer/global.d.ts')).toMatch(/isOpen: \(absPath: string\) => Promise<boolean>;/);
  });
});

describe('Open in Editor requested twice (FR-068)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { window?: unknown }).window = { throng: {} };
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { window?: unknown }).window;
  });

  it('places one editor and answers both requests the same', async () => {
    const t = setup();
    const first = openPreviewInEditor(t.args());
    const second = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    t.registered.value = true;
    await vi.advanceTimersByTimeAsync(500);
    const [a, b] = await Promise.all([first, second]);
    expect(t.openInto).toHaveBeenCalledOnce();
    expect(t.ws.addPanelBeside).toHaveBeenCalledOnce();
    expect(b).toEqual(a);
  });

  it('joins a request made after the editor was placed but before main reports it registered', async () => {
    const t = setup();
    const first = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(100);
    expect(t.ws.addPanelBeside).toHaveBeenCalledOnce();
    // The editor is placed, its document is not yet registered: a second click joins, and asks main nothing.
    const second = openPreviewInEditor(t.args());
    expect(t.openInto).toHaveBeenCalledOnce();
    t.registered.value = true;
    await vi.advanceTimersByTimeAsync(500);
    await Promise.all([first, second]);
    expect(t.ws.addPanelBeside).toHaveBeenCalledOnce();
  });

  it('treats a request after the document is registered as a new one', async () => {
    const t = setup();
    t.registered.value = true;
    const first = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(500);
    await first;
    const second = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(500);
    await second;
    expect(t.openInto).toHaveBeenCalledTimes(2);
  });

  // 082 FR-068 (T301): no fixed time — the join holds while the placed editor exists and main has not reported it.
  it('is still held long after any fixed wait while the placed editor is there and unregistered', async () => {
    const t = setup();
    let settled = false;
    const first = openPreviewInEditor(t.args()).then(() => {
      settled = true;
    });
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).toBe(false);
    t.registered.value = true;
    await vi.advanceTimersByTimeAsync(200);
    await first;
    expect(settled).toBe(true);
  });

  // 082 FR-068 (L3): a load that fails or is refused will never register; the join does not wait for it.
  it('lets go when the placed editor\u2019s load failed or was refused', async () => {
    const t = setup();
    let settled = false;
    const first = openPreviewInEditor(t.args()).then(() => {
      settled = true;
    });
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(500);
    expect(settled).toBe(false);
    markEditorLoadFailed('ed1');
    await vi.advanceTimersByTimeAsync(200);
    await first;
    expect(settled).toBe(true);
    clearEditorLoadFailed('ed1');
  });

  it('stops waiting at an upper bound, as a backstop, when nothing reports at all', async () => {
    const t = setup();
    const first = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(120_000);
    await first;
  });

  it('lets go when the placed editor is gone, so a later request is not stuck', async () => {
    const t = setup();
    const first = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(1000);
    t.closeEditor();
    await vi.advanceTimersByTimeAsync(200);
    await first;
    t.registered.value = true;
    const second = openPreviewInEditor(t.args());
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(500);
    await second;
    expect(t.openInto).toHaveBeenCalledTimes(2);
  });

  it('keeps requests for other previews or files apart', async () => {
    const t = setup();
    t.registered.value = true;
    const one = openPreviewInEditor(t.args());
    const other = openPreviewInEditor(t.args({ filePath: '/p/b.md' }));
    t.release({ action: 'open' });
    await vi.advanceTimersByTimeAsync(500);
    await Promise.all([one, other]);
    expect(t.openInto).toHaveBeenCalledTimes(2);
  });
});
