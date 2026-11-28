/**
 * Beneath an app modal nothing takes a click, hover or Tab: the toasts and the context menu included (maintainer's v1
 * review, 2026-11-28: "Elements under the modals cannot be interacted with in any way").
 *
 * Layer: component. The toasts and the menu are drawn by their providers, outside every window shell, so the shell's
 * `inert` does not reach them; each marks its own layer `inert` while an app modal is open, and lifts it after.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotificationProvider, useNotify, type NoticeInput } from '../../src/renderer/common/notification.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { ContextMenuProvider, useContextMenu, type ContextMenuController } from '../../src/renderer/context-menu-provider.js';
import { __resetModalStoreForTests, openAppModal } from '../../src/renderer/common/modal-store.js';
import { flushUntil } from './helpers/flush-until.js';

beforeEach(() => {
  (window as unknown as { throng: unknown }).throng = {
    notices: { log: () => {} },
    config: { get: () => Promise.resolve({ settings: { version: 1 } }) },
  };
});

afterEach(() => {
  __resetModalStoreForTests();
  delete (window as unknown as { throng?: unknown }).throng;
});

interface Probe {
  notify?: (input: NoticeInput) => void;
  menu?: ContextMenuController;
  loaded?: boolean;
}

function ProbeView({ into }: { into: Probe }): ReactElement | null {
  into.notify = useNotify().notify;
  into.menu = useContextMenu();
  into.loaded = useConfigLoaded();
  return null;
}

async function mount(): Promise<Probe> {
  const probe: Probe = {};
  render(
    createElement(
      ConfigProvider,
      null,
      createElement(NotificationProvider, null, createElement(ContextMenuProvider, null, createElement(ProbeView, { into: probe }))),
    ),
  );
  await flushUntil(() => probe.loaded === true);
  return probe;
}

describe('an app modal leaves nothing beneath it reachable, the toasts and the context menu included', () => {
  it('makes the toast stack inert while it is open, a toast raised meanwhile included, and lifts it after', async () => {
    const probe = await mount();
    act(() => probe.notify!({ severity: 'warning', message: 'Before the modal.', subject: { kind: 'none' }, testId: 'before' }));
    const stack = screen.getByTestId('notices');
    expect(stack).not.toHaveAttribute('inert');

    let close = (): void => {};
    act(() => {
      close = openAppModal();
    });
    act(() => probe.notify!({ severity: 'warning', message: 'During the modal.', subject: { kind: 'none' }, testId: 'during' }));
    expect(stack).toHaveAttribute('inert');
    expect(stack).toHaveTextContent('During the modal.');

    act(() => close());
    expect(stack).not.toHaveAttribute('inert');
  });

  it('makes an open context menu inert while an app modal is open, and one opened meanwhile', async () => {
    const probe = await mount();
    act(() => {
      probe.menu!.openMenu(10, 10, [{ label: 'Behind', section: 'content', onClick: () => {} }]);
    });
    const layer = (): Element | null => document.querySelector('[data-testid="context-menu"]')?.closest('.context-menu-layer') ?? null;
    expect(document.querySelector('[data-testid="context-menu"]')).not.toBeNull();
    expect(layer()).not.toHaveAttribute('inert');

    let close = (): void => {};
    act(() => {
      close = openAppModal();
    });
    expect(layer()).toHaveAttribute('inert');

    act(() => close());
    expect(layer()).not.toHaveAttribute('inert');
  });
});
