/**
 * The Sub-workspaces panel (003 US7, FR-012-015), over the REAL `SubworkspacesPanel`, its real store and
 * its real `@dnd-kit` `DndContext`, against a fake daemon that really renames, deletes and reorders.
 *
 * Layer: component — MIGRATED FROM `subworkspaces.e2e.ts` ("lists, renames and deletes
 * sub-workspaces" and "reorders sub-workspaces by dragging, and the order persists"). Everything those
 * two asserted is a renderer decision (what the list shows, which box a double-click opens, how many
 * confirmations a delete takes, which RPC a drop produces); none needed a window. What stays end-to-end
 * is the window half: deleting an OPEN sub-workspace closes its window, reopen, bounds, lifecycle.
 *
 * Modelled on `projects-panel-drag-categories.test.ts` (the same pointer-drag technique) and
 * `projects-panel-form.test.ts` (the same provider wrap).
 *
 * ANTI-VACUITY: the drop test seeds the order [A, B] and expects [B, A] on the wire, so a panel that
 * ignores the drop fails it; the delete test cancels first, so a delete that skips its confirmation
 * fails the first half and one that never deletes fails the second.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubWorkspaceMetaDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspacesProvider } from '../../src/renderer/state/subworkspaces-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { SubworkspacesPanel } from '../../src/renderer/sidebar/subworkspaces-panel.js';
import { drawnIcon, iconMarkup } from './helpers/icon-markup.js';
import { getActivePane, setActivePane } from '../../src/renderer/workspace/active-pane.js';

const sw = (id: string, name: string, colour = '#3fb950'): SubWorkspaceMetaDto => ({
  id,
  name,
  colour,
  tabCount: 1,
  panelCount: 1,
});

function makeServer(seed: SubWorkspaceMetaDto[]) {
  const state = { list: [...seed] };
  const invoke = vi.fn(async (method: string, params?: unknown): Promise<unknown> => {
    switch (method) {
      case 'subworkspace.list':
        return { subWorkspaces: state.list };
      case 'subworkspace.rename': {
        const { id, name } = params as { id: string; name: string };
        state.list = state.list.map((s) => (s.id === id ? { ...s, name } : s));
        return { ok: true };
      }
      case 'subworkspace.delete': {
        const { id } = params as { id: string };
        state.list = state.list.filter((s) => s.id !== id);
        return { ok: true };
      }
      case 'subworkspace.reorder': {
        const { orderedIds } = params as { orderedIds: string[] };
        state.list = orderedIds
          .map((id) => state.list.find((s) => s.id === id))
          .filter((s): s is SubWorkspaceMetaDto => !!s);
        return { ok: true };
      }
      default:
        throw new Error(`unexpected sub-workspace RPC: ${method}`);
    }
  });
  return { state, invoke, bridge: { invoke } as unknown as ThrongBridge };
}

const bridgeApi = { close: vi.fn(), notifyChanged: vi.fn(), open: vi.fn() };

async function mount(server: ReturnType<typeof makeServer>) {
  const user = userEvent.setup({ delay: null });
  Reflect.set(window, 'throng', { subWorkspace: bridgeApi });
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(
        ConfirmProvider,
        null,
        createElement(
          ContextMenuProvider,
          null,
          createElement(
            SubWorkspacesProvider,
            { client: new SubWorkspacesClient(server.bridge) },
            createElement(SubworkspacesPanel),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => expect(screen.getByTestId('subworkspace-list')).toBeInTheDocument());
  return { user };
}

const names = (): string[] =>
  [...document.querySelectorAll('.subworkspace-item__name')].map((el) => el.textContent ?? '');

beforeEach(() => {
  bridgeApi.close.mockClear();
  bridgeApi.notifyChanged.mockClear();
  bridgeApi.open.mockClear();
});
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

describe('the list', () => {
  it('says so when there are no sub-workspaces', async () => {
    await mount(makeServer([]));
    expect(await screen.findByTestId('subworkspaces-empty')).toBeInTheDocument();
  });

  it('shows each sub-workspace by name, with its tab and panel counts', async () => {
    await mount(makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]));
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
    expect(screen.getByTestId('subworkspace-counts-swA')).toHaveTextContent('(1T·1P)');
    expect(screen.queryByTestId('subworkspaces-empty')).toBeNull();
  });
});

describe('its controls are icon-set icons, not text glyphs (069 FR-010)', () => {
  it('draws the grip, Open and Destroy through the dragHandle, detach and destroy keys, each with a hover title', async () => {
    await mount(makeServer([sw('swA', 'Detached A')]));
    await waitFor(() => expect(names()).toEqual(['Detached A']));

    const grip = screen.getByTestId('subworkspace-grip-swA');
    expect(drawnIcon(grip)).toBe(iconMarkup('dragHandle'));

    const open = screen.getByTestId('subworkspace-open-swA');
    expect(drawnIcon(open)).toBe(iconMarkup('detach'));
    expect(open).toHaveAttribute('title', 'Open');
    expect(open).toHaveAttribute('aria-label', 'Open');

    const destroy = screen.getByTestId('subworkspace-delete-swA');
    expect(drawnIcon(destroy)).toBe(iconMarkup('destroy'));
    expect(destroy).toHaveAttribute('title', 'Destroy sub-workspace');
    // The control's only content is the icon: no glyph text beside it.
    expect(open.textContent?.trim()).toBe('');
    expect(destroy.textContent?.trim()).toBe('');
  });
});

describe('the header count (#715)', () => {
  const pill = () => screen.getByTestId('subworkspaces-count');

  it('shows a count pill with how many sub-workspaces exist', async () => {
    await mount(makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]));
    await waitFor(() => expect(pill()).toHaveTextContent('2'));
    expect(pill()).toHaveClass('throng-count-pill', 'panel__count');
    expect(pill().closest('header')).toHaveClass('panel__header');
  });

  it('shows 0 when there are none', async () => {
    await mount(makeServer([]));
    expect(pill()).toHaveTextContent('0');
  });

  it('drops when one is destroyed', async () => {
    const server = makeServer([sw('sw1', 'Detached A'), sw('sw2', 'Detached B')]);
    const { user } = await mount(server);
    await waitFor(() => expect(pill()).toHaveTextContent('2'));
    await user.click(screen.getByTestId('subworkspace-delete-sw1'));
    await screen.findByTestId('confirm-dialog');
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('confirm-dialog')).toHaveTextContent(/absolutely sure/i));
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(pill()).toHaveTextContent('1'));
  });

  it('groups a large count by the locale (constitution 5.4.0)', async () => {
    await mount(makeServer(Array.from({ length: 1234 }, (_, i) => sw(`s${i}`, `S ${i}`))));
    await waitFor(() => expect(pill()).toHaveTextContent((1234).toLocaleString()));
  });

  it('groups each row’s tab and panel counts too, closing 5.4.0’s known gap in this file', async () => {
    await mount(makeServer([{ ...sw('swA', 'Detached A'), tabCount: 1200, panelCount: 3400 }]));
    await waitFor(() => expect(names()).toEqual(['Detached A']));
    const counts = screen.getByTestId('subworkspace-counts-swA');
    expect(counts).toHaveTextContent(`(${(1200).toLocaleString()}T·${(3400).toLocaleString()}P)`);
    expect(counts).toHaveAttribute('title', `${(1200).toLocaleString()} tabs, ${(3400).toLocaleString()} panels`);
  });
});

describe('renaming (double-click)', () => {
  it('opens a box on double-click and commits the new name on Enter', async () => {
    const server = makeServer([sw('sw1', 'Detached A')]);
    const { user } = await mount(server);
    await screen.findByTestId('subworkspace-name-sw1');

    await user.dblClick(screen.getByTestId('subworkspace-name-sw1'));
    const input = await screen.findByTestId('subworkspace-rename-input-sw1');
    await user.clear(input);
    await user.type(input, 'Renamed SW{Enter}');

    await waitFor(() => expect(screen.getByTestId('subworkspace-name-sw1')).toHaveTextContent('Renamed SW'));
    expect(server.invoke).toHaveBeenCalledWith('subworkspace.rename', { id: 'sw1', name: 'Renamed SW' });
    // An open sub-workspace window learns of it, so its title follows live.
    expect(bridgeApi.notifyChanged).toHaveBeenCalledWith('sw1');
  });

  it('leaves the name alone when the box is dismissed with Escape', async () => {
    const server = makeServer([sw('sw1', 'Detached A')]);
    const { user } = await mount(server);
    await screen.findByTestId('subworkspace-name-sw1');

    await user.dblClick(screen.getByTestId('subworkspace-name-sw1'));
    const input = await screen.findByTestId('subworkspace-rename-input-sw1');
    await user.clear(input);
    await user.type(input, 'Discarded{Escape}');

    await waitFor(() => expect(screen.queryByTestId('subworkspace-rename-input-sw1')).toBeNull());
    expect(screen.getByTestId('subworkspace-name-sw1')).toHaveTextContent('Detached A');
    expect(server.invoke).not.toHaveBeenCalledWith('subworkspace.rename', expect.anything());
  });
});

describe('deleting takes the configured double confirmation', () => {
  it('destroys nothing on Cancel, and only after BOTH dialogs on accept', async () => {
    const server = makeServer([sw('sw1', 'Detached A')]);
    const { user } = await mount(server);
    await screen.findByTestId('subworkspace-name-sw1');

    // First dialog, refused: the row is still there and nothing reached the daemon.
    await user.click(screen.getByTestId('subworkspace-delete-sw1'));
    expect(await screen.findByTestId('confirm-dialog')).toBeVisible();
    await user.click(screen.getByTestId('confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(screen.getByTestId('subworkspace-name-sw1')).toBeInTheDocument();
    expect(server.invoke).not.toHaveBeenCalledWith('subworkspace.delete', expect.anything());

    // Accepting the first opens the wry second; nothing is destroyed yet.
    await user.click(screen.getByTestId('subworkspace-delete-sw1'));
    await screen.findByTestId('confirm-dialog');
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('confirm-dialog')).toHaveTextContent(/absolutely sure/i));
    expect(server.invoke).not.toHaveBeenCalledWith('subworkspace.delete', expect.anything());

    await user.click(screen.getByTestId('confirm-accept'));
    expect(await screen.findByTestId('subworkspaces-empty')).toBeInTheDocument();
    expect(server.invoke).toHaveBeenCalledWith('subworkspace.delete', { id: 'sw1' });
    // …and its window, if it is open, is told to close (the window half is end-to-end).
    expect(bridgeApi.close).toHaveBeenCalledWith('sw1');
  });
});

describe('Move Up and Move Down on the row menu (083 slice 1 row 6)', () => {
  it('moves the row one place through the reorder the grip uses, each disabled at its end', async () => {
    const server = makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]);
    await mount(server);
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));

    fireEvent.contextMenu(screen.getByTestId('subworkspace-item-swA'));
    expect((await screen.findByTestId('menu-item-Move Up')).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('menu-item-Move Down'));
    await waitFor(() =>
      expect(server.invoke).toHaveBeenCalledWith('subworkspace.reorder', { orderedIds: ['swB', 'swA'] }),
    );
    await waitFor(() => expect(names()).toEqual(['Detached B', 'Detached A']));

    fireEvent.contextMenu(screen.getByTestId('subworkspace-item-swA'));
    expect((await screen.findByTestId('menu-item-Move Down')).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('menu-item-Move Up'));
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
  });
});

describe('drag-to-reorder by the grip', () => {
  const ROW = 40;
  function layoutRows(): void {
    const list = screen.getByTestId('subworkspace-list');
    const rect = (top: number, bottom: number): DOMRect =>
      ({ top, bottom, left: 0, right: 300, width: 300, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(list, 'getBoundingClientRect', { configurable: true, value: () => rect(0, 10_000) });
    [...list.querySelectorAll<HTMLElement>('.subworkspace-item')].forEach((row, i) => {
      Object.defineProperty(row, 'getBoundingClientRect', {
        configurable: true,
        value: () => rect(i * ROW, (i + 1) * ROW),
      });
    });
  }

  it('dropping B above A sends the new order, and the list shows it', async () => {
    const server = makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]);
    await mount(server);
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
    layoutRows();

    const grip = screen.getByTestId('subworkspace-grip-swB');
    fireEvent.pointerDown(grip, { isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY: 50 });
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 40 }); // > 4px: the drag starts
    // The drag really STARTED — a press that misses fails here, naming its cause.
    await waitFor(() => expect(document.querySelectorAll('.subworkspace-item--dragging')).toHaveLength(1));
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 }); // above A's midpoint
    fireEvent.pointerUp(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 });

    await waitFor(() =>
      expect(server.invoke).toHaveBeenCalledWith('subworkspace.reorder', { orderedIds: ['swB', 'swA'] }),
    );
    await waitFor(() => expect(names()).toEqual(['Detached B', 'Detached A']));
  });

  it('shows a spinner over the list while a reorder waits on the daemon (#860)', async () => {
    const server = makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]);
    const real = server.invoke.getMockImplementation()!;
    let answer: () => void = () => {};
    server.invoke.mockImplementation(async (method: string, params?: unknown) => {
      if (method === 'subworkspace.reorder') await new Promise<void>((resolve) => (answer = resolve));
      return real(method, params);
    });
    await mount(server);
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
    layoutRows();

    const grip = screen.getByTestId('subworkspace-grip-swB');
    fireEvent.pointerDown(grip, { isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY: 50 });
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 40 });
    await waitFor(() => expect(document.querySelectorAll('.subworkspace-item--dragging')).toHaveLength(1));
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 });
    fireEvent.pointerUp(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 });

    // A reorder is about the list, not one row, so the list carries the mark.
    const spinner = await screen.findByTestId('pending-subworkspaces-list', undefined, { timeout: 2_000 });
    expect(spinner.parentElement).toBe(screen.getByTestId('subworkspace-list'));
    await act(async () => answer());
    await waitFor(() => expect(screen.queryByTestId('pending-subworkspaces-list')).toBeNull());
  });

  // dnd-kit cancels a pointer drag on Escape (and on a resize or the window hiding) through onDragCancel, never onDragEnd.
  it('Escape mid-drag ends the drag with nothing moved: no dragging row, no indicator, no tracking', async () => {
    const server = makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]);
    await mount(server);
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
    layoutRows();
    const removed = vi.spyOn(window, 'removeEventListener');

    const grip = screen.getByTestId('subworkspace-grip-swB');
    fireEvent.pointerDown(grip, { isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY: 50 });
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 40 });
    await waitFor(() => expect(document.querySelectorAll('.subworkspace-item--dragging')).toHaveLength(1));
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 });
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    await waitFor(() => expect(document.querySelectorAll('.subworkspace-item--dragging')).toHaveLength(0));
    expect(screen.queryByTestId('subworkspace-insert-indicator')).toBeNull();
    expect(removed.mock.calls.some(([type, , capture]) => type === 'pointermove' && capture === true)).toBe(true);
    expect(server.invoke).not.toHaveBeenCalledWith('subworkspace.reorder', expect.anything());
    removed.mockRestore();
  });

  it('dropping A back onto its own slot keeps the order, so the test above is not satisfied by any drop', async () => {
    const server = makeServer([sw('swA', 'Detached A'), sw('swB', 'Detached B')]);
    await mount(server);
    await waitFor(() => expect(names()).toEqual(['Detached A', 'Detached B']));
    layoutRows();

    const grip = screen.getByTestId('subworkspace-grip-swA');
    fireEvent.pointerDown(grip, { isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 20 });
    await waitFor(() => expect(document.querySelectorAll('.subworkspace-item--dragging')).toHaveLength(1));
    fireEvent.pointerMove(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 }); // A's own slot
    fireEvent.pointerUp(document, { isPrimary: true, pointerId: 1, clientX: 10, clientY: 5 });

    await waitFor(() =>
      expect(server.invoke).toHaveBeenCalledWith('subworkspace.reorder', { orderedIds: ['swA', 'swB'] }),
    );
    expect(names()).toEqual(['Detached A', 'Detached B']);
  });
});

describe('minimise and restore (068 FR-036)', () => {
  async function mountMinimisable(props: { minimised: boolean; onToggleMinimise: () => void }) {
    const server = makeServer([sw('sw1', 'Detached A')]);
    Reflect.set(window, 'throng', { subWorkspace: bridgeApi });
    render(
      createElement(
        NotificationProvider,
        null,
        createElement(
          ConfirmProvider,
          null,
          createElement(
            ContextMenuProvider,
            null,
            createElement(
              SubWorkspacesProvider,
              { client: new SubWorkspacesClient(server.bridge) },
              createElement(SubworkspacesPanel, props),
            ),
          ),
        ),
      ),
    );
    await waitFor(() => expect(screen.getByTestId('subworkspaces-panel')).toBeInTheDocument());
  }

  it('has a minimise icon control in the header, drawn as the collapse icon, minimisePanel facing down (068 FR-058, 069 FR-040)', async () => {
    const onToggleMinimise = vi.fn();
    await mountMinimisable({ minimised: false, onToggleMinimise });
    const button = screen.getByTestId('subworkspaces-minimise');
    expect(button.getAttribute('title')).toBe('Minimise Sub-workspaces');
    expect(button.querySelector('.icon[aria-hidden="true"]')).not.toBeNull();
    expect(drawnIcon(button)).toBe(iconMarkup('minimisePanel'));
    expect(button.className).toContain('panel__action--collapse');
    expect(button.getAttribute('aria-label')).toBe('Minimise Sub-workspaces');
    fireEvent.click(button);
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
  });

  it('keeps the count pill on the minimised header (#715)', async () => {
    await mountMinimisable({ minimised: true, onToggleMinimise: vi.fn() });
    await waitFor(() => expect(screen.getByTestId('subworkspaces-count')).toHaveTextContent('1'));
    expect(screen.queryByTestId('subworkspace-list')).toBeNull();
  });

  it('draws restorePanel while minimised (069 FR-040)', async () => {
    await mountMinimisable({ minimised: true, onToggleMinimise: vi.fn() });
    const restore = screen.getByTestId('subworkspaces-restore');
    expect(drawnIcon(restore)).toBe(iconMarkup('restorePanel'));
  });

  it('restores on a click anywhere on the minimised header, once, shows a restore control and only its header (FR-067)', async () => {
    const onToggleMinimise = vi.fn();
    await mountMinimisable({ minimised: true, onToggleMinimise });
    expect(screen.getByTestId('subworkspaces-panel').className).toContain('panel--minimised');
    expect(screen.getByTestId('subworkspaces-restore').getAttribute('title')).toBe('Restore Sub-workspaces');
    expect(screen.queryByTestId('subworkspace-list')).toBeNull();
    expect(screen.queryByTestId('subworkspaces-minimise')).toBeNull();
    fireEvent.click(screen.getByText('Sub-workspaces', { selector: '.panel__title' }));
    expect(onToggleMinimise).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('subworkspaces-restore'));
    expect(onToggleMinimise).toHaveBeenCalledTimes(2);
  });

  it('does not minimise when the open header is clicked', async () => {
    const onToggleMinimise = vi.fn();
    await mountMinimisable({ minimised: false, onToggleMinimise });
    expect(screen.getByTestId('subworkspaces-panel').className).not.toContain('panel--minimised');
    fireEvent.click(screen.getByText('Sub-workspaces', { selector: '.panel__title' }));
    expect(onToggleMinimise).not.toHaveBeenCalled();
  });

  // 083 FR-023 supersedes FR-036 here: the header's button minimises, and the panel has no menu of its own.
  it('opens no menu on a right-click on the panel, open or minimised', async () => {
    await mountMinimisable({ minimised: false, onToggleMinimise: vi.fn() });
    fireEvent.contextMenu(screen.getByTestId('subworkspaces-panel'));
    fireEvent.contextMenu(screen.getByTestId('subworkspace-item-sw1'));
    await screen.findByTestId('menu-item-Open');
    expect(screen.queryByTestId('menu-item-Minimise')).toBeNull();
  });

  it('offers no Restore from a right-click while minimised', async () => {
    await mountMinimisable({ minimised: true, onToggleMinimise: vi.fn() });
    fireEvent.contextMenu(screen.getByTestId('subworkspaces-panel'));
    await act(async () => {});
    expect(screen.queryByTestId('menu-item-Restore')).toBeNull();
  });
});

describe('a sub-workspace’s own menu (083 FR-023)', () => {
  const rowMenu = async (id: string): Promise<void> => {
    fireEvent.contextMenu(screen.getByTestId(`subworkspace-item-${id}`));
    await screen.findByTestId('menu-item-Open');
  };

  it('lists Rename, Change Colour, Open, Move Up, Move Down and Destroy, and nothing else', async () => {
    await mount(makeServer([sw('swA', 'A')]));
    await screen.findByTestId('subworkspace-name-swA');
    await rowMenu('swA');
    const labels = [...document.querySelectorAll('[data-testid^="menu-item-"]')].map((el) => el.getAttribute('data-testid'));
    expect(labels).toEqual([
      'menu-item-Rename',
      'menu-item-Change Colour',
      'menu-item-Open',
      'menu-item-Move Up',
      'menu-item-Move Down',
      'menu-item-Destroy',
    ]);
  });

  it('Open opens it, as its Open button does', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A')]));
    await screen.findByTestId('subworkspace-name-swA');
    await user.click(screen.getByTestId('subworkspace-open-swA'));
    const byButton = bridgeApi.open.mock.calls.at(-1);
    expect(byButton).toBeDefined();
    bridgeApi.open.mockClear();
    await rowMenu('swA');
    fireEvent.click(screen.getByTestId('menu-item-Open'));
    expect(bridgeApi.open.mock.calls.at(-1)).toEqual(byButton);
  });

  it('Rename opens the name box a double-click opens', async () => {
    await mount(makeServer([sw('swA', 'A')]));
    await screen.findByTestId('subworkspace-name-swA');
    await rowMenu('swA');
    fireEvent.click(screen.getByTestId('menu-item-Rename'));
    expect(await screen.findByTestId('subworkspace-rename-input-swA')).toBeInTheDocument();
  });

  it('Change Colour opens the row’s colour picker', async () => {
    await mount(makeServer([sw('swA', 'A')]));
    await screen.findByTestId('subworkspace-name-swA');
    expect(screen.queryByTestId('subworkspace-colour-swA-picker')).toBeNull();
    await rowMenu('swA');
    fireEvent.click(screen.getByTestId('menu-item-Change Colour'));
    expect(await screen.findByTestId('subworkspace-colour-swA-picker')).toBeInTheDocument();
  });

  it('Destroy asks first, as the Destroy button does', async () => {
    const server = makeServer([sw('swA', 'A')]);
    await mount(server);
    await screen.findByTestId('subworkspace-name-swA');
    await rowMenu('swA');
    fireEvent.click(screen.getByTestId('menu-item-Destroy'));
    expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(/Destroy “A”/);
    expect(server.invoke).not.toHaveBeenCalledWith('subworkspace.delete', expect.anything());
  });
});

describe('the panel takes focus like Projects and the File Explorer (082 FR-172)', () => {
  it('a press makes it the active pane and draws the highlight; focus elsewhere clears it', async () => {
    setActivePane('workspace');
    await mount(makeServer([sw('swA', 'Detached A')]));
    const panel = screen.getByTestId('subworkspaces-panel');
    expect(panel).not.toHaveClass('subworkspaces-panel--active');
    fireEvent.pointerDown(panel);
    expect(getActivePane()).toBe('subworkspaces');
    await waitFor(() => expect(panel).toHaveClass('subworkspaces-panel--active'));
    act(() => setActivePane('workspace'));
    await waitFor(() => expect(panel).not.toHaveClass('subworkspaces-panel--active'));
  });

  it('keyboard focus arriving inside it does the same', async () => {
    setActivePane('workspace');
    await mount(makeServer([sw('swA', 'Detached A')]));
    const panel = screen.getByTestId('subworkspaces-panel');
    const inner = panel.querySelector('button') as HTMLElement;
    act(() => inner.focus());
    expect(getActivePane()).toBe('subworkspaces');
    setActivePane('workspace');
  });
});

/**
 * 083 FR-020 — the list is one Tab stop after the header's actions, as the project list is; the arrow keys, Home and
 * End move between the sub-workspaces, and Enter opens the one focused. A row's own controls (grip, colour, Open,
 * Destroy) are out of the Tab order.
 */
