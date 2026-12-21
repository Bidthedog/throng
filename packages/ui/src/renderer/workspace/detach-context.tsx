import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { refuseWhileDaemonDown } from '../common/daemon-link.js';
import {
  addPanelToSubWorkspace,
  addTabToSubWorkspace,
  collectPanels,
  detachPanel,
  detachTab,
  nextSubWorkspaceName,
  pickUnusedColour,
  stripPanelsFromSubWorkspaces,
  type NoticeSubject,
  type Panel,
  type SubWorkspace,
  type SubWorkspaceBounds,
  type WorkspaceLayout,
} from '@throng/core';
import type { WorkspaceLoadSubsResult } from '@throng/ipc-contract';
import { useWorkspace } from '../state/workspace-store.js';
import { useServices } from '../composition-root.js';
import { useSubWorkspaces } from '../state/subworkspaces-store.js';
import { stashPanelState } from './panel-state-capture.js';
import { logCaught, logExpected } from '@throng/core';

/**
 * The "sync" hub for the main window (US7 / 003 clone-and-sync model). Tabs and
 * Panels can be cloned into a **new** sub-workspace (`detachToNew`) or into an
 * **existing** one (`syncToExisting`) — from the context menu or a drag onto a
 * sub-workspace window. Provided only in the main window; `useDetach` returns
 * `null` elsewhere (e.g. inside a sub-workspace window, whose shared TabGroup then
 * shows no sync affordance). `subWorkspaces` carries the full sub-workspaces (with
 * Tabs) so the menus can offer per-Tab targets.
 */
export interface DetachActions {
  subWorkspaces: SubWorkspace[];
  detachToNew: (kind: 'tab' | 'panel', id: string) => void;
  syncToExisting: (kind: 'tab' | 'panel', id: string, subId: string, tabId?: string) => void;
  /** Remove a destroyed Panel from every sub-workspace's persisted record,
   *  deleting any left empty and closing their windows (FR-026/026b). Main-window
   *  authority: it holds/persists the full sub-workspace set. */
  purgePanel: (panelId: string) => void;
}

const DetachContext = createContext<DetachActions | null>(null);

export function useDetach(): DetachActions | null {
  return useContext(DetachContext);
}

/** How long the cascade's per-panel announcements are collected before the persisted sub-workspaces are rewritten. */
const PURGE_COALESCE_MS = 30;

const newId = (): string => globalThis.crypto.randomUUID();

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A freshly detached window opens at a sensible default size; per-window geometry
// is persisted/restored separately (T079).
const DEFAULT_BOUNDS: SubWorkspaceBounds = { x: 120, y: 120, width: 900, height: 640 };

function findPanel(layout: WorkspaceLayout, panelId: string): Panel | undefined {
  for (const tab of layout.tabs) {
    const panel = collectPanels(tab.root).find((p) => p.id === panelId);
    if (panel) return panel;
  }
  return undefined;
}

/** The panel ids a tear-off moves: the panel itself, or every panel of the moved tab (049 R3). */
function movedPanelIds(layout: WorkspaceLayout, kind: 'tab' | 'panel', id: string): string[] {
  if (kind === 'panel') return [id];
  const tab = layout.tabs.find((t) => t.id === id);
  return tab ? collectPanels(tab.root).map((p) => p.id) : [];
}

