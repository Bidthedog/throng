/**
 * A Tab's right-click menu (033 US5, T062a/T064 — extracted from `tab-group.tsx`'s inline
 * `menuItems` arrow).
 *
 * It was a closure over component state, which is exactly why it could not be tested below E2E, so
 * the extraction takes what it needs as arguments. Nothing about what the menu draws changed — no
 * label, no icon, no action, no condition (N6, FR-053).
 *
 * Sections: Content (Rename) · Destroy (Destroy Tab, Destroy other tabs) · Navigate (Next Tab, Previous Tab, Sync to).
 * *Sync to* therefore moves from second to LAST. That is FR-047's fixed order — the constitution's
 * own example of a Navigate item — and FR-053 protects order **within** a section, not across them.
 */
import { firstBinding, type Keybindings } from '@throng/core';
import type { MenuAction } from './context-menu.js';
import { moveLabel } from '../common/move-in-list.js';

export interface TabMenuDetach {
  /** The sub-workspaces this Tab can be synced into. */
  subWorkspaces: readonly { id: string; name: string }[];
  /** Detach this Tab into a NEW sub-workspace window. */
  detachToNew: (tabId: string) => void;
  /** Clone this Tab into an existing sub-workspace. */
  syncToExisting: (tabId: string, subWorkspaceId: string) => void;
}

export interface TabMenuArgs {
  tabId: string;
  /**
   * P10 / FR-046 — the close affordance is unavailable exactly where Destroy Tab is. In a
   * sub-workspace the last Tab IS closeable (it closes the whole sub-workspace, FR-029); in the main
   * window a project keeps its last Tab.
   */
  destroyTabDisabled: boolean;
  /** There are no OTHER tabs to destroy. */
  destroyOthersDisabled: boolean;
  /** 083 Phases 2b and 3 — there is no other tab to step to, so Next Tab and Previous Tab are drawn disabled. */
  stepDisabled: boolean;
  /** 083 slice 1 row 6 — the tab is first (Move Left) or last (Move Right) in the strip, so the row is drawn disabled. */
  moveLeftDisabled: boolean;
  /** The tab's name, which the Move rows show. */
  tabName: string;
  moveRightDisabled: boolean;
  /**
   * Sub-workspace targets. `null` inside a sub-workspace window (no detach context), where the item
   * is absent rather than disabled — an empty Navigate group draws no divider.
   */
  detach: TabMenuDetach | null;
  /** 067 FR-078 — the live bindings, so Rename shows the `tabs.rename` chord. */
  keybindings?: Keybindings;
  actions: {
    rename: (tabId: string) => void;
    destroyTab: (tabId: string) => void;
    destroyOthers: (tabId: string) => void;
    /** 083 Phases 2b and 3 — show the tab after (1) or before (-1) this one, wrapping: `stepTab`, as the chords run. */
    step: (tabId: string, step: 1 | -1) => void;
    /** 083 slice 1 row 6 — move the tab one place along the strip: the reorder a drag of its chip runs. */
    move: (tabId: string, step: 1 | -1) => void;
  };
}

export function tabContextMenu(args: TabMenuArgs): MenuAction[] {
  const { tabId, destroyTabDisabled, destroyOthersDisabled, stepDisabled, moveLeftDisabled, moveRightDisabled, detach, actions, keybindings } =
    args;

  const items: MenuAction[] = [
    {
      needsDaemon: true,
      label: 'Rename',
      icon: 'rename' as const,
      section: 'content',
      ...(keybindings ? { shortcut: firstBinding(keybindings, 'tabs.rename') } : {}),
      onClick: () => actions.rename(tabId),
    },
  ];

  // 083 Phases 2b and 3 (decision 2) — the menu route for `tabs.next` / `tabs.previous` (Principle VI), stepping from
  // the tab the menu opened on. Navigate: they take the user to another tab and change nothing.
  items.push(
    {
      label: 'Next Tab',
      icon: 'chevronRight' as const,
      section: 'navigate',
      ...(keybindings ? { shortcut: firstBinding(keybindings, 'tabs.next') } : {}),
      onClick: () => actions.step(tabId, 1),
      disabled: stepDisabled,
    },
    {
      label: 'Previous Tab',
      icon: 'chevronLeft' as const,
      section: 'navigate',
      ...(keybindings ? { shortcut: firstBinding(keybindings, 'tabs.previous') } : {}),
      onClick: () => actions.step(tabId, -1),
      disabled: stepDisabled,
    },
    // The keyboard's route to the order a drag of the chip sets.
    {
      needsDaemon: true,
      label: moveLabel(args.tabName, 'Left'),
      testId: 'menu-item-Move Left',
      icon: 'moveLeft' as const,
      section: 'navigate',
      onClick: () => actions.move(tabId, -1),
      disabled: moveLeftDisabled,
    },
    {
      needsDaemon: true,
      label: moveLabel(args.tabName, 'Right'),
      testId: 'menu-item-Move Right',
      icon: 'moveRight' as const,
      section: 'navigate',
      onClick: () => actions.move(tabId, 1),
      disabled: moveRightDisabled,
    },
  );

  // Sync (clone) this Tab into a sub-workspace (US7). Hidden in a sub-workspace
  // window (no detach context). "New Window" creates a new sub-workspace; an
  // existing one gets the Tab added. Cloning leaves the Tab in place.
  if (detach) {
    items.push({
      needsDaemon: true,
      label: 'Sync to',
      icon: 'send' as const,
      section: 'navigate',
      submenu: [
        {
          needsDaemon: true,
          label: 'New Sub-workspace',
          icon: 'detach' as const,
          section: 'navigate',
          onClick: () => detach.detachToNew(tabId),
        },
        ...detach.subWorkspaces.map((s) => ({
          needsDaemon: true,
          label: s.name,
          icon: 'tab' as const,
          section: 'navigate' as const,
          onClick: () => detach.syncToExisting(tabId, s.id),
        })),
      ],
    });
  }

  items.push({
    needsDaemon: true,
    label: 'Destroy Tab',
    icon: 'destroy' as const,
    section: 'destroy',
    onClick: () => actions.destroyTab(tabId),
    disabled: destroyTabDisabled,
  });
  items.push({
    needsDaemon: true,
    label: 'Destroy other tabs',
    icon: 'destroy' as const,
    section: 'destroy',
    onClick: () => actions.destroyOthers(tabId),
    disabled: destroyOthersDisabled,
  });

  return items;
}
