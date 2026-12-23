/**
 * #860 hand test — the gate over every control marked as needing the daemon (`common/daemon-link.ts`), and a menu's
 * rows. Marked, a control takes no press while the daemon cannot be reached, and takes them again once it answers.
 *
 * Layer: component — the gate is a window listener over real elements. Which controls carry the mark is
 * `unit/needs-daemon-marks.test.ts`.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAG_NEEDS_DAEMON,
  NEEDS_DAEMON,
  onDaemonRefusal,
  resetDaemonLinkForTests,
  setDaemonLinkForTests,
} from '../../src/renderer/common/daemon-link.js';
import { ContextMenu } from '../../src/renderer/workspace/context-menu.js';

const lose = (): void => act(() => setDaemonLinkForTests({ link: 'unreachable', hung: false }));
const answers = (): void => act(() => setDaemonLinkForTests({ link: 'connected', hung: false }));

beforeEach(() => resetDaemonLinkForTests());
afterEach(() => resetDaemonLinkForTests());

describe('a marked control', () => {
  it('takes no click and no key while the daemon is down, says why, and works again when it answers', async () => {
    const user = userEvent.setup({ delay: null });
    const pressed = vi.fn();
    render(createElement('button', { ...NEEDS_DAEMON, onClick: pressed }, 'Split'));
    lose();
    const refused = vi.fn();
    onDaemonRefusal(refused);

    await user.click(screen.getByRole('button'));
    screen.getByRole('button').focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(pressed).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalledTimes(3);

    answers();
    await user.click(screen.getByRole('button'));
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('leaves alone a control with no mark, and one on a surface only dragging needs the daemon for', async () => {
    const user = userEvent.setup({ delay: null });
    const pressed = vi.fn();
    render(
      createElement(
        'div',
        null,
        createElement('button', { onClick: pressed }, 'Save'),
        createElement('div', DRAG_NEEDS_DAEMON, createElement('button', { onClick: pressed }, 'Focus Mode')),
      ),
    );
    lose();
    await user.click(screen.getByText('Save'));
    await user.click(screen.getByText('Focus Mode'));
    expect(pressed).toHaveBeenCalledTimes(2);
  });
});

describe('a menu row that needs the daemon', () => {
  it('is drawn disabled while the daemon is down, in a menu already open, and comes back with it', async () => {
    const user = userEvent.setup({ delay: null });
    const split = vi.fn();
    const zoom = vi.fn();
    render(
      createElement(ContextMenu, {
        x: 0,
        y: 0,
        onClose: () => undefined,
        items: [
          { label: 'Split', section: 'create', needsDaemon: true, onClick: split },
          { label: 'Zoom', section: 'viewState', onClick: zoom },
        ],
      }),
    );
    const row = (): HTMLElement => screen.getByTestId('menu-item-Split');
    expect(row()).toHaveAttribute('aria-disabled', 'false');

    lose();
    expect(row()).toHaveAttribute('aria-disabled', 'true');
    expect(row()).toHaveAttribute('data-needs-daemon');
    expect(row().title).toMatch(/daemon/i);
    expect(screen.getByTestId('menu-item-Zoom')).toHaveAttribute('aria-disabled', 'false');
    await user.click(row());
    expect(split).not.toHaveBeenCalled();

    answers();
    expect(row()).toHaveAttribute('aria-disabled', 'false');
    await user.click(row());
    expect(split).toHaveBeenCalledTimes(1);
  });
});
