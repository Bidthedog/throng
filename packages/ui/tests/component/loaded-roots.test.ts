/**
 * #922 — main is told which projects are loaded, so a project keeps its folder watch until it is unloaded, removed or
 * given another folder.
 *
 * Layer: component — what is sent follows the projects store through its own actions.
 */
import { act, render, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { LoadedRootsReporter } from '../../src/renderer/state/loaded-roots.js';
import { ProjectsProvider, useProjects, type ProjectsContextValue } from '../../src/renderer/state/projects-store.js';

const project = (id: string): ProjectDto => ({
  id,
  name: id,
  colour: '#3b82f6',
  rootFolder: `/c/${id}`,
  isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  hiddenPaths: [],
});

let store: ProjectsContextValue;
function Probe(): ReactElement | null {
  store = useProjects();
  return null;
}

describe('the loaded projects main is told of', () => {
  const setLoadedRoots = vi.fn<(roots: string[]) => void>();
  let listed: ProjectDto[] = [];

  beforeEach(async () => {
    listed = [project('a'), project('b')];
    setLoadedRoots.mockClear();
    (window as unknown as { throng: unknown }).throng = { files: { setLoadedRoots } };
    const bridge: ThrongBridge = {
      invoke<T>(method: string, params?: unknown): Promise<T> {
        const { id, rootFolder } = (params ?? {}) as { id?: string; rootFolder?: string };
        if (method === 'projects.delete') listed = listed.filter((p) => p.id !== id);
        if (method === 'projects.update') listed = listed.map((p) => (p.id === id ? { ...p, rootFolder: rootFolder ?? p.rootFolder } : p));
        return Promise.resolve({ projects: [...listed], categories: [], project: listed[0] } as unknown as T);
      },
    };
    render(createElement(ProjectsProvider, {
      client: new ProjectsClient(bridge),
      children: [createElement(Probe, { key: 'p' }), createElement(LoadedRootsReporter, { key: 'r' })],
    }));
    await waitFor(() => expect(store.projects).toHaveLength(2));
  });

  afterEach(() => {
    delete (window as unknown as { throng?: unknown }).throng;
  });

  const last = (): string[] | undefined => setLoadedRoots.mock.calls.at(-1)?.[0];

  it('follows opening, switching, unloading, a new folder and removal', async () => {
    expect(last()).toEqual([]);
    await act(() => store.switchProject('a'));
    await act(() => store.switchProject('b'));
    expect(last()).toEqual(['/c/a', '/c/b']);
    await act(async () => void (await store.updateProject({ id: 'a', rootFolder: '/d/a' })));
    expect(last()).toEqual(['/d/a', '/c/b']);
    act(() => store.unloadProject('a'));
    expect(last()).toEqual(['/c/b']);
    await act(() => store.deleteProject('b'));
    expect(last()).toEqual([]);
  });

  it('says nothing again when the list is read and nothing loaded has changed', async () => {
    await act(() => store.switchProject('a'));
    const said = setLoadedRoots.mock.calls.length;
    await act(() => store.refresh());
    await act(() => store.switchProject('a'));
    expect(setLoadedRoots.mock.calls).toHaveLength(said);
  });
});
