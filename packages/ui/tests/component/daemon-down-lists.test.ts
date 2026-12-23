/**
 * #860 hand test — while throng cannot reach its daemon, the Sub-workspaces and Projects lists refuse an action where
 * it starts: no row moves, no window opens, no dialog, form or name box appears, and the daemon status is told.
 *
 * Layer: component — each refusal is a handler of the real panel; the link is set as main would push it.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectCategoryDto, ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { onDaemonRefusal, resetDaemonLinkForTests, setDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspacesProvider } from '../../src/renderer/state/subworkspaces-store.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider } from '../../src/renderer/composition-root.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ProjectsPanel } from '../../src/renderer/sidebar/projects-panel.js';
import { SubworkspacesPanel } from '../../src/renderer/sidebar/subworkspaces-panel.js';

const now = '2026-01-01T00:00:00.000Z';
const category = (id: string, name: string): ProjectCategoryDto => ({
  id, name, isDefault: id === 'default', minimised: false, position: 0, createdAt: now, updatedAt: now,
});
const PROJECT: ProjectDto = {
  id: 'p1', name: 'Proj', colour: '#3b82f6', rootFolder: '/projects/p1', isActive: false,
  createdAt: now, updatedAt: now, hiddenPaths: [], categoryId: 'default',
};

const openWindow = vi.fn();
const invoke = vi.fn(async (method: string): Promise<unknown> => {
  switch (method) {
    case 'projects.list':
      return { projects: [PROJECT] };
    case 'projects.categories.list':
      return { categories: [category('default', 'In Progress'), category('cat-a', 'Later')] };
    case 'subworkspace.list':
      return {
        subWorkspaces: ['swA', 'swB'].map((id) => ({ id, name: id, colour: '#3fb950', tabCount: 1, panelCount: 1 })),
      };
    default:
      return {};
  }
});
const refused = vi.fn();
let offRefusal = (): void => undefined;

/** Both lists, loaded while the daemon answered; then the daemon goes. */
async function mountThenLoseDaemon(): Promise<void> {
  const bridge = { invoke } as unknown as ThrongBridge;
  const services = {
    bridge,
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
  Reflect.set(window, 'throng', {
    editor: { isOpen: () => Promise.resolve(false) },
    panel: { notifyTyped: () => undefined },
    subWorkspace: { open: openWindow, close: vi.fn(), notifyChanged: vi.fn() },
  });
  // Innermost first.
  const wrap = [
    (c: ReactElement) => createElement(ContextMenuProvider, null, c),
    (c: ReactElement) => createElement(ConfirmProvider, null, c),
    (c: ReactElement) => createElement(NotificationProvider, null, c),
    (c: ReactElement) => createElement(SubWorkspacesProvider, { client: services.subWorkspaces, children: c }),
    (c: ReactElement) => createElement(WorkspaceProvider, { client: services.workspace, activeProjectId: null, children: c }),
    (c: ReactElement) => createElement(ProjectsProvider, { client: services.projects, children: c }),
    (c: ReactElement) => createElement(ServicesProvider, { services, children: c }),
  ];
  const lists: ReactElement = createElement('div', null, createElement(ProjectsPanel), createElement(SubworkspacesPanel));
  render(wrap.reduce((c, w) => w(c), lists));
  await screen.findByTestId('project-item-p1');
  await screen.findByTestId('category-header-cat-a');
  await screen.findByTestId('subworkspace-item-swB');
  act(() => setDaemonLinkForTests({ link: 'unreachable', hung: false }));
  offRefusal = onDaemonRefusal(refused);
  invoke.mockClear();
}

/** Press, cross the 4px activation distance, move on and let go. `mid` is read while the pointer is still down. */
async function drag(testId: string, mid: () => void): Promise<void> {
  const at = { isPrimary: true, pointerId: 1, clientX: 10 };
  fireEvent.pointerDown(screen.getByTestId(testId), { ...at, button: 0, clientY: 50 });
  fireEvent.pointerMove(document, { ...at, clientY: 40 });
  // The refusal shows that the drag did start, and was turned away.
  await waitFor(() => expect(refused).toHaveBeenCalled());
  fireEvent.pointerMove(document, { ...at, clientY: 5 });
  mid();
  fireEvent.pointerUp(document, { ...at, clientY: 5 });
}

/** The daemon status was told, no dialog opened, and nothing was sent. */
async function expectRefused(): Promise<void> {
  await waitFor(() => expect(screen.queryByTestId('confirm-dialog') ?? refused.mock.calls.length).toBeTruthy());
  expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  expect(refused).toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
}

beforeEach(() => {
  resetDaemonLinkForTests();
  refused.mockClear();
  openWindow.mockClear();
});
afterEach(() => {
  offRefusal();
  resetDaemonLinkForTests();
  Reflect.deleteProperty(window, 'throng');
});

describe('the Sub-workspaces list while the daemon cannot be reached', () => {
  it('moves no row under a drag', async () => {
    await mountThenLoseDaemon();
    await drag('subworkspace-grip-swB', () => {
      expect(document.querySelector('.subworkspace-item--dragging')).toBeNull();
      expect(screen.queryByTestId('subworkspace-insert-indicator')).toBeNull();
    });
    await expectRefused();
  });

  it('opens no window, and does not mark the row loaded', async () => {
    await mountThenLoseDaemon();
    fireEvent.click(screen.getByTestId('subworkspace-open-swA'));
    expect(openWindow).not.toHaveBeenCalled();
    await expectRefused();
    expect(screen.getByTestId('subworkspace-item-swA')).toHaveAttribute('data-loaded', 'false');
  });

  it('asks nothing before refusing a Destroy', async () => {
    await mountThenLoseDaemon();
    fireEvent.click(screen.getByTestId('subworkspace-delete-swA'));
    await expectRefused();
  });

  it('makes no new sub-workspace, and opens no name box', async () => {
    await mountThenLoseDaemon();
    fireEvent.click(screen.getByTestId('subworkspace-new'));
    await expectRefused();
    fireEvent.doubleClick(screen.getByTestId('subworkspace-name-swA'));
    expect(screen.queryByTestId('subworkspace-rename-input-swA')).toBeNull();
    expect(refused).toHaveBeenCalledTimes(2);
  });

  it('marks every control it refuses, so the pointer over it is the not-allowed cursor', async () => {
    await mountThenLoseDaemon();
    for (const id of ['subworkspace-new', 'subworkspace-grip-swA', 'subworkspace-name-swA', 'subworkspace-open-swA', 'subworkspace-delete-swA']) {
      expect(screen.getByTestId(id), id).toHaveAttribute('data-needs-daemon');
    }
  });
});

describe('the Projects list while the daemon cannot be reached', () => {
  it.each([
    ['project-item-p1', '.project-item--dragging'],
    ['category-header-cat-a', '.category-header--dragging'],
  ])('moves nothing under a drag of %s', async (id, dragging) => {
    await mountThenLoseDaemon();
    await drag(id, () => expect(document.querySelector(dragging)).toBeNull());
    await expectRefused();
  });

  it.each(['project-new', 'project-edit-p1'])('opens no form from %s', async (id) => {
    await mountThenLoseDaemon();
    fireEvent.click(screen.getByTestId(id));
    expect(screen.queryByTestId('project-form')).toBeNull();
    await expectRefused();
  });

  it('asks nothing before refusing a Remove', async () => {
    await mountThenLoseDaemon();
    fireEvent.click(screen.getByTestId('project-delete-p1'));
    await expectRefused();
  });

  it('asks nothing before refusing a Delete Category', async () => {
    await mountThenLoseDaemon();
    fireEvent.keyDown(screen.getByTestId('category-header-cat-a'), { key: 'Delete' });
    await expectRefused();
  });

  it('opens no name box on a project or a category', async () => {
    await mountThenLoseDaemon();
    fireEvent.keyDown(screen.getByTestId('project-item-p1'), { key: 'F2' });
    expect(screen.queryByTestId('project-rename-input-p1')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('category-header-cat-a'), { key: 'F2' });
    expect(screen.queryByTestId('category-name-input')).toBeNull();
    await expectRefused();
  });
});