describe('the list from the keyboard (083 FR-020)', () => {
  const row = (id: string): HTMLElement => screen.getByTestId(`subworkspace-item-${id}`);

  it('Tab goes from the header actions to the list, and to no control inside a row', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A'), sw('swB', 'B')]));
    await waitFor(() => expect(names()).toEqual(['A', 'B']));
    screen.getByTestId('subworkspace-new').focus();
    await user.tab();
    expect(document.activeElement).toBe(row('swA'));
    await user.tab();
    expect(screen.getByTestId('subworkspaces-panel').contains(document.activeElement)).toBe(false);
  });

  it('the arrow keys, Home and End move between the sub-workspaces, and the list remembers where it was', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A'), sw('swB', 'B'), sw('swC', 'C')]));
    await waitFor(() => expect(names()).toEqual(['A', 'B', 'C']));
    act(() => row('swA').focus());
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('swB'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(row('swC'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('swC')); // stops at the end
    await user.keyboard('{Home}{ArrowUp}');
    expect(document.activeElement).toBe(row('swA'));
    await user.keyboard('{ArrowDown}');
    expect(row('swB')).toHaveAttribute('tabindex', '0');
    expect(row('swA')).toHaveAttribute('tabindex', '-1');
  });

  it('Left and Right walk a row’s swatch, Open and Destroy, and back to the row (083 FR-024)', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A'), sw('swB', 'B')]));
    await waitFor(() => expect(names()).toEqual(['A', 'B']));
    act(() => row('swA').focus());
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByTestId('subworkspace-colour-swA'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByTestId('subworkspace-open-swA'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByTestId('subworkspace-delete-swA'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByTestId('subworkspace-delete-swA')); // stops at the last
    await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(row('swA'));
    await user.keyboard('{ArrowRight}{ArrowRight}{Escape}');
    expect(document.activeElement).toBe(row('swA'));
    // Down from a control moves to the next row.
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(document.activeElement).toBe(row('swB'));
  });

  it('Enter opens the focused sub-workspace, as its Open button does', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A'), sw('swB', 'B')]));
    await waitFor(() => expect(names()).toEqual(['A', 'B']));
    await user.click(screen.getByTestId('subworkspace-open-swA'));
    const byButton = bridgeApi.open.mock.calls.at(-1);
    expect(byButton).toBeDefined();
    bridgeApi.open.mockClear();
    act(() => row('swA').focus());
    expect(document.activeElement).toBe(row('swA'));
    await user.keyboard('{Enter}');
    expect(bridgeApi.open.mock.calls.at(-1)).toEqual(byButton);
  });
});

