/**
 * #905 — a tab not shown since its project was loaded has an italic title, in the strip and in the tab picker.
 *
 * Layer: component — the REAL stores and `TabGroup`: the claim is which tabs carry the mark as the user opens
 * projects, shows tabs and unloads, and only the stores wired together answer that. The painted style is read from
 * the stylesheet's own rules, injected below.
 *
 * ANTI-VACUITY CONTROL: drop `noteShownTabs` from `workspace-store.tsx` and no tab is ever italic; drop
 * `forgetShownTabs` and the unload cases fail.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTab, createDefaultLayout, DEFAULT_APP_SETTINGS, type WorkspaceLayout } from '@throng/core';
import type { ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspaceWorkspaceClient } from '../../src/renderer/state/subworkspace-window-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { useWorkspace, WorkspaceProvider, type WorkspaceContextValue } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider, useProjects } from '../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { TabGroup } from '../../src/renderer/workspace/tab-group.js';
import { requestTabPicker } from '../../src/renderer/workspace/tab-picker.js';
import { __resetTabLoadedStore } from '../../src/renderer/workspace/tab-loaded-store.js';

const project = (id: string): ProjectDto => ({
  id,
  name: id,
  colour: '#3b82f6',
  rootFolder: `C:/c/${id}`,
  isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  hiddenPaths: [],
});

/** Three saved tabs, `<id>-1` to `<id>-3`, the first active. */
function savedLayout(id: string): WorkspaceLayout {
  let layout = createDefaultLayout(id, { tab: `${id}-1`, panel: `${id}-p1` });
  for (const n of [2, 3]) layout = addTab(layout, { tab: `${id}-${n}`, panel: `${id}-p${n}` });
  return { ...layout, activeTabId: `${id}-1` };
}

let ws: WorkspaceContextValue;
let projects: ReturnType<typeof useProjects>;
function Capture(): null {
  ws = useWorkspace();
  projects = useProjects();
  return null;
}

function MainWindow({ client, children }: { client: WorkspaceClient; children: ReactNode }): ReactElement {
  const { activeProject } = useProjects();
  return createElement(WorkspaceProvider, { client, activeProjectId: activeProject?.id ?? null, children });
}

/** The main window with projects `a` and `b`, or the window of sub-workspace `sub`. */
function mount(sub?: string): void {
  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed: vi.fn(), notifyRenamed: vi.fn(), notifyTyped: vi.fn(), publishIdentities: vi.fn() },
    config: { get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS }), onChange: () => () => {} },
  });
  const saved = new Map(['a', 'b'].map((id) => [id, savedLayout(id)]));
  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      const p = params as { projectId: string; layout: WorkspaceLayout; id: string; desired: string };
      switch (method) {
        case 'workspace.load': return Promise.resolve({ layout: saved.get(p.projectId), restored: true } as T);
        case 'workspace.save':
          saved.set(p.projectId, p.layout);
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces': {
          const { tabs, activeTabId } = savedLayout('s');
          return Promise.resolve({ subWorkspaces: [{ id: sub, name: 'Sub', colour: '#fff', tabs, activeTabId }] } as T);
        }
        case 'subworkspace.list': return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list': return Promise.resolve({ projects: [project('a'), project('b')] } as T);
        case 'projects.categories.list': return Promise.resolve({ categories: [] } as T);
        case 'projects.setActive': return Promise.resolve({ activeId: p.id } as T);
        case 'panelName.claim': return Promise.resolve({ granted: p.desired, adjusted: false } as T);
        default: return Promise.resolve({} as T);
      }
    },
  };
  const services: Services = {
    bridge,
    projects: new ProjectsClient(bridge),
    workspace: sub === undefined ? new WorkspaceClient(bridge) : new SubWorkspaceWorkspaceClient(bridge, sub),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
  const body = createElement(NotificationProvider, null,
    createElement(ConfirmProvider, null,
      createElement(ContextMenuProvider, null, createElement(Capture), createElement(TabGroup))));
  render(
    createElement(ConfigProvider, null,
      createElement(ServicesProvider, { services },
        createElement(ProjectsProvider, { client: services.projects },
          sub === undefined
            ? createElement(MainWindow, { client: services.workspace, children: body })
            : createElement(WorkspaceProvider, {
                client: services.workspace,
                activeProjectId: SubWorkspaceWorkspaceClient.layoutProjectId(sub),
                children: body,
              })))),
  );
}

class InertResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

