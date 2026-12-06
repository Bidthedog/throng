/**
 * 068 US3 T042 (FR-026a, FR-026b, FR-027, FR-028, FR-031a, FR-033, FR-034) — the Notifications panel.
 *
 * Layer: component — what the panel renders from a snapshot, what each control sends back, its context
 * menu, and its keyboard handling; jsdom shows all of it. What main stores is T036's; what reaches the
 * panel is T040's.
 *
 * ANTI-VACUITY: Dismiss all is driven under both settings of `confirmDismissAll`, a descriptor action is
 * checked both present and hidden, and the order test seeds entries out of raise order so a panel that
 * ignored the order fails.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationActionDescriptor, NotificationEntry } from '@throng/core';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { RAISED_AT } from '../../src/renderer/common/notice-text.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { PanelFailureBanner } from '../../src/renderer/common/panel-failure-banner.js';
import { NotificationsPanel } from '../../src/renderer/notifications/notifications-panel.js';
import type { NotificationsSnapshot } from '../../src/renderer/global.js';
import { drawnIcon, iconMarkup } from './helpers/icon-markup.js';
import { getActivePane, setActivePane } from '../../src/renderer/workspace/active-pane.js';

let settingsPayload: Record<string, unknown> = { version: 1 };
let snapshot: NotificationsSnapshot;
const api = {
  add: vi.fn(),
  list: vi.fn(),
  dismiss: vi.fn(),
  dismissAll: vi.fn(),
  setOrder: vi.fn(),
  dismissLimitWarning: vi.fn(),
  onChanged: vi.fn(),
  onRepeat: vi.fn(),
  onLimitReached: vi.fn(),
};
const attention = { goTo: vi.fn(), flag: vi.fn(), onChanged: vi.fn(() => () => {}), reportFocus: vi.fn(), onToast: vi.fn(() => () => {}) };
let clipboardWrites: string[] = [];

const entry = (id: string, over: Partial<NotificationEntry> = {}): NotificationEntry => ({
  id,
  key: id,
  severity: 'error',
  title: `Title ${id}`,
  message: `Message ${id}`,
  details: [],
  copyText: `Copy text ${id}`,
  affected: [],
  actions: [],
  raisedAt: 1000,
  repeatCount: 1,
  ...over,
});

const snap = (entries: NotificationEntry[], order: NotificationsSnapshot['order'] = 'oldest'): NotificationsSnapshot => ({
  entries,
  order,
  pendingCount: 0,
  pendingSeverity: null,
  limit: 100,
});

beforeEach(() => {
  settingsPayload = { version: 1 };
  snapshot = snap([]);
  clipboardWrites = [];
  for (const fn of Object.values(api)) fn.mockReset();
  api.list.mockImplementation(() => Promise.resolve(snapshot));
  for (const name of ['dismiss', 'dismissAll', 'setOrder'] as const) {
    api[name].mockImplementation(() => Promise.resolve(snapshot));
  }
  api.onChanged.mockImplementation(() => () => {});
  api.onRepeat.mockImplementation(() => () => {});
  api.onLimitReached.mockImplementation(() => () => {});
  attention.goTo.mockReset();
  attention.flag.mockReset();
  Reflect.set(window, 'throng', {
    notices: { log: () => {} },
    config: { get: () => Promise.resolve({ settings: settingsPayload }) },
    clipboard: { write: (e: { text: string }) => { clipboardWrites.push(e.text); return Promise.resolve(); } },
    notifications: api,
    attention,
    osName: 'windows',
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

const loaded = { value: false };
function Loaded(): ReactElement | null {
  loaded.value = useConfigLoaded();
  return null;
}

interface Mounted {
  runAction: ReturnType<typeof vi.fn>;
  onToggleMinimise: ReturnType<typeof vi.fn>;
}

async function mount(
  over: { minimised?: boolean; targetExists?: (a: NotificationActionDescriptor) => boolean; extra?: ReactElement } = {},
): Promise<Mounted> {
  loaded.value = false;
  const runAction = vi.fn();
  const onToggleMinimise = vi.fn();
  render(
    createElement(
      ConfigProvider,
      null,
      createElement(
        NotificationProvider,
        null,
        createElement(
          ConfirmProvider,
          null,
          createElement(
            ContextMenuProvider,
            null,
            createElement(Loaded, { key: 'loaded' }),
            createElement(NotificationsPanel, {
              minimised: over.minimised ?? false,
              onToggleMinimise,
              targetExists: over.targetExists ?? (() => true),
              runAction,
            }),
            over.extra ?? null,
          ),
        ),
      ),
    ),
  );
  await waitFor(() => expect(loaded.value).toBe(true));
  await act(async () => {
    await Promise.resolve();
  });
  return { runAction, onToggleMinimise };
}

const messages = (): string[] =>
  screen.queryAllByTestId('notification-entry').map((el) => within(el).getByTestId('notification-message').textContent ?? '');

describe('entries and order (FR-027, FR-028)', () => {
  it('renders the entries oldest first by default, whatever order they were stored in', async () => {
    snapshot = snap([entry('b', { raisedAt: 3000 }), entry('a', { raisedAt: 1000 }), entry('c', { raisedAt: 2000 })]);
    await mount();
    expect(messages()).toEqual(['Message a', 'Message c', 'Message b']);
  });

  it('honours the chosen order', async () => {
    snapshot = snap([entry('a', { raisedAt: 1000 }), entry('b', { raisedAt: 3000 }), entry('c', { raisedAt: 2000 })], 'newest');
    await mount();
    expect(messages()).toEqual(['Message b', 'Message c', 'Message a']);
  });

  it('shows the heading, details and affected rows of an entry', async () => {
    snapshot = snap([entry('a', { details: ['one.md'], affected: [{ label: 'Alpha — Tab — Panel' }] })]);
    await mount();
    const card = screen.getByTestId('notification-entry');
    expect(card.textContent).toContain('Title a');
    expect(card.textContent).toContain('one.md');
    expect(card.textContent).toContain('Alpha — Tab — Panel');
    expect(card.className).toContain('notification-entry--error');
  });

  it('says so, centred, with a (?) to its guide section, when it is empty (083 FR-035)', async () => {
    await mount();
    const empty = screen.getByTestId('notifications-empty');
    expect(empty.textContent?.trim()).toBe('You have no notifications yet!');
    expect(empty.className).toContain('pane-empty');
    const help = screen.getByTestId('notifications-empty-help');
    expect(help.closest('.pane-empty__help')).not.toBeNull();
    expect(help.getAttribute('data-help-link-url')).toMatch(/guide\/notifications\/#read-and-act-on-notifications$/);
    expect(screen.queryByTestId('notification-entry')).toBeNull();
  });

  it('opens Settings → Notifications from a cog, the header’s first button (083 FR-036)', async () => {
    const openPreferences = vi.fn();
    Reflect.set(window, 'throng', { ...(Reflect.get(window, 'throng') as object), openPreferences });
    await mount();
    const cog = screen.getByTestId('notifications-settings');
    expect(cog.closest('.panel__header-actions')?.querySelector('button')).toBe(cog);
    expect(cog.getAttribute('title')).toBe('Notification settings');
    fireEvent.click(cog);
    expect(openPreferences).toHaveBeenCalledWith('settings', 'Notifications');
  });

  it('scrolls when the list overflows: a bounded region whose entries, not the list, are the Tab stops (083 FR-021)', async () => {
    snapshot = snap([entry('a')]);
    await mount();
    const list = screen.getByTestId('notifications-list');
    expect(list.hasAttribute('tabindex')).toBe(false);
    expect(screen.getByTestId('notification-entry').tabIndex).toBe(0);
    expect(list.getAttribute('aria-label')).toBe('Notifications');
  });

  it('orders from the header: a control that sends the chosen order to main', async () => {
    snapshot = snap([entry('a')]);
    await mount();
    fireEvent.click(screen.getByTestId('notifications-order'));
    fireEvent.click(await screen.findByTestId('menu-item-Newest first'));
    expect(api.setOrder).toHaveBeenCalledWith('newest');
  });
});

describe('each entry’s own controls (FR-031a)', () => {
  it('has a dismiss and a copy, and they do their jobs', async () => {
    snapshot = snap([entry('a'), entry('b')]);
    await mount();
    fireEvent.click(screen.getByTestId('notification-dismiss-a'));
    expect(api.dismiss).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByTestId('notification-copy-b'));
    await waitFor(() => expect(clipboardWrites).toEqual([`Timestamp: ${RAISED_AT.format(1000)}\nCopy text b`]));
    expect(await screen.findByTestId('copied-flyout')).toHaveTextContent('Copied to clipboard');
  });

  it('draws no go-to-panel control (FR-063): the entry is the link, and a click on it runs the go-to', async () => {
    const goTo: NotificationActionDescriptor = { kind: 'goToPanel', panelId: 'p9', label: 'Go to panel' };
    snapshot = snap([entry('a', { actions: [goTo] })]);
    const { runAction } = await mount();
    expect(screen.queryByTestId('notification-action-a-0')).toBeNull();
    expect(screen.queryByTitle('Go to panel')).toBeNull();
    fireEvent.click(screen.getByTestId('notification-message'));
    expect(runAction).toHaveBeenCalledWith(goTo);
  });

  it('HIDES an action whose target no longer exists, keeping the entry', async () => {
    snapshot = snap([
      entry('a', { actions: [{ kind: 'goToPanel', panelId: 'gone', label: 'Go to panel' }, { kind: 'openPreferences', section: 'Notifications', label: 'Open settings' }] }),
    ]);
    await mount({ targetExists: (a) => a.kind !== 'goToPanel' });
    expect(screen.queryByTestId('notification-action-a-0')).toBeNull();
    expect(screen.getByTestId('notification-action-a-1').getAttribute('title')).toBe('Open settings');
    expect(screen.getByTestId('notification-entry')).toBeInTheDocument();
  });
});

describe('Dismiss all (FR-026a, FR-026b, FR-026c)', () => {
  it('asks first while confirmDismissAll is on, does nothing on Cancel, and dismisses on accept', async () => {
    snapshot = snap([entry('a'), entry('b')]);
    await mount();
    fireEvent.click(screen.getByTestId('notifications-dismiss-all'));
    expect(await screen.findByTestId('confirm-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-cancel'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.dismissAll).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('notifications-dismiss-all'));
    fireEvent.click(await screen.findByTestId('confirm-accept'));
    await waitFor(() => expect(api.dismissAll).toHaveBeenCalledTimes(1));
  });

  it('does not ask when confirmDismissAll is off', async () => {
    settingsPayload = { version: 1, notifications: { confirmDismissAll: false } };
    snapshot = snap([entry('a')]);
    await mount();
    fireEvent.click(screen.getByTestId('notifications-dismiss-all'));
    await waitFor(() => expect(api.dismissAll).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('leaves attention marks alone: it calls nothing on the attention bridge', async () => {
    settingsPayload = { version: 1, notifications: { confirmDismissAll: false } };
    snapshot = snap([entry('a', { severity: 'attention', key: 'group:attention:p1' })]);
    await mount();
    fireEvent.click(screen.getByTestId('notifications-dismiss-all'));
    await waitFor(() => expect(api.dismissAll).toHaveBeenCalled());
    expect(attention.goTo).not.toHaveBeenCalled();
    expect(attention.flag).not.toHaveBeenCalled();
  });

  it('is disabled when there is nothing to dismiss', async () => {
    await mount();
    expect(screen.getByTestId('notifications-dismiss-all')).toBeDisabled();
  });
});

describe('every action has a context-menu item, every control an icon (Principle VI)', () => {
  it('offers Dismiss all, the four orders and Minimise from the panel’s menu', async () => {
    snapshot = snap([entry('a')]);
    await mount();
    fireEvent.contextMenu(screen.getByTestId('notifications-panel'));
    for (const label of ['Dismiss all', 'Oldest first', 'Newest first', 'Priority, oldest first', 'Priority, newest first', 'Minimise']) {
      expect(await screen.findByTestId(`menu-item-${label}`), label).toBeInTheDocument();
    }
  });

  it('offers Restore instead of Minimise while minimised', async () => {
    const { onToggleMinimise } = await mount({ minimised: true });
    fireEvent.contextMenu(screen.getByTestId('notifications-panel'));
    fireEvent.click(await screen.findByTestId('menu-item-Restore'));
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('menu-item-Minimise')).toBeNull();
  });

  it('offers Copy, Dismiss and the entry’s actions from an entry’s menu', async () => {
    snapshot = snap([entry('a', { actions: [{ kind: 'goToPanel', panelId: 'p9', label: 'Go to panel' }] })]);
    const { runAction } = await mount();
    fireEvent.contextMenu(screen.getByTestId('notification-entry'));
    expect(await screen.findByTestId('menu-item-Copy')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-Dismiss')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menu-item-Go to panel'));
    expect(runAction).toHaveBeenCalledTimes(1);
  });

  it('draws every control as a themed icon button, never a text label', async () => {
    snapshot = snap([entry('a', { actions: [{ kind: 'goToPanel', panelId: 'p9', label: 'Go to panel' }] })]);
    await mount();
    const buttons = within(screen.getByTestId('notifications-panel')).getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const button of buttons) {
      expect(button.querySelector('.icon[aria-hidden="true"]'), button.getAttribute('data-testid') ?? '').not.toBeNull();
      expect(button.getAttribute('title'), button.getAttribute('data-testid') ?? '').toBeTruthy();
    }
  });

  it('has a minimise control in the header that asks its owner to toggle', async () => {
    const { onToggleMinimise } = await mount();
    fireEvent.click(screen.getByTestId('notifications-minimise'));
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
  });

  it('shows only its header while minimised', async () => {
    snapshot = snap([entry('a')]);
    await mount({ minimised: true });
    expect(screen.getByTestId('notifications-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('notifications-list')).toBeNull();
    expect(screen.queryByTestId('notifications-empty')).toBeNull();
    expect(screen.getByTestId('notifications-restore')).toBeInTheDocument();
  });
});

describe('the keyboard (FR-033)', () => {
  it('makes each entry a tab stop; Delete dismisses it and Enter goes to its panel (FR-063)', async () => {
    const goTo: NotificationActionDescriptor = { kind: 'goToPanel', panelId: 'p9', label: 'Go to panel' };
    snapshot = snap([entry('a', { actions: [goTo] })]);
    const { runAction } = await mount();
    const card = screen.getByTestId('notification-entry');
    expect(card.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(runAction).toHaveBeenCalledWith(goTo);
    fireEvent.keyDown(card, { key: 'Delete' });
    expect(api.dismiss).toHaveBeenCalledWith('a');
  });

  // 083 re-plan row 23 supersedes the entry's own ContextMenu / Shift+F10 match: the window's menu.open re-dispatches a
  // contextmenu at the focused entry, so a rebound chord reaches it and the shipped keys alone do not.
  it('opens an entry’s menu from the keyboard menu event, and matches no menu key of its own', async () => {
    snapshot = snap([entry('a')]);
    await mount();
    const row = screen.getByTestId('notification-entry');
    fireEvent.keyDown(row, { key: 'ContextMenu' });
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
    expect(screen.queryByTestId('menu-item-Copy')).toBeNull();
    const { asKeyboardMenu } = await import('../../src/renderer/workspace/keyboard-menu.js');
    act(() => asKeyboardMenu(() => fireEvent.contextMenu(row)));
    expect(await screen.findByTestId('menu-item-Copy')).toBeInTheDocument();
  });

  // 083 FR-037 supersedes FR-028's Tab: the list is one section of the window's Tab ring, walked with Up and Down.
  it('is one Tab stop, the entry last focused; Up, Down, Home and End move entry to entry, past their buttons (083 FR-037)', async () => {
    snapshot = snap([entry('a'), entry('b'), entry('c')]);
    await mount();
    const [first, second, third] = screen.getAllByTestId('notification-entry');
    expect([first, second, third].map((e) => e.tabIndex)).toEqual([0, -1, -1]);
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect([first, second, third].map((e) => e.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(third); // stops at the end
    fireEvent.keyDown(third, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    for (const id of ['a', 'b']) {
      expect(screen.getByTestId(`notification-copy-${id}`).tabIndex).toBe(-1);
      expect(screen.getByTestId(`notification-dismiss-${id}`).tabIndex).toBe(-1);
    }
  });

  it('Right and Left walk an entry’s actions, and Left from the first or Escape returns to the entry (083 FR-028)', async () => {
    snapshot = snap([entry('a')]); // Copy and Dismiss
    await mount();
    const card = screen.getByTestId('notification-entry');
    const buttons = [...card.querySelectorAll<HTMLElement>('.notification-entry__controls button')];
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    act(() => card.focus());
    fireEvent.keyDown(card, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    fireEvent.keyDown(buttons[1], { key: 'ArrowLeft' });
    fireEvent.keyDown(buttons[0], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(card);
    fireEvent.keyDown(card, { key: 'ArrowRight' });
    fireEvent.keyDown(buttons[0], { key: 'Escape' });
    expect(document.activeElement).toBe(card);
    expect(api.dismiss).not.toHaveBeenCalled();
  });

  it('does not act on a key pressed in one of its own buttons', async () => {
    snapshot = snap([entry('a', { actions: [{ kind: 'goToPanel', panelId: 'p9', label: 'Go to panel' }] })]);
    const { runAction } = await mount();
    fireEvent.keyDown(screen.getByTestId('notification-copy-a'), { key: 'Enter' });
    expect(runAction).not.toHaveBeenCalled();
  });
});

describe('the minimise control draws the collapse icon, facing down (068 FR-058, 069 FR-040)', () => {
  it('draws minimisePanel, unturned, to minimise', async () => {
    await mount();
    const button = screen.getByTestId('notifications-minimise');
    expect(drawnIcon(button)).toBe(iconMarkup('minimisePanel'));
    expect(button.querySelector<HTMLElement>('.rotated-icon')?.style.transform).toBe('');
    expect(button.className).toContain('panel__action--collapse');
    expect(button.getAttribute('title')).toBe('Minimise Notifications');
  });

  it('draws restorePanel to restore, and is still the one control that restores', async () => {
    const { onToggleMinimise } = await mount({ minimised: true });
    const button = screen.getByTestId('notifications-restore');
    expect(drawnIcon(button)).toBe(iconMarkup('restorePanel'));
    fireEvent.click(button);
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
  });

  it('centres the icon in its button', () => {
    const css = readFileSync(resolve(process.cwd(), 'packages/ui/src/renderer/panes/panes.css'), 'utf8');
    const rule = (selector: string): string => {
      const at = css.indexOf(`${selector} {`);
      expect(at, `${selector} must have a rule`).toBeGreaterThanOrEqual(0);
      return css.slice(at, css.indexOf('}', at));
    };
    const button = rule('.panel__action--collapse');
    expect(button).toMatch(/display:\s*inline-flex/);
    expect(button).toMatch(/align-items:\s*center/);
    expect(button).toMatch(/justify-content:\s*center/);
  });
});

describe('the header restores a minimised panel (FR-067)', () => {
  it('restores on a click anywhere on the minimised header, and marks it for the hover style', async () => {
    const { onToggleMinimise } = await mount({ minimised: true });
    const header = screen.getByTestId('notifications-panel').querySelector('header')!;
    expect(screen.getByTestId('notifications-panel').className).toContain('panel--minimised');
    fireEvent.click(screen.getByText('Notifications', { selector: '.panel__title' }));
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
    fireEvent.click(header);
    expect(onToggleMinimise).toHaveBeenCalledTimes(2);
    // The restore button sits inside the header: its own click must not double-fire through the header's.
    fireEvent.click(screen.getByTestId('notifications-restore'));
    expect(onToggleMinimise).toHaveBeenCalledTimes(3);
  });

  it('does NOT minimise on a click on an open panel\'s header; only its control does', async () => {
    const { onToggleMinimise } = await mount();
    expect(screen.getByTestId('notifications-panel').className).not.toContain('panel--minimised');
    fireEvent.click(screen.getByText('Notifications', { selector: '.panel__title' }));
    fireEvent.click(screen.getByTestId('notifications-panel').querySelector('header')!);
    expect(onToggleMinimise).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('notifications-minimise'));
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
  });

  it('wires the shared collapsed hover to the minimised header only (FR-070), unarmed until the pointer moves over it', async () => {
    await mount({ minimised: true });
    const header = screen.getByTestId('notifications-panel').querySelector('header')!;
    expect(header.className).toContain('collapsed-hover');
    expect(header.getAttribute('data-hover-armed')).toBe('false');
    fireEvent.pointerMove(header, { movementX: 3, movementY: 0 });
    expect(header.getAttribute('data-hover-armed')).toBe('true');
  });

  it('has none of it on an open header', async () => {
    await mount();
    const header = screen.getByTestId('notifications-panel').querySelector('header')!;
    expect(header.className).not.toContain('collapsed-hover');
    expect(header.getAttribute('data-hover-armed')).toBeNull();
  });
});

describe('inline surfaces stay inline (FR-034)', () => {
  it('a panel failure banner renders in place and adds no entry', async () => {
    await mount({
      extra: createElement(PanelFailureBanner, {
        panelId: 'p1',
        headline: 'This file could not be read',
        subject: 'Proj — Tab — Panel',
        detail: { path: 'D:\\proj\\a.ts', systemError: 'ENOENT' },
      } as never),
    });
    expect(screen.getByTestId('panel-failure-p1')).toBeInTheDocument();
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.add).not.toHaveBeenCalled();
    expect(screen.queryByTestId('notification-entry')).toBeNull();
  });
});

describe('the panel takes focus like Projects and the File Explorer (082 FR-172)', () => {
  it('a press makes it the active pane and draws the highlight; focus elsewhere clears it', async () => {
    setActivePane('workspace');
    await mount();
    const panel = screen.getByTestId('notifications-panel');
    expect(panel).not.toHaveClass('notifications-panel--active');
    fireEvent.pointerDown(panel);
    expect(getActivePane()).toBe('notifications');
    await waitFor(() => expect(panel).toHaveClass('notifications-panel--active'));
    act(() => setActivePane('workspace'));
    await waitFor(() => expect(panel).not.toHaveClass('notifications-panel--active'));
  });

  it('keyboard focus arriving inside it does the same', async () => {
    setActivePane('workspace');
    await mount();
    const panel = screen.getByTestId('notifications-panel');
    const inner = panel.querySelector('button') as HTMLElement;
    act(() => inner.focus());
    expect(getActivePane()).toBe('notifications');
    setActivePane('workspace');
  });
});
