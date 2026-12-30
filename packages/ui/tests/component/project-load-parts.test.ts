/**
 * #923 — what a project's row shows while it loads: nothing for a quick open, then what is loading and how far it is,
 * then its path again.
 *
 * Layer: component — the row is drawn from three stores (projects, workspace, loads) and the effects that feed them.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type Panel } from '@throng/core';
import type { ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { ProjectsProvider, useProjects, type ProjectsContextValue } from '../../src/renderer/state/projects-store.js';
import { WorkspaceProvider, useWorkspace, type WorkspaceContextValue } from '../../src/renderer/state/workspace-store.js';
import { __resetProjectLoads, LOAD_SHOW_DELAY_MS, panelLoaded, useLoadPart, usePanelLoadPart } from '../../src/renderer/state/project-load-store.js';
import { loadPartOf } from '../../src/renderer/workspace/panel-body.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ProjectsPanel } from '../../src/renderer/sidebar/projects-panel.js';

const project = (id: string): ProjectDto => ({
  id, name: id, colour: '#3b82f6', rootFolder: `/c/${id}`, isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', hiddenPaths: [],
});

let store: ProjectsContextValue;
let ws: WorkspaceContextValue;
let layouts: Record<string, { ok: () => Promise<void>; fail: () => Promise<void> }> = {};
let refuseSwitch = false;
/** Whether the stand-in file tree has listed, and which panels its tab holds. */
let filesReady = false;
let panels: string[] = [];

const bridge: ThrongBridge = {
  invoke<T>(method: string, params?: unknown): Promise<T> {
    if (method === 'projects.list') return Promise.resolve({ projects: [project('a'), project('b')] } as T);
    if (method === 'projects.categories.list') return Promise.resolve({ categories: [] } as T);
    if (method === 'projects.setActive' && refuseSwitch) return Promise.reject(new Error('refused'));
    if (method !== 'workspace.load') return Promise.resolve({ ok: true } as T);
    const { projectId } = params as { projectId: string };
    return new Promise<T>((resolveLoad, reject) => {
      layouts[projectId] = {
        ok: () => act(async () => resolveLoad({ layout: createDefaultLayout(projectId, { tab: `t-${projectId}`, panel: `p-${projectId}` }), restored: true } as T)),
        fail: () => act(async () => reject(new Error('no layout'))),
      };
    });
  },
};

function Tree({ id }: { id: string }): null {
  useLoadPart(id, 'files', 'files', filesReady);
  return null;
}
function Terminal({ projectId, id }: { projectId: string; id: string }): null {
  usePanelLoadPart(projectId, id, 'terminal');
  return null;
}
function Screen(): ReactElement {
  ws = useWorkspace();
  const active = store.activeProject?.id;
  return createElement('div', null,
    active ? createElement(Tree, { key: active, id: active }) : null,
    ws.layout ? panels.map((id) => createElement(Terminal, { key: `${ws.layout!.activeTabId}-${id}`, projectId: ws.layout!.projectId, id })) : null,
    createElement(ProjectsPanel));
}
function App(): ReactElement {
  store = useProjects();
  return createElement(WorkspaceProvider, { client: new WorkspaceClient(bridge), activeProjectId: store.activeProject?.id ?? null, children: createElement(Screen) });
}

const progress = (id: string): HTMLElement | null => screen.queryByTestId(`project-load-${id}`);
const status = (id: string): string | null => progress(id)?.querySelector('.project-item__load-status')?.textContent ?? null;
const percent = (id: string): number => Number(progress(id)?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'));
const pass = (ms: number): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms));
const open = (id: string): Promise<void> => act(async () => void store.switchProject(id));

