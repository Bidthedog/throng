import { useCallback, type ReactElement } from 'react';
import { enabledProviderFor, type Panel, type PreviewPanelConfig } from '@throng/core';
import { useAppSettings } from '../config/config-store.js';
import { PanelDropTarget, type DropContext } from '../editor/drop-target.js';
import { TreeDropTarget } from '../editor/tree-drop-target.js';
import { requestPanelFlash } from '../workspace/panel-flash.js';
import { usePanelFocusTarget } from '../workspace/panel-focus.js';
import { usePreviewProviders } from './provider-registry-context.js';
import { requestPreviewOpen } from './open-preview.js';
import './empty-preview-panel.css';

/**
 * 083 FR-069 — a preview panel confirmed from the blank form, before it shows a file. It names the files it
 * takes and takes only those: one dropped on it, or opened from the File Explorer while it is the active panel,
 * fills it through the preview opener (`intoPanelId`). Any other file dropped on it flashes the panel and does
 * nothing else: no notice.
 */
export function EmptyPreviewPanel({
  panel,
  projectId,
  dropCtx,
}: {
  panel: Panel;
  projectId: string | null;
  dropCtx: DropContext;
}): ReactElement {
  const { registry } = usePreviewProviders();
  const settings = useAppSettings();
  const focusTarget = usePanelFocusTarget(panel.id);
  const providerId = (panel.config as PreviewPanelConfig | undefined)?.providerId;
  const provider = providerId === undefined ? undefined : registry.get(providerId);

  const takes = useCallback(
    (absPath: string): boolean =>
      provider !== undefined && enabledProviderFor(registry, settings.editor.previews, absPath)?.id === provider.id,
    [provider, registry, settings.editor.previews],
  );
  const open = useCallback(
    (absPath: string): void => {
      if (projectId === null) return;
      // `new`, as an empty panel's drop asks: main places a new run here rather than navigating the Last Active one.
      void requestPreviewOpen({ absPath, projectId, target: { mode: 'new' }, intoPanelId: panel.id });
    },
    [projectId, panel.id],
  );
  const refuse = useCallback((): void => requestPanelFlash(panel.id), [panel.id]);

  const name = provider?.displayName ?? 'previewable';
  const extensions = provider?.extensions.join(', ');

  return (
    <TreeDropTarget
      panelId={panel.id}
      accepts={(paths, singleFile) => singleFile && paths.length === 1 && takes(paths[0]!)}
      onDrop={(paths) => open(paths[0]!)}
      onRefuse={refuse}
    >
      <PanelDropTarget
        ctx={dropCtx}
        onOpen={open}
        accepts={(absPath) => {
          if (takes(absPath)) return true;
          refuse();
          return false;
        }}
      >
        <div
          className="empty-preview-panel"
          data-testid={`empty-preview-${panel.id}`}
          data-provider={providerId ?? ''}
          {...focusTarget}
        >
          <p className="empty-preview-panel__hint" data-testid={`empty-preview-hint-${panel.id}`}>
            Drag a {name} file{extensions ? ` (${extensions})` : ''} here from the File Explorer, or select this
            panel and open one there.
          </p>
        </div>
      </PanelDropTarget>
    </TreeDropTarget>
  );
}
