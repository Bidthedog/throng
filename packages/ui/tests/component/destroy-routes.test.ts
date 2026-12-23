/**
 * 082 FR-113 to FR-123 — every route that destroys several Panels ends what destroying one Panel ends, and asks
 * about unsaved work once, first.
 *
 * Layer: component — the routes are the real `TabGroup` flows (chip menu, confirm dialogs, the dirty prompt's
 * store); main's side (sessions, cascade) is what the stubbed bridge records.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Fragment, createElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type LayoutNode, type Panel, type SubWorkspace, type WorkspaceLayout } from '@throng/core';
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
import { SubworkspacesPanel } from '../../src/renderer/sidebar/subworkspaces-panel.js';
import { SubWorkspaceWindowContext } from '../../src/renderer/workspace/subworkspace-window-context.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { __resetDirtyCloseStore, useDirtyCloseRequest, type DirtyCloseRequest } from '../../src/renderer/editor/dirty-close-store.js';
import { confirmDirtyDestroy, confirmDirtySubWorkspaceDelete } from '../../src/renderer/workspace/destroy-panels.js';
import { markTerminalStopped, markTerminalRunning } from '../../src/renderer/workspace/subprocess.js';
import { getEditorState, removeEditorState, setEditorState } from '../../src/renderer/editor/editor-state.js';
import { resetDaemonLinkForTests, setDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';
import { __resetPreviewStore, applyPreviewUpdate } from '../../src/renderer/preview/preview-store.js';

const PROJECT = 'proj-1';
const SUB = 'sub-1';
/** What a sub-workspace's own panels carry as their origin, and its window's layout as its project id. */
const SUB_OWNER = `subworkspace:${SUB}`;

function WhenSettingsAreLive({ children }: { children: ReactNode }): ReactNode {
  return useConfigLoaded() ? children : null;
}

const plain = (id: string, origin: string, extra: Partial<Panel> = {}): Panel => ({
  type: 'panel',
  id,
  originProjectId: origin,
  title: `Panel ${id}`,
  ...extra,
});
const row = (...children: Panel[]): LayoutNode =>
  children.length === 1
    ? children[0]!
    : { type: 'split', orientation: 'row', children, sizes: children.map(() => 1 / children.length) };

function layoutOf(projectId: string, tabs: LayoutNode[]): WorkspaceLayout {
  const base = createDefaultLayout(projectId, { tab: 't1', panel: 'unused' });
  return {
    ...base,
    tabs: tabs.map((root, i) => ({ id: `t${i + 1}`, title: `Tab ${i + 1}`, root })),
    activeTabId: 't1',
  };
}

/** The sub-workspaces holding clones of this window's panels, as `workspace.loadSubWorkspaces` answers. */
let heldBySubWorkspaces: SubWorkspace[] = [];

