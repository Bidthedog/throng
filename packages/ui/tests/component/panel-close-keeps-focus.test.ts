/**
 * #852 — a mouse click on a panel's close button (X) leaves focus where it was. With the File Explorer focused, the
 * press neither activates the panel nor claims the workspace, and Follow active file does not move the tree to
 * whichever panel the close leaves active. A close made from inside the panel moves on, and is followed, as before.
 * A press with any mouse button anywhere else on a panel makes it active and gives it focus (MT-08).
 *
 * Layer: component — the press is the real `TabGroup` panel header, the follow is `useFollowActiveFile` over the real
 * workspace and editor stores; DOM focus, the active pane and the reveal the follow asks for are all visible in jsdom.
 * The File Explorer is stood in for by a focusable button outside the workspace, with the active pane set to it.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectPanels,
  createDefaultLayout,
  effectiveActivePanelId,
  type LayoutNode,
  type Panel,
  type WorkspaceLayout,
} from '@throng/core';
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
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { TabGroup } from '../../src/renderer/workspace/tab-group.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { removeEditorState, setEditorState } from '../../src/renderer/editor/editor-state.js';
import { getActivePane, setActivePane } from '../../src/renderer/workspace/active-pane.js';
import { requestPanelDestroy } from '../../src/renderer/workspace/panel-destroy.js';
import { useFollowActiveFile } from '../../src/renderer/explorer/file-tree.js';

const PROJECT = 'proj-1';
const ROOT = '/proj';

function WhenSettingsAreLive({ children }: { children: ReactNode }): ReactNode {
  return useConfigLoaded() ? children : null;
}

const editor = (id: string): Panel => ({ type: 'panel', id, originProjectId: PROJECT, title: `Panel ${id}`, kind: 'editor' });
const row = (...children: Panel[]): LayoutNode => ({
  type: 'split',
  orientation: 'row',
  children,
  sizes: children.map(() => 1 / children.length),
});

function layoutWith(activePanelId: string): WorkspaceLayout {
  const base = createDefaultLayout(PROJECT, { tab: 't1', panel: 'unused' });
  return {
    ...base,
    tabs: [{ id: 't1', title: 'Tab 1', root: row(editor('e1'), editor('e2'), editor('e3')), activePanelId }],
    activeTabId: 't1',
  };
}

function servicesOver(layout: WorkspaceLayout): Services {
  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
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
        case 'panelName.claim':
          return Promise.resolve({ granted: (params as { desired: string }).desired, adjusted: false } as T);
        default:
          return Promise.reject(new Error(`unexpected RPC from the close route: ${method}`));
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

const captured: { ws: ReturnType<typeof useWorkspace> | null } = { ws: null };
const reveal = vi.fn((_rel: string, _opts: { focus: boolean; silent?: boolean }) => Promise.resolve());

/** The File Explorer's follow, as the tree mounts it, with the reveal it asks for recorded. */
function Probe(): null {
  captured.ws = useWorkspace();
  useFollowActiveFile({ ready: true, rootFolder: ROOT, follow: true, reveal });
  return null;
}

function activePanel(): string | undefined {
  const tab = captured.ws?.layout?.tabs.find((t) => t.id === captured.ws?.layout?.activeTabId);
  return tab ? effectiveActivePanelId(tab) : undefined;
}
function panelIds(): string[] {
  const root = captured.ws?.layout?.tabs[0]?.root;
  return root ? collectPanels(root).map((p) => p.id) : [];
}

