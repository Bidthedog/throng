/**
 * #732 (maintainer's v1 review, 2026-11-28) — a panel modal disables its own panel and nothing else.
 *
 * Go to Line, Go to Row, Go to Page, Go to Heading, the grid's number prompt and the cell dialog are the shared
 * panel modal (`common/modal.tsx`). Opened over panel `a`, one is drawn into `a`'s box, fades it and makes its header
 * and body inert, so its ✕, its title menu and its body take no click, hover or Tab; the window dispatcher's panel
 * commands do nothing to `a`. Panel `b` beside it stays fully usable, and the modal stays open while the user is
 * there; coming back to `a` returns to the modal.
 *
 * Layer: component. The real `TabGroup` mounts the real panel boxes and the real window dispatcher takes the chord;
 * the shared Go to dialog is the modal. Whether `inert` stops a real pointer or Tab is the browser's (MT-27); here the
 * attribute, the scrim's place and the dispatcher's refusal are what is asserted.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Fragment, createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, type LayoutNode, type Panel, type WorkspaceLayout } from '@throng/core';
import { MAIN_WINDOW_CAPABILITIES, WindowDispatcher } from '../../src/renderer/keybindings/window-dispatcher.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { TabGroup } from '../../src/renderer/workspace/tab-group.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { __resetAttentionStore } from '../../src/renderer/attention/attention-store.js';
import { GoToDialog } from '../../src/renderer/navigate/go-to-dialog.js';
import { Modal } from '../../src/renderer/common/modal.js';
import { focusPanel } from '../../src/renderer/workspace/panel-focus.js';
import { panelModalOpen } from '../../src/renderer/common/modal-store.js';

const PROJECT = 'proj';

// A dormant terminal is a typed panel that mounts no shell, and it offers Flag (the chord below observes it).
const dormantTerminal = (id: string): Panel => ({
  type: 'panel',
  id,
  originProjectId: PROJECT,
  title: `Terminal ${id}`,
  kind: 'terminal',
  dormant: true,
});

function layoutOf(...children: Panel[]): WorkspaceLayout {
  const root: LayoutNode = { type: 'split', orientation: 'row', children, sizes: children.map(() => 1 / children.length) };
  const base = createDefaultLayout(PROJECT, { tab: 't1', panel: 'unused' });
  return { ...base, tabs: [{ id: 't1', title: 'Tab 1', root, activePanelId: 'a' }], activeTabId: 't1' };
}

function fakeDaemon(layout: WorkspaceLayout): ThrongBridge {
  return {
    invoke<T>(method: string): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list':
          return Promise.resolve({ projects: [] } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        default:
          return Promise.resolve({ ok: true } as T);
      }
    },
  };
}

function WhenSettingsAreLive({ children }: { children: ReactNode }): ReactNode {
  return useConfigLoaded() ? children : null;
}

/** `panel.toggleFlag`'s shipped chord, Ctrl+Alt+G: a panel command whose effect is observable here. */
const FLAG_PRESS = { key: 'G', code: 'KeyG', ctrlKey: true, altKey: true, bubbles: true, cancelable: true };

const flag = vi.fn();
/** `view.resourceMonitor` runs this: a window-wide command whose effect is a call this test can see. */
const openMonitor = vi.fn();
const cleanups: Array<() => void> = [];