let sheet: HTMLStyleElement;
beforeAll(() => {
  globalThis.ResizeObserver = InertResizeObserver;
  // Every rule that styles a tab's label or a picker row's, from the shipped stylesheet and in its order.
  const css = readFileSync(resolve(process.cwd(), 'packages/ui/src/renderer/theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = css.match(/[^{}]*\.(?:tab-chip__label|picker__label)[^{}]*\{[^{}]*\}/g) ?? [];
  sheet = document.createElement('style');
  sheet.textContent = `:root { --throng-font-tab-style: normal; }\n${rules.join('\n')}`;
  document.head.append(sheet);
});
afterAll(() => {
  sheet.remove();
  Reflect.deleteProperty(globalThis, 'ResizeObserver');
});
beforeEach(() => __resetTabLoadedStore());
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
  localStorage.clear();
});

const open = async (id: string): Promise<void> => {
  await waitFor(() => expect(projects.projects.length).toBe(2));
  await act(() => projects.switchProject(id));
  await screen.findByTestId(`tab-${id}-1`);
};
const show = (tabId: string): void => {
  fireEvent.click(screen.getByTestId(`tab-${tabId}`));
};
/** The tabs whose title is painted italic, in strip order. */
const italic = (): string[] =>
  ws.layout!.tabs
    .map((t) => t.id)
    .filter((id) => getComputedStyle(screen.getByTestId(`tab-title-${id}`)).fontStyle === 'italic');

describe('a tab not shown since its project was loaded (#905)', () => {
  it('has an italic title until it is shown, and stays normal once another tab is active', async () => {
    mount();
    await open('a');
    expect(italic()).toEqual(['a-2', 'a-3']);
    show('a-2');
    expect(italic()).toEqual(['a-3']);
    show('a-1');
    expect(italic()).toEqual(['a-3']);
  });

  it('says so to assistive technology, without changing the text of the title', async () => {
    mount();
    await open('a');
    expect(screen.getByTestId('tab-a-2')).toHaveAccessibleName(/not loaded yet/);
    expect(screen.getByTestId('tab-a-1')).not.toHaveAccessibleName(/not loaded yet/);
    expect(screen.getByTestId('tab-title-a-2').textContent).toBe(ws.layout!.tabs[1]!.title);
    show('a-2');
    expect(screen.getByTestId('tab-a-2')).not.toHaveAccessibleName(/not loaded yet/);
  });

  it('is never a tab just created, whether or not it is still active', async () => {
    mount();
    await open('a');
    let created = '';
    act(() => {
      created = ws.addTab();
      ws.setActiveTab('a-1'); // left before it was ever drawn as the active tab
    });
    expect(ws.layout!.activeTabId).toBe('a-1');
    expect(ws.layout!.tabs.map((t) => t.id)).toContain(created);
    expect(italic()).toEqual(['a-2', 'a-3']);
  });

  it('is remembered across a project switch, and starts again after an unload', async () => {
    mount();
    await open('a');
    show('a-2');
    await open('b');
    expect(italic()).toEqual(['b-2', 'b-3']);
    await open('a');
    expect(italic()).toEqual(['a-3']);

    act(() => projects.unloadProject('a'));
    await waitFor(() => expect(ws.layout).toBeNull());
    await open('a');
    expect(ws.layout!.activeTabId).toBe('a-2');
    expect(italic()).toEqual(['a-1', 'a-3']);
  });

  it('starts again for a project unloaded while another is open', async () => {
    mount();
    await open('a');
    show('a-2');
    await open('b');
    act(() => projects.unloadProject('a'));
    await open('a');
    expect(italic()).toEqual(['a-1', 'a-3']);
  });

  it('is italic in a sub-workspace window too', async () => {
    mount('sub');
    await screen.findByTestId('tab-s-1');
    expect(italic()).toEqual(['s-2', 's-3']);
    show('s-3');
    expect(italic()).toEqual(['s-2']);
  });

  it('is italic, and named as not loaded, in the tab picker', async () => {
    mount();
    await open('a');
    show('a-2');
    act(() => void requestTabPicker());
    const row = await screen.findByTestId('tabpicker-row-a-3');
    const styleOf = (id: string): string =>
      getComputedStyle(screen.getByTestId(`tabpicker-row-${id}`).querySelector('.picker__label')!).fontStyle;
    expect(styleOf('a-3')).toBe('italic');
    expect(styleOf('a-1')).not.toBe('italic');
    expect(styleOf('a-2')).not.toBe('italic');
    expect(row).toHaveAccessibleName(/not loaded yet/);
  });
});
