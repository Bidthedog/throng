import { PaneEmptyMessage } from '../common/pane-empty.js';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import './panes.css';
import '../explorer/explorer.css';
import { pathToSearchGlob } from '@throng/core';
import { useProjects } from '../state/projects-store.js';
import { FILE_EXPLORER_NAME, FileTree } from '../explorer/file-tree.js';
import { ExplorerToolbar } from '../explorer/toolbar.js';
import { TreeErrorBoundary } from '../explorer/error-boundary.js';
import { useKeybindings } from '../config/config-store.js';
import { IconButton } from '../common/icon-button.js';
import { ProjectSettingsDialog } from '../project-settings/project-settings-dialog.js';
import { setActivePane, useActivePane } from '../workspace/active-pane.js';
import { registerExplorerCommands, unregisterExplorerCommands } from '../explorer/explorer-commands.js';
import { NotificationsPanel } from '../notifications/notifications-panel.js';
import { useNotificationActions } from '../notifications/use-notification-actions.js';
import { VerticalPanelStack } from './vertical-panel-stack.js';

/**
 * Inner content of the right-hand File Explorer Pane (FR-004/006): a draggable
 * leading (inner-left) resize edge, then — when a project is active — the
 * project-scoped file/folder tree (004), otherwise the empty placeholder. The
 * enclosing <section>, collapse button and rail live in app.tsx so the collapse
 * control keeps a fixed position across expand/collapse.
 */
