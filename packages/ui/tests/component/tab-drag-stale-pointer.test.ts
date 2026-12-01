/**
 * 082 FR-127 — a Tab drag detaches only when the pointer lies outside the window at THAT drag's release; a position
 * recorded during an earlier drag does not count.
 *
 * Layer: component — the real `TabGroup` under dnd-kit's pointer sensor; the claim is about state the group keeps
 * between two drags, which only a mounted group has.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Fragment, createElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type WorkspaceLayout } from '@throng/core';
import { SubWorkspacesProvider } from '../../src/renderer/state/subworkspaces-store.js';
import { DetachProvider } from '../../src/renderer/workspace/detach-context.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { TabGroup } from '../../src/renderer/workspace/tab-group.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';

const PROJECT = 'proj-1';

function WhenSettingsAreLive({ children }: { children: ReactNode }): ReactNode {
  return useConfigLoaded() ? children : null;
}

function layoutOfTwoTabs(): WorkspaceLayout {
  const base = createDefaultLayout(PROJECT, { tab: 't1', panel: 'unused' });
  const panel = (id: string) => ({ type: 'panel' as const, id, originProjectId: PROJECT, title: `Panel ${id}` });
  return {
    ...base,
    tabs: [
      { id: 't1', title: 'Tab 1', root: panel('p1') },
      { id: 't2', title: 'Tab 2', root: panel('p2') },
    ],
    activeTabId: 't1',
  };
}

function servicesOver(layout: WorkspaceLayout): Services {
  const bridge: ThrongBridge = {
    invoke<T>(method: string): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list':
          return Promise.resolve({ projects: [] } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        default:
          return Promise.reject(new Error(`unexpected RPC from the drag test: ${method}`));
      }
    },
  };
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

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

function mount(): { atPoint: ReturnType<typeof vi.fn> } {
  const atPoint = vi.fn(() => Promise.resolve('some-sub-workspace'));
  Reflect.set(window, 'throng', {
    dragGhost: { start: vi.fn(), stop: vi.fn(), move: vi.fn(), hint: vi.fn() },
    subWorkspace: { atPoint, notifyChanged: vi.fn(), close: vi.fn(), onChanged: vi.fn(() => () => {}) },
    panel: { notifyDestroyed: vi.fn(), notifyRenamed: vi.fn() },
    history: { purge: vi.fn(), attach: vi.fn(), setViewState: vi.fn(), onChanged: () => () => {} },
    config: { get: () => Promise.resolve({ settings: {} }), onChange: () => () => {} },
  });
  const services = servicesOver(layoutOfTwoTabs());
  const tree: ReactElement = createElement(
    ServicesProvider,
    { services },
    createElement(
      ProjectsProvider,
      { client: services.projects },
      createElement(
        ConfigProvider,
        null,
        createElement(
          WhenSettingsAreLive,
          null,
          createElement(
            WorkspaceProvider,
            { client: services.workspace, activeProjectId: PROJECT },
            createElement(
              SubWorkspacesProvider,
              { client: services.subWorkspaces },
              createElement(
                DetachProvider,
                null,
                createElement(
                  NotificationProvider,
                  null,
                  createElement(
                    ConfirmProvider,
                    null,
                    createElement(ContextMenuProvider, null, createElement(Fragment, null, createElement(TabGroup, null))),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  render(tree);
  return { atPoint };
}

/** One press, a move past the activation distance, optional further moves, and the release at the last point. */
function drag(from: HTMLElement, points: Array<[number, number]>): void {
  fireEvent.pointerDown(from, { isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY: 10 });
  for (const [x, y] of points) fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: x, clientY: y });
  const [x, y] = points[points.length - 1]!;
  fireEvent.pointerUp(document, { isPrimary: true, pointerId: 1, clientX: x, clientY: y });
}

describe('a Tab drag and the pointer of an earlier one', () => {
  it('does not detach on a release inside the window just because an earlier drag ended outside it', async () => {
    const { atPoint } = mount();
    await screen.findByTestId('tab-t1');
    const chip = screen.getByTestId('tab-t2');

    // First drag: out past the left edge. It is a real detach, which asks where the pointer is.
    drag(chip, [[30, 10], [-80, 10]]);
    await waitFor(() => expect(atPoint).toHaveBeenCalled());
    const callsAfterFirst = atPoint.mock.calls.length;

    // Second drag: the activation move is the only one, and it stays inside the window.
    drag(screen.getByTestId('tab-t2'), [[30, 10]]);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(atPoint.mock.calls.length, 'the second drag detached from the first one’s pointer').toBe(callsAfterFirst);
  });
});
