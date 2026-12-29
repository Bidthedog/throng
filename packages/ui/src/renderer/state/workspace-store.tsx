import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  addPanel as opAddPanel,
  addPanelBeside as opAddPanelBeside,
  addTab as opAddTab,
  splitPanel as opSplitPanel,
  boundLayoutNames,
  movePanelToEdge as opMovePanelToEdge,
  movePanelToOuterEdge as opMovePanelToOuterEdge,
  movePanelToTab as opMovePanelToTab,
  addTabFromPanel as opAddTabFromPanel,
  removePanel as opRemovePanel,
  removePanelsWhere as opRemovePanelsWhere,
  reorderTab as opReorderTab,
  setActiveTab as opSetActiveTab,
  renameTab as opRenameTab,
  retitlePanel as opRetitlePanel,
  closeTab as opCloseTab,
  closeOtherTabs as opCloseOtherTabs,
  resizeSplit as opResizeSplit,
  setActivePanel as opSetActivePanel,
  panelAfterRemoval,
  effectiveActivePanelId,
  collectPanels,
  nextDefaultPanelName,
  bumpZoom as opBumpZoom,
  resetZoom as opResetZoom,
  setPanelType as opSetPanelType,
  convertPanelToProject as opConvertPanelToProject,
  clearPanelType as opClearPanelType,
  setTerminalMemory as opSetTerminalMemory,
  setPanelDormant as opSetPanelDormant,
  // 039 (#293) — decides every terminal Panel's reload state when a project's layout loads.
  applyReloadMode,
  updatePanelConfig as opUpdatePanelConfig,
  moveLayoutTabs,
  type Edge,
  type Panel,
  type PanelConfig,
  type PanelKind,
  type SidePanes,
  type SplitDirection,
  type WorkspaceLayout,
  effectiveSidePanes,
  initialPreviewRecency,
  PREVIEW_KIND,
} from '@throng/core';
import { seedLastActivePreview, subscribeLastActivePreview } from '../preview/last-active-preview.js';
import { requestPanelFocus } from '../workspace/panel-focus.js';
import { registerSplitRunner } from '../workspace/split-panel.js';
import {
  getMaximiseStack,
  maximisedTabIds,
  noteTabProject,
  subscribeMaximise,
  tabProjectOf,
  panelClosed,
  panelTypeChanged,
  registerPanelTabResolver,
  restoreAll,
} from '../workspace/maximise-store.js';
import { forgetShownTabs, noteShownTabs } from '../workspace/tab-loaded-store.js';
import type { WorkspaceClient } from './workspace-client.js';
import { inFlightSavesByProject, registerLayoutFlusher, trackLayoutSave } from './layout-saves.js';
import { daemonLinkNow, refuseWhileDaemonDown, useDaemonReconnect } from '../common/daemon-link.js';
import { useAppSettings } from '../config/config-store.js';
import { abandonProjectLoad, beginProjectLoad, settlePart, waitForPart } from './project-load-store.js';
import { useProjectsOptional } from './projects-store.js';
import { useServicesOptional } from '../composition-root.js';
import { beginOperation } from '../workspace/operation.js';
import { destroySubWorkspace } from '../workspace/destroy-sub-workspace.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { emptiesLayout, isUnrestorablePreview, withoutUnrestorablePreviews } from '../preview/preview-panel-match.js';
import { SubWorkspaceWorkspaceClient } from './subworkspace-window-client.js';
import { logCaught } from '@throng/core';

/**
 * How long an edit sits before it is written (019 FR-010, #86).
 *
 * 400ms in every real run. `?autosaveMs=` overrides it, and ONLY a test sets that — main appends it
 * from `THRONG_AUTOSAVE_DEBOUNCE_MS` (see `rendererQuery` in main.ts, which explains why #245 needs
 * it). Read from the URL because that is already how this renderer receives per-window values.
 *
 * A bad or absent value falls back to 400 rather than to NaN: a debounce of NaN never fires, which
 * would turn a typo into silently unsaved layouts.
 */
const AUTOSAVE_DEBOUNCE_MS = (() => {
  const raw = Number(new URLSearchParams(window.location.search).get('autosaveMs'));
  return Number.isFinite(raw) && raw > 0 ? raw : 400;
})();

/**
 * 048 FR-127 — the generated title of a panel this store creates: "Blank Panel", or the next free
 * "Blank Panel <n>", over the names already in `layout`. The one sequence core's `addPanel` uses too.
 */
