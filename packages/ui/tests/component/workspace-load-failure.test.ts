import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultLayout } from '@throng/core';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { WorkspacePane } from '../../src/renderer/app.js';

/**
 * #884 — a project whose layout cannot be loaded must not leave the previous project's layout on screen.
 *
 * Layer: component — the store's published layout and the pane's inline failure are what a window shows;
 * the daemon stall that causes it is simulated by a rejecting bridge call, so no window is needed.
 */

const captured: { ws: ReturnType<typeof useWorkspace> | null } = { ws: null };
function Probe(): null {
  captured.ws = useWorkspace();
  return null;
}

let failB = true;

function setup(): Services {
  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      switch (method) {
        case 'workspace.load': {
          const id = (params as { projectId: string }).projectId;
          if (id === 'B' && failB) return Promise.reject(new Error('RPC "workspace.load" timed out'));
          return Promise.resolve({
            layout: createDefaultLayout(id, { tab: `t-${id}`, panel: `p-${id}` }),
            restored: true,
          } as T);
        }
        case 'projects.list':
          return Promise.resolve({
            projects: [
              { id: 'A', name: 'Alpha', rootFolder: 'C:/a', hiddenPaths: [] },
              { id: 'B', name: 'Beta', rootFolder: 'C:/b', hiddenPaths: [] },
            ],
          } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        default:
          return Promise.resolve({ ok: true } as T);
      }
    },
  };
  Reflect.set(globalThis, 'ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  Reflect.set(window, 'throng', {
    config: { get: () => Promise.resolve({ settings: {} }), onChange: () => () => {} },
    panel: { notifyTyped: () => {} },
    files: { onMoved: () => () => {} },
  });
  return {
    bridge,
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
}

function tree(services: Services, active: string) {
  return createElement(
    ConfigProvider,
    null,
    createElement(
      ServicesProvider,
      { services },
      createElement(
        ProjectsProvider,
        { client: services.projects },
        createElement(
          WorkspaceProvider,
          { client: services.workspace, activeProjectId: active },
          createElement(
            ContextMenuProvider,
            null,
            createElement(
              ConfirmProvider,
              null,
              createElement(NotificationProvider, null, createElement(WorkspacePane), createElement(Probe)),
            ),
          ),
        ),
      ),
    ),
  );
}

afterEach(() => {
  captured.ws = null;
  failB = true;
  Reflect.deleteProperty(window, 'throng');
});

describe('a layout that fails to load (#884)', () => {
  it('drops the outgoing project layout and offers Try again, which loads the project', async () => {
    const services = setup();
    const view = render(tree(services, 'A'));
    await waitFor(() => expect(captured.ws?.layout?.projectId).toBe('A'));

    view.rerender(tree(services, 'B'));

    await waitFor(() => expect(screen.getByTestId('workspace-load-failure')).toBeTruthy());
    expect(captured.ws?.layout).toBeNull();
    expect(screen.getByTestId('workspace-load-failure').textContent).toContain('Beta');

    failB = false;
    fireEvent.click(screen.getByTitle('Try again'));
    await waitFor(() => expect(captured.ws?.layout?.projectId).toBe('B'));
    expect(screen.queryByTestId('workspace-load-failure')).toBeNull();
  });
});
