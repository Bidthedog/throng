/**
 * 082 FR-114, FR-115, FR-123 — the panels one destroy announces are purged from the persisted sub-workspaces in ONE
 * load/strip/save pass, so a later write cannot carry an earlier one's panels back.
 *
 * Layer: component — `DetachProvider` over a recording bridge; the claim is the number and order of its RPCs, and that
 * a closed sub-workspace's record is stripped, a last panel deletes it, and an open window is told.
 */
import { render, waitFor } from '@testing-library/react';
import { createElement, useEffect, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type SubWorkspace, type WorkspaceLayout } from '@throng/core';
import { SubWorkspacesProvider } from '../../src/renderer/state/subworkspaces-store.js';
import { DetachProvider, useDetach, type DetachActions } from '../../src/renderer/workspace/detach-context.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';

const PROJECT = 'proj-1';
const panel = (id: string) => ({ type: 'panel' as const, id, originProjectId: PROJECT, title: id });
const sub = (id: string, ...panels: string[]): SubWorkspace => ({
  id,
  ownerUser: 'u',
  name: id,
  colour: '#336699',
  bounds: { x: 0, y: 0, width: 800, height: 600 },
  tabs: [
    {
      id: `${id}-t`,
      title: 'T',
      root:
        panels.length === 1
          ? panel(panels[0]!)
          : { type: 'split', orientation: 'row', children: panels.map(panel), sizes: panels.map(() => 1 / panels.length) },
    },
  ],
});

let persisted: SubWorkspace[] = [];
let slowSaveMs = 0;
const calls: Array<{ method: string; params: unknown }> = [];

function services(layout: WorkspaceLayout): Services {
  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      calls.push({ method, params });
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
          return Promise.resolve({ subWorkspaces: persisted } as T);
        case 'workspace.saveSubWorkspace': {
          const saved = (params as { subWorkspace: SubWorkspace }).subWorkspace;
          // A slow write lands only when it finishes: a read made meanwhile sees the record as it was.
          return new Promise<T>((resolve) =>
            setTimeout(() => {
              persisted = persisted.map((s) => (s.id === saved.id ? saved : s));
              resolve({ ok: true } as T);
            }, slowSaveMs),
          );
        }
        case 'workspace.deleteSubWorkspaces': {
          const ids = (params as { ids: string[] }).ids;
          persisted = persisted.filter((s) => !ids.includes(s.id));
          return Promise.resolve({ ok: true } as T);
        }
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: persisted.map((s) => ({ id: s.id, name: s.name, colour: s.colour, tabCount: 1, panelCount: 1 })) } as T);
        default:
          return Promise.resolve({ ok: true } as T);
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

let detach: DetachActions | null = null;
function Probe(): ReactElement | null {
  const d = useDetach();
  useEffect(() => {
    detach = d;
  });
  return null;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
  detach = null;
  slowSaveMs = 0;
  calls.length = 0;
});

async function mountProvider(initial: SubWorkspace[]) {
  persisted = initial;
  const close = vi.fn();
  const notifyChanged = vi.fn();
  Reflect.set(window, 'throng', { subWorkspace: { close, notifyChanged, onChanged: vi.fn(() => () => {}) } });
  const layout = { ...createDefaultLayout(PROJECT, { tab: 't1', panel: 'unused' }) };
  const s = services(layout);
  render(
    createElement(
      ServicesProvider,
      { services: s },
      createElement(
        WorkspaceProvider,
        { client: s.workspace, activeProjectId: PROJECT },
        createElement(
          SubWorkspacesProvider,
          { client: s.subWorkspaces },
          createElement(NotificationProvider, null, createElement(DetachProvider, null, createElement(Probe))),
        ),
      ),
    ),
  );
  await waitFor(() => expect(detach).not.toBeNull());
  calls.length = 0;
  return { close, notifyChanged };
}

const count = (method: string): number => calls.filter((c) => c.method === method).length;

describe('purging the panels one destroy announced', () => {
  it('reads the persisted sub-workspaces once and rewrites each affected one once', async () => {
    await mountProvider([sub('s1', 'a', 'b', 'c'), sub('s2', 'z')]);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the provider's own first read has landed
    calls.length = 0;

    detach!.purgePanel('a');
    detach!.purgePanel('b');

    await waitFor(() => expect(count('workspace.saveSubWorkspace')).toBe(1));
    // Reads before the write: one. (The reads after it refresh the lists the sidebar shows.)
    const firstSave = calls.findIndex((c) => c.method === 'workspace.saveSubWorkspace');
    expect(calls.slice(0, firstSave).filter((c) => c.method === 'workspace.loadSubWorkspaces')).toHaveLength(1);
    expect(persisted.find((s) => s.id === 's1')?.tabs[0]?.root).toMatchObject({ type: 'panel', id: 'c' });
  });

  it('finishes one pass before the next one reads, so a slow write is never read around', async () => {
    await mountProvider([sub('s1', 'a', 'b', 'c')]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    calls.length = 0;
    slowSaveMs = 120;

    detach!.purgePanel('a');
    await new Promise((resolve) => setTimeout(resolve, 60)); // the first pass is now inside its slow save
    detach!.purgePanel('b');

    await waitFor(() => expect(count('workspace.saveSubWorkspace')).toBe(2), { timeout: 3000 });
    const firstSaveDone = calls.findIndex((c) => c.method === 'workspace.saveSubWorkspace') + 1;
    const secondLoad = calls.findIndex((c, i) => i > 0 && c.method === 'workspace.loadSubWorkspaces' && i > calls.findIndex((x) => x.method === 'workspace.saveSubWorkspace'));
    expect(secondLoad).toBeGreaterThanOrEqual(firstSaveDone);
    await waitFor(() => expect(persisted[0]!.tabs[0]!.root).toMatchObject({ type: 'panel', id: 'c' }), { timeout: 2000 });
    slowSaveMs = 0;
  });

  it('strips a sub-workspace whose window is closed, and tells an open one to reload', async () => {
    const { notifyChanged } = await mountProvider([sub('s1', 'a', 'b')]);

    detach!.purgePanel('a');

    await waitFor(() => expect(count('workspace.saveSubWorkspace')).toBe(1));
    expect((persisted[0]!.tabs[0]!.root as { id?: string }).id).toBe('b');
    expect(notifyChanged).toHaveBeenCalledWith('s1');
  });

  it('deletes a sub-workspace left empty and closes its window', async () => {
    const { close } = await mountProvider([sub('s1', 'a', 'b')]);

    detach!.purgePanel('a');
    detach!.purgePanel('b');

    await waitFor(() => expect(count('workspace.deleteSubWorkspaces')).toBe(1));
    expect(persisted).toEqual([]);
    expect(close).toHaveBeenCalledWith('s1');
    expect(count('workspace.saveSubWorkspace')).toBe(0);
  });
});
