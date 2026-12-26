/**
 * #533 — a dev build running on ANOTHER checkout's daemon says so, once, and the status bar's daemon
 * indicator is the control that replaces it with this build's (the 029 pattern: the notice reports,
 * the status bar acts).
 *
 * Layer: component — what the indicator draws, the one notice it raises and the call its click makes are
 * all renderer behaviour. Whether main reports the condition and retires the daemon is
 * `integration/daemon-foreign-instance.test.ts`.
 */
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { DaemonIndicator } from '../../src/renderer/statusbar/daemon-indicator.js';

const CHECKOUT = 'D:\\git\\throng\\.claude\\worktrees\\S055-I5-I133-resource-monitor';

type Foreign = { checkout: string } | null;

function stubDaemon(foreign: Foreign): { replaceForeign: ReturnType<typeof vi.fn>; push: (f: Foreign) => void } {
  let listener: ((f: Foreign) => void) | null = null;
  const replaceForeign = vi.fn(async () => ({ ok: true }));
  (window as unknown as { throng: unknown }).throng = {
    daemon: {
      state: async () => ({ status: 'running', since: 0 }),
      onState: () => () => undefined,
      restart: async () => ({ ok: true }),
      foreign: async () => foreign,
      onForeign: (cb: (f: Foreign) => void) => {
        listener = cb;
        return () => {
          listener = null;
        };
      },
      replaceForeign,
    },
  };
  return { replaceForeign, push: (f) => listener?.(f) };
}

/** The indicator once it shows another checkout's daemon: it is drawn green first, before the foreign read answers. */
async function foreignIndicator(): Promise<HTMLElement> {
  const indicator = await screen.findByTestId('status-daemon');
  await waitFor(() => expect(screen.getByTestId('status-daemon')).toHaveAttribute('data-status', 'foreign'));
  return screen.getByTestId('status-daemon') ?? indicator;
}

function mount(): void {
  render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
}

afterEach(() => {
  delete (window as unknown as { throng?: unknown }).throng;
});

describe('another checkout\u2019s daemon (#533)', () => {
  it('draws the indicator naming the checkout, and raises one notice that names it too', async () => {
    stubDaemon({ checkout: CHECKOUT });
    mount();

    const indicator = await foreignIndicator();
    expect(indicator.getAttribute('title')).toContain(CHECKOUT);

    const notices = await screen.findAllByTestId('daemon-foreign');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toHaveTextContent('S055-I5-I133-resource-monitor');
  });

  it('replaces it with this build\u2019s daemon when the indicator is clicked', async () => {
    const { replaceForeign } = stubDaemon({ checkout: CHECKOUT });
    mount();

    fireEvent.click(await foreignIndicator());

    await waitFor(() => expect(replaceForeign).toHaveBeenCalledTimes(1));
  });

  // #860 hand test — the daemon status is always drawn; once the daemon is this build's it is green and does nothing.
  it('shows the daemon connected once it is this build\u2019s again', async () => {
    const { push } = stubDaemon({ checkout: CHECKOUT });
    mount();
    await foreignIndicator();

    push(null);

    await waitFor(() => expect(screen.getByTestId('status-daemon')).toHaveAttribute('data-link', 'connected'));
    expect(screen.getByTestId('status-daemon').tagName).not.toBe('BUTTON');
  });

  /*
   * #685 \u2014 a notice lasts as long as its condition. After the indicator replaced the daemon, main pushes `null`; the
   * toast and its Notifications-panel entry both said the window was still on another checkout's daemon, and the user
   * had to dismiss each by hand.
   */
  it('takes its toast and its Notifications-panel entry down once the daemon is this build\u2019s again (#685)', async () => {
    const { push } = stubDaemon({ checkout: CHECKOUT });
    const add = vi.fn(async () => ({ outcome: 'added' as const, id: 'entry-foreign' }));
    const dismiss = vi.fn(async () => undefined);
    (window as unknown as { throng: Record<string, unknown> }).throng.notifications = {
      add,
      dismiss,
      list: async () => ({ pendingCount: 0 }),
      onChanged: () => () => undefined,
    };
    mount();
    await screen.findByTestId('daemon-foreign');
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ testId: 'daemon-foreign' })));

    push(null);

    await waitFor(() => expect(dismiss).toHaveBeenCalledWith('entry-foreign'));
    // Asserted once the withdrawal has run, not polled: a poll can catch the card between renders and pass.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('daemon-foreign')).toBeNull();
  });

  it('shows this build\u2019s own daemon as connected, with no notice', async () => {
    stubDaemon(null);
    mount();
    // Give the state and foreign reads their turn before asserting.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('status-daemon')).toHaveAttribute('data-link', 'connected');
    expect(screen.queryByTestId('daemon-foreign')).toBeNull();
  });
});
