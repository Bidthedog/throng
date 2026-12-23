/**
 * The terminal's CONTENT context menu (033 US5, T063 — extracted from `terminal-panel.tsx`).
 *
 * Extracted so SC-010 can be asserted below E2E: the unit table drives every menu builder over a
 * table of fixtures, and a menu assembled inside a `useCallback` cannot be driven at all. The
 * extraction moves code without altering a label, an icon, an action or a condition (N6).
 *
 * v1 review (#732): the body menu holds what acts on the terminal's text: Copy, Paste and Find. Split, Refresh / redraw
 * terminal, the per-terminal toggles and the start failure's three commands are about the panel, so they are the
 * TITLE menu's (`workspace/panel-header-menu.ts`).
 *
 * ══ THIS MENU NO LONGER CARRIES ANY LINK ROW (045 round four, FR-169 – FR-171) ══
 *
 * 024 and 045's earlier rounds had the link run LEAD this menu when the pointer sat on a link. FR-169
 * supersedes that: a right-click (or `menu.open`) over a link with no selection now opens the ONE
 * Link menu (`links/link-menu.ts`, built from core's `buildLinkMenu`) **instead of** this menu
 * entirely — never both, never one leading the other. The call site (`terminal-panel.tsx`) decides
 * which menu to open; this builder only ever draws the ordinary one.
 */
import type { IconKey } from '@throng/core';
import type { MenuAction } from '../workspace/context-menu.js';

export interface TerminalContentMenuActions {
  copySelection: () => void;
  paste: () => void;
  /** v1 review (#732) — open this terminal's find bar (`search.find`). Absent draws no Find row. */
  find?: () => void;
  /** 083 slice 1 row 12 — start the keyboard selection (`terminal.selectionMode`). Absent draws no Enter Caret Selection Mode row. */
  selectText?: () => void;
  /**
   * Leave the keyboard selection: `clear` as Esc leaves it, else keeping the selection, as focus leaving does. Called
   * only while {@link TerminalContentMenuArgs.selectTextOn}.
   */
  leaveSelectText?: (clear: boolean) => void;
  /** 083 slice 1 row 11 — open the `index`th of `links`, as a Ctrl+click on it would (#442). */
  openLink?: (index: number) => void;
}

/** 076 FR-005 — one status-bar toggle as its menu item: the label, the resolved value, the chord and the flip. */
export interface TerminalMenuToggle {
  label: string;
  /** The icon its status-bar toggle draws (076 FR-002), struck through on the menu row while off. */
  icon: IconKey;
  on: boolean;
  chord?: string;
  toggle: () => void;
}

export interface TerminalContentMenuArgs {
  /** The xterm selection captured when the user right-clicked — the menu acts on that, not on later. */
  selection: string;
  /** The chord `search.find` is bound to right now, or undefined when it is unbound. */
  findChord?: string;
  /** The chord `terminal.paste` is bound to right now, or undefined when it is unbound. */
  pasteChord?: string;
  /** The chord `terminal.copy` is bound to right now (083 slice 1 row 12), or undefined when it is unbound. */
  copyChord?: string;
  /** The chord `terminal.selectionMode` is bound to right now, or undefined when it is unbound. */
  selectChord?: string;
  /** 083 slice 1 row 11 — the links marked in view, by their text; none draws no Links row. */
  links?: readonly string[];
  /** Select Text is on: a right-click keeps it (MT-11), so the menu can open in the mode. */
  selectTextOn?: boolean;
  actions: TerminalContentMenuActions;
}

export function terminalContentMenu(args: TerminalContentMenuArgs): MenuAction[] {
  const { selection } = args;
  /*
   * The maintainer, on MT-11: "right-click should keep the mode and selection". A menu opened in Select Text leaves
   * the mode in the state its row implies: Copy copies the marked text and leaves, as the mode's own copy keys do;
   * Leave Caret Selection Mode leaves as Esc does; every other row leaves it, keeping the selection, before it acts,
   * since none of them is a step of the selection.
   */
  const marking = args.selectTextOn === true && args.actions.leaveSelectText !== undefined;
  const leave = (clear: boolean): void => {
    if (marking) args.actions.leaveSelectText?.(clear);
  };
  const actions: TerminalContentMenuActions = marking
    ? {
        ...args.actions,
        copySelection: () => {
          args.actions.copySelection();
          leave(true);
        },
        paste: () => {
          leave(false);
          args.actions.paste();
        },
        ...(args.actions.find === undefined
          ? {}
          : {
              find: () => {
                leave(false);
                args.actions.find?.();
              },
            }),
        ...(args.actions.openLink === undefined
          ? {}
          : {
              openLink: (i: number) => {
                leave(false);
                args.actions.openLink?.(i);
              },
            }),
      }
    : args.actions;

  const items: MenuAction[] = [];

  items.push({
    label: 'Copy',
    icon: 'copy',
    section: 'content',
    disabled: selection.length === 0,
    // 083 slice 1 row 12: `terminal.copy` (Ctrl+Shift+C; Cmd+C on macOS), taken only while text is selected.
    shortcut: args.copyChord,
    onClick: () => actions.copySelection(),
  });
  if (marking) {
    items.push({
      // As a preview's body menu reads while its caret is on (`preview/content-menu.ts`).
      label: 'Leave Caret Selection Mode',
      icon: 'selectAll',
      section: 'content',
      shortcut: args.selectChord,
      onClick: () => leave(true),
    });
  } else if (actions.selectText !== undefined) {
    const selectText = actions.selectText;
    items.push({
      // MT-10/11 feedback — named for the mode it enters, as a preview's body menu names it (`preview/content-menu.ts`).
      label: 'Enter Caret Selection Mode',
      icon: 'selectAll',
      section: 'content',
      shortcut: args.selectChord,
      onClick: () => selectText(),
    });
  }
  items.push({
    needsDaemon: true,
    label: 'Paste',
    icon: 'paste',
    section: 'content',
    // 083 re-plan row 15: paste is the rebindable `terminal.paste` (Ctrl+Shift+V; Cmd+V on macOS), so the row
    // shows the chord it is bound to now, and none when it is unbound. Copy has no chord of its own (Ctrl+C is
    // the shell's interrupt), so it carries no shortcut.
    shortcut: args.pasteChord,
    // The SAME paste route as `terminal.paste` (#142): one implementation reads the
    // clipboard and writes it to the shell exactly once, so no gesture can double-paste and
    // the menu can never drift from the keyboard path.
    onClick: () => actions.paste(),
  });

  /*
   * v1 review (#732), superseding 043 FR-015's placement — Find, in Content with Copy and Paste because it acts on the
   * terminal's text. A terminal has Find alone: its find is read-only (FR-013).
   */
  if (actions.find !== undefined) {
    const find = actions.find;
    items.push({
      label: 'Find',
      icon: 'search',
      section: 'content',
      group: 'search',
      shortcut: args.findChord,
      onClick: () => find(),
    });
  }

  /*
   * 083 slice 1 row 11 — the keyboard's route to a link: the Link menu opens only over a hovered link, so the body menu
   * lists the links in view, and choosing one opens it (#442; it used to open that link's menu). Navigate, as Go to
   * Row… is on a grid.
   */
  const links = args.links ?? [];
  if (links.length > 0 && actions.openLink !== undefined) {
    const open = actions.openLink;
    items.push({
      label: 'Links',
      section: 'navigate',
      submenu: links.map((label, i) => ({ label, section: 'navigate' as const, onClick: () => open(i) })),
    });
  }

  return items;
}