describe('a project’s row while it loads', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    layouts = {};
    refuseSwitch = false;
    filesReady = false;
    panels = [];
    const wrap = [NotificationProvider, ConfirmProvider, ContextMenuProvider].reduceRight<ReactNode>(
      (node, Provider) => createElement(Provider as never, null, node),
      createElement(ProjectsProvider, { client: new ProjectsClient(bridge), children: createElement(App) }),
    );
    render(wrap as ReactElement);
    await pass(0);
  });

  afterEach(() => {
    cleanup();
    __resetProjectLoads();
    vi.useRealTimers();
  });

  it('keeps its path for a load that is over within the delay', async () => {
    filesReady = true;
    await open('a');
    await layouts.a!.ok();
    await pass(LOAD_SHOW_DELAY_MS * 2);
    expect(progress('a')).toBeNull();
    expect(screen.getAllByTestId('project-path')).toHaveLength(2);
  });

  it('shows what is loading once the delay passes, and moves on as each part finishes', async () => {
    panels = ['t1', 't2'];
    await open('a');
    await pass(LOAD_SHOW_DELAY_MS - 1);
    expect(progress('a')).toBeNull();
    await pass(1);
    expect(status('a')).toBe('Restoring tabs…');
    expect(percent('a')).toBe(0);
    expect(screen.getByTestId('project-item-a').querySelector('.project-item__path-held')).toHaveAttribute('aria-hidden', 'true');
    await layouts.a!.ok();
    expect(status('a')).toBe('Reading files…');
    expect(percent('a')).toBe(25);
    filesReady = true;
    await act(() => store.refresh());
    act(() => ws.setActivePanel('t-a', 'p-a'));
    act(() => ws.bumpZoom('p-a', 1));
    expect(status('a')).toBe('Starting terminals…');
    expect(percent('a')).toBe(50);
    act(() => panelLoaded('t1'));
    expect(percent('a')).toBe(75);
    act(() => panelLoaded('t2'));
    expect(progress('a')).toBeNull();
    expect(screen.getAllByTestId('project-path')).toHaveLength(2);
  });

  it('says so to assistive technology, on the row and not as an alert', async () => {
    await open('a');
    await pass(LOAD_SHOW_DELAY_MS);
    const row = screen.getByTestId('project-item-a');
    expect(row).toHaveAttribute('aria-busy', 'true');
    expect(row).toHaveAccessibleDescription('Restoring tabs…');
    expect(progress('a')!.closest('[aria-live]')).toBeNull();
    expect(progress('a')!.querySelector('[role="status"],[role="alert"]')).toBeNull();
    expect(screen.getByTestId('project-item-b')).not.toHaveAttribute('aria-busy');
  });

  it('shows two projects loading at once, the one left behind until its layout is in', async () => {
    await open('a');
    await open('b');
    await pass(LOAD_SHOW_DELAY_MS);
    expect([status('a'), status('b')]).toEqual(['Restoring tabs…', 'Restoring tabs…']);
    await layouts.a!.ok();
    expect(progress('a')).toBeNull();
    expect(status('b')).toBe('Restoring tabs…');
  });

  it('gives the path back when the layout cannot be loaded, and when the open is refused', async () => {
    await open('a');
    await pass(LOAD_SHOW_DELAY_MS);
    await layouts.a!.fail();
    expect(progress('a')).toBeNull();

    refuseSwitch = true;
    await open('b');
    await pass(LOAD_SHOW_DELAY_MS);
    expect(progress('b')).toBeNull();
  });

  it('gives the path back when the project is unloaded', async () => {
    await open('a');
    await pass(LOAD_SHOW_DELAY_MS);
    act(() => store.unloadProject('a'));
    expect(progress('a')).toBeNull();
  });

  it('stops waiting for what leaves the screen', async () => {
    filesReady = true;
    panels = ['t1', 'closed'];
    await open('a');
    await layouts.a!.ok();
    await pass(LOAD_SHOW_DELAY_MS);
    act(() => panelLoaded('t1'));
    expect(status('a')).toBe('Starting terminals…');
    panels = ['t1'];
    act(() => ws.bumpZoom('p-a', 1));
    expect(progress('a')).toBeNull();
  });

  it('goes on to the next tab when that is chosen while the first is still loading', async () => {
    filesReady = true;
    panels = ['old'];
    await open('a');
    await layouts.a!.ok();
    let other = '';
    act(() => void (other = ws.addTab()));
    act(() => ws.setActiveTab(ws.layout!.tabs.find((t) => t.id !== other)!.id));
    await pass(LOAD_SHOW_DELAY_MS * 2);
    expect(status('a')).toBe('Starting terminals…');
    const before = percent('a');
    panels = ['new'];
    act(() => ws.setActiveTab(other));
    expect(status('a'), 'the bar went with the old tab').toBe('Starting terminals…');
    expect(percent('a')).toBeGreaterThanOrEqual(before);
    await pass(LOAD_SHOW_DELAY_MS * 2);
    expect(status('a')).toBe('Starting terminals…');
    act(() => panelLoaded('new'));
    expect(progress('a')).toBeNull();
  });

  it('gives the path back when the tab chosen has nothing to load', async () => {
    filesReady = true;
    panels = ['old'];
    await open('a');
    await layouts.a!.ok();
    let other = '';
    act(() => void (other = ws.addTab()));
    act(() => ws.setActiveTab(ws.layout!.tabs.find((t) => t.id !== other)!.id));
    await pass(LOAD_SHOW_DELAY_MS * 2);
    panels = [];
    act(() => ws.setActiveTab(other));
    await pass(LOAD_SHOW_DELAY_MS);
    expect(progress('a')).toBeNull();
  });

  it('shows a tab’s first showing, and nothing for a panel opened in a tab already there', async () => {
    filesReady = true;
    await open('a');
    await layouts.a!.ok();
    await pass(LOAD_SHOW_DELAY_MS);
    panels = ['new'];
    act(() => ws.bumpZoom('p-a', 1));
    await pass(LOAD_SHOW_DELAY_MS);
    expect(progress('a'), 'a panel opened in place is not a project loading').toBeNull();

    let tab = '';
    act(() => void (tab = ws.addTab()));
    act(() => ws.setActiveTab(ws.layout!.tabs.find((t) => t.id !== tab)!.id));
    await pass(LOAD_SHOW_DELAY_MS);
    expect(status('a')).toBe('Starting terminals…');
  });
});

