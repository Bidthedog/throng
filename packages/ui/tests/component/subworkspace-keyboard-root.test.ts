/**
 * 083 slice 1 MT-03 — a sub-workspace window had no section ring, no arrows along its groups and no Esc: the keyboard
 * hooks were mounted above `PanelStateGate`, which draws nothing until the panel state is handed over, so they bound to
 * no root and never bound again. The root and its hooks now mount inside the gate.
 *
 * Layer: component — the real gate and the real window root over a fake daemon; the ring's own behaviour is
 * `tab-groups.test.ts`'s and `keyboard-mode.test.ts`'s.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { PanelStateGate, SubWorkspaceRoot } from '../../src/renderer/subworkspace-app.js';
import { SubWorkspaceStatusBar } from '../../src/renderer/statusbar/status-bar.js';

function services(): Services {
  const bridge: ThrongBridge = {
    invoke<TResult>(method: string): Promise<TResult> {
      if (method === 'workspace.loadSubWorkspaces') return Promise.resolve({ subWorkspaces: [] } as TResult);
      return Promise.reject(new Error(`unexpected RPC: ${method}`));
    },
  };
  return {
    bridge,
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
}

afterEach(() => {
  delete window.throng;
});

describe('the sub-workspace window root (MT-03)', () => {
  it('binds the keyboard model once the gate has drawn it: Right moves along the title bar, wrapping', async () => {
    // The hand-off resolves on a later task, as the real one does.
    const claim = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return {};
    });
    window.throng = { panelState: { claim, stash: vi.fn() } } as unknown as typeof window.throng;
    const controls = createElement(
      'div',
      { 'data-tab-group': 'window-controls' },
      createElement('button', { type: 'button', 'data-testid': 'min' }, 'Minimise'),
      createElement('button', { type: 'button', 'data-testid': 'close' }, 'Close'),
    );
    render(
      createElement(
        ServicesProvider,
        { services: services() },
        createElement(PanelStateGate, { subWorkspaceId: 'sw1', reloadKey: 0, children: createElement(SubWorkspaceRoot, null, controls) }),
      ),
    );
    const min = await screen.findByTestId('min');
    min.focus();
    fireEvent.keyDown(min, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('close'));
    fireEvent.keyDown(screen.getByTestId('close'), { key: 'ArrowRight' });
    expect(document.activeElement, 'wrapping round').toBe(min);
  });

  // 083 manual test — the main window's status bar names the keyboard mode; a sub-workspace window showed nothing.
  it('names the keyboard mode in its status bar, as the main window does', () => {
    render(createElement(SubWorkspaceRoot, null, createElement(SubWorkspaceStatusBar)));
    expect(within(screen.getByTestId('status-bar')).getByTestId('status-keyboard-mode').textContent).toMatch(/App Mode/);
  });
});
