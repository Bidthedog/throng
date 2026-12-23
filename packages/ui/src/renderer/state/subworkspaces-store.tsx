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
import type { NoticeSubject } from '@throng/core';
import type { SubWorkspaceMetaDto } from '@throng/ipc-contract';
import type { SubWorkspacesClient } from './subworkspaces-client.js';
import { isDaemonTimeout, isTransportFailure, logCaught } from '@throng/core';
import { trackPending } from '../common/pending-action.js';
import { refuseWhileDaemonDown, useDaemonReconnect } from '../common/daemon-link.js';

/** The pending key of an action on one sub-workspace's row (`PendingOverlay`, #860). */
export function subWorkspacePendingKey(id: string): string {
  return `subworkspace:${id}`;
}

/** The pending key of an action on the list as a whole: a reorder, or a create whose row does not exist yet. */
export const SUBWORKSPACES_LIST_PENDING_KEY = 'subworkspaces-list';

export interface SubWorkspacesContextValue {
  subWorkspaces: SubWorkspaceMetaDto[];
  /**
   * Ids of sub-workspaces opened (loaded into the session) at least once. Like
   * projects, a sub-workspace stays "loaded" after its window is closed — the
   * indicator reflects session membership, not whether a window is currently open.
   */
  loadedIds: ReadonlySet<string>;
  refresh(): Promise<void>;
  /**
   * Last sub-workspace operation error (e.g. a failed detach/create persist),
   * surfaced to the user; null when clear. Without this, a daemon-side failure in
   * the fire-and-forget create path would be silently swallowed.
   */
  error: string | null;
  /** What was being attempted when {@link error} happened, phrased to complete "…you tried to". */
  errorAction: string | null;
  /**
   * WHICH SUB-WORKSPACE the failure was about (030 FR-019/T033a).
   *
   * Carried alongside the action for the same reason it is: "An error occurred when you tried to
   * sync this to a sub-workspace" names neither the sub-workspace nor which of several was meant.
   */
  errorSubject: NoticeSubject | null;
  /** Record an error to surface to the user, with what the user was trying to do and to what. */
  reportError(message: string, action?: string, subject?: NoticeSubject): void;
  /** Dismiss the current error. */
  clearError(): void;
  /** Open (and mark loaded) a sub-workspace window — the lazy reopen path (FR-013). */
  open(id: string): void;
  /** Record that a sub-workspace is loaded this session (e.g. when detach creates one). */
  markLoaded(id: string): void;
  /**
   * 067 FR-083 — make an empty, unloaded sub-workspace; a failure is one notice, never a thrown error.
   * Resolves with the new one, once the list holds it (FR-124 puts the caret in its name), or `null` on failure.
   */
  create(): Promise<SubWorkspaceMetaDto | null>;
  rename(id: string, name: string): Promise<void>;
  recolour(id: string, colour: string): Promise<void>;
  /** Resolves `true` once the daemon has destroyed it; `false` when it was refused or failed, and it is still there. */
  remove(id: string): Promise<boolean>;
  /** Reorder the list to match `orderedIds` (drag-to-reorder), then persist. */
  reorder(orderedIds: string[]): Promise<void>;
}

/** The call never reached the daemon, or timed out waiting for it: the daemon status and its one notice say so. */
function daemonIsTheCause(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return isTransportFailure(message) || isDaemonTimeout(message);
}

const SubWorkspacesContext = createContext<SubWorkspacesContextValue | null>(null);

/**
 * Sub-workspaces list + management (US7 / FR-012-015). Loads metadata on mount
 * (lazy: list only, windows opened on demand) and re-fetches after each mutation.
 */
