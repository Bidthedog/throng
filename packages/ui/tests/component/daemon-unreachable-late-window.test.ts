/**
 * 082 FR-029, US4-AC2 — main holds the could-not-reach state, so a window that opens after the refusal still says it, once.
 *
 * Layer: component — what the indicator raises when it subscribes; main's state is the peer gate's own unit test.
 */
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { DaemonIndicator } from '../../src/renderer/statusbar/daemon-indicator.js';

function stub(refusedAlready: boolean, elevatedMayHoldIt = false): { push: () => void } {
  let listener: ((detail: { elevatedMayHoldIt: boolean }) => void) | null = null;
  (window as unknown as { throng: unknown }).throng = {
    daemon: {
      state: async () => ({ status: 'running', since: 0 }),
      onState: () => () => undefined,
      restart: async () => ({ ok: true }),
      foreign: async () => null,
      onForeign: () => () => undefined,
      onUnreachable: (cb: (detail: { elevatedMayHoldIt: boolean }) => void) => {
        listener = cb;
        return () => (listener = null);
      },
      unreachableNow: async () => (refusedAlready ? { elevatedMayHoldIt } : null),
    },
  };
  return { push: () => listener?.({ elevatedMayHoldIt }) };
}

afterEach(() => {
  delete (window as unknown as { throng?: unknown }).throng;
});

describe('the could-not-reach notice', () => {
  it('is raised by a window that opened after the refusal, from the state main holds', async () => {
    stub(true);
    render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
    expect(await screen.findAllByTestId('daemon-unreachable')).toHaveLength(1);
  });

  it('is not raised by a window when nothing was refused', async () => {
    stub(false);
    render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
    await new Promise((resolve) => setTimeout(resolve, 50)); // main's answer has arrived and said no
    expect(screen.queryByTestId('daemon-unreachable')).toBeNull();
  });

  it('is raised once, not twice, when the broadcast and the held state both arrive', async () => {
    const { push } = stub(true);
    render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
    await screen.findByTestId('daemon-unreachable');
    push();
    expect(screen.getAllByTestId('daemon-unreachable')).toHaveLength(1);
  });

  // #880: a normal launch on Windows cannot reach the background component an elevated throng left running.
  it('names the elevated case as a condition, with what resolves it, on a normal launch on Windows', async () => {
    stub(true, true);
    render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
    const [notice] = await screen.findAllByTestId('daemon-unreachable');
    expect(notice?.textContent).toContain('If throng last ran as administrator');
    expect(notice?.textContent).toContain('Start throng as administrator');
  });

  it('does not mention administrator rights where that case cannot arise', async () => {
    stub(true, false);
    render(createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(DaemonIndicator))));
    const [notice] = await screen.findAllByTestId('daemon-unreachable');
    expect(notice?.textContent).not.toContain('administrator');
  });
});
