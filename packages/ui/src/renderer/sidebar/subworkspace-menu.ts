/**
 * A sub-workspace row's right-click menu (083 FR-023): every action the row offers, each through the same function
 * its control or gesture calls. Open is the row's Open button and Enter; Rename is a double-click on the name;
 * Change Colour opens the row's swatch; Destroy is the row's Destroy button, confirmations and all.
 *
 * Move Up and Move Down are the keyboard's route to the order the grip's drag sets (083 slice 1 row 6), through the
 * same reorder; each is disabled at its end of the list.
 *
 * Sections: content (Rename, Change Colour) · navigate (Open, Move Up, Move Down) · destroy (Destroy), drawn in the
 * application's order.
 */
import type { MenuAction } from '../workspace/context-menu.js';
import { moveLabel } from '../common/move-in-list.js';

/** The key the list handles itself on a focused row (083 FR-020), shown on Open. */
export const OPEN_SHORTCUT = 'Enter';

export interface SubWorkspaceMenuArgs {
  /** The sub-workspace's name, which the Move rows show. */
  name: string;
  onOpen: () => void;
  onRename: () => void;
  onChangeColour: () => void;
  onDestroy: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

export function subWorkspaceMenu(args: SubWorkspaceMenuArgs): MenuAction[] {
  const rows: MenuAction[] = [
    { label: 'Rename', icon: 'rename', section: 'content', onClick: args.onRename },
    { label: 'Change Colour', icon: 'colourPicker', section: 'content', onClick: args.onChangeColour },
    { label: 'Open', icon: 'detach', section: 'navigate', shortcut: OPEN_SHORTCUT, onClick: args.onOpen },
    {
      label: moveLabel(args.name, 'Up'),
      testId: 'menu-item-Move Up',
      icon: 'moveUp',
      section: 'navigate',
      disabled: !args.canMoveUp,
      onClick: args.onMoveUp,
    },
    {
      label: moveLabel(args.name, 'Down'),
      testId: 'menu-item-Move Down',
      icon: 'moveDown',
      section: 'navigate',
      disabled: !args.canMoveDown,
      onClick: args.onMoveDown,
    },
    { label: 'Destroy', icon: 'destroy', section: 'destroy', onClick: args.onDestroy },
  ];
  // Each row changes, or opens, what the daemon stores.
  return rows.map((row) => ({ ...row, needsDaemon: true }));
}
