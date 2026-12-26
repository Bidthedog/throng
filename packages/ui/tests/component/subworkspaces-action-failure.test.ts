/**
 * #888 — a failed rename, recolour, delete or reorder of a sub-workspace is reported as the one sub-workspace
 * notice, as a failed create is, and an optimistic colour or order is put back when the save fails.
 *
 * Layer: component — the store, its notice and the list it publishes; the daemon's failure is a rejecting
 * bridge call, so no window is needed.
 */
import { render, screen, waitFor, act } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SubWorkspaceMetaDto } from '@throng/ipc-contract';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { SubWorkspacesProvider, useSubWorkspaces } from '../../src/renderer/state/subworkspaces-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { SubworkspacesPanel } from '../../src/renderer/sidebar/subworkspaces-panel.js';

const SEED: SubWorkspaceMetaDto[] = [
  { id: 'swA', name: 'First', colour: '#3fb950', tabCount: 1, panelCount: 1 },
  { id: 'swB', name: 'Second', colour: '#58a6ff', tabCount: 1, panelCount: 1 },
];

const captured: { store: ReturnType<typeof useSubWorkspaces> | null } = { store: null };
function Probe(): null {
  captured.store = useSubWorkspaces();
  return null;
}

/** Set by a test once mounted: the list read fails too, as it does while the daemon is down. */
let listFails = false;
/** Set by a test: every call but the list times out, as one to a stalled daemon does. */
let timesOut = false;

function mount(): void {
  const invoke = vi.fn(async (method: string): Promise<unknown> => {
    if (method === 'subworkspace.list' && !listFails) return { subWorkspaces: SEED };
    if (timesOut) throw new Error(`RPC "${method}" timed out`);
    throw new Error(`daemon said no: ${method}`);
  });
  const bridge = { invoke } as unknown as ThrongBridge;
  Reflect.set(window, 'throng', { subWorkspace: { close: vi.fn(), notifyChanged: vi.fn(), open: vi.fn() } });
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(
        ConfirmProvider,
        null,
        createElement(
          SubWorkspacesProvider,
          { client: new SubWorkspacesClient(bridge) },
          createElement(SubworkspacesPanel),
          createElement(Probe),
        ),
      ),
    ),
  );
}

const notices = (): number => document.querySelectorAll('[data-testid="notices"] .notice').length;

afterEach(() => {
  listFails = false;
  timesOut = false;
  captured.store = null;
  Reflect.deleteProperty(window, 'throng');
});

describe('a failed sub-workspace action (#888)', () => {
  it.each([
    ['rename', (s: ReturnType<typeof useSubWorkspaces>) => s.rename('swA', 'New name')],
    ['delete', (s: ReturnType<typeof useSubWorkspaces>) => s.remove('swA')],
    ['recolour', (s: ReturnType<typeof useSubWorkspaces>) => s.recolour('swA', '#ff0000')],
    ['reorder', (s: ReturnType<typeof useSubWorkspaces>) => s.reorder(['swB', 'swA'])],
  ])('raises one notice for a failed %s and does not reject', async (_name, run) => {
    mount();
    await waitFor(() => expect(captured.store?.subWorkspaces).toHaveLength(2));

    await act(async () => {
      await run(captured.store!);
    });

    await waitFor(() => expect(notices()).toBe(1));
    expect(captured.store?.error).not.toBeNull();
  });

  it('puts the old colour back when the recolour fails', async () => {
    mount();
    await waitFor(() => expect(captured.store?.subWorkspaces).toHaveLength(2));
    await act(async () => {
      await captured.store!.recolour('swA', '#ff0000');
    });
    await waitFor(() => expect(captured.store?.subWorkspaces.find((s) => s.id === 'swA')?.colour).toBe('#3fb950'));
  });

  // #860 hand test — a call that timed out is the daemon's to report: its status turns red and raises the one notice.
  it('raises no notice of its own when the daemon did not answer', async () => {
    mount();
    await waitFor(() => expect(captured.store?.subWorkspaces).toHaveLength(2));
    timesOut = true;
    await act(async () => {
      await captured.store!.recolour('swA', '#ff0000');
    });
    expect(notices()).toBe(0);
    expect(captured.store?.error).toBeNull();
  });

  // #860 hand test — with the daemon down the stored colour cannot be read back either, and the new one stayed.
  it('puts the old colour back when the recolour fails and the list cannot be read either', async () => {
    mount();
    await waitFor(() => expect(captured.store?.subWorkspaces).toHaveLength(2));
    listFails = true;
    await act(async () => {
      await captured.store!.recolour('swA', '#ff0000');
    });
    expect(captured.store?.subWorkspaces.find((s) => s.id === 'swA')?.colour).toBe('#3fb950');
  });

  it('puts the old order back when the reorder fails', async () => {
    mount();
    await waitFor(() => expect(captured.store?.subWorkspaces).toHaveLength(2));
    await act(async () => {
      await captured.store!.reorder(['swB', 'swA']);
    });
    await waitFor(() => expect(captured.store?.subWorkspaces.map((s) => s.id)).toEqual(['swA', 'swB']));
    expect(screen.getByTestId('subworkspace-list')).toBeInTheDocument();
  });
});