export function DetachProvider({ children }: { children: ReactNode }): ReactElement {
  const ws = useWorkspace();
  const { bridge } = useServices();
  const { subWorkspaces, refresh, open, reportError, clearError } = useSubWorkspaces();
  /**
   * The sub-workspace an operation is about, by id (030 FR-024).
   *
   * From the sidebar's own list, which is what the user is looking at. One that is no longer there
   * yields `{ kind: 'none' }` — an id the user has never seen would be worse than saying nothing.
   */
  const subjectForSub = useCallback(
    (id: string): NoticeSubject => {
      const name = subWorkspaces.find((s) => s.id === id)?.name;
      return name ? { kind: 'subWorkspace', name } : { kind: 'none' };
    },
    [subWorkspaces],
  );
  // Full sub-workspaces (with Tabs) for the "Sync to → sub → Tab" menus.
  const [fullSubs, setFullSubs] = useState<SubWorkspace[]>([]);

  const loadFull = useCallback(async () => {
    try {
      const { subWorkspaces: all } = await bridge.invoke<WorkspaceLoadSubsResult>(
        'workspace.loadSubWorkspaces',
        {},
      );
      setFullSubs(all);
    } catch (error) {
      /* leave the cached list on a transient failure */
      logCaught('detach-context: load sub-workspaces for the menus', error);
    }
  }, [bridge]);

  // Load on mount + whenever the sidebar list changes + on any cross-window
  // content-change push (so the menus stay current).
  useEffect(() => {
    void loadFull();
  }, [loadFull, subWorkspaces]);
  // A cross-window edit (e.g. a sub-workspace window added/deleted a Panel or
  // switched its active Tab) must refresh BOTH the full sub-workspaces (menus,
  // drop hint, active-Tab target) and the sidebar list (tab/panel counts).
  useEffect(
    () =>
      window.throng?.subWorkspace?.onChanged(() => {
        void loadFull();
        void refresh();
      }),
    [loadFull, refresh],
  );

  const detachToNew = useCallback<DetachActions['detachToNew']>(
    (kind, id) => {
      // Tearing a tab or panel out needs the daemon to keep the new window: refused, with nothing moved, while it is down.
      if (refuseWhileDaemonDown()) return;
      void (async () => {
        const layout = ws.layout;
        if (!layout) return;
        const identity = {
          name: nextSubWorkspaceName(subWorkspaces),
          colour: pickUnusedColour(subWorkspaces.map((s) => s.colour)),
        };
        // Cascade each new window so multiple detached windows don't stack exactly
        // on top of each other (which made them indistinguishable to drag onto).
        const offset = (subWorkspaces.length % 8) * 34;
        const bounds = { ...DEFAULT_BOUNDS, x: DEFAULT_BOUNDS.x + offset, y: DEFAULT_BOUNDS.y + offset };
        const subId = newId();
        const ids = { subWorkspace: subId, tab: newId() };
        const result =
          kind === 'tab'
            ? detachTab(layout, id, ids, 'local', bounds, identity)
            : detachPanel(layout, id, ids, 'local', bounds, identity);
        if (!result.subWorkspace) return;

        try {
          // 049 FR-000a: the moved panels' view and transient UI state reaches main BEFORE the new
          // window can exist, so its renderer's claim always finds it.
          await stashPanelState(movedPanelIds(layout, kind, id));
          // Clone semantics: the main layout is untouched; persist the new sub-workspace ALONE
          // (052 R3 — a per-record upsert, so no sibling is rewritten from a stale copy) and open
          // its window.
          await bridge.invoke('workspace.saveSubWorkspace', { subWorkspace: result.subWorkspace });
          clearError();
          await refresh();
          open(subId);
        } catch (err) {
          logExpected('detach-context: create a sub-workspace', 'reported as the sub-workspace error notice, whose log record carries this message', err);
          // A swallowed failure here is what made "nothing happens" so baffling —
          // surface it instead (FR: no silent persistence failures).
          // The sub-workspace the detach was creating — named before the persist, so the notice can
          // say which window failed to appear even though it never existed (030 FR-019).
          reportError(messageOf(err), 'create the sub-workspace', {
            kind: 'subWorkspace',
            name: identity.name,
          });
        }
      })();
    },
    [ws, bridge, subWorkspaces, refresh, open, reportError, clearError],
  );

  const syncToExisting = useCallback<DetachActions['syncToExisting']>(
    (kind, id, subId, tabId) => {
      if (refuseWhileDaemonDown()) return;
      void (async () => {
        const layout = ws.layout;
        if (!layout) return;
        try {
          // Re-read the authoritative set so the add is against current content.
          const { subWorkspaces: all } = await bridge.invoke<WorkspaceLoadSubsResult>(
            'workspace.loadSubWorkspaces',
            {},
          );
          const target = all.find((s) => s.id === subId);
          if (!target) return;

          let updated: SubWorkspace | null = null;
          if (kind === 'tab') {
            const tab = layout.tabs.find((t) => t.id === id);
            if (tab) updated = addTabToSubWorkspace(target, tab, newId());
          } else {
            const panel = findPanel(layout, id);
            if (panel) updated = addPanelToSubWorkspace(target, panel, { tabId, newTabId: newId() });
          }
          if (!updated) return;

          // 049 FR-000a: stash first, so a window that is already open and reloads on `notifyChanged`
          // claims state that is already in main.
          await stashPanelState(movedPanelIds(layout, kind, id));
          await bridge.invoke('workspace.saveSubWorkspace', { subWorkspace: updated });
          clearError();
          // Refresh an open window of the target (if any), the sidebar counts, and
          // the menus. We don't force the window open — the add is non-disruptive.
          window.throng?.subWorkspace?.notifyChanged(subId);
          await refresh();
          await loadFull();
        } catch (err) {
          logExpected('detach-context: sync a panel to a sub-workspace', 'reported as the sub-workspace error notice, whose log record carries this message', err);
          // Resolved from the list rather than from `target`, which is scoped to the try and may be
          // the very thing that failed to load.
          reportError(messageOf(err), 'sync this to', subjectForSub(subId));
        }
      })();
    },
    [ws, bridge, refresh, loadFull, reportError, clearError, subjectForSub],
  );

  /** Panels destroyed and waiting for the one purge pass that handles them all (082 FR-114, FR-123). */
  const pendingPurge = useRef<Set<string>>(new Set());
  const purgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const purgeChain = useRef<Promise<void>>(Promise.resolve());

  const purgePanels = useCallback(
    async (panelIds: string[]) => {
      {
        try {
          const { subWorkspaces: all } = await bridge.invoke<WorkspaceLoadSubsResult>(
            'workspace.loadSubWorkspaces',
            {},
          );
          const { list, deletedIds, affectedIds: affected } = stripPanelsFromSubWorkspaces(all, panelIds);
          if (affected.length === 0) return; // no panel mirrored anywhere persisted
          // Per record (052 R3): each affected survivor is saved, the emptied are deleted, and no
          // unaffected record is sent at all.
          for (const survivor of list) {
            if (affected.includes(survivor.id)) {
              await bridge.invoke('workspace.saveSubWorkspace', { subWorkspace: survivor });
            }
          }
          if (deletedIds.length > 0) {
            await bridge.invoke('workspace.deleteSubWorkspaces', { ids: deletedIds });
          }
          // Open windows of surviving affected sub-workspaces reload from the
          // stripped set; windows of emptied (deleted) sub-workspaces are closed.
          for (const id of affected) {
            if (deletedIds.includes(id)) window.throng?.subWorkspace?.close(id);
            else window.throng?.subWorkspace?.notifyChanged(id);
          }
          clearError();
          await refresh();
          await loadFull();
        } catch (err) {
          logExpected('detach-context: purge a destroyed panel from sub-workspaces', 'reported as the sub-workspace error notice, whose log record carries this message', err);
          // NO SUBJECT: a destroyed panel can be mirrored in SEVERAL sub-workspaces at once, and
          // `NoticeSubject` names one thing. Naming the first would be a guess (FR-027); the
          // many-things mechanism is US3's affected list.
          reportError(messageOf(err), 'update your sub-workspaces after destroying a panel');
        }
      }
    },
    [bridge, refresh, loadFull, reportError, clearError],
  );

  const purgePanel = useCallback<DetachActions['purgePanel']>(
    (panelId) => {
      pendingPurge.current.add(panelId);
      // The announcements of one destroy arrive one by one: wait a beat, then handle them all together.
      if (purgeTimer.current !== null) return;
      purgeTimer.current = setTimeout(() => {
        purgeTimer.current = null;
        const ids = [...pendingPurge.current];
        pendingPurge.current.clear();
        // One pass at a time: each reads the persisted set only after the one before it has written (FR-114, FR-123).
        purgeChain.current = purgeChain.current.then(() => purgePanels(ids));
      }, PURGE_COALESCE_MS);
    },
    [purgePanels],
  );

  const value = useMemo<DetachActions>(
    () => ({ subWorkspaces: fullSubs, detachToNew, syncToExisting, purgePanel }),
    [fullSubs, detachToNew, syncToExisting, purgePanel],
  );

  return <DetachContext.Provider value={value}>{children}</DetachContext.Provider>;
}
