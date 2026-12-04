import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHIPPED_PREVIEW_PROVIDERS, previewSettingsDefaults } from '@throng/core';
import type { WorkspaceApi } from '../../src/renderer/editor/open-into-panel.js';
import { useOsBadge } from '../../src/renderer/explorer/use-os-badge.js';

/**
 * #799 — the File Explorer's OS badge on a file whose name does not say it is binary: a plain file, or a
 * spreadsheet format throng does not preview. The row asks main the question a double-click asks, once per path.
 *
 * Layer: component — a hook over the renderer bridge; main's answer is integration's (`editor-open-question`).
 */
const ROOT = '/p';
const BINARY = { action: 'refuse', reason: 'binary' };
const TEXT = { action: 'open' };

function bridge(answer: (absPath: string) => unknown): ReturnType<typeof vi.fn> {
  const openInto = vi.fn((req: { absPath: string }) => Promise.resolve(answer(req.absPath)));
  Reflect.set(window, 'throng', { editor: { openInto } });
  return openInto;
}

function mount(enabled = true) {
  return renderHook(() =>
    useOsBadge({
      ws: { layout: { projectId: 'p1', tabs: [] } } as unknown as WorkspaceApi,
      rootFolder: ROOT,
      projectId: 'p1',
      registry: SHIPPED_PREVIEW_PROVIDERS,
      previews: previewSettingsDefaults(SHIPPED_PREVIEW_PROVIDERS),
      enabled,
    }),
  );
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'throng');
});

describe('the OS badge on a file its name does not decide (#799)', () => {
  it('badges a plain file main refuses as binary, once main answers', async () => {
    bridge((p) => (p.endsWith('blob') ? BINARY : TEXT));
    const { result } = mount();
    expect(result.current.opensInDefaultProgram('blob', 'bin/blob')).toBe(false);
    act(() => result.current.requestOsCheck('blob', 'bin/blob'));
    await waitFor(() => expect(result.current.opensInDefaultProgram('blob', 'bin/blob')).toBe(true));
  });

  it('badges a spreadsheet format no preview reads when it is binary, and leaves a text one alone', async () => {
    bridge((p) => (p.endsWith('.eth') ? BINARY : TEXT));
    const { result } = mount();
    act(() => {
      result.current.requestOsCheck('book.eth', 'book.eth');
      result.current.requestOsCheck('table.slk', 'table.slk');
    });
    await waitFor(() => expect(result.current.opensInDefaultProgram('book.eth', 'book.eth')).toBe(true));
    expect(result.current.opensInDefaultProgram('table.slk', 'table.slk')).toBe(false);
  });

  it('asks main once per path, and never about a file its name decides or a source file', async () => {
    const openInto = bridge(() => BINARY);
    const { result } = mount();
    act(() => {
      result.current.requestOsCheck('blob', 'blob');
      result.current.requestOsCheck('blob', 'blob');
      result.current.requestOsCheck('app.ts', 'app.ts');
      result.current.requestOsCheck('report.docx', 'report.docx');
      result.current.requestOsCheck('photo.png', 'photo.png');
    });
    await waitFor(() => expect(result.current.opensInDefaultProgram('blob', 'blob')).toBe(true));
    expect(openInto.mock.calls.map(([req]) => (req as { absPath: string }).absPath)).toEqual(['/p/blob']);
    expect(result.current.opensInDefaultProgram('report.docx', 'report.docx')).toBe(true);
    expect(result.current.opensInDefaultProgram('app.ts', 'app.ts')).toBe(false);
  });

  it('badges nothing while Open unsupported files in the OS is off: a double-click shows the editor message instead', () => {
    const openInto = bridge(() => BINARY);
    const { result } = mount(false);
    act(() => result.current.requestOsCheck('blob', 'blob'));
    expect(openInto).not.toHaveBeenCalled();
    expect(result.current.opensInDefaultProgram('report.docx', 'report.docx')).toBe(false);
  });
});
