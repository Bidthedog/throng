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
            h('div', { 'data-section': 'workspace-body' },
              h('div', { 'data-section-content': '', 'data-section-stop': 'true', 'data-panel-host': 'pn1', tabIndex: -1, 'data-testid': 'frame' },
                h('textarea', { 'data-testid': 'terminal' }))),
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
