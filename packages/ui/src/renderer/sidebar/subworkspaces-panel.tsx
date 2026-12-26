import { PaneEmptyMessage } from '../common/pane-empty.js';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import {
  DndContext,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { formatGrouped, planConfirmations } from '@throng/core';
import { subWorkspacePendingKey, SUBWORKSPACES_LIST_PENDING_KEY, useSubWorkspaces } from '../state/subworkspaces-store.js';
import { useDetach } from '../workspace/detach-context.js';
import { useWorkspaceOptional } from '../state/workspace-store.js';
import { confirmDirtySubWorkspaceDelete, panelsOf, releaseSubWorkspacePanels } from '../workspace/destroy-panels.js';
import { useErrorNotice } from '../common/notification.js';
import { useConfirm } from '../confirm-dialog.js';
import { useAppSettings } from '../config/config-store.js';
import { Icon } from '../common/icon.js';
import { IconButton } from '../common/icon-button.js';
import { NEEDS_DAEMON, refuseWhileDaemonDown } from '../common/daemon-link.js';
import { DaemonPointerSensor } from '../common/daemon-drag.js';
import { MinimisePanelButton } from '../panes/collapse-icon.js';
import { useCollapsedHover } from '../panes/use-collapsed-hover.js';
import { useContextMenuOptional } from '../context-menu-provider.js';
import { ColourField } from '../common/colour-picker.js';
import { moveAmongRowControls } from '../common/row-controls.js';
import { subWorkspaceMenu } from './subworkspace-menu.js';
import { PendingOverlay } from '../common/pending-action.js';
import { movedBy } from '../common/move-in-list.js';
import { setActivePane, useActivePane } from '../workspace/active-pane.js';

const dragId = (id: string): string => `subws|${id}`;
const parseDragId = (id: string): string | null => (id.startsWith('subws|') ? id.slice(6) : null);

/** A drag handle for reordering a sub-workspace (mirrors the project list). */
function SubWorkspaceGrip({ id }: { id: string }): ReactElement {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: dragId(id) });
  return (
    <span
      ref={setNodeRef}
      className="subworkspace-item__grip"
      data-testid={`subworkspace-grip-${id}`}
      title="Drag to reorder"
      {...NEEDS_DAEMON}
      {...listeners}
      {...attributes}
      // 083 FR-020 — out of the Tab order, as the project grip is: the row is the list's one stop.
      tabIndex={-1}
    >
      <Icon token="dragHandle" />
    </span>
  );
}

/**
 * Sub-workspaces Panel (US7 / FR-012-015): lists the user's first-class
 * sub-workspaces below Projects, mirroring the Projects panel — drag-to-reorder,
 * a colour swatch, the name (double-click to rename), tab/panel counts, a
 * lazy-load indicator (italic/muted until opened this session, then a green
 * "loaded" dot that stays after the window closes), an **Open** button where the
 * project's edit button sits, and a delete button. Sub-workspaces can't be
 * "edited" like a project (no folder), so Open replaces edit.
 */
