/**
 * #922 — a project left while its layout is loading goes on loading, and returning to it joins that load.
 *
 * Layer: component — the store's load effect, driven by the active project changing under it.
 */
import { act, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultLayout, setPanelType, type WorkspaceLayout } from '@throng/core';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/state/workspace-store.js';

type Moved = (event: { moves: { from: string; to: string }[] }) => void;

describe('returning to a project whose layout is still loading', () => {
  let loads: { projectId: string; answer: (layout?: WorkspaceLayout) => Promise<void>; fail: () => Promise<void> }[] = [];
  let shown: WorkspaceLayout | null = null;
  let loading = false;
  let moved: Moved = () => undefined;

  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      if (method !== 'workspace.load') return Promise.resolve({ ok: true } as T);
      const { projectId } = params as { projectId: string };
      return new Promise<T>((resolve, reject) => {
        loads.push({
          projectId,
          answer: (layout = createDefaultLayout(projectId, { tab: `t-${projectId}`, panel: `p-${projectId}` })) =>
            act(async () => resolve({ layout, restored: true } as T)),
          fail: () => act(async () => reject(new Error('no answer'))),
        });
      });
    },
  };
  const client = new WorkspaceClient(bridge);

  function Probe(): null {
    const ws = useWorkspace();
    shown = ws.layout;
    loading = ws.loading;
    return null;
  }
  const at = (projectId: string): ReactElement =>
    createElement(WorkspaceProvider, { client, activeProjectId: projectId, children: createElement(Probe) });

  beforeEach(() => {
    loads = [];
    (window as unknown as { throng: unknown }).throng = {
      files: { onMoved: (cb: Moved) => { moved = cb; return () => undefined; } },
    };
  });
  afterEach(() => {
    delete (window as unknown as { throng?: unknown }).throng;
  });

  it('asks for each layout once and shows the one returned to', async () => {
    const { rerender } = render(at('a'));
    rerender(at('b'));
    rerender(at('a'));
    expect(loads.map((l) => l.projectId)).toEqual(['a', 'b']);
    await loads[1]!.answer();
    expect(shown, 'the project left behind was shown').toBeNull();
    expect(loading).toBe(true);
    await loads[0]!.answer();
    expect(shown!.projectId).toBe('a');
    expect(loading).toBe(false);
  });

  it('reads a layout afresh once its load is done, since it may have changed since', async () => {
    const { rerender } = render(at('a'));
    await loads[0]!.answer();
    rerender(at('b'));
    await loads[1]!.answer();
    rerender(at('a'));
    expect(loads.map((l) => l.projectId)).toEqual(['a', 'b', 'a']);
  });

  it('does not join a load that failed', async () => {
    const { rerender } = render(at('a'));
    rerender(at('b'));
    await loads[0]!.fail();
    rerender(at('a'));
    expect(loads.map((l) => l.projectId)).toEqual(['a', 'b', 'a']);
  });

  it('follows a file moved while the project was left, in the layout it then shows', async () => {
    const { rerender } = render(at('a'));
    rerender(at('b'));
    act(() => moved({ moves: [{ from: '/a/old.ts', to: '/a/new.ts' }] }));
    rerender(at('a'));
    const layout = createDefaultLayout('a', { tab: 't', panel: 'p' });
    await loads[0]!.answer(setPanelType(layout, 'p', 'editor', { filePath: '/a/old.ts' }));
    expect(JSON.stringify(shown)).toContain('/a/new.ts');
  });
});
