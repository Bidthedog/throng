import { randomUUID } from 'node:crypto';
import {
  SUBWORKSPACE_LIST_METHOD,
  SUBWORKSPACE_CREATE_METHOD,
  SUBWORKSPACE_RENAME_METHOD,
  SUBWORKSPACE_RECOLOUR_METHOD,
  SUBWORKSPACE_DELETE_METHOD,
  SUBWORKSPACE_REORDER_METHOD,
  SUBWORKSPACE_UPDATE_BOUNDS_METHOD,
  JSON_RPC_INVALID_PARAMS,
} from '@throng/ipc-contract';
import {
  collectPanels,
  nextSubWorkspaceName,
  nextSubWorkspaceTabName,
  pickUnusedColour,
  type ISubWorkspaceStore,
  type IUserContext,
  type IWorkspaceStore,
  type SubWorkspace,
} from '@throng/core';
import { RpcError, type RpcRouter } from './rpc-router.js';

export interface SubWorkspaceIpcDeps {
  store: ISubWorkspaceStore;
  workspaceStore: Pick<IWorkspaceStore, 'saveSubWorkspace'>;
  userContext: IUserContext;
  /** The terminal sessions a deleted sub-workspace owns end here (082 FR-122); returns the panel ids that had one. */
  sessions?: { endPanels(panelIds: readonly string[]): string[] };
}

/** Where a sub-workspace made from the panel opens first; the window keeps its own bounds from then on. */
const NEW_SUBWORKSPACE_BOUNDS = { x: 120, y: 120, width: 1100, height: 760 };

function asObject(params: unknown): Record<string, unknown> {
  if (typeof params !== 'object' || params === null) {
    throw new RpcError('Params must be an object', JSON_RPC_INVALID_PARAMS);
  }
  return params as Record<string, unknown>;
}

function requireId(params: unknown): string {
  const id = asObject(params).id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new RpcError('A non-empty "id" is required', JSON_RPC_INVALID_PARAMS);
  }
  return id;
}

/**
 * Daemon adapter for `subworkspace.*` (003 / contracts/ipc-subworkspaces.md):
 * the post-creation management surface (list/rename/recolour/delete) over the
 * {@link ISubWorkspaceStore}. Owner resolved from {@link IUserContext}.
 */
export class SubWorkspaceIpcService {
  constructor(private readonly deps: SubWorkspaceIpcDeps) {}

  private get owner(): string {
    return this.deps.userContext.currentUser().userId;
  }

  register(router: RpcRouter): void {
    router.register(SUBWORKSPACE_LIST_METHOD, () => ({
      subWorkspaces: this.deps.store.list(this.owner),
    }));

    // 067 FR-083: one tab with one untyped panel it owns, and no window until it is opened.
    router.register(SUBWORKSPACE_CREATE_METHOD, () => {
      const existing = this.deps.store.list(this.owner);
      const id = randomUUID();
      const panelId = randomUUID();
      const sub: SubWorkspace = {
        id,
        ownerUser: this.owner,
        name: nextSubWorkspaceName(existing),
        colour: pickUnusedColour(existing.map((meta) => meta.colour)),
        bounds: NEW_SUBWORKSPACE_BOUNDS,
        tabs: [
          {
            id: randomUUID(),
            title: nextSubWorkspaceTabName([]),
            activePanelId: panelId,
            root: { type: 'panel', id: panelId, originProjectId: `subworkspace:${id}`, title: 'Panel 1' },
          },
        ],
      };
      this.deps.workspaceStore.saveSubWorkspace(this.owner, sub);
      return { id, name: sub.name, colour: sub.colour, tabCount: 1, panelCount: 1 };
    });

    router.register(SUBWORKSPACE_RENAME_METHOD, (params) => {
      const id = requireId(params);
      const name = asObject(params).name;
      if (typeof name !== 'string' || name.trim().length === 0) {
        throw new RpcError('A non-empty "name" is required', JSON_RPC_INVALID_PARAMS);
      }
      this.deps.store.rename(this.owner, id, name.trim());
      return { ok: true } as const;
    });

    router.register(SUBWORKSPACE_RECOLOUR_METHOD, (params) => {
      const id = requireId(params);
      const colour = asObject(params).colour;
      if (typeof colour !== 'string' || colour.length === 0) {
        throw new RpcError('A non-empty "colour" is required', JSON_RPC_INVALID_PARAMS);
      }
      this.deps.store.recolour(this.owner, id, colour);
      return { ok: true } as const;
    });

    // 082 FR-122: deleting a sub-workspace ends the sessions it owns (the Panels that carry its own id), with
    // its window open or closed, and leaves the project's clones running. Ended before the record goes.
    router.register(SUBWORKSPACE_DELETE_METHOD, (params) => {
      const id = requireId(params);
      const record = this.deps.store.get(this.owner, id);
      const owned = record
        ? record.tabs.flatMap((tab) => collectPanels(tab.root)).filter((p) => p.originProjectId === `subworkspace:${id}`).map((p) => p.id)
        : [];
      const ended = owned.length > 0 && this.deps.sessions ? this.deps.sessions.endPanels(owned) : [];
      this.deps.store.delete(this.owner, id);
      return { ok: true, ended } as const;
    });

    router.register(SUBWORKSPACE_REORDER_METHOD, (params) => {
      const orderedIds = asObject(params).orderedIds;
      if (!Array.isArray(orderedIds) || orderedIds.some((id) => typeof id !== 'string')) {
        throw new RpcError('"orderedIds" must be an array of ids', JSON_RPC_INVALID_PARAMS);
      }
      this.deps.store.reorder(this.owner, orderedIds as string[]);
      return { ok: true } as const;
    });

    router.register(SUBWORKSPACE_UPDATE_BOUNDS_METHOD, (params) => {
      const id = requireId(params);
      const bounds = asObject(params).bounds as
        | { x: number; y: number; width: number; height: number; displayId?: string }
        | undefined;
      if (
        !bounds ||
        ['x', 'y', 'width', 'height'].some((k) => typeof (bounds as Record<string, unknown>)[k] !== 'number')
      ) {
        throw new RpcError('"bounds" must be {x,y,width,height}', JSON_RPC_INVALID_PARAMS);
      }
      this.deps.store.updateBounds(this.owner, id, bounds);
      return { ok: true } as const;
    });
  }
}