describe('what a panel is to its project’s load', () => {
  const panel = (over: Partial<Panel>): Panel => ({ type: 'panel', id: 'p', originProjectId: 'a', title: 'P', ...over });

  it.each([
    ['a terminal', { kind: 'terminal' }, 'terminal'],
    ['a dormant terminal', { kind: 'terminal', dormant: true }, null],
    ['an editor of a file', { kind: 'editor', config: { filePath: '/a.ts' } }, 'editor'],
    ['an editor with no file', { kind: 'editor', config: {} }, null],
    ['a preview of a file', { kind: 'preview', config: { filePath: '/a.md' } }, 'preview'],
    ['a preview with no file', { kind: 'preview', config: {} }, null],
    ['a blank panel', {}, null],
    ['Find in Files', { kind: 'findInFiles' }, null],
  ])('%s', (_what, over, kind) => {
    expect(loadPartOf(panel(over as Partial<Panel>))).toBe(kind);
  });
});

describe('the bar’s look', () => {
  const css = readFileSync(resolve(process.cwd(), 'packages/ui/src/renderer/theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const rule = (selector: string): string => css.split(`${selector} {`)[1]?.split('}')[0] ?? '';

  it('takes every colour from the row’s own text, which the theme sets', () => {
    expect(rule('.project-item__load-fill')).toMatch(/background:\s*currentColor/);
    expect(rule('.project-item__load-bar')).toMatch(/background:\s*color-mix\([^;]*currentColor/);
  });

  it('does not animate for a user who asked for less motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.project-item__load-fill\s*\{\s*transition:\s*none/);
  });
});
