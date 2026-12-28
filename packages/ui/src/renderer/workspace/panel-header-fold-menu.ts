/**
 * The menu a folded title bar's menu button opens (067 FR-069c, #785).
 *
 * When a header is too narrow for every title action (`panel-header-fit.ts`), the actions leave the title bar and one
 * menu button takes the X's place. This builds what that button lists: every action the wide title bar shows, in the
 * order it shows them, each with its button's icon, then Close. Each row runs the handler its button runs and is
 * disabled when its button is, so the menu is the title bar laid out as rows, not a second set of commands. The lists a
 * right-click on Back and Forward opens have a row each, since a folded title bar has no arrows to right-click (#847).
 *
 * Rows share one section so the menu keeps the title bar's order; the groups draw a divider where the title bar
 * draws a separator. Close is in `destroy`, the section every menu ends with.
 */
import { firstBinding, type Keybindings } from '@throng/core';
import type { MenuAction } from './context-menu.js';
import { FIND_IN_FILE_EXPLORER_LABEL, OPEN_IN_DEFAULT_PROGRAM_LABEL, type PanelFileActionState } from './panel-header-menu.js';
import { saveTitle } from './panel-header-save-icons.js';

export interface FoldMenuArgs {
  keybindings: Keybindings;
  /** Back and Forward, where the panel draws them (an editor or a preview). */
  history?: {
    canGoBack: boolean;
    canGoForward: boolean;
    back: () => void;
    forward: () => void;
    /** Open the list a right-click on Back or Forward opens (#847). */
    list: (dir: 'back' | 'forward') => void;
  };
  /** Open in OS Default Program and Find in File Explorer, where the panel draws them (081 FR-040). */
  file?: {
    state: PanelFileActionState;
    showOpenInDefaultProgram: boolean;
    openInDefaultProgram: () => void;
    findInFileExplorer: () => void;
  };
  /** Save and Save As, where the panel draws them (FR-069, 073 FR-035a). */
  save?: { movedOut: boolean; save: () => void; saveAs: () => void };
  focus: { maximised: boolean; toggle: () => void };
  /** The + button's split choices, as one Split row with them as its submenu (`splitSubmenu`). */
  split: MenuAction;
  close: { verb: string; disabled: boolean; title?: string; run: () => void };
}

export function foldedHeaderMenu(args: FoldMenuArgs): MenuAction[] {
  const { keybindings } = args;
  const rows: MenuAction[] = [];
  if (args.history) {
    const h = args.history;
    rows.push(
      {
        label: 'Back',
        icon: 'navigateBack',
        section: 'navigate',
        group: 'history',
        shortcut: firstBinding(keybindings, 'navigate.back'),
        disabled: !h.canGoBack,
        onClick: h.back,
      },
      {
        label: 'Forward',
        icon: 'navigateForward',
        section: 'navigate',
        group: 'history',
        shortcut: firstBinding(keybindings, 'navigate.forward'),
        disabled: !h.canGoForward,
        onClick: h.forward,
      },
      {
        label: 'Back History…',
        section: 'navigate',
        group: 'history',
        disabled: !h.canGoBack,
        onClick: () => h.list('back'),
      },
      {
        label: 'Forward History…',
        section: 'navigate',
        group: 'history',
        disabled: !h.canGoForward,
        onClick: () => h.list('forward'),
      },
    );
  }
  if (args.file) {
    const f = args.file;
    const fileRow = (label: string, icon: MenuAction['icon'], onClick: () => void): MenuAction => ({
      label,
      icon,
      section: 'navigate',
      group: 'file',
      disabled: f.state.disabled,
      ...(f.state.disabled ? { title: f.state.titleFor(label) } : {}),
      onClick,
    });
    if (f.showOpenInDefaultProgram) {
      rows.push(fileRow(OPEN_IN_DEFAULT_PROGRAM_LABEL, 'openInDefaultProgram', f.openInDefaultProgram));
    }
    rows.push(fileRow(FIND_IN_FILE_EXPLORER_LABEL, 'findInFileExplorer', f.findInFileExplorer));
  }
  if (args.save) {
    const s = args.save;
    rows.push(
      {
        label: 'Save',
        icon: 'save',
        section: 'navigate',
        group: 'save',
        shortcut: firstBinding(keybindings, 'editor.save'),
        disabled: s.movedOut,
        ...(s.movedOut ? { title: saveTitle(keybindings, true) } : {}),
        onClick: s.save,
      },
      {
        label: 'Save As…',
        icon: 'saveAs',
        section: 'navigate',
        group: 'save',
        shortcut: firstBinding(keybindings, 'editor.saveAs'),
        onClick: s.saveAs,
      },
    );
  }
  rows.push(
    {
      label: args.focus.maximised ? 'Exit Focus Mode' : 'Enter Focus Mode',
      icon: args.focus.maximised ? 'panelRestore' : 'panelMaximise',
      section: 'navigate',
      group: 'panel',
      shortcut: firstBinding(keybindings, 'panel.toggleMaximise'),
      onClick: args.focus.toggle,
    },
    { ...args.split, section: 'navigate', group: 'panel' },
    {
      needsDaemon: true,
      label: `${args.close.verb} Panel`,
      icon: 'windowClose',
      section: 'destroy',
      shortcut: firstBinding(keybindings, 'panel.destroy'),
      disabled: args.close.disabled,
      ...(args.close.title !== undefined ? { title: args.close.title } : {}),
      onClick: args.close.run,
    },
  );
  return rows;
}
