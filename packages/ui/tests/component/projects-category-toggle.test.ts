/**
 * #924 — a category collapses and expands at once, and is saved afterwards.
 *
 * Layer: component — the header's own click and keys, drawn over the real store with a daemon the test holds.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@throng/core';
import type { ProjectCategoryDto, ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { ProjectsProvider, useProjects, type ProjectsContextValue } from '../../src/renderer/state/projects-store.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { PENDING_SHOW_DELAY_MS } from '../../src/renderer/common/pending-action.js';
import { ProjectsPanel } from '../../src/renderer/sidebar/projects-panel.js';

const PROJECT = {
  id: 'p1', name: 'Parked project', colour: '#3b82f6', rootFolder: '/c/p1', isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', hiddenPaths: [], categoryId: 'cat',
} as ProjectDto;

describe('collapsing a category', () => {
  let saved = false;
  let reads = 0;
  let answers: { ok: () => void; fail: () => void }[] = [];
  let store: ProjectsContextValue;
  const notifyChanged = vi.fn();

  const categories = (): ProjectCategoryDto[] => [
    { id: 'default', name: 'Projects', isDefault: true, minimised: false },
    { id: 'cat', name: 'Parked', isDefault: false, minimised: saved },
  ] as ProjectCategoryDto[];

  const bridge: ThrongBridge = {
    invoke<T>(method: string, params?: unknown): Promise<T> {
      const answer = (value: unknown): Promise<T> => Promise.resolve(value as T);
      if (method === 'projects.list') return answer({ projects: [PROJECT] });
      if (method === 'projects.categories.list') {
        reads += 1;
        return answer({ categories: categories() });
      }
      if (method === 'workspace.load') return answer({ layout: createDefaultLayout('p1', { tab: 't', panel: 'pn' }), restored: false });
      if (method === 'projects.categories.setMinimised') {
        const { minimised } = params as { minimised: boolean };
        return new Promise<T>((resolve, reject) => {
          answers.push({
            ok: () => {
              saved = minimised;
              resolve({ category: categories()[1] } as T);
            },
            fail: () => reject(new Error('the daemon refused it')),
          });
        });
      }
      return answer({});
    },
  };

  function Probe(): null {
    store = useProjects();
    return null;
  }

  beforeEach(async () => {
    saved = false;
    reads = 0;
    answers = [];
    notifyChanged.mockClear();
    (window as unknown as { throng: unknown }).throng = { projects: { notifyChanged, onChanged: () => () => undefined } };
    const wrap = (node: ReactNode): ReactNode =>
      createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(ContextMenuProvider, null,
        createElement(ProjectsProvider, {
          client: new ProjectsClient(bridge),
          children: createElement(WorkspaceProvider, { client: new WorkspaceClient(bridge), activeProjectId: null, children: node }),
        }))));
    render(wrap([createElement(Probe, { key: 'probe' }), createElement(ProjectsPanel, { key: 'panel' })]) as never);
    await screen.findByTestId('project-item-p1');
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { throng?: unknown }).throng;
  });

  const header = (): HTMLElement => screen.getByTestId('category-header-cat');
  const collapsed = (): boolean => header().getAttribute('aria-expanded') === 'false' && screen.queryByTestId('project-item-p1') === null;

  it.each([
    ['a click', () => fireEvent.click(header())],
    ['the chevron', () => fireEvent.click(screen.getByTestId('category-toggle-cat'))],
    ['Enter', () => { header().focus(); fireEvent.keyDown(header(), { key: 'Enter' }); }],
    ['the left arrow', () => { header().focus(); fireEvent.keyDown(header(), { key: 'ArrowLeft' }); }],
  ])('takes effect on %s, while the save is still out', (_route, act_) => {
    act_();
    expect(answers).toHaveLength(1);
    expect(collapsed()).toBe(true);
  });

  it('saves without reading the lists again, and tells the other windows', async () => {
    const before = reads;
    fireEvent.click(header());
    await act(async () => answers[0]!.ok());
    await waitFor(() => expect(notifyChanged).toHaveBeenCalledTimes(1));
    expect(reads).toBe(before);
    expect(collapsed()).toBe(true);
  });

  it('goes back when the save fails, with one notice naming the category', async () => {
    fireEvent.click(header());
    await act(async () => answers[0]!.fail());
    expect(collapsed()).toBe(false);
    expect(store.error).toBe('the daemon refused it');
    expect(store.errorSubject).toEqual({ kind: 'category', name: 'Parked' });
    expect(notifyChanged).not.toHaveBeenCalled();
  });

  it('ends as the last of several quick toggles left it, and a list read meanwhile does not undo it', async () => {
    fireEvent.click(header());
    fireEvent.click(header());
    fireEvent.click(header());
    await act(() => store.refresh());
    expect(collapsed()).toBe(true);
    await act(async () => answers[0]!.ok());
    expect(answers).toHaveLength(1);
    expect(collapsed()).toBe(true);
    expect(saved).toBe(true);
  });

  it('draws no waiting spinner: nothing on the row is waiting', async () => {
    fireEvent.click(header());
    await act(() => new Promise((r) => setTimeout(r, PENDING_SHOW_DELAY_MS + 50)));
    expect(screen.queryByTestId('pending-category:cat')).toBeNull();
  });
});
