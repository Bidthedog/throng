/**
 * An empty preview: a preview panel confirmed from the blank form, before it shows a file. It names the files it
 * takes, a dropped file of its provider fills it through the preview opener, and any other file flashes the panel
 * and opens nothing. Layer: component — the drop target and its answers, with no window.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Panel } from '@throng/core';
import { EmptyPreviewPanel } from '../../src/renderer/preview/empty-preview-panel.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { registerPreviewOpener, type PreviewOpenIntent } from '../../src/renderer/preview/open-preview.js';
import { TREE_DROP_EVENT } from '../../src/renderer/explorer/tree-drag-store.js';
import { __resetPanelFlash, panelFlashRequest } from '../../src/renderer/workspace/panel-flash.js';

const PANEL: Panel = { type: 'panel', id: 'pv1', kind: 'preview', config: { providerId: 'markdown' } } as Panel;

function mount(): ReturnType<typeof vi.fn> {
  const opener = vi.fn(async (_intent: PreviewOpenIntent) => ({ kind: 'placed' as const, panelId: PANEL.id }));
  registerPreviewOpener(opener);
  render(
    h(NotificationProvider, null,
      h(EmptyPreviewPanel, {
        panel: PANEL,
        projectId: 'proj',
        dropCtx: { panelId: PANEL.id, rootless: false, ownerProjectId: 'proj', projectRoot: 'C:/p', allProjectRoots: ['C:/p'], tabId: 't1' },
      })),
  );
  return opener;
}

const treeDrop = (path: string): void => {
  act(() => {
    window.dispatchEvent(new CustomEvent(TREE_DROP_EVENT, { detail: { panelId: PANEL.id, paths: [path], singleFile: true } }));
  });
};

afterEach(() => {
  registerPreviewOpener(null);
  __resetPanelFlash();
});

describe('an empty preview', () => {
  it('names the files it takes, centred in the panel', () => {
    mount();
    expect(screen.getByTestId(`empty-preview-hint-${PANEL.id}`)).toHaveTextContent(
      'Drag a Markdown file (.md, .markdown) here from the File Explorer',
    );
  });

  it('a dropped file of its provider fills this panel', () => {
    const opener = mount();
    treeDrop('C:/p/notes.md');
    expect(opener).toHaveBeenCalledWith(expect.objectContaining({ absPath: 'C:/p/notes.md', projectId: 'proj', target: { mode: 'new' }, intoPanelId: PANEL.id }));
    expect(panelFlashRequest(PANEL.id)).toBeUndefined();
  });

  it('any other file flashes the panel and opens nothing', () => {
    const opener = mount();
    treeDrop('C:/p/photo.png');
    treeDrop('C:/p/main.ts');
    expect(opener).not.toHaveBeenCalled();
    expect(panelFlashRequest(PANEL.id)).toBeDefined();
  });
});
