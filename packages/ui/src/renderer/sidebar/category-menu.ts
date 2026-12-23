/**
 * A category header's right-click menu (046 US5, contracts/menus.md §2, §6; T080, iterate round 1
 * T120/T138, FR-083).
 *
 * Sections: content (Rename) · destroy (Delete) · navigate (Move Up / Move Down) · viewState (the checkable
 * Minimise toggle). The labels leave out "Category": the menu opens on a category header, so the word only widened it
 * (the maintainer, 2026-12-08). Each row's test id keeps the longer name. Delete, Move and
 * Minimise are DRAWN ONLY for a non-default category — absent, not disabled, because no state of
 * the application could ever enable them for the one category that can never be deleted, reordered
 * or minimised (Principle VI, FR-050, FR-083). A default category's menu is therefore a
 * single-section menu with no divider — `withDividers` derives that from there being only one
 * section to bound, not from a special case here.
 *
 * Move Category Up/Down ARE disabled rather than absent on a non-default category, because whether
 * one exists to move to is exactly a state the application can be in: `canMoveUp`/`canMoveDown` are
 * computed by the caller from the live category order (`projects-panel-category-menu.test.ts`, the
 * component layer that actually knows the order) and simply reach `disabled` here.
 *
 * Minimise Category follows the editor's Word Wrap idiom (`content-menu.ts:217-218`): the checkmark
 * lives in the LABEL ("Minimise Category", with `checked` while minimised), and the test id is pinned to the
 * bare label so it stays the same row while the state it reports changes.
 */
import type { MenuAction } from '../workspace/context-menu.js';

/** Every row changes what the daemon stores about the category. */
const needsDaemon = (row: MenuAction): MenuAction => ({ ...row, needsDaemon: true });

export interface CategoryMenuArgs {
  /** The default category cannot be deleted, reordered or minimised by any route (FR-050, FR-083). */
  isDefault: boolean;
  /** The category's current minimised state — drives the checkable toggle's label and icon. */
  minimised: boolean;
  /** Whether there is a non-default category above this one to move it before (FR-083). */
  canMoveUp: boolean;
  /** Whether there is a non-default category below this one to move it after (FR-083). */
  canMoveDown: boolean;
  onRename: () => void;
  onDelete: () => void;
  onToggleMinimised: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

export function categoryMenu(args: CategoryMenuArgs): MenuAction[] {
  const {
    isDefault,
    minimised,
    canMoveUp,
    canMoveDown,
    onRename,
    onDelete,
    onToggleMinimised,
    onMoveUp,
    onMoveDown,
  } = args;

  const items: MenuAction[] = [
    { label: 'Rename', testId: 'menu-item-Rename Category', icon: 'rename', section: 'content', onClick: onRename },
  ];

  if (isDefault) return items.map(needsDaemon);

  items.push(
    { label: 'Delete', testId: 'menu-item-Delete Category', icon: 'destroy', section: 'destroy', onClick: onDelete },
    {
      label: 'Move Up',
      testId: 'menu-item-Move Category Up',
      icon: 'moveUp',
      section: 'navigate',
      disabled: !canMoveUp,
      onClick: onMoveUp,
    },
    {
      label: 'Move Down',
      testId: 'menu-item-Move Category Down',
      icon: 'moveDown',
      section: 'navigate',
      disabled: !canMoveDown,
      onClick: onMoveDown,
    },
    {
      label: 'Minimise',
      checked: minimised,
      testId: 'menu-item-Minimise Category',
      icon: minimised ? 'expand' : 'collapse',
      section: 'viewState',
      onClick: onToggleMinimised,
    },
  );

  return items.map(needsDaemon);
}