async function mount(activePanelId: string): Promise<{ user: ReturnType<typeof userEvent.setup>; explorer: HTMLButtonElement }> {
  const user = userEvent.setup({ delay: null });
  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed: vi.fn(), notifyRenamed: vi.fn() },
    attention: { panelsDestroyed: vi.fn() },
    terminal: { kill: vi.fn() },
    history: { purge: vi.fn(), attach: vi.fn(), setViewState: vi.fn(), onChanged: () => () => {} },
    editor: { destroy: vi.fn(), save: vi.fn(), register: vi.fn() },
    subWorkspace: { notifyChanged: vi.fn(), close: vi.fn(), onChanged: vi.fn(() => () => {}) },
    config: { get: () => Promise.resolve({ settings: { confirmations: { destroyPanel: 'none' } } }), onChange: () => () => {} },
  });
  const layout = layoutWith(activePanelId);
  const services = servicesOver(layout);
  render(
    createElement(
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
                      createElement(
                        ContextMenuProvider,
                        null,
                        createElement('button', { type: 'button', 'data-testid': 'explorer-stand-in' }, 'File Explorer'),
                        createElement(TabGroup, null),
                        createElement(Probe, null),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => expect(captured.ws?.layout).toBeTruthy());
  await screen.findByTestId('panel-close-e3');
  await settle();
  // Each panel shows its file. Seeded once the editors have mounted, which reset their state as they open.
  act(() => seedFiles());
  // The follow's reveal of the panel active on arrival is not what these tests are about.
  await settle();
  reveal.mockClear();
  return { user, explorer: screen.getByTestId<HTMLButtonElement>('explorer-stand-in') };
}

/** The user is in the File Explorer: its row has focus and it holds the active pane. */
function focusExplorer(explorer: HTMLButtonElement): void {
  act(() => {
    explorer.focus();
    setActivePane('files');
  });
}

/** The user is in panel `id`: its frame has focus and the workspace holds the active pane. */
function focusPanel(id: string): void {
  act(() => {
    screen.getByTestId(`panel-${id}`).focus();
    setActivePane('workspace');
  });
}

async function settle(): Promise<void> {
  await act(async () => new Promise((r) => setTimeout(r, 20)));
}
function seedFiles(): void {
  for (const [id, name] of [['e1', 'a.ts'], ['e2', 'b.ts'], ['e3', 'c.ts']] as const) {
    setEditorState(id, { filePath: `${ROOT}/${name}`, displayName: name, dirty: false, ownerKind: 'project', ownerRoot: ROOT });
  }
}
const revealed =(): string[] => reveal.mock.calls.map((c) => c[0]);

beforeEach(() => {
  captured.ws = null;
  reveal.mockClear();
  localStorage.clear();
});
afterEach(() => {
  for (const id of ['e1', 'e2', 'e3']) removeEditorState(id);
  Reflect.deleteProperty(window, 'throng');
  setActivePane('workspace');
  localStorage.clear();
});

describe('closing a panel with its X keeps focus where it was (#852)', () => {
  it('leaves the File Explorer focused, the active panel unchanged and the tree unmoved when the panel was not active', async () => {
    const { user, explorer } = await mount('e1');
    focusExplorer(explorer);

    await user.click(screen.getByTestId('panel-close-e3'));
    await waitFor(() => expect(panelIds()).toEqual(['e1', 'e2']));
    await settle();

    expect.soft(document.activeElement, 'focus left the File Explorer').toBe(explorer);
    expect.soft(getActivePane(), 'the press claimed the workspace').toBe('files');
    expect.soft(activePanel(), 'another panel was made active').toBe('e1');
    expect(revealed(), 'the File Explorer followed a panel the user never went to').toEqual([]);
  });

  it('does not move the File Explorer to the panel left active when the active panel is closed from outside it', async () => {
    const { user, explorer } = await mount('e1');
    focusExplorer(explorer);

    await user.click(screen.getByTestId('panel-close-e1'));
    await waitFor(() => expect(panelIds()).toEqual(['e2', 'e3']));
    await settle();

    expect.soft(document.activeElement, 'focus left the File Explorer').toBe(explorer);
    expect.soft(getActivePane(), 'the press claimed the workspace').toBe('files');
    expect(revealed(), 'the File Explorer followed a panel the user never went to').toEqual([]);
  });

  it('follows the next panel the user clicks into when the close changed no file', async () => {
    const { user, explorer } = await mount('e1');
    // Neither e1 nor the panel its close leaves active shows a file (a terminal, a blank panel), so closing e1 changes
    // no file and nothing takes the pass the close gives.
    act(() => {
      removeEditorState('e1');
      removeEditorState('e2');
    });
    await settle();
    focusExplorer(explorer);

    await user.click(screen.getByTestId('panel-close-e1'));
    await waitFor(() => expect(panelIds()).toEqual(['e2', 'e3']));
    await settle();
    // The panels left re-open as they move, so e3's file is seeded again.
    act(() => {
      setEditorState('e3', { filePath: `${ROOT}/c.ts`, displayName: 'c.ts', dirty: false, ownerKind: 'project', ownerRoot: ROOT });
    });
    await settle();
    expect.soft(revealed(), 'the File Explorer followed the close').toEqual([]);

    await user.click(screen.getByTestId('panel-e3'));
    await settle();

    expect(activePanel()).toBe('e3');
    expect(revealed(), 'a pass left by the close swallowed the user\'s click').toEqual(['c.ts']);
  });

  it('moves on to the next panel, and the File Explorer follows it, when the closed panel had focus', async () => {
    const { user } = await mount('e1');
    focusPanel('e1');

    await user.click(screen.getByTestId('panel-close-e1'));
    await waitFor(() => expect(panelIds()).toEqual(['e2', 'e3']));
    await settle();

    expect(activePanel()).toBe('e2');
    expect(revealed()).toEqual(['b.ts']);
  });

  it('moves on, and is followed, when the focused panel is closed from the keyboard', async () => {
    await mount('e1');
    focusPanel('e1');

    act(() => void requestPanelDestroy('e1'));
    await waitFor(() => expect(panelIds()).toEqual(['e2', 'e3']));
    await settle();

    expect(activePanel()).toBe('e2');
    expect(revealed()).toEqual(['b.ts']);
  });

  // 083 manual test — Enter on a focused ✕ took the ✕ with its panel, and focus fell to the page.
  it('hands focus to the frame of the panel left active when the keyboard closes the panel it is in', async () => {
    await mount('e1');
    focusPanel('e1');
    const close = screen.getByTestId('panel-close-e1');
    act(() => close.focus());
    expect(document.activeElement).toBe(close);

    fireEvent.click(close);
    await waitFor(() => expect(panelIds()).toEqual(['e2', 'e3']));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('panel-e2')));
    expect(screen.getByTestId('panel-e2').hasAttribute('data-panel-host')).toBe(true);
  });
});

