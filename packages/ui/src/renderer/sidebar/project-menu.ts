/**
 * A project row's right-click menu (046 US4/US5, contracts/menus.md §1; T072, T081).
 *
 * Sections: content (Edit, Rename) · destroy (Remove) · navigate (Open in OS Explorer, Copy Path ▸ — #681,
 * then Go to Next Marked Panel, then Move Up and Move Down) · viewState (Move to Category, then the two
 * Unload rows). contracts/menus.md §6 (FR-081): **Unload Project** runs the live
 * `projects.unloadTerminalAction` preference, and the second row names and runs its OPPOSITE — "Unload
 * Project and End Terminals" under keepRunning, "Unload Project and Keep Terminals Running" under
 * endTerminals — so no row duplicates another (006 FR-030) and neither needs a dialog (FR-111). Both are
 * always DRAWN — the constitution (Principle VI) disables rather than hides a row an application state
 * could still enable, and FR-038 is exactly that: a control present but disabled on an unloaded
 * project rather than absent.
 *
 * `Move to Category ▸` (FR-053) lists every OTHER category the caller passes — this builder does not
 * filter out the project's own category itself; the caller already knows which one that is and
 * excludes it, exactly as `projects-panel-menu.test.ts` (T060, pre-US5) and `menu-sections.test.ts`
 * (T061/T079) pin it. Every row in the submenu, New Category… included, is sectioned `navigate` — the
 * SAME section for the whole level, exactly the reasoning `open-in-targets.ts`'s own comment gives
 * ("every row says navigate", divider-free): the contract's order is categories THEN New Category…,
 * and `MENU_SECTION_ORDER` places `create` ahead of `navigate`, so giving New Category… its own
 * `create` section would have reordered it to the FRONT instead of leaving it last.
 */
import { pathForms } from '@throng/core';
import type { MenuAction } from '../workspace/context-menu.js';
import { copyAbsolutePathSubmenu, copyPathText } from '../common/copy-path-menu.js';
import { moveLabel } from '../common/move-in-list.js';

export interface ProjectMenuCategoryOption {
  id: string;
  name: string;
}

export interface ProjectMenuArgs {
  /** The project's name, which the Move rows show. */
  name: string;
  /** Whether the project is currently loaded (FR-038) — gates the two Unload rows. */
  loaded: boolean;
  /** The LIVE `projects.unloadTerminalAction` — picks the second Unload row's label and variant (FR-081). */
  defaultAction: 'keepRunning' | 'endTerminals';
  onEdit: () => void;
  onRename: () => void;
  onRemove: () => void;
  /** Runs Unload. `undefined` for the plain row (the user's configured default action). */
  onUnload: (variant?: 'keepRunning' | 'endTerminals') => void;
  /** Every category the project could move to — its own already excluded by the caller (FR-053). */
  categories: ProjectMenuCategoryOption[];
  onMoveToCategory: (categoryId: string) => void;
  onNewCategory: () => void;
  /**
   * 057 FR-106 (supersedes FR-082's cog row) — Go to Next Marked Panel, for THIS project. Passed only
   * while the project has a marked panel, so the row is present exactly then. It shows no chord: it walks
   * this project's cycle (FR-105), while `focus.nextMarkedPanel`'s chord ranges over every project, so
   * advertising it here would teach a key that does something else. The chord's command is not a panel
   * action and may stand without a menu item (constitution VI, v5.6.0).
   */
  nextMarked?: { run: () => void };
  /** #681 — the project's absolute root folder, which Copy Path ▸ renders in its absolute forms. */
  rootFolder: string;
  /** #681 — open the project's root folder in the OS file manager (loaded or not). */
  onOpenInOsExplorer: () => void;
  /** #681 — where Copy Path writes; the shared verbatim clipboard write unless a test supplies one. */
  copyPath?: (text: string) => void;
  /**
   * 083 slice 1 row 6 — the keyboard's route to the order the grip's drag sets: one place up or down inside the
   * project's category, through the same reorder. Disabled at either end of the category; Move to Category crosses.
   */
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

export function projectMenu(args: ProjectMenuArgs): MenuAction[] {
  const {
    loaded,
    defaultAction,
    onEdit,
    onRename,
    onRemove,
    onUnload,
    categories,
    onMoveToCategory,
    onNewCategory,
    nextMarked,
    rootFolder,
    onOpenInOsExplorer,
    copyPath = copyPathText,
    canMoveUp,
    canMoveDown,
    onMoveUp,
    onMoveDown,
  } = args;
  const opposite = defaultAction === 'keepRunning' ? 'endTerminals' : 'keepRunning';
  const oppositeLabel =
    opposite === 'endTerminals' ? 'Unload Project and End Terminals' : 'Unload Project and Keep Terminals Running';

  return [
    { needsDaemon: true, label: 'Edit', icon: 'editVisual', section: 'content', onClick: onEdit },
    { needsDaemon: true, label: 'Rename', icon: 'rename', section: 'content', onClick: onRename },
    { needsDaemon: true, label: 'Remove', icon: 'destroy', section: 'destroy', onClick: onRemove },
    // #681 — the root folder's location rows, in the File Explorer's Navigate order (the OS reveal, then
    // Copy Path) and with its glyphs: `folderOpen` is the explorer's OS File Explorer row's, and Copy Path
    // is the shared builder, absolute forms only. Never disabled — neither needs the project loaded.
    { label: 'Open in OS Explorer', icon: 'folderOpen', section: 'navigate', onClick: onOpenInOsExplorer },
    copyAbsolutePathSubmenu(pathForms(rootFolder, ''), 'navigate', copyPath),
    // Takes you somewhere, so `navigate`; shown only while the project has a marked panel (FR-106). It wears the
    // `flag` icon, Flag's own (057 FR-139, amended by the v1 review).
    ...(nextMarked === undefined
      ? []
      : [
          {
            label: 'Go to Next Marked Panel',
            icon: 'flag' as const,
            section: 'navigate' as const,
            onClick: nextMarked.run,
          },
        ]),
    { needsDaemon: true, label: moveLabel(args.name, 'Up'), testId: 'menu-item-Move Up', icon: 'moveUp', section: 'navigate', disabled: !canMoveUp, onClick: onMoveUp },
    {
      needsDaemon: true,
      label: moveLabel(args.name, 'Down'),
      testId: 'menu-item-Move Down',
      icon: 'moveDown',
      section: 'navigate',
      disabled: !canMoveDown,
      onClick: onMoveDown,
    },
    {
      needsDaemon: true,
      label: 'Move to Category',
      icon: 'category',
      section: 'viewState',
      submenu: [
        ...categories.map((category) => ({
          needsDaemon: true,
          label: category.name,
          section: 'navigate' as const,
          onClick: () => onMoveToCategory(category.id),
        })),
        { needsDaemon: true, label: 'New Category…', icon: 'add', section: 'navigate' as const, onClick: onNewCategory },
      ],
    },
    {
      needsDaemon: true,
      label: 'Unload Project',
      icon: 'unload',
      section: 'viewState',
      disabled: !loaded,
      onClick: () => onUnload(undefined),
    },
    {
      needsDaemon: true,
      label: oppositeLabel,
      icon: 'unload',
      section: 'viewState',
      disabled: !loaded,
      onClick: () => onUnload(opposite),
    },
  ];
}