function nextBlankTitle(layout: WorkspaceLayout): string {
  return nextDefaultPanelName(layout.tabs.flatMap((t) => collectPanels(t.root).map((p) => p.title)));
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

export interface WorkspaceContextValue {
  layout: WorkspaceLayout | null;
  loading: boolean;
  /** True when a previously-saved layout could not be restored (US3). */
  restoreFailed: boolean;
  /**
   * #884 — the project whose layout could not be loaded at all, or `null`. While it is set `layout` is `null`:
   * the outgoing project's layout is never left on screen under the new project's name, so no edit can be saved
   * into it.
   */
  loadFailedFor: string | null;
  /** #884 — load the active project's layout again. Resolves `true` when it loaded, `false` when it failed again. */
  retryLoad(): Promise<boolean>;
  /** Returns the new Tab's id so the caller can immediately rename it. */
  addTab(originProjectId?: string): string;
  /**
   * Returns the new Panel's id. It belongs to the layout's project unless `originProjectId` names one —
   * a sub-workspace window's layout belongs to the sub-workspace, not to the project a command is placing.
   */
  addPanel(tabId: string, originProjectId?: string): string;
  /**
   * 044 FR-010 / FR-015c — a new untyped Panel split beside `targetId`, belonging to `originProjectId`
   * when given and to the target's project otherwise. Returns its id, or `null` when this layout does not
   * hold the target (nothing is added). Unlike `addPanel` it does not open in rename mode: it is always
   * created by a command.
   */
  addPanelBeside(targetId: string, edge: 'left' | 'right', originProjectId?: string): string | null;
  /**
   * 048 — split `panelId` (in `tabId`) toward `direction`: a new untyped panel takes the named side, is
   * made the tab's active panel and is asked to take focus (FR-002; it never opens in a rename box).
   * Returns its id, or `null` — and changes nothing — when this layout does not hold the target.
   */
  splitPanel(tabId: string, panelId: string, direction: SplitDirection): string | null;
  movePanelToEdge(sourceId: string, targetId: string, edge: Edge): void;
  /** Drop a panel on a tab's OUTER edge: full length, one third of the axis (048 FR-060–FR-063). */
  movePanelToOuterEdge(tabId: string, panelId: string, edge: Edge): void;
  movePanelToTab(sourceId: string, tabId: string): void;
  /** Move a Panel into a brand-new Tab containing only that Panel (FR-027). */
  addTabFromPanel(sourceId: string): void;
  removePanel(panelId: string): void;
  /**
   * 044 FR-063/FR-064 — remove every Panel matching `predicate` as closing each by hand would; a match
   * that is the workspace's last Panel becomes an empty Panel (`removePanelsWhere`). Removes the panels
   * only: a caller ending a preview first releases it through the preview destroy route.
   */
  removePanelsWhere(predicate: (panel: Panel) => boolean): void;
  reorderTab(tabId: string, toIndex: number): void;
  setActiveTab(tabId: string): void;
  /** Activate (highlight) a Panel within a Tab (FR-002). Window-local: selection is
   *  deliberately NOT mirrored across windows (revised 2026-07-02 — sub-workspace
   *  focus is independent of the main window's). */
  setActivePanel(tabId: string, panelId: string): void;
  /** Zoom ONE panel in/out by `presses` (012, per-instance). Persisted on the panel
   *  in the layout blob; every other panel is untouched. */
  bumpZoom(panelId: string, presses: number): void;
  /** Reset ONE panel to its default (inherited) text size (012, FR-009). */
  resetZoom(panelId: string): void;
  renameTab(tabId: string, title: string): void;
  /** Rename by throng's own decision, leaving the panel's auto-title free (024, #184). */
  retitlePanel(panelId: string, title: string): void;
  closeTab(tabId: string): void;
  closeOtherTabs(tabId: string): void;
  resizeSplit(tabId: string, path: number[], sizes: number[]): void;
  /** Assign a confirmed type + config to an untyped Panel (005 / FR-006). */
  setPanelType(panelId: string, kind: PanelKind, config: PanelConfig): void;
  /** 024 US4: convert an untyped panel to be owned by a project (rewrites originProjectId). */
  convertPanelToProject(panelId: string, projectId: string): void;
  /** Revert a typed Panel back to the type-selection form (005 / FR-020). */
  clearPanelType(panelId: string): void;
  /** 025: merge into what a Terminal Panel remembers across its terminal ending. */
  setTerminalMemory(panelId: string, memory: Record<string, unknown>): void;
  /** 039 FR-022/FR-027 (#293): mark a Terminal Panel dormant, or wake it. */
  setPanelDormant(panelId: string, dormant: boolean): void;
  /** Merge partial config into an already-typed Panel (006 — persist editor path). */
  updatePanelConfig(panelId: string, config: PanelConfig): void;
  /**
   * 076 FR-004, research R4 — {@link updatePanelConfig}, then save the layout AT ONCE rather than after the
   * autosave debounce. Resolves whether `workspace.save` succeeded (`true` too when there was nothing to
   * change), so a caller can show what is actually stored and report a failed write. Never rejects.
   */
  commitPanelConfig(panelId: string, config: PanelConfig): Promise<boolean>;
  /**
   * 054 FR-002 (research R1) — the tab's preview recency, most recent first, saved with the layout so a
   * restored tab reuses the preview the user last had. A normal debounced save; an unchanged order or
   * an unknown tab writes nothing.
   */
  setPreviewRecency(tabId: string, ids: readonly string[]): void;
  /**
   * Replace the whole layout and persist it (US7 detach): a detach trims a Tab/
   * Panel out of the main workspace, so the result is set wholesale rather than
   * via an incremental op.
   */
  replaceLayout(next: WorkspaceLayout): void;
  /**
   * 067 FR-056 — record which side panes this project has expanded. Called on a user's toggle ONLY: a
   * collapse caused by window width is derived and never written (FR-058), so a patch that changes
   * nothing against what the layout already reads as writes nothing.
   */
  setSidePanes(patch: Partial<SidePanes>): void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** The layout, as a part of its project's load (`project-load-store.ts`). */
const LAYOUT_PART = 'layout';

/**
 * Renderer workspace store (US2/US3): mirrors the active project's layout and
 * dispatches the pure core operations locally (instant, no IPC in the drag loop),
 * persisting each result to the daemon via a debounced `workspace.save`
 * (research D4). Loads the layout when the active project changes.
 */
export function WorkspaceProvider({
  client,
  activeProjectId,
  children,
}: {
  client: WorkspaceClient;
  activeProjectId: string | null;
  children: ReactNode;
}): ReactElement {
  const [layout, setLayout] = useState<WorkspaceLayout | null>(null);
  const [loading, setLoading] = useState(false);
  /*
   * 039 FR-029a (#293) — the reload mode, held in a REF rather than read as a dependency.
   *
   * A ref is the requirement, not an optimisation. FR-029a says a change to this preference takes
   * effect "on the next project open, without a restart" — so the load effect must NOT re-run when
   * the setting changes. Putting `reloadMode` in that effect's dependency array would reload the
   * project the instant a user touched the setting, which is both surprising and a way to start
   * twenty shells from a Preferences window.
   *
   * `ConfigProvider` wraps `App` (`composition-root.tsx`), and `App` renders this provider, so the
   * settings are reachable here in every window kind.
   *
   * **This ALSO leans on `ConfigContext` having a real default rather than `undefined`**
   * (`config/config-store.tsx` — `createContext<ConfigState>(DEFAULT_STATE)`). If the nesting ever
   * changed, a consumer outside the provider gets the SHIPPED settings instead of throwing, so the
   * worst case here is `reloadMode: 'automatic'` — today's behaviour, and the safest possible wrong
   * answer. A tidy-up that switched that context to `undefined`-by-default would turn a benign
   * fallback into a startup crash in one window kind, which is the kind of change that passes every
   * unit test.
   */
  const reloadMode = useAppSettings().terminals.reloadMode;
  const reloadModeRef = useRef(reloadMode);
  reloadModeRef.current = reloadMode;
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [loadFailedFor, setLoadFailedFor] = useState<string | null>(null);
  // #884 — bumped by `retryLoad` to re-run the load effect; `retryWaiters` are settled by that load's outcome.
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryWaiters = useRef<Array<(ok: boolean) => void>>([]);
  // #860 hand test — a layout that could not load while the daemon was down loads again once it answers, in the main
  // window and a sub-workspace window alike, without the user pressing Try again.
  const loadFailedRef = useRef(loadFailedFor);
  loadFailedRef.current = loadFailedFor;
  useDaemonReconnect(() => {
    if (loadFailedRef.current !== null) setLoadAttempt((n) => n + 1);
  });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The layout pending a debounced save, so it can be flushed immediately on a
  // project switch or unmount rather than being dropped (no silent data loss).
  const pendingSave = useRef<WorkspaceLayout | null>(null);

  /*
   * 031 FR-040 — the PERSISTENCE half of the name limit, applied at the WRITE boundary.
   *
   * Shortening a name for display must never rewrite what is stored, which is what makes lowering
   * the limit and raising it again reversible. The shortened form IS persisted the next time the
   * layout is written for some OTHER reason, and this is that moment — the only place both halves
   * can be true at once.
   *
   * Held in a ref rather than closed over: `flushSave` and `scheduleSave` are memoised on `client`,
   * and rebuilding them whenever the limit changed would cancel a pending debounce mid-drag.
   */
  const settings = useAppSettings();
  const maxNameLength = useRef(settings.tabs.maxNameLength);
  maxNameLength.current = settings.tabs.maxNameLength;
  /*
   * 031 FR-053/FR-053a — where a new Tab lands.
   *
   * Read HERE rather than passed in by the strip, so the context method keeps its no-argument
   * signature and every route to "create a tab" obeys the setting by construction — the strip's +,
   * a future command, a future menu item. A ref for the same reason `maxNameLength` is one: the
   * context value is memoised on things that are not settings, and adding a settings dependency to
   * it would rebuild every callback in the store each time any preference changed.
   */
  const newTabPosition = useRef(settings.tabs.newTabPosition);
  newTabPosition.current = settings.tabs.newTabPosition;
  /*
   * 044 FR-067 — what the restore filter judges a persisted preview against: this window's provider
   * registry (by injection, FR-070) and the live preview settings. A ref for `reloadMode`'s reason: a
   * settings change must not reload the project. A provider turned off while the layout is loaded is
   * `PreviewProviderSync`'s to act on, not a reload's.
   */
  const { registry: previewRegistry } = usePreviewProviders();
  const previewRef = useRef({ registry: previewRegistry, previews: settings.editor.previews });
  previewRef.current = { registry: previewRegistry, previews: settings.editor.previews };
  /*
   * 044 US4 fix round 1, item 2 — for the restore filter's sub-workspace destroy route below. Optional
   * because dozens of existing tests mount this provider with no `ServicesProvider` at all, and must
   * keep working exactly as before: without one, this window simply cannot destroy a sub-workspace, and
   * falls back to the pre-existing empty-panel behaviour.
   */
  const services = useServicesOptional();
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const boundForSave = useCallback(
    (l: WorkspaceLayout): WorkspaceLayout => boundLayoutNames(l, maxNameLength.current),
    [],
  );

  /*
   * A save is not sent while the daemon cannot be reached: which tab is active, zoom and split sizes still follow the
   * user then, and each would raise the daemon's notice again and be lost. The latest layout stays pending, one whose
   * save the stall itself cost included, and is saved once the daemon answers.
   */
  const sendSave = useCallback(
    (pending: WorkspaceLayout): Promise<void> =>
      trackLayoutSave(
        client.save(pending.projectId, boundForSave(pending)).catch((error: unknown) => {
          if (pendingSave.current === null && daemonLinkNow().link === 'unreachable') pendingSave.current = pending;
          throw error;
        }),
        pending.projectId,
      ),
    [client, boundForSave],
  );

  // RETURNS the save, rather than dropping it with `void` (019 FR-010): a drain that is not
  // awaited is not a drain — `await` on a void function awaits `undefined` and acks having
  // settled nothing, which is the very defect #86 reports. Nothing pending resolves
  // immediately, and a FAILED save still resolves: a write that cannot land must not wedge
  // the close (it is surfaced through the existing reload path, as before).
  const flushSave = useCallback(async (): Promise<void> => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (daemonLinkNow().link === 'unreachable') return;
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (!pending) return;
    // Tracked as well as awaited: a save is not one hop (a sub-workspace's is two round-trips),
    // and this same promise is what a concurrent drain must await rather than race.
    await sendSave(pending);
  }, [sendSave]);
  useDaemonReconnect(() => void flushSave());

  /*
   * The layout loads under way, by project, each with the moves heard while it is out (see the listener below and the
   * load effect). A project left while it loads goes on loading, and returning to it joins that load (#922).
   * Roots come from the projects when there are any; a store mounted without them flags nothing moved out.
   */
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const loadsUnderWay = useRef(
    new Map<string, { result: ReturnType<WorkspaceClient['load']>; moves: { from: string; to: string }[] }>(),
  );
  const projectsCtx = useProjectsOptional();
  const projectsForMovesRef = useRef(projectsCtx?.projects);
  projectsForMovesRef.current = projectsCtx?.projects;

  /*
   * 052 FR-005 (research R4) — the project-switch race. A save built BEFORE a move was heard carries
   * pre-move paths, and landing after main's walk it would put them back, with this window no longer
   * holding that project to repair it. So a move heard while a project's save is in flight chains ONE
   * scoped follow after that save settles (`only` ignores `held`); it writes nothing if the save already
   * carried followed paths. No save in flight, no call.
   */
  useEffect(
    () =>
      window.throng?.files?.onMoved?.(({ moves }) => {
        // A project LOAD in flight: its layout was read before this move reached the daemon, and
        // nothing patches a layout that has not arrived. Remembered, and applied to what the load returns.
        for (const load of loadsUnderWay.current.values()) load.moves.push(...moves);
        for (const [projectId, settled] of inFlightSavesByProject()) {
          // A sub-workspace window's own layout is held by that window; the walk never touches it.
          if (SubWorkspaceWorkspaceClient.subWorkspaceIdOf(projectId) !== null) continue;
          void settled.then(() =>
            client
              .followMoves({ moves, held: { projectIds: [], subWorkspaceIds: [] }, only: { projectIds: [projectId] } })
              .catch((error: unknown) => logCaught('workspace-store: follow moved files into a saved layout', error)),
          );
        }
      }),
    [client],
  );

  // Join the window's drain (019 FR-010). Registered for as long as the provider is mounted,
  // so the close settles this layout wherever it is hosted — main window or sub-workspace (C6).
  useEffect(() => registerLayoutFlusher(flushSave), [flushSave]);

  const scheduleSave = useCallback(
    (next: WorkspaceLayout) => {
      pendingSave.current = next;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        if (daemonLinkNow().link === 'unreachable') return;
        const pending = pendingSave.current;
        pendingSave.current = null;
        if (pending) {
          // The promise is still DROPPED here — the drag loop must not await a save — but it is
          // no longer dropped on the FLOOR. Once this timer has fired, `flushSave` has nothing
          // pending to report, so this is the only record that the write exists; without it a
          // drain arriving now acks a write that is still in flight, and the close that follows
          // destroys the window mid-round-trip (019 FR-010).
          void sendSave(pending);
        }
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    [sendSave],
  );

  // Load the active project's layout whenever it changes. Flush any pending save
  // for the OUTGOING project first so switching never drops an in-flight edit.
  useEffect(() => {
    let cancelled = false;
    // Unchanged behaviour: these two fire-and-forget exactly as they did before the drain
    // gave `flushSave` a return type. `void` states that this caller is not the drain.
    void flushSave();
    const settleRetries = (ok: boolean): void => {
      const waiting = retryWaiters.current;
      retryWaiters.current = [];
      for (const settle of waiting) settle(ok);
    };
    setLoadFailedFor(null);
    if (!activeProjectId) {
      setLayout(null);
      setRestoreFailed(false);
      settleRetries(false);
      return;
    }
    /*
     * 030 US3 (T049) — THE ACTION every failure of this open belongs to.
     *
     * Minted HERE and not in `projects-store`, because this effect is the one place every project
     * open passes through: the user clicking a project in the sidebar, `createProject`, and the
     * restore that happens on launch with no user involved at all. Minting at the click would leave
     * a restored session's casualties with no operation, which is exactly the session where a
     * project root has had time to disappear.
     *
     * Once per open, and no more: restoring a tab inside this open does not mint a second, or two
     * panels defeated by one absent folder would land in two notices (FR-029a).
     */
    beginOperation(activeProjectId);
    setLoading(true);
    waitForPart(activeProjectId, LAYOUT_PART, 'layout');
    const loads = loadsUnderWay.current;
    let load = loads.get(activeProjectId);
    if (load === undefined) {
      const started = { result: client.load(activeProjectId), moves: [] };
      load = started;
      loads.set(activeProjectId, started);
      const done = (): void => {
        if (loads.get(activeProjectId) === started) loads.delete(activeProjectId);
        // Left behind meanwhile: nothing more of it is drawn, so its layout was all it was waiting for.
        if (activeProjectIdRef.current !== activeProjectId) settlePart(activeProjectId, LAYOUT_PART);
      };
      started.result.then(done, done); // a failure is reported below, by whoever is still waiting for it
    }
    const { result: loaded, moves: heard } = load;
    void loaded
      .then((result) => {
        if (cancelled) return;
        settleRetries(true);
        /*
         * 039 FR-022/FR-028/FR-029a/FR-032 (#293) — decide every terminal Panel's reload state HERE.
         *
         * This effect is already documented above as "the one place every project open passes
         * through" — sidebar click, createProject, and the restore that happens on launch with no
         * user involved. That is exactly the property the reload mode needs: dormancy is decided
         * when a project's layout LOADS, across every tab, including tabs never rendered in this
         * session (FR-032). Deciding it per panel at render time would make dormancy depend on what
         * the user happened to click.
         *
         * `applyReloadMode` returns its INPUT unchanged when nothing transitions — which is every
         * install today, since Automatic is the shipped default and no Panel has ever been dormant.
         * The identity check below is therefore what keeps FR-021's "no observable change" true of
         * the workspace FILE and not merely the screen: no transition, no save queued, no rewrite.
         */
        const withReload = applyReloadMode(result.layout, reloadModeRef.current);
        /*
         * 044 FR-067 — THE RESTORE FILTER, at the same one place every layout load passes through: a
         * project's here, and a sub-workspace window's too, whose client loads through this same effect
         * (`subworkspace-window-client.ts`). A persisted preview whose file has no enabled provider — the
         * provider is disabled, or no longer registered — is removed BEFORE the layout is published, so it
         * is never mounted and never attaches; it goes as closing it by hand would (FR-064). The result is
         * written back through the client, so the stored record stops holding it. Identity when nothing
         * is removed, which keeps an untouched layout from being rewritten.
         */
        const restorable = withoutUnrestorablePreviews(
          withReload,
          previewRef.current.registry,
          previewRef.current.previews,
          newId,
        );
        /*
         * Controller ruling (044 US4 fix round 1, item 2): FR-064 means "exactly as closing by hand".
         * When the filter above would strip EVERY panel this layout holds, an OPEN sub-workspace window
         * left with nothing is the same case a hand ✕ on its last Panel diverts to destroying the
         * sub-workspace (005 FR-029, `panel-placeholder.tsx`) — so the restore filter takes the same
         * route, with no confirmation, rather than publish or persist a layout holding one empty
         * placeholder panel. A project layout has no such concept: its last panel still becomes an
         * empty panel, which `restorable` already computed above.
         */
        const subId = SubWorkspaceWorkspaceClient.subWorkspaceIdOf(withReload.projectId);
        const subClient = servicesRef.current?.subWorkspaces;
        if (subId !== null && subClient && restorable !== withReload) {
          const unrestorableIds = new Set(
            withReload.tabs
              .flatMap((t) => collectPanels(t.root) as Panel[])
              .filter((p) => isUnrestorablePreview(p, previewRef.current.registry, previewRef.current.previews))
              .map((p) => p.id),
          );
          if (emptiesLayout(withReload, unrestorableIds)) {
            void destroySubWorkspace(subClient, subId);
            setRestoreFailed(false);
            return;
          }
        }
        /*
         * 052 T025 — the moves heard while this load was in flight, applied to the layout it returned (core's
         * rule, as `MovedPathSync` applies it to a held one). Idempotent when the daemon's read already
         * followed them. Marked for save only when something changed.
         */
        const movedTabs =
          heard.length === 0
            ? null
            : moveLayoutTabs(
                restorable.tabs,
                heard,
                (panel) => projectsForMovesRef.current?.find((p) => p.id === panel.originProjectId)?.rootFolder,
              );
        const followed = movedTabs === null ? restorable : { ...restorable, tabs: movedTabs };
        /*
         * 054 FR-001, FR-002 (research R1) — seed Last Active from EVERY tab, here at the one restore path,
         * so a restored preview is a reuse candidate exactly as if the user had focused it — including in
         * a tab not shown yet. The persisted order, else core's fallback for a layout saved before 054.
         */
        for (const tab of followed.tabs) {
          const kinds = new Map(collectPanels(tab.root).map((p) => [p.id, p.kind]));
          seedLastActivePreview(tab.id, initialPreviewRecency(tab, (id) => kinds.get(id) === PREVIEW_KIND));
        }
        setLayout(followed);
        if (followed !== result.layout) scheduleSave(followed);
        setRestoreFailed(result.restored === false && result.reason === 'corrupt');
        // A layout that was not restored was SYNTHESISED by the repository just now — a default
        // whose panel ids were generated on the spot. Persist it immediately, because until it is
        // saved the panel on screen has no stored identity: the next load invents different ids, and
        // anything reasoning about panels across projects (panel-name uniqueness, 024/#184) either
        // cannot see this project's panels at all or sees a phantom set that matches nothing.
        // Autosave alone never covers this — it only fires when the layout CHANGES, so a project the
        // user opens and does not edit would stay unsaved forever.
        if (result.restored === false) scheduleSave(followed);
      })
      .catch((error: unknown) => {
        logCaught('workspace-store: load the layout', error);
        if (cancelled) return;
        /*
         * #884 — publish NO layout for a project that did not load. The outgoing project's layout would
         * otherwise stay on screen under this project's name, and every edit would be saved into it (saves are
         * keyed by the layout held). The workspace pane shows the one failure, with Try again.
         */
        setLayout(null);
        setRestoreFailed(false);
        setLoadFailedFor(activeProjectId);
        abandonProjectLoad(activeProjectId);
        settleRetries(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      // Answered but not drawn before the user left: no draw will come to say so.
      if (!loads.has(activeProjectId)) settlePart(activeProjectId, LAYOUT_PART);
      // On switch/unmount, persist whatever was queued for this project.
      void flushSave();
    };
  }, [activeProjectId, client, flushSave, scheduleSave, loadAttempt]);


  // The layout has drawn. Its panels are children, whose own effects have already said what they are waiting for.
  const drawnProject = layout?.projectId;
  useEffect(() => {
    if (!loading && drawnProject !== undefined && drawnProject === activeProjectId) settlePart(drawnProject, LAYOUT_PART);
  }, [loading, drawnProject, activeProjectId]);

  const apply = useCallback(
    (op: (current: WorkspaceLayout) => WorkspaceLayout) => {
      setLayout((prev) => {
        if (!prev) return prev;
        const next = op(prev);
        if (next !== prev) scheduleSave(next);
        return next;
      });
    },
    [scheduleSave],
  );

  /*
   * #860 hand test — a change to what the workspace holds (a tab or panel added, closed, moved, split, retyped) needs the
   * daemon to keep it. While the daemon cannot be reached it is refused before anything on screen changes, rather than
   * shown and then lost; which tab or panel is active, zoom and split sizes are the view's and still follow the user.
   */
  const applyStructural = useCallback(
    (op: (current: WorkspaceLayout) => WorkspaceLayout) => {
      if (refuseWhileDaemonDown()) return;
      apply(op);
    },
    [apply],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      layout,
      loading,
      restoreFailed,
      loadFailedFor,
      retryLoad: () =>
        new Promise<boolean>((resolve) => {
          retryWaiters.current.push(resolve);
          setLoadAttempt((n) => n + 1);
        }),
      addTab: (originProjectId) => {
        const tab = newId();
        if (refuseWhileDaemonDown()) return tab;
        apply((l) => opAddTab(l, { tab, panel: newId() }, newTabPosition.current, originProjectId));
        return tab;
      },
      addPanel: (tabId, originProjectId) => {
        const panel = newId();
        if (refuseWhileDaemonDown()) return panel;
        // 054 FR-074 — a placing open restores a maximised tab first, so the new panel is seen (the
        // explorer's Open terminal here and Find in Files' new panel end here, as `createDedicatedEditor` does).
        restoreAll(tabId);
        apply((l) => opAddPanel(l, tabId, panel, originProjectId));
        return panel;
      },
      addPanelBeside: (targetId, edge, originProjectId) => {
        if (refuseWhileDaemonDown()) return null;
        const target = layout?.tabs.flatMap((t) => collectPanels(t.root)).find((p) => p.id === targetId);
        if (!target) return null;
        // 054 FR-074 — as `addPanel`: a preview's Open in Editor places beside a maximised preview.
        const holder = layout?.tabs.find((t) => collectPanels(t.root).some((p) => p.id === targetId));
        if (holder) restoreAll(holder.id);
        const id = newId();
        apply((l) =>
          // `addPanel`'s placeholder title (048 FR-127: the Blank Panel sequence over this layout's
          // names); `PanelNameSync` claims an application-wide unique one as the panel appears.
          opAddPanelBeside(l, targetId, edge, {
            type: 'panel',
            id,
            originProjectId: originProjectId ?? target.originProjectId,
            title: nextBlankTitle(l),
          }),
        );
        return id;
      },
      splitPanel: (tabId, panelId, direction) => {
        if (refuseWhileDaemonDown()) return null;
        const tab = layout?.tabs.find((t) => t.id === tabId);
        if (!tab || !collectPanels(tab.root).some((p) => p.id === panelId)) return null;
        // 054 FR-074 — a tab with something maximised takes no new panel: every split route (the chords,
        // the + menu, the Split submenus) ends here, so they are all refused by this one gate.
        if (getMaximiseStack(tabId).length > 0) return null;
        const id = newId();
        // `addPanel`'s placeholder title (048 FR-127); `PanelNameSync` claims a unique one as it appears.
        apply((l) => opSplitPanel(l, tabId, panelId, direction, { id, title: nextBlankTitle(l) }));
        // FR-002 — the new panel takes focus. Parked until it mounts and registers (`requestPanelFocus`).
        requestPanelFocus(id);
        return id;
      },
      movePanelToEdge: (sourceId, targetId, edge) =>
        applyStructural((l) => opMovePanelToEdge(l, sourceId, targetId, edge)),
      // 048 FR-060 — `apply` skips the save when core returns the same layout (a no-op drop).
      movePanelToOuterEdge: (tabId, panelId, edge) => applyStructural((l) => opMovePanelToOuterEdge(l, panelId, tabId, edge)),
      movePanelToTab: (sourceId, tabId) => {
        // 054 FR-074 — a maximised tab takes no panel (it would land hidden); the UI draws the routes disabled.
        if (getMaximiseStack(tabId).length > 0) return;
        applyStructural((l) => opMovePanelToTab(l, sourceId, tabId));
      },
      addTabFromPanel: (sourceId) => applyStructural((l) => opAddTabFromPanel(l, sourceId, { tab: newId() })),
      removePanel: (panelId) =>
        applyStructural((l) => {
          // Deterministic focus fallback (012, FR-005): when the panel being
          // removed is the active one, re-home focus to the panel preceding it in
          // layout order (or the following one if it was first) so the window is
          // never left routing input to a panel that no longer exists.
          const tab = l.tabs.find((t) => collectPanels(t.root).some((p) => p.id === panelId));
          const wasActive = tab ? effectiveActivePanelId(tab) === panelId : false;
          const fallback = tab && wasActive ? panelAfterRemoval(tab.root, panelId) : undefined;
          const next = opRemovePanel(l, panelId);
          if (next === l) return l; // removal refused (last panel) — no change
          return tab && fallback ? opSetActivePanel(next, tab.id, fallback) : next;
        }),
      removePanelsWhere: (predicate) => applyStructural((l) => opRemovePanelsWhere(l, predicate, newId)),
      reorderTab: (tabId, toIndex) => applyStructural((l) => opReorderTab(l, tabId, toIndex)),
      setActiveTab: (tabId) => {
        if (layout && layout.activeTabId !== tabId) beginProjectLoad(layout.projectId);
        apply((l) => opSetActiveTab(l, tabId));
      },
      setActivePanel: (tabId, panelId) => apply((l) => opSetActivePanel(l, tabId, panelId)),
      bumpZoom: (panelId, presses) => apply((l) => opBumpZoom(l, panelId, presses)),
      resetZoom: (panelId) => apply((l) => opResetZoom(l, panelId)),
      renameTab: (tabId, title) => applyStructural((l) => opRenameTab(l, tabId, title)),
      retitlePanel: (panelId, title) => apply((l) => opRetitlePanel(l, panelId, title)),
      closeTab: (tabId) => applyStructural((l) => opCloseTab(l, tabId)),
      closeOtherTabs: (tabId) => applyStructural((l) => opCloseOtherTabs(l, tabId)),
      resizeSplit: (tabId, path, sizes) => apply((l) => opResizeSplit(l, tabId, path, sizes)),
      setPanelType: (panelId, kind, config) => {
        if (refuseWhileDaemonDown()) return;
        // 054 FR-075 — a panel that changes kind stays maximised, but its sections cannot outlive the type.
        const before = layout?.tabs.flatMap((t) => collectPanels(t.root)).find((p) => p.id === panelId);
        if (before && before.kind !== kind) panelTypeChanged(panelId);
        apply((l) => opSetPanelType(l, panelId, kind, config));
      },
      convertPanelToProject: (panelId, projectId) =>
        applyStructural((l) => opConvertPanelToProject(l, panelId, projectId)),
      clearPanelType: (panelId) => {
        if (refuseWhileDaemonDown()) return;
        panelTypeChanged(panelId); // 054 FR-075 — as `setPanelType`: the panel stays, its sections go
        apply((l) => opClearPanelType(l, panelId));
      },
      setTerminalMemory: (panelId, memory) =>
        apply((l) => opSetTerminalMemory(l, panelId, memory)),
      setPanelDormant: (panelId, dormant) =>
        apply((l) => opSetPanelDormant(l, panelId, dormant)),
      updatePanelConfig: (panelId, config) => apply((l) => opUpdatePanelConfig(l, panelId, config)),
      commitPanelConfig: (panelId, config) =>
        new Promise<boolean>((resolve) => {
          setLayout((prev) => {
            if (!prev || !prev.tabs.some((t) => collectPanels(t.root).some((p) => p.id === panelId))) {
              resolve(true);
              return prev;
            }
            const next = opUpdatePanelConfig(prev, panelId, config);
            // `next` carries every change still waiting out the debounce, so that save is subsumed by this one.
            if (saveTimer.current) clearTimeout(saveTimer.current);
            saveTimer.current = null;
            pendingSave.current = null;
            const saved = client.save(next.projectId, boundForSave(next)).then(
              () => resolve(true),
              (error: unknown) => {
                logCaught('workspace-store: save a panel setting', error);
                resolve(false);
              },
            );
            void trackLayoutSave(saved, next.projectId);
            return next;
          });
        }),
      setPreviewRecency: (tabId, ids) =>
        apply((l) => {
          const tab = l.tabs.find((t) => t.id === tabId);
          if (!tab) return l;
          const held = tab.previewRecency ?? [];
          if (held.length === ids.length && held.every((id, i) => id === ids[i])) return l;
          return { ...l, tabs: l.tabs.map((t) => (t === tab ? { ...t, previewRecency: [...ids] } : t)) };
        }),
      replaceLayout: (next) => {
        setLayout(next);
        scheduleSave(next);
      },
      setSidePanes: (patch) =>
        apply((l) => {
          const current = effectiveSidePanes(l);
          const next = { ...current, ...patch };
          if (next.projects === current.projects && next.files === current.files) return l;
          return { ...l, sidePanes: next };
        }),
    }),
    [layout, loading, restoreFailed, loadFailedFor, apply, applyStructural, scheduleSave, client, boundForSave],
  );

  /*
   * 048 FR-015 — the right-click menus of the editor, terminal, preview and Find in Files panels split
   * "this panel" without holding the store or knowing the panel's tab; `splitPanelById` reaches this.
   */
  useEffect(
    () =>
      registerSplitRunner((panelId, direction) => {
        const tab = layout?.tabs.find((t) => collectPanels(t.root).some((p) => p.id === panelId));
        if (tab) value.splitPanel(tab.id, panelId, direction);
      }),
    [layout, value],
  );

  /*
   * 054 FR-002 — a change of a tab's preview recency is saved with the layout (a normal debounced save).
   * `setPreviewRecency` ignores a tab this window's layout does not hold.
   */
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(
    () => subscribeLastActivePreview((tabId, ids) => valueRef.current.setPreviewRecency(tabId, ids)),
    [],
  );

  /*
   * 054 FR-074, FR-075 — the maximise store asks this window which tab holds a panel (for callers that
   * have only its id), and drops what it holds for a panel or tab that has left the layout: closing the
   * maximised panel restores its tab, and so does closing the tab or unloading its project — but a
   * switch to another project keeps it, for when the user comes back (below).
   */
  useEffect(
    () =>
      registerPanelTabResolver(
        (panelId) => layout?.tabs.find((t) => collectPanels(t.root).some((p) => p.id === panelId))?.id ?? null,
      ),
    [layout],
  );
  /*
   * Focus Mode survives a project switch and back, but not an unload (manual test change request,
   * 2026-10-11): every maximised tab of the shown layout is noted against its project as it is maximised, and
   * a tab missing from the layout is kept only while it belongs to ANOTHER project that is still loaded.
   */
  const loadedIds = projectsCtx?.loadedIds;
  /*
   * #905 — the tabs shown since each project was loaded. Layout effects, so a tab never paints a frame in the wrong
   * style. A project is forgotten as it LEAVES the loaded set, after the note above it, so unloading the shown project
   * cannot leave its last tab recorded.
   */
  useLayoutEffect(() => {
    if (layout) noteShownTabs(layout);
  }, [layout]);
  const loadedBefore = useRef(loadedIds);
  useLayoutEffect(() => {
    for (const id of loadedBefore.current ?? []) if (loadedIds?.has(id) !== true) forgetShownTabs(id);
    loadedBefore.current = loadedIds;
  }, [loadedIds]);
  useEffect(() => {
    if (!layout) return undefined;
    const note = (): void => {
      for (const tabId of maximisedTabIds()) {
        if (layout.tabs.some((t) => t.id === tabId)) noteTabProject(tabId, layout.projectId);
      }
    };
    note();
    return subscribeMaximise(note);
  }, [layout]);
  useEffect(() => {
    for (const tabId of maximisedTabIds()) {
      const tab = layout?.tabs.find((t) => t.id === tabId);
      if (!tab) {
        const owner = tabProjectOf(tabId);
        const elsewhere = owner !== undefined && owner !== layout?.projectId && loadedIds?.has(owner) === true;
        if (!elsewhere) restoreAll(tabId);
        continue;
      }
      const present = new Set(collectPanels(tab.root).map((p) => p.id));
      for (const target of getMaximiseStack(tabId)) {
        if (!present.has(target.panelId)) panelClosed(target.panelId);
      }
    }
  }, [layout, loadedIds]);

  /*
   * 029 FR-013 — publish panel id -> displayed title, so main can NAME a throng lock holder.
   *
   * The three facts needed to say "Inner is open in throng, in the terminal Build" live in three
   * places: the daemon knows which terminal sits in the folder, this store knows what that panel is
   * called, and main is where the failure is classified. Main holds the layout only as an opaque
   * blob, so without this it can learn THAT throng holds the folder but never WHICH panel.
   *
   * Keyed on the layout, which already changes whenever a panel is renamed or moved.
   */
  useEffect(() => {
    if (!layout) return;
    const identities = layout.tabs.flatMap((tab) =>
      collectPanels(tab.root).map((p) => ({ panelId: p.id, panelTitle: p.title })),
    );
    window.throng?.panels?.publishIdentities?.(identities);
  }, [layout]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/** The workspace store, or `null` outside a `WorkspaceProvider` (a surface that is drawn either way). */
export function useWorkspaceOptional(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within a WorkspaceProvider');
  return ctx;
}