export function SubworkspacesPanel({
  minimised = false,
  onToggleMinimise,
}: {
  /** 068 FR-036: the panel is minimised to its header; its owner (the sidebar stack) holds and persists the state. */
  minimised?: boolean;
  onToggleMinimise?: () => void;
} = {}): ReactElement {
  const hover = useCollapsedHover(minimised);
  const contextMenu = useContextMenuOptional();
  const {
    subWorkspaces, loadedIds, open, create, rename, recolour, remove, reorder, error, errorAction, errorSubject, clearError,
  } = useSubWorkspaces();

  // 018 / FR-051 — was an inline strip whose CSS was a verbatim copy of the Projects panel's.
  useErrorNotice(error, 'subworkspace-error', errorSubject ?? { kind: 'none' }, clearError, errorAction);

  const confirm = useConfirm();
  const detach = useDetach();
  const workspace = useWorkspaceOptional();
  const settings = useAppSettings();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // A name box ends once. Enter, Escape and the blur the box's removal can raise must not each act.
  const boxDone = useRef(false);
  /*
   * Where focus goes when the name box ends by Enter or Escape: the control that was focused when a new sub-workspace's
   * box opened (the New sub-workspace button), or the row being renamed. A blur leaves focus where the user put it.
   */
  const boxReturn = useRef<HTMLElement | null>(null);
  // Where focus goes once a destroyed row (`gone`) has left the list: a row's id, or 'new' for New sub-workspace.
  const focusAfterDestroy = useRef<{ gone: string; target: string } | null>(null);
  const placeFocusAfterDestroy = (): void => {
    const pending = focusAfterDestroy.current;
    if (pending === null || rowRefs.current.has(pending.gone)) return;
    const el = pending.target === 'new' ? document.querySelector<HTMLElement>('[data-testid="subworkspace-new"]') : rowRefs.current.get(pending.target);
    if (!el) return;
    focusAfterDestroy.current = null;
    el.focus();
  };
  useEffect(placeFocusAfterDestroy, [subWorkspaces]);
  const focusAfterBox = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (renamingId !== null) return;
    const el = focusAfterBox.current;
    focusAfterBox.current = null;
    if (el?.isConnected) el.focus();
  }, [renamingId]);

  const startRename = (id: string): void => {
    if (refuseWhileDaemonDown()) return;
    boxDone.current = false;
    boxReturn.current = rowRefs.current.get(id) ?? null;
    setRenamingId(id);
  };

  /** The row's swatch opens its picker: the one route Change Colour takes, from the menu or a click. */
  const openColour = (id: string): void => {
    rowRefs.current.get(id)?.querySelector<HTMLButtonElement>(`[data-testid="subworkspace-colour-${id}"]`)?.click();
  };

  const startCreate = async (): Promise<void> => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const made = await create();
    if (made === null) return;
    boxDone.current = false;
    boxReturn.current = opener ?? document.querySelector<HTMLElement>('[data-testid="subworkspace-new"]');
    setRenamingId(made.id);
  };

  // Drag-to-reorder state, computed from the live cursor Y vs the other rows'
  // rects — deterministic, like the project list / tab strip.
  const listRef = useRef<HTMLUListElement>(null);
  const slotRef = useRef<number | null>(null);
  const moveListener = useRef<((e: PointerEvent) => void) | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [indicatorY, setIndicatorY] = useState<number | null>(null);
  const sensors = useSensors(useSensor(DaemonPointerSensor, { activationConstraint: { distance: 4 } }));

  /**
   * Leave the name box: keep what was typed unless it is empty or the name it already had (an emptied box keeps the
   * default). Enter commits and Escape cancels, and both hand focus back to where the box was opened from; neither opens
   * the sub-workspace, which its Open button and Enter on its row do. Clicking away commits and leaves focus alone.
   */
  const finishRename = (id: string, current: string, value: string, how: 'commit' | 'cancel' | 'blur'): void => {
    if (boxDone.current) return;
    boxDone.current = true;
    const trimmed = value.trim();
    if (how !== 'blur') focusAfterBox.current = boxReturn.current;
    boxReturn.current = null;
    setRenamingId(null);
    const renamed = how !== 'cancel' && trimmed.length > 0 && trimmed !== current;
    if (renamed) void rename(id, trimmed);
  };

  const destroy = async (id: string, name: string): Promise<void> => {
    // Refused before anything is asked, and nothing is released unless the daemon did destroy it (below).
    if (refuseWhileDaemonDown()) return;
    // 082 FR-118, FR-121 — unsaved work in the editors this sub-workspace owns is asked about first, once, at
    // every confirmation level. Cancel, or a failed save, leaves the sub-workspace exactly as it was.
    const full = detach?.subWorkspaces.find((s) => s.id === id);
    const owned = full ? panelsOf(full.tabs.map((t) => t.root)).filter((p) => p.originProjectId === `subworkspace:${id}`) : [];
    // The panels that stay: this window's layout, and every other sub-workspace's tabs (FR-119).
    const surviving = [
      workspace?.layout,
      ...(detach?.subWorkspaces ?? []).filter((s) => s.id !== id).map((s) => ({ tabs: s.tabs }) as never),
    ];
    if (!(await confirmDirtySubWorkspaceDelete(owned, name, surviving))) return;
    // Configurable confirmation level (settings.confirmations.destroySubWorkspace,
    // default "double" → a summary then the wry "absolutely sure").
    const plan = planConfirmations('subWorkspace', settings.confirmations);
    if (plan.dialogs > 0) {
      const ok = await confirm({
        title: 'Destroy sub-workspace',
        message: `Destroy “${name}”? Its tabs and the panels it owns are destroyed and cannot be recovered; project-owned panels it mirrored are merely closed.`,
        confirmLabel: 'Destroy',
        cancelLabel: 'Cancel',
        danger: true,
      });
      if (!ok) return;
    }
    if (plan.wryFinal) {
      const sure = await confirm({
        title: 'Are you absolutely sure?',
        message: `This permanently destroys “${name}” and cannot be undone.`,
        confirmLabel: "Yes, I'm absolutely sure",
        cancelLabel: 'No, I concede',
        danger: true,
      });
      if (!sure) return;
    }
    // The row that takes the destroyed one's place: the next, or the previous for the last row.
    const ids = subWorkspaces.map((s) => s.id);
    const at = ids.indexOf(id);
    const neighbour = ids[at + 1] ?? ids[at - 1] ?? null;
    // The daemon ends the owned sessions with the delete, the window open or closed (FR-122); what the panels
    // hold here and in main is released with it.
    if (!(await remove(id))) return;
    releaseSubWorkspacePanels(owned, id);
    // Focus left with the destroyed row (or with the dialog that confirmed it): it goes to the row that moved into its
    // place, or to New sub-workspace when none is left. Focus the user has put elsewhere stays there.
    const now = document.activeElement;
    const panel = listRef.current?.closest('[data-testid="subworkspaces-panel"]');
    if (now === null || now === document.body || panel?.contains(now)) {
      focusAfterDestroy.current = { gone: id, target: neighbour ?? 'new' };
      placeFocusAfterDestroy();
    }
  };

  const trackReorder = (id: string) => (e: PointerEvent): void => {
    const list = listRef.current;
    if (!list) return;
    const rows = (Array.from(list.querySelectorAll('.subworkspace-item')) as HTMLElement[]).filter(
      (el) => el.getAttribute('data-testid') !== `subworkspace-item-${id}`,
    );
    const listTop = list.getBoundingClientRect().top;
    let slot = rows.length;
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        slot = i;
        break;
      }
    }
    slotRef.current = slot;
    let boundary: number;
    if (rows.length === 0) boundary = listTop;
    else if (slot < rows.length) boundary = rows[slot].getBoundingClientRect().top;
    else boundary = rows[rows.length - 1].getBoundingClientRect().bottom;
    setIndicatorY(boundary - listTop + list.scrollTop);
  };

  const onDragStart = (event: DragStartEvent): void => {
    const id = parseDragId(String(event.active.id));
    if (!id) return;
    setDraggingId(id);
    const handler = trackReorder(id);
    moveListener.current = handler;
    window.addEventListener('pointermove', handler, true);
  };

  const stopTracking = (): void => {
    if (moveListener.current) {
      window.removeEventListener('pointermove', moveListener.current, true);
      moveListener.current = null;
    }
  };
  // A drag cancelled (Escape, a resize, the window hiding) ends with nothing moved: its tracking, its row style and its
  // drop indicator all go. dnd-kit reports a cancel through onDragCancel only, never onDragEnd.
  const onDragCancel = (): void => {
    stopTracking();
    setDraggingId(null);
    setIndicatorY(null);
    slotRef.current = null;
  };
  // Nor does a drag in progress outlive the panel.
  useEffect(() => stopTracking, []);

  const onDragEnd = (event: DragEndEvent): void => {
    const id = parseDragId(String(event.active.id));
    const slot = slotRef.current;
    stopTracking();
    setDraggingId(null);
    setIndicatorY(null);
    slotRef.current = null;
    if (!id || slot === null) return;
    const others = subWorkspaces.map((s) => s.id).filter((sid) => sid !== id);
    others.splice(slot, 0, id);
    void reorder(others);
  };

  const active = useActivePane() === 'subworkspaces';

  /*
   * 083 FR-020 — the list is ONE Tab stop, as the project list is (046 T040): the row last moved to holds
   * `tabIndex={0}`, every other row and every control inside a row `-1`. The arrow keys, Home and End move between
   * rows; Enter opens the focused one through the same `open` its Open button calls.
   */
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const rovingId = focusedId !== null && subWorkspaces.some((s) => s.id === focusedId) ? focusedId : (subWorkspaces[0]?.id ?? null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>): void => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
    // 083 FR-024 — Left and Right walk the row's own controls: its swatch, Open and Destroy.
    if (moveAmongRowControls(e, target.closest<HTMLElement>('[data-subworkspace-id]'), '.subworkspace-item__swatch button, .subworkspace-item__controls button')) return;
    // Enter on a row's own button is that button's gesture, never the row's.
    if (target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
    const ids = subWorkspaces.map((s) => s.id);
    if (ids.length === 0) return;
    const current = ids.indexOf(target.closest<HTMLElement>('[data-subworkspace-id]')?.dataset.subworkspaceId ?? '');
    const go = (index: number): void => {
      e.preventDefault();
      rowRefs.current.get(ids[index])?.focus();
    };
    if (e.key === 'ArrowDown') go(Math.min(ids.length - 1, current + 1));
    else if (e.key === 'ArrowUp') go(Math.max(0, current - 1));
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(ids.length - 1);
    else if (e.key === 'Enter' && current >= 0) {
      e.preventDefault();
      open(ids[current]);
    } else if ((e.key === 'F2' || e.key === 'Delete') && current >= 0 && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      // 083 re-plan row 21 — F2 renames the row and Delete asks to destroy it, through its menu's Rename and Destroy, so
      // the confirmation and the focus hand-off are theirs.
      e.preventDefault();
      const sw = subWorkspaces[current];
      if (e.key === 'F2') startRename(sw.id);
      else void destroy(sw.id, sw.name);
    }
  };

  return (
    <div
      className={`panel subworkspaces-panel${minimised ? ' panel--minimised' : ''}${active ? ' subworkspaces-panel--active' : ''}`}
      data-testid="subworkspaces-panel"
      // 082 FR-172 — a focus target of its own, as the Projects panel above it is: the same highlight, by press and by focus.
      onPointerDown={() => setActivePane('subworkspaces')}
      onFocus={() => setActivePane('subworkspaces')}
      // 083 FR-023 (supersedes 068 FR-036 here) — no panel-wide menu: Minimise is the header's button, and a right-click
      // on a row opens that sub-workspace's own menu.
    >
      <header
        {...hover}
        data-tab-group="subworkspaces-head"
        className={`panel__header${hover.className ? ` ${hover.className}` : ''}`}
        // 068 FR-067: a click anywhere on a MINIMISED header restores the panel; an open header does nothing, so it never
        // competes with the resize handle. A press on a control inside it is that control's, never the header's.
        onClick={
          minimised && onToggleMinimise
            ? (e) => {
                if ((e.target as Element).closest('button')) return;
                onToggleMinimise?.();
              }
            : undefined
        }
      >
        <span className="panel__title">Sub-workspaces</span>
        {/* #715 — how many exist, open or minimised: the pane header's shared pill (`.panel__count`). */}
        <span className="throng-count-pill panel__count" data-testid="subworkspaces-count">
          {formatGrouped(subWorkspaces.length)}
        </span>
        {/* 067 FR-082 — in the slot the Projects panel's New project button holds, with its classes. */}
        <span className="panel__header-actions">
          {minimised ? null : (
            <button
              type="button"
              className="panel__action panel__action--icon panel__action--neutral"
              data-testid="subworkspace-new"
              {...NEEDS_DAEMON}
              title="New sub-workspace"
              aria-label="New sub-workspace"
              onClick={() => void startCreate()}
            >
              <Icon token="add" />
            </button>
          )}
          {onToggleMinimise ? (
            <MinimisePanelButton
              minimised={minimised}
              testId={minimised ? 'subworkspaces-restore' : 'subworkspaces-minimise'}
              title={minimised ? 'Restore Sub-workspaces' : 'Minimise Sub-workspaces'}
              onClick={onToggleMinimise}
            />
          ) : null}
        </span>
      </header>
      {/* 018 / FR-051 — the third of four copy-pasted error strips. Now the shared model. Its CSS
          block was a verbatim copy of the Projects panel's, hard-coded #3a1d22 on #ff9aa6 and all. */}
      {minimised ? null : (
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
        <ul
          className="subworkspace-list"
          data-testid="subworkspace-list"
          data-section="subworkspaces-list"
          ref={listRef}
          role="listbox"
          aria-label="Sub-workspaces"
          onKeyDown={onListKeyDown}
        >
          {draggingId !== null && indicatorY !== null ? (
            <div
              className="subworkspace-insert"
              data-testid="subworkspace-insert-indicator"
              style={{ top: indicatorY }}
              aria-hidden
            />
          ) : null}
          {subWorkspaces.length === 0 ? (
            <li className="subworkspace-list__empty pane-empty" data-testid="subworkspaces-empty">
              <PaneEmptyMessage
                text="No sub-workspaces. Choose “New sub-workspace” or tear off a tab or panel from the main window to create one."
                help={{ page: 'sub-workspaces', anchor: 'create-and-name-a-sub-workspace' }}
                helpLabel="Create a sub-workspace"
                testId="subworkspaces-empty"
              />
            </li>
          ) : (
            subWorkspaces.map((sw, index) => {
              const loaded = loadedIds.has(sw.id);
              return (
                <li
                  key={sw.id}
                  className={`subworkspace-item${loaded ? '' : ' subworkspace-item--unloaded'}${draggingId === sw.id ? ' subworkspace-item--dragging' : ''}`}
                  data-testid={`subworkspace-item-${sw.id}`}
                  data-loaded={loaded ? 'true' : 'false'}
                  data-subworkspace-id={sw.id}
                  role="option"
                  aria-selected={rovingId === sw.id}
                  tabIndex={rovingId === sw.id ? 0 : -1}
                  onFocus={(e) => {
                    if (e.target === e.currentTarget) setFocusedId(sw.id);
                  }}
                  ref={(el) => {
                    if (el) rowRefs.current.set(sw.id, el);
                    else rowRefs.current.delete(sw.id);
                  }}
                  onContextMenu={(e) => {
                    if (!contextMenu) return;
                    e.preventDefault();
                    contextMenu.openMenu(e.clientX, e.clientY, subWorkspaceMenu({
                      name: sw.name,
                      onOpen: () => open(sw.id),
                      onRename: () => startRename(sw.id),
                      onChangeColour: () => openColour(sw.id),
                      onDestroy: () => void destroy(sw.id, sw.name),
                      canMoveUp: index > 0,
                      canMoveDown: index < subWorkspaces.length - 1,
                      onMoveUp: () => void reorder(movedBy(subWorkspaces.map((s) => s.id), index, -1)),
                      onMoveDown: () => void reorder(movedBy(subWorkspaces.map((s) => s.id), index, 1)),
                    }));
                  }}
                >
                  <SubWorkspaceGrip id={sw.id} />
                  {/* The shared colour control (2026-11-29). stopPropagation so a click or a press in the field or its
                      picker never reaches the row, which would otherwise take the mouse-down (open, drag). */}
                  <span
                    className="subworkspace-item__swatch"
                    {...NEEDS_DAEMON}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    // The swatch's own arrow keys and Escape still reach the list (083 FR-024); the picker's never do.
                    onKeyDown={(e) => {
                      if (!(e.target instanceof HTMLButtonElement && e.target.dataset.testid === `subworkspace-colour-${sw.id}`)) e.stopPropagation();
                    }}
                  >
                    <ColourField
                      value={sw.colour}
                      testId={`subworkspace-colour-${sw.id}`}
                      label="Sub-workspace colour"
                      tabIndex={-1}
                      onCommit={(colour) => void recolour(sw.id, colour)}
                      beforeOpen={() => !refuseWhileDaemonDown()}
                    />
                  </span>
                  {renamingId === sw.id ? (
                    <input
                      className="subworkspace-item__rename"
                      data-testid={`subworkspace-rename-input-${sw.id}`}
                      defaultValue={sw.name}
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => finishRename(sw.id, sw.name, e.target.value, 'blur')}
                      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                        if (e.key !== 'Enter' && e.key !== 'Escape') return;
                        // Focus goes back to New sub-workspace or the row: the key must not go on to press that button.
                        e.preventDefault();
                        finishRename(sw.id, sw.name, e.currentTarget.value, e.key === 'Enter' ? 'commit' : 'cancel');
                      }}
                    />
                  ) : (
                    <span className="subworkspace-item__name-row">
                      <span
                        className="subworkspace-item__name"
                        data-testid={`subworkspace-name-${sw.id}`}
                        {...NEEDS_DAEMON}
                        title="Double-click to rename"
                        onDoubleClick={() => startRename(sw.id)}
                      >
                        {sw.name}
                      </span>
                      {loaded ? (
                        <span
                          className="subworkspace-item__loaded"
                          data-testid={`subworkspace-loaded-${sw.id}`}
                          title="Loaded"
                          aria-label="Loaded"
                        />
                      ) : null}
                      <span
                        className="subworkspace-item__counts"
                        data-testid={`subworkspace-counts-${sw.id}`}
                        title={`${formatGrouped(sw.tabCount)} tab${sw.tabCount === 1 ? '' : 's'}, ${formatGrouped(sw.panelCount)} panel${sw.panelCount === 1 ? '' : 's'}`}
                      >
                        ({formatGrouped(sw.tabCount)}T·{formatGrouped(sw.panelCount)}P)
                      </span>
                    </span>
                  )}
                  <span className="subworkspace-item__controls">
                    <IconButton
                      token="detach"
                      className=""
                      testId={`subworkspace-open-${sw.id}`}
                      dataAttrs={NEEDS_DAEMON}
                      title="Open"
                      tabIndex={-1}
                      onClick={() => open(sw.id)}
                    />
                    <IconButton
                      token="destroy"
                      className="subworkspace-item__delete"
                      testId={`subworkspace-delete-${sw.id}`}
                      dataAttrs={NEEDS_DAEMON}
                      title="Destroy sub-workspace"
                      tabIndex={-1}
                      onClick={() => void destroy(sw.id, sw.name)}
                    />
                  </span>
                  <PendingOverlay pendingKey={subWorkspacePendingKey(sw.id)} label={`Changing ${sw.name}`} />
                </li>
              );
            })
          )}
          <PendingOverlay pendingKey={SUBWORKSPACES_LIST_PENDING_KEY} label="Changing your sub-workspaces" />
        </ul>
      </DndContext>
      )}
    </div>
  );
}
