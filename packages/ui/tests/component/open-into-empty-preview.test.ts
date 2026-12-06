/**
 * A file activated in File Explorer while the active panel is an empty preview for that file's provider fills that
 * panel; any other file takes the ordinary route. Layer: component — the router over a real layout, observed
 * through the preview opener's registration, with no window.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, SHIPPED_PREVIEW_PROVIDERS, createDefaultLayout, setPanelType } from '@throng/core';
import { openFromTree, type OpenRoute } from '../../src/renderer/editor/open-router.js';
import { registerPreviewOpener, type PreviewOpenIntent } from '../../src/renderer/preview/open-preview.js';
import type { WorkspaceContextValue } from '../../src/renderer/state/workspace-store.js';

afterEach(() => registerPreviewOpener(null));

function setUp(): { ws: WorkspaceContextValue; route: OpenRoute; opener: ReturnType<typeof vi.fn> } {
  const layout = setPanelType(createDefaultLayout('proj', { tab: 't1', panel: 'pv1' }), 'pv1', 'preview', { providerId: 'markdown' });
  const opener = vi.fn(async (_intent: PreviewOpenIntent) => ({ kind: 'placed' as const, panelId: 'pv1' }));
  registerPreviewOpener(opener);
  const route: OpenRoute = {
    registry: SHIPPED_PREVIEW_PROVIDERS,
    previews: DEFAULT_APP_SETTINGS.editor.previews,
    projectId: 'proj',
    openInEditor: vi.fn(async () => true),
    openInOs: vi.fn(async () => {}),
  };
  return { ws: { layout } as unknown as WorkspaceContextValue, route, opener };
}

describe('opening from File Explorer into an empty preview', () => {
  it('a file of its provider fills the active empty preview', async () => {
    const { ws, route, opener } = setUp();
    await openFromTree(ws, 'C:/p/notes.md', 'lastActive', route);
    expect(opener).toHaveBeenCalledWith(expect.objectContaining({ absPath: 'C:/p/notes.md', target: { mode: 'new' }, intoPanelId: 'pv1' }));
    expect(route.openInEditor).not.toHaveBeenCalled();
  });

  it('any other file takes the ordinary route', async () => {
    const { ws, route, opener } = setUp();
    await openFromTree(ws, 'C:/p/main.ts', 'lastActive', route);
    expect(opener).not.toHaveBeenCalledWith(expect.objectContaining({ intoPanelId: 'pv1' }));
    expect(route.openInEditor).toHaveBeenCalled();
  });
});
