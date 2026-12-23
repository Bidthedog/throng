import { Fragment, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { SubWorkspaceStatusBar } from './statusbar/status-bar.js';
import { collectPanels, countPanels } from '@throng/core';
import type { WorkspaceLoadSubsResult } from '@throng/ipc-contract';
import { claimAndSeedPanelState } from './workspace/panel-state-capture.js';
import { WorkspaceProvider, useWorkspace } from './state/workspace-store.js';
import { useServices } from './composition-root.js';
import { TabGroup } from './workspace/tab-group.js';
import { ThemeProvider } from './theme/theme-provider.js';
import { EstimatesReporterMount } from './resources/use-estimates-reporter.js';
import { useActiveTheme } from './config/config-store.js';
import { useConfigWriteFailureNotices } from './config/config-write-notices.js';
import { SubWorkspaceWorkspaceClient } from './state/subworkspace-window-client.js';
import { PanelRenameSync } from './workspace/panel-rename-sync.js';
import { PanelDestroySync } from './workspace/panel-destroy-sync.js';
import { PanelStateSync } from './workspace/panel-state-sync.js';
import { MouseZoomHandler } from './workspace/mouse-zoom.js';
import { ModalBlocker } from './common/modal-blocker.js';
import { FocusReporter } from './attention/focus-reporter.js';
import { AttentionNavigation } from './attention/attention-navigation.js';
import { EditorChrome } from './editor/editor-chrome.js';
import { FindInFilesChrome } from './find-in-files/find-in-files-chrome.js';
import { NavigationChrome } from './navigate/navigation-chrome.js';
import { TransientScrim } from './common/transient-scrim.js';
import { SearchKeybindings } from './search/search-keybindings.js';
import { SUB_WORKSPACE_CAPABILITIES, WindowDispatcher } from './keybindings/window-dispatcher.js';
import { TitleBar } from './title-bar/title-bar.js';
import { SECTIONS_ROOT, useAppSections } from './common/app-sections.js';
import { useTabGroups } from './common/tab-groups.js';
import { windowTitle } from './common/window-title.js';
import { HoverSuppression } from './common/use-hover-suppression.js';
import { TerminalTitleContextFeeder } from './terminal/title-context.js';
import {
  SubWorkspaceWindowContext,
  type SubWorkspaceWindowIdentity,
} from './workspace/subworkspace-window-context.js';
import { DAEMON_DOWN_MESSAGE, logCaught } from '@throng/core';
import { useDaemonLink } from './common/daemon-link.js';
import { useNotify } from './common/notification.js';
import { useConfirm } from './confirm-dialog.js';
import { Spinner, useDelayedFlag } from './common/loading.js';
import { PanelFailureBanner } from './common/panel-failure-banner.js';
import { restartDaemon } from './statusbar/restart-daemon.js';

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The Workspace Pane for a detached sub-workspace window (US7 / T075). It reuses
 * the project workspace's `TabGroup` unchanged — a sub-workspace is just a tab
 * group whose Panels MAY span projects (INV-5) — so docking, rename, destroy and
 * the active-panel highlight all work identically here.
 */
export function SubWorkspacePane({ subWorkspaceId }: { subWorkspaceId: string }): ReactElement {
  const { layout, loadFailedFor, retryLoad } = useWorkspace();
  const identity = useContext(SubWorkspaceWindowContext);
  const link = useDaemonLink();
  const down = link.link === 'unreachable';
  const failed = loadFailedFor !== null;
  const { notify } = useNotify();
  const confirm = useConfirm();
  // A load that answers quickly never shows the spinner (#860 hand test: a spinner, not a line of text).
  const showSpinner = useDelayedFlag(200);
  const name = identity?.name ?? 'this sub-workspace';

  /*
   * #860 hand test — a load that ran out of time, or found the daemon down, says so once in a notice, as every other
   * daemon call does, under the same key: the user meets one notice about the daemon whichever window asked. A load the
   * daemon answered with an error is the banner's below, which carries Try again.
   */
  useEffect(() => {
    if (!failed || !down) return;
    notify({
      severity: 'error',
      subject: { kind: 'subWorkspace', name },
      title: `Couldn’t load ${name}`,
      message: DAEMON_DOWN_MESSAGE,
      testId: 'subworkspace-load-error',
      causeKey: 'daemon-stopped:throng',
    });
  }, [failed, down, name, notify]);

  const banner = down ? (
      <PanelFailureBanner
        panelId={`subworkspace:${subWorkspaceId}`}
        testId="subworkspace-daemon-banner"
        headline="throng can’t reach its daemon"
        note="This sub-workspace can’t load or save anything until the daemon answers. Restart it here, or with the red daemon status in the main window’s status bar."
        subject={{ kind: 'none' }}
        actions={[{ label: 'Restart Daemon', type: 'confirm', onClick: () => void restartDaemon({ confirm, notify }) }]}
      />
    ) : failed ? (
      <PanelFailureBanner
        panelId={`subworkspace-load:${subWorkspaceId}`}
        testId="subworkspace-load-failure"
        headline={`${name} could not be loaded.`}
        subject={{ kind: 'subWorkspace', name }}
        notified={false}
        onRetry={retryLoad}
      />
    ) : null;

  if (!layout || layout.tabs.length === 0) {
    return (
      <main className="pane pane--workspace" data-testid="subworkspace-pane">
        {banner}
        <div className="workspace-empty workspace-empty--loading" data-testid="subworkspace-loading">
          {!banner && showSpinner ? <Spinner label="Loading the sub-workspace" /> : null}
        </div>
      </main>
    );
  }
  return (
    <main
      className="pane pane--workspace"
      data-testid="subworkspace-pane"
      data-project={layout.projectId}
    >
      {banner}
      <TabGroup />
    </main>
  );
}

/** Keep the window title a live summary: "<name> · N tabs · N panels" (FR-040). */
function SubWorkspaceTitle({ name }: { name: string }): null {
  const { layout } = useWorkspace();
  useEffect(() => {
    const tabs = layout?.tabs.length ?? 0;
    const panels = layout?.tabs.reduce((n, t) => n + countPanels(t.root), 0) ?? 0;
    window.throng?.setTitle?.(
      windowTitle(`${name} · ${plural(tabs, 'tab')} · ${plural(panels, 'panel')}`),
    );
  }, [layout, name]);
  return null;
}

/**
 * 049 FR-000a (R3) — claims the panel state the sending window stashed for this sub-workspace's panels and
 * seeds it into this window's stores BEFORE the workspace renders, so every panel's first mount (and each
 * remount a `reloadKey` change causes) finds its caret, scroll, selection and find session already there.
 * The children are keyed by the reload that completed, so the remount happens after the claim, never before.
 */
/**
 * The window's root, which carries the main window's keyboard model: the section ring (here the tab strip, the workspace
 * and the window controls), the arrows inside a group, the five modes and Esc stepping out (083 slice 1 row 4).
 *
 * Its own component, inside `PanelStateGate` (MT-03): both hooks bind to the element their ref holds when they mount,
 * and the gate draws nothing until the panel state has been handed over, so hooks mounted above it found no root and
 * the window had no ring, no groups and no Esc. A reload remounts this with the rest, so it binds the new root.
 */
export function SubWorkspaceRoot({ children }: { children: ReactNode }): ReactElement {
  const sectionsRef = useRef<HTMLDivElement>(null);
  useTabGroups(sectionsRef);
  useAppSections(sectionsRef);
  return (
    <div className="throng-root" data-modal-inert-root="" ref={sectionsRef} {...{ [SECTIONS_ROOT]: '' }}>
      {children}
    </div>
  );
}

export function PanelStateGate({
  subWorkspaceId,
  reloadKey,
  children,
}: {
  subWorkspaceId: string;
  reloadKey: number;
  children: ReactNode;
}): ReactElement | null {
  const { bridge } = useServices();
  const [readyKey, setReadyKey] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { subWorkspaces } = await bridge.invoke<WorkspaceLoadSubsResult>('workspace.loadSubWorkspaces', {});
        const sub = subWorkspaces.find((s) => s.id === subWorkspaceId);
        const ids = sub ? sub.tabs.flatMap((t) => collectPanels(t.root).map((p) => p.id)) : [];
        await claimAndSeedPanelState(ids);
      } catch (error) {
        // No hand-off: the panels mount with default state.
        logCaught('subworkspace-app: hand panel state to the sub-workspace', error);
      }
      if (!cancelled) setReadyKey(reloadKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [bridge, subWorkspaceId, reloadKey]);
  return readyKey === null ? null : <Fragment key={readyKey}>{children}</Fragment>;
}

