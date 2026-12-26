/**
 * #860 hand test — the daemon status in the status bar, and what throng does while the daemon cannot be reached.
 *
 * - The status is always drawn: green while connected, yellow while slow, red while unreachable; only red (and another
 *   checkout's daemon) makes it a button, which restarts the daemon, asking first when its process is there and hung.
 * - An action that needs the daemon is refused before it changes anything on screen, and the status flashes with the
 *   one notice about the daemon.
 *
 * Layer: component — the status, the notice and the stores are renderer behaviour; main's link is a stubbed push.
 * How main reads the link from its calls is `unit/daemon-link-monitor.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type DaemonLinkState, type Panel, type WorkspaceLayout } from '@throng/core';
import type { SubWorkspaceMetaDto } from '@throng/ipc-contract';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { DaemonIndicator } from '../../src/renderer/statusbar/daemon-indicator.js';
import { resetDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspacesProvider, useSubWorkspaces } from '../../src/renderer/state/subworkspaces-store.js';
import { mountWorkspace } from './helpers/mount-workspace.js';

let pushLink: ((s: DaemonLinkState) => void) | null = null;
const restart = vi.fn(async () => ({ ok: true }));

function daemonApi(link: DaemonLinkState): Record<string, unknown> {
  return {
    state: async () => ({ status: link.link === 'unreachable' && !link.hung ? 'stopped' : 'running', since: 0 }),
    onState: () => () => undefined,
    restart,
    link: async () => link,
    onLink: (cb: (s: DaemonLinkState) => void) => {
      pushLink = cb;
      return () => (pushLink = null);
    },
  };
}

function mountIndicator(link: DaemonLinkState): void {
  Reflect.set(window, 'throng', { daemon: daemonApi(link) });
  render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
}

const status = (): HTMLElement => screen.getByTestId('status-daemon');

beforeEach(() => {
  resetDaemonLinkForTests();
  restart.mockClear();
});

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
  pushLink = null;
});

describe('the daemon status', () => {
  it('is green and does nothing while connected, yellow while slow, and a red restart button while unreachable', async () => {
    mountIndicator({ link: 'connected', hung: false });
    await waitFor(() => expect(status()).toHaveAttribute('data-link', 'connected'));
    expect(status().tagName).toBe('SPAN');
    expect(status().getAttribute('title')).toMatch(/connected/i);

    act(() => pushLink?.({ link: 'degraded', hung: false }));
    expect(status()).toHaveAttribute('data-link', 'degraded');
    expect(status().getAttribute('title')).toMatch(/slowly/i);

    act(() => pushLink?.({ link: 'unreachable', hung: false }));
    expect(status()).toHaveAttribute('data-link', 'unreachable');
    expect(status().tagName).toBe('BUTTON');
    expect(await screen.findByTestId('daemon-error')).toHaveTextContent('can’t reach its daemon');
  });

  it('restarts a stopped daemon at once, and asks first for one that is there and not answering', async () => {
    mountIndicator({ link: 'unreachable', hung: false });
    await waitFor(() => expect(status().tagName).toBe('BUTTON'));
    fireEvent.click(status());
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(1));

    act(() => pushLink?.({ link: 'unreachable', hung: true }));
    fireEvent.click(status());
    expect(await screen.findByRole('dialog')).toHaveTextContent('every terminal it runs ends with it');
    expect(restart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Restart Daemon' }));
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(2));
  });

  it('takes its notice down once the daemon answers again', async () => {
    mountIndicator({ link: 'unreachable', hung: true });
    await screen.findByTestId('daemon-error');
    act(() => pushLink?.({ link: 'connected', hung: false }));
    await waitFor(() => expect(screen.queryByTestId('daemon-error')).toBeNull());
  });
});

describe('an action while the daemon cannot be reached', () => {
  const PROJECT = 'proj-down';
  const blank = (id: string): Panel => ({ type: 'panel', id, originProjectId: PROJECT, title: id });
  function twoPanels(): WorkspaceLayout {
    const l = createDefaultLayout(PROJECT, { tab: 't1', panel: 'p1' });
    l.tabs[0].root = { type: 'split', orientation: 'row', sizes: [0.5, 0.5], children: [blank('p1'), blank('p2')] };
    return l;
  }
  const panelIds = (l: WorkspaceLayout | null): string[] =>
    (l?.tabs[0].root.type === 'split' ? l.tabs[0].root.children : []).map((c) => (c.type === 'panel' ? c.id : ''));

  it('closes no panel and flashes the daemon status', async () => {
    const m = await mountWorkspace(twoPanels(), {
      throng: { daemon: daemonApi({ link: 'unreachable', hung: true }) },
      extras: [createElement(ConfirmProvider, { key: 'c' }, createElement(DaemonIndicator))],
    });
    await waitFor(() => expect(status()).toHaveAttribute('data-link', 'unreachable'));

    act(() => m.ws().removePanel('p2'));

    expect(panelIds(m.ws().layout)).toEqual(['p1', 'p2']);
    expect(status().className).toContain('throng-status-bar__daemon--flash');
    expect(screen.getAllByTestId('daemon-error')).toHaveLength(1);
    m.unmount();
  });

  it('shows the not-allowed cursor over the controls it would refuse, until the daemon answers', async () => {
    const m = await mountWorkspace(twoPanels(), {
      throng: { daemon: daemonApi({ link: 'unreachable', hung: false }) },
      extras: [createElement(ConfirmProvider, { key: 'c' }, createElement(DaemonIndicator))],
    });
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-daemon-down'));
    // Which controls carry the mark: `unit/needs-daemon-marks.test.ts`.
    const css = readFileSync(resolve(process.cwd(), 'packages/ui/src/renderer/theme.css'), 'utf8');
    expect(css).toMatch(/:root\[data-daemon-down\] \[data-needs-daemon\][^{]*\{\s*cursor: not-allowed/);

    act(() => pushLink?.({ link: 'connected', hung: false }));
    expect(document.documentElement).not.toHaveAttribute('data-daemon-down');
    m.unmount();
  });

  it('recolours no sub-workspace', async () => {
    const invoke = vi.fn(async (method: string): Promise<unknown> => {
      if (method === 'subworkspace.list') return { subWorkspaces: SEED };
      return {};
    });
    const { store } = mountSubWorkspaces(invoke, { link: 'unreachable', hung: false });
    await waitFor(() => expect(store.current?.subWorkspaces).toHaveLength(1));
    await waitFor(() => expect(status()).toHaveAttribute('data-link', 'unreachable'));
    invoke.mockClear();

    await act(async () => {
      await store.current!.recolour('swA', '#ff0000');
    });

    expect(invoke).not.toHaveBeenCalled();
    expect(store.current?.subWorkspaces[0].colour).toBe('#3fb950');
  });
});

const SEED: SubWorkspaceMetaDto[] = [{ id: 'swA', name: 'First', colour: '#3fb950', tabCount: 1, panelCount: 1 }];

function mountSubWorkspaces(
  invoke: (method: string) => Promise<unknown>,
  link: DaemonLinkState,
): { store: { current: ReturnType<typeof useSubWorkspaces> | null } } {
  const store: { current: ReturnType<typeof useSubWorkspaces> | null } = { current: null };
  function Probe(): null {
    store.current = useSubWorkspaces();
    return null;
  }
  Reflect.set(window, 'throng', {
    daemon: daemonApi(link),
    subWorkspace: { close: vi.fn(), notifyChanged: vi.fn(), open: vi.fn() },
  });
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(
        ConfirmProvider,
        null,
        createElement(DaemonIndicator),
        createElement(SubWorkspacesProvider, { client: new SubWorkspacesClient({ invoke } as unknown as ThrongBridge) }, createElement(Probe)),
      ),
    ),
  );
  return { store };
}
