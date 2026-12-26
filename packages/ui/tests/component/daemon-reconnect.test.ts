/**
 * #860 hand test — throng started while its daemon was stopped listed no projects and no sub-workspaces, and stayed
 * empty after the daemon was restarted. Once the daemon answers again, every list this window read while it was down
 * is read again, and a project layout that failed to load loads.
 *
 * Layer: component — the stores are renderer state; main's link is a stubbed push and the daemon a stubbed bridge.
 */
import { act, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultLayout, type DaemonLinkState } from '@throng/core';
import { resetDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { ProjectsProvider, useProjects } from '../../src/renderer/state/projects-store.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspacesProvider, useSubWorkspaces } from '../../src/renderer/state/subworkspaces-store.js';
import { mountWorkspace } from './helpers/mount-workspace.js';

let pushLink: ((s: DaemonLinkState) => void) | null = null;
let daemonUp = false;

const DOWN: DaemonLinkState = { link: 'unreachable', hung: false };
const UP: DaemonLinkState = { link: 'connected', hung: false };

function daemonApi(): Record<string, unknown> {
  return {
    state: async () => ({ status: 'stopped', since: 0 }),
    onState: () => () => undefined,
    restart: async () => ({ ok: true }),
    link: async () => DOWN,
    onLink: (cb: (s: DaemonLinkState) => void) => {
      pushLink = cb;
      return () => (pushLink = null);
    },
  };
}

function stopped(): Promise<never> {
  return Promise.reject(new Error('throng daemon is not running'));
}

const bridge = {
  invoke(method: string): Promise<unknown> {
    if (!daemonUp) return stopped();
    switch (method) {
      case 'projects.list':
        return Promise.resolve({ projects: [{ id: 'p1', name: 'Proj', rootFolder: 'D:/proj' }] });
      case 'projects.categories.list':
        return Promise.resolve({ categories: [{ id: 'c1', name: 'Work', order: 1, collapsed: false }] });
      case 'subworkspace.list':
        return Promise.resolve({ subWorkspaces: [{ id: 'sw1', name: 'First', colour: '#3fb950', tabCount: 1, panelCount: 1 }] });
      default:
        return Promise.resolve({});
    }
  },
} as unknown as ThrongBridge;

/**
 * A restart from the status bar: yellow while the new daemon starts (it does not answer yet), then green. A read sent
 * on yellow met no daemon, and the window stayed empty with a notice (hand test, 2026-12-22).
 */
async function daemonAnswersAgain(): Promise<void> {
  await act(async () => {
    pushLink?.({ link: 'degraded', hung: false });
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  daemonUp = true;
  await act(async () => {
    pushLink?.(UP);
  });
}

beforeEach(() => {
  resetDaemonLinkForTests();
  daemonUp = false;
});

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
  pushLink = null;
});

describe('a window started while the daemon was stopped', () => {
  it('lists the projects and categories once the daemon answers again', async () => {
    const store: { current: ReturnType<typeof useProjects> | null } = { current: null };
    function Probe(): null {
      store.current = useProjects();
      return null;
    }
    Reflect.set(window, 'throng', { daemon: daemonApi() });
    render(createElement(ProjectsProvider, { client: new ProjectsClient(bridge) }, createElement(Probe)));
    await waitFor(() => expect(store.current?.loading).toBe(false));
    act(() => pushLink?.(DOWN));
    expect(store.current?.projects).toEqual([]);

    await daemonAnswersAgain();

    await waitFor(() => expect(store.current?.projects.map((p) => p.name)).toEqual(['Proj']));
    expect(store.current?.categories.map((c) => c.name)).toEqual(['Work']);
  });

  it('lists the sub-workspaces once the daemon answers again', async () => {
    const store: { current: ReturnType<typeof useSubWorkspaces> | null } = { current: null };
    function Probe(): null {
      store.current = useSubWorkspaces();
      return null;
    }
    Reflect.set(window, 'throng', {
      daemon: daemonApi(),
      subWorkspace: { close: () => undefined, notifyChanged: () => undefined, open: () => undefined },
    });
    render(createElement(SubWorkspacesProvider, { client: new SubWorkspacesClient(bridge) }, createElement(Probe)));
    act(() => pushLink?.(DOWN));
    await waitFor(() => expect(store.current?.subWorkspaces).toEqual([]));

    await daemonAnswersAgain();

    await waitFor(() => expect(store.current?.subWorkspaces.map((s) => s.name)).toEqual(['First']));
  });

  it('loads a layout that failed while the daemon was down, without Try again', async () => {
    const layout = createDefaultLayout('p1', { tab: 't1', panel: 'pa1' });
    const m = await mountWorkspace(layout, {
      throng: { daemon: daemonApi() },
      load: () => (daemonUp ? Promise.resolve({ layout, restored: true }) : stopped()),
      ready: false,
    });
    act(() => pushLink?.(DOWN));
    await waitFor(() => expect(m.ws().loadFailedFor).toBe('p1'));

    await daemonAnswersAgain();

    await waitFor(() => expect(m.ws().layout?.projectId).toBe('p1'));
    expect(m.ws().loadFailedFor).toBeNull();
    m.unmount();
  });
});