/**
 * Root component of a detached sub-workspace window. Themed like the main window
 * (hot-reload included) and backed by a {@link SubWorkspaceWorkspaceClient} so its
 * edits persist back to the sub-workspace record (US7). Its dominant colour drives
 * the active-context accent, exactly like the active project's colour does in the
 * main window.
 */
export function SubWorkspaceApp({ subWorkspaceId }: { subWorkspaceId: string }): ReactElement {
  const { workspace, subWorkspaces } = useServices();
  const activeTheme = useActiveTheme();
  const [identity, setIdentity] = useState<SubWorkspaceWindowIdentity | null>(null);
  // Bumped when another window edits THIS sub-workspace (e.g. "Sync to" adds a
  // Tab/Panel) — remounts the workspace so it re-reads the updated content.
  const [reloadKey, setReloadKey] = useState(0);
  // 044 FR-122e (plan decision 2): this window writes settings too — the Synchronise Scrolling toggle on
  // an editor or preview held here — and the failure listener is per renderer realm, so a write that
  // fails in this window is reported in this window, once, or not at all.
  useConfigWriteFailureNotices();
  useEffect(
    () =>
      window.throng?.subWorkspace?.onChanged((id) => {
        if (id === subWorkspaceId) {
          setReloadKey((k) => k + 1);
          // Identity (name/colour) may have changed too.
          void subWorkspaces.list().then((all) => {
            const meta = all.find((s) => s.id === subWorkspaceId);
            if (meta) setIdentity({ id: meta.id, name: meta.name, colour: meta.colour });
          });
        }
      }),
    [subWorkspaceId, subWorkspaces],
  );

  // Load this window's sub-workspace name + colour for the dominant accent + title.
  useEffect(() => {
    let cancelled = false;
    void subWorkspaces.list().then((all) => {
      const meta = all.find((s) => s.id === subWorkspaceId);
      if (!cancelled && meta) setIdentity({ id: meta.id, name: meta.name, colour: meta.colour });
    });
    return () => {
      cancelled = true;
    };
  }, [subWorkspaces, subWorkspaceId]);

  // Apply the sub-workspace's dominant colour as the active-context accent (the
  // sub-workspace analogue of the active project's colour, FR-004) so active
  // tabs/panels show the sub-workspace colour instead of the default blue.
  useEffect(() => {
    if (identity?.colour) {
      document.documentElement.style.setProperty('--accent', identity.colour);
    }
  }, [identity]);

  return (
    <ThemeProvider theme={activeTheme}>
      <SubWorkspaceWindowContext.Provider value={identity}>
        <PanelStateGate subWorkspaceId={subWorkspaceId} reloadKey={reloadKey}>
        <WorkspaceProvider
          client={workspace}
          activeProjectId={SubWorkspaceWorkspaceClient.layoutProjectId(subWorkspaceId)}
        >
          {identity ? <SubWorkspaceTitle name={identity.name} /> : null}
          {/* 053 FR-013 — this window follows the same template as the main one (Principle XI). */}
          <TerminalTitleContextFeeder />
          <HoverSuppression />
          <PanelRenameSync />
          <PanelDestroySync />
          <PanelStateSync />
          {/* 057 — the second mount of the focus reporter: main must know what THIS window attends. */}
          <FocusReporter />
          {/* …and its navigation: panels here are focused in place; there is no project to switch to. */}
          <AttentionNavigation switchProjects={false} />
          {/* 055 — this window's panel estimates, reported while any window's monitor is open. */}
          <EstimatesReporterMount subWorkspaceName={identity?.name ?? 'Sub-workspace'} />
          {/* 046 iterate round 1 (T118/T119, FR-106) — the second of this registration's two mounts:
              a sub-workspace window is its own renderer realm, so the gesture would be dead here
              otherwise (Assumption 6). */}
          <MouseZoomHandler />
          <ModalBlocker />
          <EditorChrome isSubWorkspace />
          {/* 043 — the second of this registration's two mounts, for the reason below: a chord live
              only in the main window would be dead in a sub-workspace. */}
          <FindInFilesChrome />
          <SearchKeybindings />
          {/* 048 FR-090 (#275) — the SAME window dispatcher the main window mounts, told what this
              window can act on. It replaced a narrower listener of this window's own. */}
          <WindowDispatcher capabilities={SUB_WORKSPACE_CAPABILITIES} />
          {/* Editor keybindings + save/discard/notice dialogs — so a sub-workspace-
              owned editor can be saved and destroyed here too (FR-077). */}
          <SubWorkspaceRoot>
            {/* Sub-workspace custom title bar (007, FR-007): identity + window
                controls, NO cog (the preferences entry point is main-window only). */}
            <TitleBar
              identity={windowTitle(identity?.name ?? 'Sub-workspace')}
              colour={identity?.colour}
              showCog={false}
            />
            <div
              className="throng-shell throng-shell--subworkspace"
              data-testid="subworkspace-window"
              data-subworkspace={subWorkspaceId}
            >
              <SubWorkspacePane subWorkspaceId={subWorkspaceId} />
            </div>
            {/* 083 — the keyboard mode, shown as in the main window. */}
            <SubWorkspaceStatusBar />
            {/* 033 (#219) — the SECOND of the two mounts. A sub-workspace window is its own renderer
                realm, so a chord live only in the main window would be dead here (Assumption 6).
                048 D1 (FR-091, 033 FR-071) — INSIDE `.throng-root`, never beside it: `.throng-root`
                is `position: fixed`, so it is a stacking context of its own, and the tab picker
                renders in it. A scrim outside is not compared with the picker at all and painted over
                it. The main window mounts both inside its shell (`app.tsx`). */}
            <TransientScrim />
            <NavigationChrome />
          </SubWorkspaceRoot>
        </WorkspaceProvider>
        </PanelStateGate>
      </SubWorkspaceWindowContext.Provider>
    </ThemeProvider>
  );
}