export function SubWorkspacesProvider({
  client,
  children,
}: {
  client: SubWorkspacesClient;
  children: ReactNode;
}): ReactElement {
  const [subWorkspaces, setSubWorkspaces] = useState<SubWorkspaceMetaDto[]>([]);
  // Sub-workspaces opened at least once this session; stays set after the window
  // closes (lazy-load indicator, mirroring projects).
  const [loadedIds, setLoadedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<string | null>(null);
  const [errorSubject, setErrorSubject] = useState<NoticeSubject | null>(null);
  const reportError = useCallback((message: string, action?: string, subject?: NoticeSubject) => {
    setError(message);
    setErrorAction(action ?? null);
    setErrorSubject(subject ?? null);
  }, []);
  const clearError = useCallback(() => {
    setError(null);
    setErrorAction(null);
    setErrorSubject(null);
  }, []);
  const markLoaded = useCallback((id: string) => {
    setLoadedIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);
  const open = useCallback(
    (id: string) => {
      // The window reads its tabs from the daemon: opened without it, there is only an empty window to show.
      if (refuseWhileDaemonDown()) return;
      markLoaded(id);
      window.throng?.subWorkspace?.open(id);
    },
    [markLoaded],
  );

  /*
   * #860 hand test — each sub-workspace's colour as the daemon last saved it. A recolour that cannot be saved puts this
   * back on screen: reading the stored colour again fails too when the daemon is what failed.
   */
  const savedColours = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    try {
      const list = await client.list();
      savedColours.current = new Map(list.map((s) => [s.id, s.colour]));
      setSubWorkspaces(list);
    } catch (error) {
      /* leave the current list on a transient failure */
      logCaught('subworkspaces-store: list sub-workspaces', error);
    }
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // #860 hand test — a window started while the daemon was down listed nothing; read the list again once it answers.
  useDaemonReconnect(() => void refresh());

  /*
   * An open that could not complete says so (#287).
   *
   * `subWorkspace.open` is fire-and-forget, so a failure in the main process used to reach nobody:
   * no window appeared, nothing was reported, and pressing Open again did the same. This subscribes
   * to the failure the main process now broadcasts and routes it to the SAME notice surface every
   * other sub-workspace failure uses — one condition, one notice, on the list that owns the state.
   *
   * The user is told what happened and which sub-workspace, not the raw reason: that goes to the
   * diagnostics log, where it is useful, rather than into a sentence nobody can act on.
   */
  useEffect(() => {
    const off = window.throng?.subWorkspace?.onOpenFailed?.(({ id }) => {
      const name = subWorkspaces.find((s) => s.id === id)?.name;
      reportError(
        'This sub-workspace could not be opened. The details are in the diagnostics log.',
        'open',
        name ? { kind: 'subWorkspace', name } : { kind: 'none' },
      );
    });
    return off;
  }, [reportError, subWorkspaces]);

  /*
   * #888 — a failed rename, recolour, delete or reorder says so through the same notice a failed create does, naming
   * the sub-workspace, and never rejects: every caller fires these with `void`. Each catch logs the raw error.
   */
  const reportActionFailure = useCallback(
    (what: string, action: string, id: string | null, error: unknown) => {
      // #860 hand test — a call that could not reach the daemon is the daemon's notice to raise, once, not this one.
      if (daemonIsTheCause(error)) return;
      const name = id === null ? undefined : subWorkspaces.find((s) => s.id === id)?.name;
      reportError(
        `The sub-workspace could not be ${what}. The details are in the diagnostics log.`,
        action,
        name ? { kind: 'subWorkspace', name } : { kind: 'none' },
      );
    },
    [reportError, subWorkspaces],
  );

  const value = useMemo<SubWorkspacesContextValue>(
    () => ({
      subWorkspaces,
      loadedIds,
      refresh,
      error,
      errorAction,
      errorSubject,
      reportError,
      clearError,
      open,
      markLoaded,
      // #860 hand test — every change here needs the daemon: refused, with nothing changed on screen, while it is down.
      create: async () => {
        if (refuseWhileDaemonDown()) return null;
        try {
          const created = await trackPending(SUBWORKSPACES_LIST_PENDING_KEY, () => client.create());
          await refresh();
          return created;
        } catch (error) {
          logCaught('subworkspaces-store: create a sub-workspace', error);
          if (daemonIsTheCause(error)) return null;
          reportError(
            'A new sub-workspace could not be created. The details are in the diagnostics log.',
            'create a sub-workspace',
            { kind: 'none' },
          );
          return null;
        }
      },
      rename: async (id, name) => {
        if (refuseWhileDaemonDown()) return;
        try {
          await trackPending(subWorkspacePendingKey(id), () => client.rename(id, name));
        } catch (error) {
          logCaught('subworkspaces-store: rename a sub-workspace', error);
          reportActionFailure('renamed', 'rename a sub-workspace', id, error);
          return;
        }
        await refresh();
        // Tell an open sub-workspace window so its title (and dominant-colour accent)
        // update live — its onChanged handler re-reads the identity (name/colour).
        window.throng?.subWorkspace?.notifyChanged(id);
      },
      recolour: async (id, colour) => {
        // Optimistic local update — NO list refresh. The colour picker fires
        // `recolour` repeatedly while the user is still picking; a refresh would
        // remount the list and close the picker under the pointer (the swatch
        // "closes the moment you mouse-down"). Persisting without re-rendering keeps
        // the picker open and the swatch live.
        if (refuseWhileDaemonDown()) return;
        const before = subWorkspaces.find((s) => s.id === id)?.colour;
        if (before !== undefined && !savedColours.current.has(id)) savedColours.current.set(id, before);
        setSubWorkspaces((prev) => prev.map((s) => (s.id === id ? { ...s, colour } : s)));
        try {
          await trackPending(subWorkspacePendingKey(id), () => client.recolour(id, colour));
          savedColours.current.set(id, colour);
        } catch (error) {
          // The colour on screen was never saved: put back the one that was, then read the stored one in case it moved.
          logCaught('subworkspaces-store: recolour a sub-workspace', error);
          reportActionFailure('recoloured', 'recolour a sub-workspace', id, error);
          const saved = savedColours.current.get(id);
          if (saved !== undefined) setSubWorkspaces((prev) => prev.map((s) => (s.id === id ? { ...s, colour: saved } : s)));
          await refresh();
          return;
        }
        // Tell an open sub-workspace window so its dominant accent follows live —
        // safe for the picker because the relay excludes this (sender) window, so
        // OUR list never remounts mid-pick (colour syncs like the name does).
        window.throng?.subWorkspace?.notifyChanged(id);
      },
      remove: async (id) => {
        if (refuseWhileDaemonDown()) return false;
        try {
          await trackPending(subWorkspacePendingKey(id), () => client.remove(id));
        } catch (error) {
          logCaught('subworkspaces-store: delete a sub-workspace', error);
          reportActionFailure('deleted', 'delete a sub-workspace', id, error);
          return false;
        }
        // If the sub-workspace's window is open, close it — a deleted
        // sub-workspace must not linger on screen.
        window.throng?.subWorkspace?.close(id);
        setLoadedIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        await refresh();
        return true;
      },
      reorder: async (orderedIds) => {
        if (refuseWhileDaemonDown()) return;
        // Optimistic local reorder so the drop lands instantly; persist after.
        setSubWorkspaces((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          return orderedIds.map((id) => byId.get(id)).filter((s): s is typeof prev[number] => !!s);
        });
        try {
          await trackPending(SUBWORKSPACES_LIST_PENDING_KEY, () => client.reorder(orderedIds));
        } catch (error) {
          // The order on screen was never saved: read the stored one back.
          logCaught('subworkspaces-store: reorder the sub-workspaces', error);
          reportActionFailure('reordered', 'reorder the sub-workspaces', null, error);
          await refresh();
        }
      },
    }),
    [subWorkspaces, loadedIds, error, errorAction, errorSubject, reportError, reportActionFailure, clearError, open, markLoaded, refresh, client],
  );

  return <SubWorkspacesContext.Provider value={value}>{children}</SubWorkspacesContext.Provider>;
}

export function useSubWorkspaces(): SubWorkspacesContextValue {
  const ctx = useContext(SubWorkspacesContext);
  if (!ctx) throw new Error('useSubWorkspaces must be used within a SubWorkspacesProvider');
  return ctx;
}
