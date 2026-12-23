/**
 * #860 hand test — a sub-workspace window loading while the daemon is stopped: a spinner in the middle of its body
 * rather than a line of text, then, once the load fails or the daemon is known to be down, a banner saying the daemon
 * cannot be reached, with a restart, and the one notice about the daemon. When the daemon answers again the load is
 * tried again.
 *
 * Layer: component — what the pane draws for each state of the workspace store and the daemon link. The store is
 * stubbed, so each state is set directly; the store's own load failure is `workspace-load-failure.test.ts`.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DaemonLinkState } from '@throng/core';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { resetDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';

const store = vi.hoisted(() => ({
  value: { layout: null as unknown, loadFailedFor: null as string | null, retryLoad: vi.fn(async () => true) },
}));
vi.mock('../../src/renderer/state/workspace-store.js', () => ({
  useWorkspace: () => store.value,
}));

const { SubWorkspacePane } = await import('../../src/renderer/subworkspace-app.js');

let pushLink: ((s: DaemonLinkState) => void) | null = null;

function mount(link: DaemonLinkState): void {
  Reflect.set(window, 'throng', {
    daemon: {
      state: async () => ({ status: 'running', since: 0 }),
      onState: () => () => undefined,
      restart: async () => ({ ok: true }),
      link: async () => link,
      onLink: (cb: (s: DaemonLinkState) => void) => {
        pushLink = cb;
        return () => (pushLink = null);
      },
    },
  });
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(ConfirmProvider, null, createElement(SubWorkspacePane, { subWorkspaceId: 'sw1' })),
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetDaemonLinkForTests();
  store.value = { layout: null, loadFailedFor: null, retryLoad: vi.fn(async () => true) };
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'throng');
  pushLink = null;
});

describe('a sub-workspace loading while the daemon is stopped', () => {
  it('shows a spinner, not text, once the load has taken a moment', async () => {
    mount({ link: 'connected', hung: false });
    expect(screen.getByTestId('subworkspace-loading')).toHaveTextContent('');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByRole('status', { name: 'Loading the sub-workspace' })).toBeInTheDocument();
    expect(screen.queryByTestId('subworkspace-daemon-banner')).toBeNull();
  });

  it('shows the daemon banner with a restart, and no spinner, once the daemon is known to be down', async () => {
    mount({ link: 'connected', hung: false });
    act(() => pushLink?.({ link: 'unreachable', hung: true }));
    const banner = screen.getByTestId('subworkspace-daemon-banner');
    expect(banner).toHaveTextContent('throng can’t reach its daemon');
    expect(screen.getByRole('button', { name: 'Restart Daemon' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading the sub-workspace' })).toBeNull();
  });

  it('offers Try again, not a restart, when the daemon answered the load with an error', async () => {
    store.value = { ...store.value, loadFailedFor: 'subworkspace:sw1' };
    mount({ link: 'connected', hung: false });
    expect(await screen.findByTestId('subworkspace-load-failure')).toHaveTextContent('could not be loaded');
    expect(screen.queryByTestId('subworkspace-daemon-banner')).toBeNull();
    expect(screen.queryByTestId('subworkspace-load-error')).toBeNull();
    act(() => screen.getByRole('button', { name: /try again/i }).click());
    expect(store.value.retryLoad).toHaveBeenCalledTimes(1);
  });

  // Loading again once the daemon answers is the workspace store's (`daemon-reconnect.test.ts`).
  it('raises the one daemon notice when the load fails', async () => {
    store.value = { ...store.value, loadFailedFor: 'subworkspace:sw1' };
    mount({ link: 'unreachable', hung: true });
    expect(await screen.findByTestId('subworkspace-load-error')).toHaveTextContent('can\u2019t reach its daemon');
  });
});
