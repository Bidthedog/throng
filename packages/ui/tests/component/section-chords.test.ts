/**
 * 083 FR-037 — `focus.nextSection` (Ctrl+Shift+Alt+S) and `focus.previousSection` (Ctrl+Shift+Alt+A) move between the
 * window's sections from anywhere, a terminal included: the way out of a panel's content, where Tab is the content's.
 * Pressed through the REAL `KeybindingsHandler` over the real stores. Layer: component — the lowest that mounts the
 * window dispatcher with a sections root.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h, useRef, type ReactElement, type ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@throng/core';
import type { ProjectCategoryDto, ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { ProjectsProvider, useProjects } from '../../src/renderer/state/projects-store.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { KeybindingsHandler } from '../../src/renderer/app.js';
import { SECTIONS_ROOT, useAppSections } from '../../src/renderer/common/app-sections.js';
import { useTabGroups } from '../../src/renderer/common/tab-groups.js';
import { enterPanelLevel, panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';

const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

const NOW = '2026-01-01T00:00:00.000Z';
const CATEGORY: ProjectCategoryDto = { id: 'default', name: 'default', isDefault: true, minimised: false, createdAt: NOW, updatedAt: NOW };
const PROJECT: ProjectDto = {
  id: 'p1', name: 'p1', colour: '#3b82f6', rootFolder: 'C:/c/p1', isActive: false,
  createdAt: NOW, updatedAt: NOW, hiddenPaths: [], categoryId: 'default',
};

function bridge(): ThrongBridge {
  return {
    invoke: vi.fn(async (method: string, params?: unknown): Promise<unknown> => {
      switch (method) {
        case 'projects.list': return { projects: [PROJECT] };
        case 'projects.categories.list': return { categories: [CATEGORY] };
        case 'projects.setActive': return { activeId: (params as { id: string }).id };
        case 'workspace.load': return { layout: createDefaultLayout('p1', { tab: 't1', panel: 'pn1' }), restored: true };
        case 'workspace.save': return { ok: true };
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list': return { subWorkspaces: [] };
        default: throw new Error(`unexpected RPC: ${method}`);
      }
    }),
  } as unknown as ThrongBridge;
}

function Sections({ children }: { children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useTabGroups(ref);
  useAppSections(ref);
  return h('div', { ref, [SECTIONS_ROOT]: '' }, children);
}

function ActiveWorkspace({ client, children }: { client: WorkspaceClient; children: ReactNode }): ReactElement {
  const { activeProject } = useProjects();
  return h(WorkspaceProvider, { client, activeProjectId: activeProject?.id ?? null, children });
}

function mount(): void {
  Reflect.set(window, 'throng', {
    editor: { subWorkspaceFiles: () => Promise.resolve([]) },
    projects: { onChanged: () => () => {}, notifyChanged: () => {} },
    panels: { publishIdentities: () => {} },
    panel: { notifyDestroyed: () => {} },
  });
  const b = bridge();
  render(
    h(ProjectsProvider, { client: new ProjectsClient(b) },
      h(ActiveWorkspace, { client: new WorkspaceClient(b) },
        h(NotificationProvider, null,
          h(Sections, null,
            h('header', { 'data-tab-group': 'projects-head' }, h('button', { type: 'button' }, 'New project')),
            h('div', { 'data-section': 'workspace-body', 'data-section-stop': 'true', 'data-workspace-stop': '', tabIndex: -1, 'data-testid': 'workspace' },
              h('div', { 'data-section-content': '', 'data-active-frame': 'true', 'data-panel-host': 'pn1', tabIndex: -1, 'data-testid': 'frame' },
                h('div', panelChrome('head', 'pn1'), h('button', { type: 'button' }, 'Split'), h('button', { type: 'button' }, 'Close panel')),
                h('div', { ...panelBody('pn1'), 'data-testid': 'body' },
                  h('textarea', { 'data-testid': 'terminal' }),
                  h('input', { 'data-testid': 'field', 'aria-label': 'field' }),
                  h('div', { className: 'xterm' }, h('textarea', { 'data-testid': 'xterm' }))),
                h('div', panelChrome('status', 'pn1'), h('button', { type: 'button' }, 'Wrap'), h('button', { type: 'button' }, 'Whitespace')))),
            h('header', { 'data-tab-group': 'explorer-head' }, h('button', { type: 'button' }, 'Project settings'))),
          h(KeybindingsHandler, { onToggleProjects: vi.fn(), onToggleExplorer: vi.fn(), onRevealLeft: vi.fn(), onRevealRight: vi.fn() })))),
  );
}

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

/** The chords' own presses. Each returns `false` when the window consumed the key. */
const pressNext = (target: Element): boolean => fireEvent.keyDown(target, { key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true, altKey: true });
const pressPrevious = (target: Element): boolean => fireEvent.keyDown(target, { key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true, altKey: true });
const pressSelectPanel = (target: Element): boolean => fireEvent.keyDown(target, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true, altKey: true });