function servicesOver(layout: WorkspaceLayout): Services {
  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
        case 'subworkspace.delete':
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
          return Promise.resolve({ subWorkspaces: heldBySubWorkspaces } as T);
        case 'subworkspace.list':
          return Promise.resolve({
            subWorkspaces: heldBySubWorkspaces.map((s) => ({
              id: s.id,
              name: s.name,
              colour: s.colour,
              tabCount: s.tabs.length,
              panelCount: s.tabs.length,
            })),
          } as T);
        case 'projects.list':
          return Promise.resolve({ projects: [] } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        case 'panelName.claim':
          return Promise.resolve({ granted: (params as { desired: string }).desired, adjusted: false } as T);
        default:
          return Promise.reject(new Error(`unexpected RPC from the destroy routes: ${method}`));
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

const captured: { ws: ReturnType<typeof useWorkspace> | null; dirty: DirtyCloseRequest | null } = { ws: null, dirty: null };
function Probe(): null {
  captured.ws = useWorkspace();
  captured.dirty = useDirtyCloseRequest();
  return null;
}
const tabIds = (): string[] => (captured.ws?.layout?.tabs ?? []).map((t) => t.id);

let kill: ReturnType<typeof vi.fn>;
let notifyDestroyed: ReturnType<typeof vi.fn>;
let panelsDestroyed: ReturnType<typeof vi.fn>;
let editorSave: ReturnType<typeof vi.fn>;

function mount(layout: WorkspaceLayout, opts: { sub?: boolean; sidebar?: boolean; level?: 'none' | 'single' | 'double' } = {}) {
  const user = userEvent.setup({ delay: null });
  kill = vi.fn(() => Promise.resolve({ ok: true }));
  notifyDestroyed = vi.fn();
  panelsDestroyed = vi.fn();
  editorSave = vi.fn(() => Promise.resolve({ ok: true }));
  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed, notifyRenamed: vi.fn() },
    attention: { panelsDestroyed },
    terminal: { kill },
    preview: { attach: vi.fn(), detach: vi.fn(), destroyed: vi.fn(), onUpdate: vi.fn(() => () => {}) },
    history: { purge: vi.fn(), attach: vi.fn(), setViewState: vi.fn(), onChanged: () => () => {} },
    // A mounted editor registers its document before anything destroys it.
    editor: { destroy: vi.fn(), save: editorSave, register: vi.fn() },
    subWorkspace: { notifyChanged: vi.fn(), close: vi.fn(), onChanged: vi.fn(() => () => {}) },
    config: {
      get: () => Promise.resolve({ settings: { confirmations: { destroyTab: opts.level ?? 'none', destroySubWorkspace: opts.level ?? 'none' } } }),
      onChange: () => () => {},
    },
  });
  const services = servicesOver(layout);
  const shell = (children: ReactNode): ReactElement =>
    opts.sub
      ? createElement(SubWorkspaceWindowContext.Provider, { value: { id: SUB, name: 'Sub', colour: '#336699' } }, children)
      : createElement(Fragment, null, children);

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
              { client: services.workspace, activeProjectId: layout.projectId },
              createElement(
                SubWorkspacesProvider,
                { client: services.subWorkspaces },
                // The sub-workspace list is the project window's; a sub-workspace window has none to read.
                createElement(opts.sub ? Fragment : DetachProvider, null,
                  createElement(
                    NotificationProvider,
                    null,
                    createElement(
                      ConfirmProvider,
                      null,
                      createElement(
                        ContextMenuProvider,
                        null,
                        shell(createElement(Fragment, null, createElement(TabGroup, null), createElement(Probe, null), opts.sidebar ? createElement(SubworkspacesPanel) : null)),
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
  return { user };
}

async function ready(): Promise<void> {
  await waitFor(() => expect(captured.ws?.layout).toBeTruthy());
  await screen.findByTestId('tab-t1');
}

async function chooseFromChipMenu(user: ReturnType<typeof userEvent.setup>, tabId: string, label: string): Promise<void> {
  await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId(`tab-${tabId}`) });
  await user.click(await screen.findByTestId(`menu-item-${label}`));
}

function dirtyEditor(panelId: string, filePath: string, name: string): void {
  setEditorState(panelId, { filePath, displayName: name, dirty: true, ownerKind: 'project', ownerRoot: '/proj' });
}

beforeEach(() => {
  captured.ws = null;
  captured.dirty = null;
  heldBySubWorkspaces = [];
  localStorage.clear();
});
afterEach(() => {
  __resetDirtyCloseStore();
  resetDaemonLinkForTests();
  __resetPreviewStore();
  for (const id of ['e1', 'e2', 'e3']) removeEditorState(id);
  for (const id of ['clone', 'own']) markTerminalStopped(id);
  Reflect.deleteProperty(window, 'throng');
  localStorage.clear();
});

const terminal = (id: string, origin: string): Panel => plain(id, origin, { kind: 'terminal' });
const editor = (id: string, origin: string): Panel => plain(id, origin, { kind: 'editor' });

describe('Destroy Tab in the project window', () => {
  it('ends the terminal sessions in the tab once each and announces every panel so sub-workspaces drop them', async () => {
    const { user } = mount(layoutOf(PROJECT, [plain('p1', PROJECT), row(terminal('t-a', PROJECT), terminal('t-b', PROJECT))]));
    await ready();

    await chooseFromChipMenu(user, 't2', 'Destroy Tab');

    await waitFor(() => expect(tabIds()).toEqual(['t1']));
    expect(kill.mock.calls.map((c) => c[0]).sort()).toEqual(['t-a', 't-b']);
    expect(notifyDestroyed.mock.calls.map((c) => c[0]).sort()).toEqual(['t-a', 't-b']);
  });

  it('carries the highlighted warning naming each sub-workspace that holds a panel of the tab, even at level none (FR-117)', async () => {
    const clone = plain('t-a', PROJECT);
    heldBySubWorkspaces = [
      {
        id: 'swA',
        ownerUser: 'u',
        name: 'Alpha',
        colour: '#336699',
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        tabs: [{ id: 'sa-t', title: 'T', root: clone }],
      } as SubWorkspace,
      {
        id: 'swB',
        ownerUser: 'u',
        name: 'Beta',
        colour: '#993366',
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        tabs: [{ id: 'sb-t', title: 'T', root: { ...clone } }],
      } as SubWorkspace,
      {
        id: 'swC',
        ownerUser: 'u',
        name: 'Gamma',
        colour: '#999999',
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        tabs: [{ id: 'sc-t', title: 'T', root: plain('unrelated', PROJECT) }],
      } as SubWorkspace,
    ];
    const { user } = mount(layoutOf(PROJECT, [plain('p1', PROJECT), row(terminal('t-a', PROJECT), terminal('t-b', PROJECT))]));
    await ready();
    // The sub-workspace list loads behind the mount; the menu reads it when it is asked.
    await waitFor(() => expect(heldBySubWorkspaces.length).toBe(3));

    await new Promise((r) => setTimeout(r, 50));
    await chooseFromChipMenu(user, 't2', 'Destroy Tab');

    const dialog = await screen.findByTestId('confirm-dialog');
    expect(dialog.textContent).toContain('Alpha');
    expect(dialog.textContent).toContain('Beta');
    expect(dialog.textContent).not.toContain('Gamma');
    expect(dialog.textContent).toMatch(/leave/i);
  });

  it('asks about every dirty file first, at level none, and changes nothing on Cancel', async () => {
    dirtyEditor('e1', '/proj/a.txt', 'a.txt');
    dirtyEditor('e2', '/proj/b.txt', 'b.txt');
    const { user } = mount(
      layoutOf(PROJECT, [plain('p1', PROJECT), row(editor('e1', PROJECT), editor('e2', PROJECT), terminal('t-a', PROJECT))]),
    );
    await ready();

    await chooseFromChipMenu(user, 't2', 'Destroy Tab');
    await waitFor(() => expect(captured.dirty).not.toBeNull());
    expect(captured.dirty?.files).toEqual(['a.txt', 'b.txt']);
    expect(screen.queryByTestId('confirm-dialog'), 'the destroy confirmation waits for the prompt').toBeNull();
    captured.dirty?.resolve('cancel');

    await waitFor(() => expect(captured.dirty).toBeNull());
    expect(tabIds()).toEqual(['t1', 't2']);
    expect(kill).not.toHaveBeenCalled();
    expect(notifyDestroyed).not.toHaveBeenCalled();
  });

  it('does not name a document a panel outside the destroyed tab still shows', async () => {
    dirtyEditor('e1', '/proj/shared.csv', 'shared.csv');
    dirtyEditor('e2', '/proj/own.txt', 'own.txt');
    applyPreviewUpdate({
      panelId: 'pv',
      revision: 1,
      filePath: '/proj/shared.csv',
      providerId: 'csv',
      content: null,
      dirty: true,
      parent: null,
      notice: null,
      ownsDocument: true,
    });
    // A preview panel needs a live run to survive a layout load, so the question is put to the prompt directly.
    const layout = layoutOf(PROJECT, [plain('pv', PROJECT, { kind: 'preview' }), row(editor('e1', PROJECT), editor('e2', PROJECT))]);
    const shown = renderHook(() => useDirtyCloseRequest());
    const origin = { inSubWorkspace: false, layoutProjectId: PROJECT };
    const closing = [editor('e1', PROJECT), editor('e2', PROJECT)];

    const answer = confirmDirtyDestroy(closing, layout, origin, 'Tab 2');
    await waitFor(() => expect(shown.result.current).not.toBeNull());

    expect(shown.result.current?.files).toEqual(['own.txt']);
    shown.result.current?.resolve('cancel');
    expect(await answer).toBe(false);
  });

  it('saves first, then destroys, and aborts the whole destroy when a save fails', async () => {
    dirtyEditor('e1', '/proj/a.txt', 'a.txt');
    const { user } = mount(layoutOf(PROJECT, [plain('p1', PROJECT), row(editor('e1', PROJECT), terminal('t-a', PROJECT))]));
    editorSave.mockImplementation(() => Promise.resolve({ ok: false }));
    await ready();

    await chooseFromChipMenu(user, 't2', 'Destroy Tab');
    await waitFor(() => expect(captured.dirty).not.toBeNull());
    captured.dirty?.resolve('save');

    await waitFor(() => expect(editorSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(captured.dirty).toBeNull());
    expect(tabIds()).toEqual(['t1', 't2']);
    expect(kill).not.toHaveBeenCalled();
  });
});

describe('deleting a sub-workspace from the sidebar', () => {
  it('names the unsaved files its editors hold, whichever window shows them, and stops on Cancel', async () => {
    const list = vi.fn(() =>
      Promise.resolve([
        { panelId: 'own-e', absPath: '/sub/notes.txt', dirty: true, ownerKind: 'subworkspace' },
        { panelId: 'clean-e', absPath: '/sub/clean.txt', dirty: false, ownerKind: 'subworkspace' },
        { panelId: 'other-e', absPath: '/proj/other.txt', dirty: true, ownerKind: 'project' },
      ]),
    );
    Reflect.set(window, 'throng', { editor: { list, save: vi.fn() } });
    const shown = renderHook(() => useDirtyCloseRequest());

    const answer = confirmDirtySubWorkspaceDelete([editor('own-e', SUB_OWNER), editor('clean-e', SUB_OWNER)], 'Sub');
    await waitFor(() => expect(shown.result.current).not.toBeNull());

    expect(shown.result.current?.files).toEqual(['notes.txt']);
    shown.result.current?.resolve('cancel');
    expect(await answer).toBe(false);
  });

  it('does not name a document a panel that survives the delete still shows (FR-119)', async () => {
    applyPreviewUpdate({
      panelId: 'pv',
      revision: 1,
      filePath: '/sub/shared.csv',
      providerId: 'csv',
      content: null,
      dirty: true,
      parent: null,
      notice: null,
      ownsDocument: true,
    });
    const list = vi.fn(() =>
      Promise.resolve([
        { panelId: 'own-e', absPath: '/sub/shared.csv', dirty: true, ownerKind: 'subworkspace' },
        { panelId: 'own-f', absPath: '/sub/own.txt', dirty: true, ownerKind: 'subworkspace' },
      ]),
    );
    Reflect.set(window, 'throng', { editor: { list, save: vi.fn() } });
    const shown = renderHook(() => useDirtyCloseRequest());
    const surviving = layoutOf(PROJECT, [plain('pv', PROJECT, { kind: 'preview' }), plain('p1', PROJECT)]);

    const answer = confirmDirtySubWorkspaceDelete([editor('own-e', SUB_OWNER), editor('own-f', SUB_OWNER)], 'Sub', [surviving]);
    await waitFor(() => expect(shown.result.current).not.toBeNull());

    expect(shown.result.current?.files).toEqual(['own.txt']);
    shown.result.current?.resolve('cancel');
    expect(await answer).toBe(false);
  });

  it('asks nothing when no owned editor is dirty', async () => {
    Reflect.set(window, 'throng', { editor: { list: vi.fn(() => Promise.resolve([])), save: vi.fn() } });
    expect(await confirmDirtySubWorkspaceDelete([editor('own-e', SUB_OWNER)], 'Sub')).toBe(true);
  });
});

describe('the Destroy Tab confirmation says what ends and what keeps running (FR-117)', () => {
  it('names the sessions the destroy ends and the ones that stay in their project', async () => {
    markTerminalRunning('clone');
    markTerminalRunning('own');
    const layout = layoutOf(SUB_OWNER, [plain('s1', SUB_OWNER), row(plain('clone', PROJECT), plain('own', SUB_OWNER))]);
    const { user } = mount(layout, { sub: true, level: 'single' });
    await ready();

    await chooseFromChipMenu(user, 't2', 'Destroy Tab');

    const message = (await screen.findByTestId('confirm-message')).textContent ?? '';
    expect(message).toMatch(/1 running (terminal|session)[^.]* end/i);
    expect(message).toMatch(/1[^.]* keeps? running in its project/i);
    await user.click(screen.getByTestId('confirm-cancel'));
  });
});

describe('closing the last panel of a sub-workspace (FR-122, FR-123)', () => {
  it('releases the editor it owned as destroying the sub-workspace does', async () => {
    setEditorState('e1', { filePath: '/sub/a.txt', displayName: 'a.txt', dirty: false, ownerKind: 'subworkspace', ownerRoot: null });
    const { user } = mount(layoutOf(SUB_OWNER, [editor('e1', SUB_OWNER)]), { sub: true });
    await ready();

    await user.click(await screen.findByTestId('panel-close-e1'));
    const accept = await screen.findByTestId('confirm-accept');
    await user.click(accept);

    await waitFor(() => expect(window.throng?.subWorkspace?.close).toHaveBeenCalledWith(SUB));
    expect(getEditorState('e1'), 'the editor state outlived the sub-workspace').toBeUndefined();
  });
});

describe('Destroy on a sub-workspace in the sidebar, with the real shape of its panels (FR-122, FR-123)', () => {
  it('asks about, and releases, the panels that carry the sub-workspace’s own origin, and not the project clones', async () => {
    heldBySubWorkspaces = [
      {
        id: SUB,
        ownerUser: 'u',
        name: 'Sub',
        colour: '#336699',
        tabs: [{ id: 'st1', title: 'T', root: row(editor('own-e', SUB_OWNER), plain('clone', PROJECT)) }],
        bounds: { x: 0, y: 0, width: 800, height: 600 },
      },
    ];
    const { user } = mount(layoutOf(PROJECT, [plain('p1', PROJECT)]), { sidebar: true });
    const list = vi.fn(() =>
      Promise.resolve([
        { panelId: 'own-e', absPath: '/sub/notes.txt', dirty: true, ownerKind: 'subworkspace' },
        { panelId: 'clone', absPath: '/proj/other.txt', dirty: true, ownerKind: 'project' },
      ]),
    );
    Reflect.set(window.throng!.editor!, 'list', list);
    await ready();

    await user.click(await screen.findByTestId(`subworkspace-delete-${SUB}`));

    // The prompt names the sub-workspace's own editor's file: the match on the origin worked.
    await waitFor(() => expect(captured.dirty).not.toBeNull());
    expect(captured.dirty?.files).toEqual(['notes.txt']);
    captured.dirty?.resolve('discard');

    // Released here as the sub-workspace's own panels: attention marks drop for the owned one alone.
    await waitFor(() => expect(panelsDestroyed).toHaveBeenCalled());
    expect(panelsDestroyed.mock.calls.flatMap((c) => c[0] as string[])).toEqual(['own-e']);
  });
});

describe('Destroy Other Tabs', () => {
  it('ends the sessions of every other tab and names the dirty files of all of them once', async () => {
    dirtyEditor('e1', '/proj/a.txt', 'a.txt');
    dirtyEditor('e2', '/proj/b.txt', 'b.txt');
    const { user } = mount(
      layoutOf(PROJECT, [plain('p1', PROJECT), row(editor('e1', PROJECT), terminal('t-a', PROJECT)), editor('e2', PROJECT)]),
    );
    await ready();

    await chooseFromChipMenu(user, 't1', 'Destroy other tabs');
    await waitFor(() => expect(captured.dirty).not.toBeNull());
    expect(captured.dirty?.files).toEqual(['a.txt', 'b.txt']);
    captured.dirty?.resolve('discard');

    await waitFor(() => expect(tabIds()).toEqual(['t1']));
    expect(kill.mock.calls.map((c) => c[0])).toEqual(['t-a']);
  });
});

describe('inside a sub-workspace window', () => {
  it('keeps the session of a cloned project panel running and ends the one the sub-workspace owns', async () => {
    const { user } = mount(
      layoutOf(SUB_OWNER, [plain('s1', SUB_OWNER), row(terminal('clone', PROJECT), terminal('own', SUB_OWNER))]),
      { sub: true },
    );
    await ready();

    await chooseFromChipMenu(user, 't2', 'Destroy Tab');

    await waitFor(() => expect(tabIds()).toEqual(['t1']));
    expect(kill.mock.calls.map((c) => c[0])).toEqual(['own']);
    expect(notifyDestroyed, 'a sub-workspace destroy stays local').not.toHaveBeenCalled();
  });

  it('destroys the last tab as the sub-workspace, ending only what it owns', async () => {
    // Plain panels hosting a running session: a terminal view would need a canvas jsdom does not have.
    markTerminalRunning('clone');
    markTerminalRunning('own');
    const { user } = mount(layoutOf(SUB_OWNER, [row(plain('clone', PROJECT), plain('own', SUB_OWNER))]), { sub: true });
    await ready();

    await chooseFromChipMenu(user, 't1', 'Destroy Tab');
    await screen.findByTestId('confirm-dialog'); // the sub-workspace's own confirmation, whatever the level
    await user.click(screen.getByTestId('confirm-accept'));

    await waitFor(() => expect(kill).toHaveBeenCalled());
    expect(kill.mock.calls.map((c) => c[0])).toEqual(['own']);
    expect(window.throng?.subWorkspace?.close).toHaveBeenCalledWith(SUB);
  });
});

describe.each([
  ['the project window', false, PROJECT],
  ['a sub-workspace window', true, SUB_OWNER],
])('the tab and panel controls of %s while the daemon cannot be reached (#860)', (_where, sub, owner) => {
  const lose = (): void => act(() => setDaemonLinkForTests({ link: 'unreachable', hung: false }));
  const answers = (): void => act(() => setDaemonLinkForTests({ link: 'connected', hung: false }));
  const twoTabs = (): WorkspaceLayout => layoutOf(owner, [row(plain('p1', owner), plain('p2', owner)), terminal('t-a', owner)]);

  it('opens no split menu and no dialog, and works again once the daemon answers', async () => {
    const { user } = mount(twoTabs(), { sub, level: 'single' });
    await ready();
    lose();

    await user.click(screen.getByTestId('panel-add-p1'));
    expect(screen.queryByTestId('context-menu')).toBeNull();
    await user.click(screen.getByTestId('panel-close-p1'));
    await user.click(screen.getByTestId('tab-add'));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(tabIds()).toEqual(['t1', 't2']);

    answers();
    await user.click(screen.getByTestId('panel-add-p1'));
    expect(await screen.findByTestId('menu-item-Split Down')).toHaveAttribute('aria-disabled', 'false');
  });

  it('draws the tab menu rows that need it disabled, and leaves the ones that do not', async () => {
    const { user } = mount(twoTabs(), { sub, level: 'single' });
    await ready();
    lose();

    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tab-t2') });
    for (const label of ['Rename', 'Move Left', 'Destroy Tab', 'Destroy other tabs']) {
      expect(await screen.findByTestId(`menu-item-${label}`), label).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByTestId('menu-item-Next Tab')).toHaveAttribute('aria-disabled', 'false');
  });

  it.each(['panel-title-p1', 'tab-t2'])('starts no drag from %s', async (from) => {
    mount(twoTabs(), { sub });
    const start = vi.fn();
    Reflect.set(window.throng!, 'dragGhost', { start, move: vi.fn(), end: vi.fn(), hint: vi.fn() });
    await ready();
    lose();

    const at = { isPrimary: true, pointerId: 1, clientX: 10 };
    fireEvent.pointerDown(screen.getByTestId(from), { ...at, button: 0, clientY: 10 });
    fireEvent.pointerMove(document, { ...at, clientY: 40 });
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-drag-refused'));
    fireEvent.pointerUp(document, { ...at, clientY: 40 });

    expect(start).not.toHaveBeenCalled();
    await waitFor(() => expect(document.documentElement).not.toHaveAttribute('data-drag-refused'));
  });

  it('ends no session when the daemon goes while the confirmation is open', async () => {
    const { user } = mount(twoTabs(), { sub, level: 'single' });
    await ready();
    await chooseFromChipMenu(user, 't2', 'Destroy Tab');
    await screen.findByTestId('confirm-dialog');
    lose();
    await user.click(screen.getByTestId('confirm-accept'));

    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(tabIds()).toEqual(['t1', 't2']);
    expect(kill).not.toHaveBeenCalled();
    expect(notifyDestroyed).not.toHaveBeenCalled();
  });
});