/*
 * 083 re-plan row 21 — F2 and Delete on a sub-workspace row, as on a File Explorer row: F2 opens the name box its menu's
 * Rename opens, Delete asks the question its Destroy button asks.
 */
describe('F2 renames and Delete asks to destroy a sub-workspace row (083 re-plan row 21)', () => {
  const row = (id: string): HTMLElement => screen.getByTestId(`subworkspace-item-${id}`);

  it('F2 opens the row’s name box; Enter renames and hands focus back to the row', async () => {
    const server = makeServer([sw('swA', 'A'), sw('swB', 'B')]);
    const { user } = await mount(server);
    await waitFor(() => expect(names()).toEqual(['A', 'B']));
    act(() => row('swB').focus());

    await user.keyboard('{F2}');

    const input = await screen.findByTestId('subworkspace-rename-input-swB');
    await user.clear(input);
    await user.keyboard('Renamed{Enter}');
    await waitFor(() => expect(names()).toEqual(['A', 'Renamed']));
    expect(server.invoke).toHaveBeenCalledWith('subworkspace.rename', { id: 'swB', name: 'Renamed' });
    expect(document.activeElement).toBe(row('swB'));
  });

  it('Delete asks to destroy the sub-workspace, and once confirmed focus moves to the row that took its place', async () => {
    const { user } = await mount(makeServer([sw('swA', 'A'), sw('swB', 'B')]));
    await waitFor(() => expect(names()).toEqual(['A', 'B']));
    act(() => row('swA').focus());

    await user.keyboard('{Delete}');

    expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(/Destroy “A”/);
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('confirm-dialog')).toHaveTextContent(/absolutely sure/i));
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(names()).toEqual(['B']));
    await waitFor(() => expect(document.activeElement).toBe(row('swB')));
  });
});