// MT-08 (the maintainer, 2026-12-16) — a middle-button drag on a diagram showed its panel active while focus, and so
// Ctrl+wheel's zoom, stayed in the panel pressed before. jsdom moves no focus for a press, as Chromium moves none for
// a press a handler prevented (the diagram's pan prevents its middle press).
describe('a press with any mouse button gives the panel focus as well as making it active (MT-08)', () => {
  it.each([
    ['left', 0],
    ['middle', 1],
    ['right', 2],
  ])('the %s button moves focus from the panel focused before into the one pressed', async (_name, button) => {
    await mount('e1');
    focusPanel('e1');

    const pressed = screen.getByTestId('panel-e3');
    fireEvent.pointerDown(pressed, { button, buttons: 1 << button, pointerId: 1 });
    await settle();

    expect.soft(activePanel(), 'the press did not make the panel active').toBe('e3');
    expect(pressed.contains(document.activeElement), `focus stayed on ${document.activeElement?.outerHTML.slice(0, 80)}`).toBe(true);
  });

  it('leaves focus where it was for a middle press on the close button', async () => {
    const { explorer } = await mount('e1');
    focusExplorer(explorer);

    fireEvent.pointerDown(screen.getByTestId('panel-close-e3'), { button: 1, buttons: 4, pointerId: 1 });
    await settle();

    expect(document.activeElement).toBe(explorer);
  });
});
