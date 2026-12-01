import { describe, expect, it, vi } from 'vitest';
import { SUBWORKSPACE_DELETE_METHOD } from '@throng/ipc-contract';
import type { ISubWorkspaceStore, IUserContext, SubWorkspace } from '@throng/core';
import { RpcRouter } from '../../src/rpc-router.js';
import { SubWorkspaceIpcService } from '../../src/subworkspace-service.js';

/**
 * 082 FR-122 (contracts/ipc.md `subworkspace.delete`): deleting a sub-workspace ends the sessions it owns,
 * whether or not its window is open, and leaves the project's running clones alone.
 *
 * Layer: contract — the daemon's own answer to the delete request, over a stub store and a stub session set.
 */

const userContext: IUserContext = { currentUser: () => ({ userId: 'alice', userName: 'Alice' }) };

function sub(): SubWorkspace {
  return {
    id: 'sw1',
    ownerUser: 'alice',
    name: 'Alpha',
    colour: '#fff',
    bounds: { x: 0, y: 0, width: 1, height: 1 },
    tabs: [
      {
        id: 't1',
        title: 'Tab',
        root: {
          type: 'split',
          orientation: 'row',
          sizes: [0.5, 0.5],
          children: [
            { type: 'panel', id: 'owned', originProjectId: 'subworkspace:sw1', title: 'Owned' },
            { type: 'panel', id: 'clone', originProjectId: 'proj-1', title: 'Clone' },
          ],
        },
      },
    ],
  } as SubWorkspace;
}

function setup(existing: SubWorkspace | null = sub()) {
  const order: string[] = [];
  const store = {
    get: vi.fn(() => existing),
    delete: vi.fn(() => void order.push('delete')),
  } as unknown as ISubWorkspaceStore;
  const endPanels = vi.fn((ids: readonly string[]) => {
    order.push('end');
    return ids.filter((id) => id === 'owned');
  });
  const router = new RpcRouter();
  new SubWorkspaceIpcService({
    store,
    workspaceStore: { saveSubWorkspace: vi.fn() },
    userContext,
    sessions: { endPanels },
  }).register(router);
  const call = (params: unknown) => router.handle({ jsonrpc: '2.0', id: 1, method: SUBWORKSPACE_DELETE_METHOD, params });
  return { call, store, endPanels, order };
}

describe('subworkspace.delete', () => {
  it('ends the sessions the sub-workspace owns, returns their ids, then deletes the record', async () => {
    const { call, endPanels, store, order } = setup();

    const response = await call({ id: 'sw1' });

    expect(endPanels).toHaveBeenCalledWith(['owned']);
    expect(response.result).toEqual({ ok: true, ended: ['owned'] });
    expect(store.delete).toHaveBeenCalledWith('alice', 'sw1');
    expect(order).toEqual(['end', 'delete']);
  });

  it('never ends a project panel the sub-workspace only mirrors', async () => {
    const { call, endPanels } = setup();
    await call({ id: 'sw1' });
    expect(endPanels.mock.calls.flat(2)).not.toContain('clone');
  });

  it('still deletes a record it no longer holds, with nothing to end', async () => {
    const { call, store, endPanels } = setup(null);

    const response = await call({ id: 'gone' });

    expect(endPanels).not.toHaveBeenCalled();
    expect(response.result).toEqual({ ok: true, ended: [] });
    expect(store.delete).toHaveBeenCalledWith('alice', 'gone');
  });
});