export function FileExplorerPane({
  onResizeStart,
  resizing,
  collapseControl,
}: {
  onResizeStart: (e: ReactPointerEvent) => void;
  resizing: boolean;
  /** The pane's Hide control, drawn after the header so it is the second Tab stop, after Project settings (083 FR-029). */
  collapseControl?: ReactNode;
}): ReactElement {
  const notificationActions = useNotificationActions();
  const { activeProject, projects, setProjectHidden, setSearchExcludes } = useProjects();
  const keybindings = useKeybindings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The File Explorer pane becomes the active pane on click, gating panel
  // shortcuts (Ctrl+S no-ops here) and showing a highlight (FR-015/SC-006).
  const filesActive = useActivePane() === 'files';

  /*
   * 046 US2 (FR-017) — the empty-state placeholder registers itself as the explorer's focus target
   * while no project is active, so `focus.explorer` has SOMETHING to focus either way (contract §1).
   * `FileTree` registers its own, richer version (undo/redo + the selected/first row) the moment a
   * project opens; only one of the two branches is ever mounted, so there is never a race between
   * them — see `explorer-commands.ts`.
   */
  const emptyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeProject) return undefined;
    const commands = {
      undoFileOp: () => {},
      redoFileOp: () => {},
      focusSelectedOrFirst: () => emptyRef.current?.focus(),
    };
    registerExplorerCommands(commands);
    return () => unregisterExplorerCommands(commands);
  }, [activeProject]);

  return (
    <>
      <div
        className={`resize-handle resize-handle--leading${resizing ? ' resize-handle--active' : ''}`}
        data-testid="explorer-resize"
        onPointerDown={onResizeStart}
        aria-hidden
      />
      <div
        className="pane-explorer__body"
        data-testid="files-pane"
        data-active-pane={filesActive}
      >
        {/* 068 US3/US4 (FR-035, FR-038, FR-038a): the pane is a stack of two — the File Explorer, then the
            Notifications panel, which minimises to its header and starts small. */}
        <VerticalPanelStack
          storageKey="throng.explorerPanelSizes"
          minimisedStorageKey="throng.explorerPanelMinimised"
          panels={[
            {
              key: 'explorer',
              minHeight: 140,
              defaultHeight: 480,
              dividerTestId: 'explorer-vresize-notifications',
              render: () => (
        <div
          className={`panel explorer-panel${filesActive ? ' explorer-panel--active' : ''}`}
          data-testid="explorer-panel"
          // Principle I: the active-pane highlight follows the open project's colour (021 — the same rule
          // the workspace panels use). Set the colour inline only while this panel is the active one AND a
          // project is open; otherwise the CSS falls through to the shared `activePanelBorder` token.
          style={
            filesActive && activeProject?.colour
              ? ({ '--active-pane-colour': activeProject.colour } as CSSProperties)
              : undefined
          }
          // 082 FR-172 — the File Explorer PANEL is the focus target, as the Projects panel is: the Notifications panel
          // below it is a target of its own, so a press there no longer reads as the explorer's.
          onPointerDown={() => setActivePane('files')}
          // 046 US2 (FR-017, R3) — `focusin` joins `pointerdown`: `focus.explorer` moves DOM focus into the panel
          // WITHOUT a preceding click, and without this the active-pane indicator (and the panel-scope gate it
          // drives) would lag one interaction behind the highlight it is meant to explain.
          onFocus={() => setActivePane('files')}
        >
          <header className="panel__header" data-tab-group="explorer-head">
            <span className="panel__title">{FILE_EXPLORER_NAME}</span>
            <span className="panel__header-actions">
              {/* 018 / US8 (FR-041) — the way into the project settings dialog, and the only way back
                  out of "Hide in this project", which until now was a one-way door.

                  DISABLED, not absent, when there is no project: the spec originally allowed either,
                  but a control that vanishes teaches the user nothing, while one that is visibly
                  unavailable explains itself in its hover title. */}
              <IconButton
                token="projectSettings"
                className="panel__action panel__action--icon panel__action--neutral"
                testId="project-settings-open"
                title={
                  activeProject
                    ? `Project settings — ${activeProject.name}`
                    : 'Project settings — no project is active'
                }
                disabled={!activeProject}
                onClick={() => setSettingsOpen(true)}
              />
            </span>
          </header>
          {collapseControl}
          {settingsOpen ? <ProjectSettingsDialog onClose={() => setSettingsOpen(false)} /> : null}
          {activeProject ? (
            // key on the project id so a project switch fully remounts the tree
            // with the new root (FR-002).
            <TreeErrorBoundary key={activeProject.id}>
              <FileTree
                rootFolder={activeProject.rootFolder}
                projectId={activeProject.id}
                projectNameOf={(id) => projects.find((p) => p.id === id)?.name}
                hiddenPaths={activeProject.hiddenPaths}
                // #827 — the hidden list is a glob list, so a chosen path is stored escaped, as the search list's is.
                onHide={(relPath) => {
                  const glob = pathToSearchGlob(relPath);
                  if (activeProject.hiddenPaths.includes(glob)) return;
                  void setProjectHidden(activeProject.id, [...activeProject.hiddenPaths, glob]);
                }}
                // 060 FR-033 — the same per-project idea for the search. The store REPLACES the list,
                // so the existing entries go with the new one; a path already there is not added twice.
                onExcludeFromSearch={(relPath) => {
                  const existing = activeProject.searchExcludeGlobs ?? [];
                  const glob = pathToSearchGlob(relPath);
                  if (existing.includes(glob)) return;
                  void setSearchExcludes(activeProject.id, [...existing, glob]);
                }}
              />
            </TreeErrorBoundary>
          ) : (
            /*
             * 033 (#219, FR-018c / V4) — the toolbar is drawn HERE TOO, with no project open.
             *
             * `FileTree` owns the toolbar in the project-open state, and `FileTree` is not mounted
             * in this branch — so before this feature there was no toolbar at all to draw a
             * disabled Quick Open button on, and the requirement was structurally unsatisfiable
             * rather than merely unimplemented. Every tree action is omitted, which is what
             * disables the other four: with no project there is nothing to expand, create or
             * delete. It is the same judgement the project-settings cog above already makes — a
             * control that vanishes teaches the user nothing, one that is visibly unavailable
             * explains itself in its hover title.
             */
            <>
              <ExplorerToolbar
                keybindings={keybindings}
                quickOpenEnabled={false}
                /* 043 FR-029e — the no-project case, and the only place it can be rendered: with no
                   project `FileTree` is not mounted at all, so this is where Find in Files gets
                   DRAWN AND DISABLED rather than disappearing. */
                findInFilesEnabled={false}
                /* 083 FR-038 — and every other button: nothing here is live with no project. */
                followEnabled={false}
              />
              <div
                className="pane-explorer__empty pane-empty"
                data-section="explorer-list"
                data-testid="file-explorer-empty"
                ref={emptyRef}
                tabIndex={-1}
              >
                <PaneEmptyMessage
                  text="Open a project to see its files here."
                  help={{ page: 'files', anchor: 'browse-your-projects-files' }}
                  helpLabel="Browse your project's files"
                  testId="file-explorer-empty"
                />
              </div>
            </>
          )}
        </div>
              ),
            },
            {
              key: 'notifications',
              minHeight: 90,
              defaultHeight: 160,
              minimisable: true,
              className: 'sidebar-panel--notifications',
              render: ({ minimised, toggleMinimise }) => (
                <NotificationsPanel
                  minimised={minimised}
                  onToggleMinimise={toggleMinimise}
                  targetExists={notificationActions.targetExists}
                  runAction={notificationActions.runAction}
                />
              ),
            },
          ]}
        />
      </div>
    </>
  );
}
