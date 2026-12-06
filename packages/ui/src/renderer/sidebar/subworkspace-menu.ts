/**
 * A sub-workspace row's right-click menu (083 FR-023): every action the row offers, each through the same function
 * its control or gesture calls. Open is the row's Open button and Enter; Rename is a double-click on the name;
 * Change Colour opens the row's swatch; Destroy is the row's Destroy button, confirmations and all.
 *
 * Sections: content (Rename, Change Colour) · navigate (Open) · destroy (Destroy), drawn in the application's order.
 */
import type { MenuAction } from '../workspace/context-menu.js';

/** The key the list handles itself on a focused row (083 FR-020), shown on Open. */
export const OPEN_SHORTCUT = 'Enter';

export interface SubWorkspaceMenuArgs {
  onOpen: () => void;
  onRename: () => void;
  onChangeColour: () => void;
  onDestroy: () => void;
}

export function subWorkspaceMenu(args: SubWorkspaceMenuArgs): MenuAction[] {
  return [
    { label: 'Rename', icon: 'rename', section: 'content', onClick: args.onRename },
    { label: 'Change Colour', icon: 'colourPicker', section: 'content', onClick: args.onChangeColour },
    { label: 'Open', icon: 'detach', section: 'navigate', shortcut: OPEN_SHORTCUT, onClick: args.onOpen },
    { label: 'Destroy', icon: 'destroy', section: 'destroy', onClick: args.onDestroy },
  ];
}