describe('the section chords (083 FR-037)', () => {
  it('Ctrl+Shift+Alt+S leaves a focused terminal for the next section, and the terminal never sees it', async () => {
    mount();
    const terminal = screen.getByTestId('terminal');
    act(() => terminal.focus());
    expect(pressNext(terminal)).toBe(false); // consumed by the window
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Project settings' })));
  });

  it('Ctrl+Shift+Alt+A goes to the previous section', async () => {
    mount();
    const terminal = screen.getByTestId('terminal');
    act(() => terminal.focus());
    expect(pressPrevious(terminal)).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New project' })));
  });
});

// Select panel steps out one mode: Panel Body Mode to Panel Mode (the body stop), Panel Mode to Workspace Mode (the
// frame), Workspace Mode to App Mode (the tab body).
describe('the Select panel chord', () => {
  it('Ctrl+Shift+Alt+Z leaves a focused terminal for its body stop, and again for its frame; the terminal never sees it', async () => {
    mount();
    const terminal = screen.getByTestId('terminal');
    act(() => terminal.focus());
    expect(pressSelectPanel(terminal)).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('body')));
    expect(pressSelectPanel(screen.getByTestId('body'))).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('frame')));
  });

  it('from a header button goes to the frame, from the frame to the tab body, and outside a panel to the active panel’s frame', async () => {
    mount();
    const split = screen.getByRole('button', { name: 'Split' });
    act(() => split.focus());
    pressSelectPanel(split);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('frame')));
    pressSelectPanel(screen.getByTestId('frame'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('workspace')));
    const button = screen.getByRole('button', { name: 'New project' });
    act(() => button.focus());
    pressSelectPanel(button);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('frame')));
  });
});

// App Mode: the tab body is the workspace's one stop and Tab moves on. Workspace Mode: a frame, and Tab stays among the
// tab's panels. Panel Mode (Enter on the frame): Tab cycles header, body and status bar and never leaves the panel;
// arrows move along the header's and status bar's buttons and stay in them.
describe('the keyboard modes', () => {
  const tab = (shift = false): void => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: shift });
  };
  it('in App Mode Tab leaves the tab body for the next section, and Shift+Tab comes back to it', async () => {
    mount();
    const workspace = await screen.findByTestId('workspace');
    act(() => workspace.focus());
    tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Project settings' }));
    tab(true);
    expect(document.activeElement).toBe(workspace);
  });

  it('in Workspace Mode Tab stays among the tab’s panels, never leaving for the next section', async () => {
    mount();
    const frame = await screen.findByTestId('frame');
    act(() => frame.focus());
    tab();
    expect(document.activeElement).toBe(frame); // one panel: the cycle has nowhere else to go
  });

  it('at panel level Tab cycles body, status bar and header, and arrows stay inside each', async () => {
    mount();
    await screen.findByTestId('frame');
    act(() => void enterPanelLevel('pn1'));
    expect(document.activeElement).toBe(screen.getByTestId('body'));
    tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Wrap' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Whitespace' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Wrap' }));
    tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Split' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close panel' }));
    tab();
    expect(document.activeElement).toBe(screen.getByTestId('body'));
    tab(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close panel' }));
    tab(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Wrap' }));
  });

  it('each panel-level stop is drawn on its own', async () => {
    mount();
    await screen.findByTestId('frame');
    act(() => void enterPanelLevel('pn1'));
    act(() => tab());
    act(() => tab());
    act(() => tab());
    expect(screen.getByTestId('body')).toHaveAttribute('data-section-focus', 'true');
    expect(screen.getByTestId('frame').closest('[data-section="workspace-body"]')).not.toHaveAttribute('data-section-focus');
  });

  it('Esc steps out one mode: Panel Body to Panel, Panel to Workspace, Workspace to App, and no further', async () => {
    mount();
    const field = screen.getByTestId('field');
    act(() => field.focus());
    expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByTestId('body'));
    expect(fireEvent.keyDown(screen.getByTestId('body'), { key: 'Escape' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByTestId('frame'));
    expect(fireEvent.keyDown(screen.getByTestId('frame'), { key: 'Escape' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByTestId('workspace'));
    expect(fireEvent.keyDown(screen.getByTestId('workspace'), { key: 'Escape' })).toBe(true);
    expect(document.activeElement).toBe(screen.getByTestId('workspace'));
  });

  it('Esc from a header or status bar button returns to Workspace Mode', async () => {
    mount();
    const wrap = screen.getByRole('button', { name: 'Wrap' });
    act(() => wrap.focus());
    fireEvent.keyDown(wrap, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByTestId('frame'));
  });

  it('leaves Esc to a terminal, and to content that uses it', async () => {
    mount();
    const xterm = screen.getByTestId('xterm');
    act(() => xterm.focus());
    expect(fireEvent.keyDown(xterm, { key: 'Escape' })).toBe(true);
    expect(document.activeElement).toBe(xterm);
    const field = screen.getByTestId('field');
    act(() => field.focus());
    const used = (e: KeyboardEvent): void => e.preventDefault();
    field.addEventListener('keydown', used);
    fireEvent.keyDown(field, { key: 'Escape' });
    field.removeEventListener('keydown', used);
    expect(document.activeElement).toBe(field);
  });

  it('Tab inside the content stays the content’s', async () => {
    mount();
    const terminal = screen.getByTestId('terminal');
    act(() => terminal.focus());
    fireEvent.keyDown(terminal, { key: 'Tab' });
    expect(document.activeElement).toBe(terminal);
  });
});