async function mountPanels(): Promise<void> {
  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed: vi.fn(), notifyRenamed: vi.fn(), notifyTyped: vi.fn() },
    history: { purge: vi.fn(), attach: vi.fn(), setViewState: vi.fn(), onChanged: () => () => {} },
    config: { get: () => Promise.resolve({ settings: {} }), onChange: () => () => {} },
    attention: { flag, unflag: vi.fn() },
    resources: { open: openMonitor },
  });
  const layout = layoutOf(dormantTerminal('a'), dormantTerminal('b'));
  const bridge = fakeDaemon(layout);
  const services: Services = {
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
  const view = render(
    createElement(
      ServicesProvider,
      { services },
      createElement(
        ProjectsProvider,
        { client: services.projects },
        createElement(
          ConfigProvider,
          null,
          createElement(
            WhenSettingsAreLive,
            null,
            createElement(
              WorkspaceProvider,
              { client: services.workspace, activeProjectId: PROJECT },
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
                      Fragment,
                      null,
                      createElement(TabGroup, null),
                      createElement(WindowDispatcher, { capabilities: MAIN_WINDOW_CAPABILITIES }),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  cleanups.push(() => {
    view.unmount();
    Reflect.deleteProperty(window, 'throng');
  });
  await screen.findByTestId('panel-a');
  await screen.findByTestId('panel-b');
}

/** Go to Row over panel `a`, in a root of its own: it finds `a`'s box through the modal store, as any caller does. */
function openGoTo(onDismiss = vi.fn()): { onDismiss: ReturnType<typeof vi.fn>; close(): void } {
  const view = render(
    createElement(GoToDialog, { panelId: 'a', unit: 'Row', current: 1, count: 40, testIdPrefix: 'goto-a', onGo: vi.fn(), onDismiss }),
  );
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    view.unmount();
  };
  cleanups.push(close);
  return { onDismiss, close };
}

/** Press the flag chord with `target` focused; true when the dispatcher consumed it. */
function pressFlagAt(target: HTMLElement): boolean {
  target.focus();
  let notTaken = true;
  act(() => {
    notTaken = fireEvent.keyDown(target, FLAG_PRESS);
  });
  return !notTaken;
}

function focusableBody(id: string): HTMLElement {
  const body = screen.getByTestId(`panel-body-${id}`);
  body.tabIndex = -1;
  return body;
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  flag.mockReset();
  openMonitor.mockReset();
  __resetAttentionStore();
});

describe('a panel modal disables its own panel alone (#732)', () => {
  it('is drawn inside its panel box, over the header, body and status bar, centred', async () => {
    await mountPanels();
    openGoTo();
    const overlay = screen.getByTestId('goto-a-overlay');
    expect(screen.getByTestId('panel-a')).toContainElement(overlay);
    expect(screen.getByTestId('panel-b')).not.toContainElement(overlay);
    expect(overlay).toHaveClass('throng-modal-overlay--panel', 'throng-modal-overlay--centre');
    expect(overlay).not.toHaveClass('throng-modal-overlay--unhosted');
    // A sibling of the header and the body, so the scrim lies over both.
    expect(screen.getByTestId('panel-handle-a')).not.toContainElement(overlay);
    expect(screen.getByTestId('panel-body-a')).not.toContainElement(overlay);
    expect(screen.getByTestId('goto-a')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('goto-a-input')).toHaveFocus();
  });

  it('makes its own panel’s header and body inert, the close ✕ and Focus Mode with them, and leaves the other panel alone', async () => {
    await mountPanels();
    openGoTo();
    expect(screen.getByTestId('panel-handle-a')).toHaveAttribute('inert');
    expect(screen.getByTestId('panel-body-a')).toHaveAttribute('inert');
    expect(screen.getByTestId('panel-close-a').closest('[inert]')).not.toBeNull();
    for (const el of screen.getByTestId('panel-handle-a').querySelectorAll('button')) expect(el.closest('[inert]')).not.toBeNull();
    // The modal itself is not inside anything inert.
    expect(screen.getByTestId('goto-a').closest('[inert]')).toBeNull();
    expect(screen.getByTestId('panel-handle-b')).not.toHaveAttribute('inert');
    expect(screen.getByTestId('panel-body-b')).not.toHaveAttribute('inert');
    expect(screen.getByTestId('panel-close-b').closest('[inert]')).toBeNull();
  });

  it('the panel’s own commands do nothing to it while it is open; the other panel’s still act', async () => {
    await mountPanels();
    openGoTo();
    expect(panelModalOpen('a')).toBe(true);
    expect(pressFlagAt(screen.getByTestId('goto-a-input')), 'the chord is consumed').toBe(true);
    expect(flag).not.toHaveBeenCalled();
    expect(pressFlagAt(focusableBody('b'))).toBe(true);
    expect(flag).toHaveBeenCalledTimes(1);
    expect(flag.mock.calls[0]![0]).toMatchObject({ panelId: 'b' });
  });

  it('stays open while the other panel is used, and coming back to its panel returns to it', async () => {
    await mountPanels();
    openGoTo();
    act(() => focusableBody('b').focus());
    // No window-wide focus guard: the other panel keeps the keyboard.
    expect(screen.getByTestId('panel-body-b')).toHaveFocus();
    expect(screen.getByTestId('goto-a')).toBeInTheDocument();
    act(() => void focusPanel('a'));
    expect(screen.getByTestId('goto-a-input')).toHaveFocus();
  });

  it('Esc closes it, and its panel is live again', async () => {
    await mountPanels();
    const { onDismiss, close } = openGoTo();
    fireEvent.keyDown(screen.getByTestId('goto-a-input'), { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledOnce();
    act(() => close());
    expect(panelModalOpen('a')).toBe(false);
    expect(screen.getByTestId('panel-handle-a')).not.toHaveAttribute('inert');
    expect(screen.getByTestId('panel-body-a')).not.toHaveAttribute('inert');
    expect(pressFlagAt(focusableBody('a'))).toBe(true);
    expect(flag).toHaveBeenCalledTimes(1);
    expect(flag.mock.calls[0]![0]).toMatchObject({ panelId: 'a' });
  });

  it('hands focus back to its panel only once the panel is live again', async () => {
    // Pipeline run 46178381355, goto-line.e2e.ts:334 — after Go to Line accepted a line, the editor never took focus:
    // the return ran while the panel's body was still `inert`, and a browser refuses focus to anything inert. jsdom
    // does not enforce `inert`, so the body's state is read at the moment the return runs.
    await mountPanels();
    let bodyInertAtReturn: boolean | null = null;
    const view = render(
      createElement(GoToDialog, {
        panelId: 'a',
        unit: 'Row',
        current: 1,
        count: 40,
        testIdPrefix: 'goto-a',
        onGo: vi.fn(),
        onDismiss: vi.fn(),
        returnFocus: () => {
          bodyInertAtReturn = screen.getByTestId('panel-body-a').closest('[inert]') !== null;
        },
      }),
    );
    expect(screen.getByTestId('goto-a-input')).toHaveFocus();
    act(() => view.unmount());
    expect(bodyInertAtReturn, 'the return ran').not.toBeNull();
    expect(bodyInertAtReturn, 'the panel body was still inert when focus was handed back').toBe(false);
  });

  it('a press on its scrim closes it, and so does its ✕', async () => {
    await mountPanels();
    const first = openGoTo();
    fireEvent.mouseDown(screen.getByTestId('goto-a-overlay'));
    expect(first.onDismiss).toHaveBeenCalledOnce();
    act(() => first.close());
    const second = openGoTo();
    fireEvent.click(screen.getByTestId('goto-a-close'));
    expect(second.onDismiss).toHaveBeenCalledOnce();
  });
});

/**
 * v1 review (2026-11-28) — "when Quick Open is open (or any other global modal), global keys such as Find in Files
 * should not work. I also see this when a modal dialog is open. Disable any global keyboard shortcut keys until the
 * modal is dealt with." The Resource Monitor's chord stands for every window-wide command: the real dispatcher runs
 * it, and `window.throng.resources.open` shows whether it did.
 */
describe('no global shortcut runs while a modal holds the keyboard (v1 review)', () => {
  /** `view.resourceMonitor`'s shipped chord, Ctrl+Shift+Alt+Y. */
  const MONITOR = { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true, altKey: true, bubbles: true, cancelable: true };

  function press(target: HTMLElement, init: KeyboardEventInit = MONITOR): boolean {
    target.focus();
    let notPrevented = true;
    act(() => {
      notPrevented = fireEvent.keyDown(target, init);
    });
    return notPrevented;
  }

  it('runs the chord from a panel when no modal is open (the control)', async () => {
    await mountPanels();
    press(focusableBody('b'));
    expect(openMonitor).toHaveBeenCalledTimes(1);
  });

  it('takes no global chord while an app modal is open, and still lets the modal\'s own typing through', async () => {
    await mountPanels();
    const view = render(
      createElement(Modal, { scope: 'app', title: 'Quick Open', onDismiss: vi.fn(), testId: 'qo' }, createElement('input', { 'data-testid': 'qo-field' })),
    );
    cleanups.push(() => view.unmount());
    const field = screen.getByTestId('qo-field');
    press(field);
    expect(openMonitor, 'the window command did not run').not.toHaveBeenCalled();
    expect(press(field, { key: 'a', code: 'KeyA', bubbles: true, cancelable: true }), 'typing reaches the field').toBe(true);
    expect(press(field, { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true, cancelable: true }), 'paste reaches the field').toBe(true);
  });

  it('takes no global chord from inside a panel modal, and runs it from another panel meanwhile', async () => {
    await mountPanels();
    openGoTo();
    const field = screen.getByTestId('goto-a-overlay').querySelector<HTMLInputElement>('input')!;
    press(field);
    expect(openMonitor, 'not from inside the modal').not.toHaveBeenCalled();
    press(focusableBody('b'));
    expect(openMonitor, 'another panel keeps the window\'s commands').toHaveBeenCalledTimes(1);
  });
});
