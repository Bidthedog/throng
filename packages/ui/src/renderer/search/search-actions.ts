/**
 * Which keys a TERMINAL hands to throng instead of to the shell (013).
 *
 * xterm handles Ctrl+F, F3, Escape and friends itself and writes them to the pty, so a
 * terminal must explicitly refuse the ones that belong to find. But refusing them all,
 * all of the time, would break the shell: **Escape** closes find — and also leaves vim's
 * insert mode, dismisses a menu, cancels a readline edit; **Ctrl+H** opens replace — and
 * is also backspace. Keys like those may only be taken while there is actually a find
 * session to take them for.
 *
 * So reservation is decided per keypress, from the live find state:
 *
 * - `search.find` and the scrollback-navigation keys are ALWAYS ours: they are how find is
 *   opened and how the viewport is moved, and neither has a meaning at the shell we would
 *   be stealing (the scrollback keys are the conventional terminal ones).
 * - `search.close` / `search.findNext` / `search.findPrevious` are ours ONLY while a find
 *   session is open on this panel. With no bar up, Escape and F3 go to the program.
 * - The replace commands are never a terminal's: replace is an editor affordance, and their
 *   default chords (Ctrl+H, Alt+Enter) mean something at a shell.
 */
import { hostTraits, resolveAction, type ActionId, type Keybindings } from '@throng/core';
import { resolveKeydown, type ChordEventLike } from '../config/chord-key.js';

export const SEARCH_ACTIONS: readonly ActionId[] = [
  'search.find',
  'search.findNext',
  'search.findPrevious',
  'search.close',
  'search.replace',
  'search.replaceCurrent',
  'search.replaceAll',
];

export const SCROLLBACK_ACTIONS: readonly ActionId[] = [
  'terminal.scrollLineUp',
  'terminal.scrollLineDown',
  'terminal.scrollPageUp',
  'terminal.scrollPageDown',
  'terminal.scrollToTop',
  'terminal.scrollToBottom',
];

// `terminal.redraw` (028, Ctrl+F5) joins them: throng acts on the chord, so the program must not
// also receive it. (048 removed `panel.rename`, which sat here for the same reason: a panel is no
// longer renamed, so F2 is the program's again.) Ctrl+F5 is not in the constitution's reserved
// tier and no shell reads it as a line-editing key, which is why it is takeable at all — but it IS a
// key a full-screen program could receive, so the shadow is recorded as an exception, not assumed
// free (Principle IV).
const ALWAYS_OURS = new Set<ActionId>([
  'search.find',
  'terminal.redraw',
  // 067 FR-076 — Rename Tab is a window command (`Ctrl+Shift+Alt+F2` by default). The dispatcher takes it
  // first; should an event reach xterm anyway, it must not be encoded for the program as an F2 sequence.
  'tabs.rename',
  // #442 — the keyboard menu (Shift+F10, ContextMenu) is a window command too. Encoded for the program, Shift+F10 is
  // `CSI 21;2~`, which bash printed as `;2~`.
  'menu.open',
  ...SCROLLBACK_ACTIONS,
]);

/** Ours only while a find session is live on the panel — otherwise the program's. */
const OURS_WHILE_FINDING = new Set<ActionId>([
  'search.close',
  'search.findNext',
  'search.findPrevious',
]);

/**
 * True when a terminal must NOT deliver this key to the running program because throng
 * is going to act on it (FR-010 / FR-014 / SC-002).
 *
 * ## Why 016's dispatch SCOPE does not replace this, and must not be made to
 *
 * It looks like a hard-coded scope table that `COMMAND_SCOPES` now subsumes, and 016's T093 said
 * exactly that. It isn't, and here is the difference: scope answers *"is this command live here?"*,
 * while this answers *"does throng take this key, or does the SHELL?"* — and those are not the same
 * question, because a key can belong to a command that is live in a terminal and STILL belong to
 * the program.
 *
 * Substituting `resolveAction(kb, ev, 'terminal') !== null` for this would break three things at
 * once, all of them silently:
 *
 *   • `search.replace` is scoped to panels, so it resolves in a terminal — and its default chord is
 *     **Ctrl+H, which is BACKSPACE**. throng would eat every backspace at the shell.
 *   • `editor.save` is scoped to panels too, and **Ctrl+S is XOFF**. throng would take it, and the
 *     user could never pause terminal output again.
 *   • `search.close` resolves whether or not a bar is open, and it is **Escape** — vim's insert mode,
 *     a menu, a readline edit. With no find session up, Escape is not ours to take.
 *
 * So the default here is DENY: the shell keeps the key unless there is a specific reason to take it.
 * Scope narrows what may reach this function; it cannot decide what this function decides.
 */
export function reservedByTerminal(
  action: ActionId | null,
  findOpen: boolean,
  /**
   * The running program owns the keyboard (028 follow-up): it has negotiated enhanced key reporting,
   * or it is painting the alternate screen.
   *
   * Reported from Claude Code running in a throng terminal: `Ctrl+End` "doesn't register at all".
   * It is bound to `terminal.scrollToBottom` and reserved unconditionally, so the program never sees
   * it — and inside a full-screen program that binding has nothing to do anyway, because the
   * alternate screen HAS no scrollback to scroll. Reserving it there costs the user a key and buys
   * them nothing.
   */
  programOwnsKeyboard = false,
): boolean {
  if (action === null) return false;
  // Scrollback navigation is throng's only while there is scrollback to navigate and nobody has
  // asked for the keyboard. The wheel still scrolls, and `search.find` and `terminal.redraw` stay ours
  // either way — they are about throng's window, not about the text.
  if (programOwnsKeyboard && SCROLLBACK_ACTIONS.includes(action)) return false;
  if (ALWAYS_OURS.has(action)) return true;
  return findOpen && OURS_WHILE_FINDING.has(action);
}

/**
 * Whether a TERMINAL keeps this keydown for throng: the chord resolved in the terminal scope, then
 * {@link reservedByTerminal}. The terminal scope by construction: this runs inside a terminal panel's
 * own key handler, and resolving scope-blind would let an editor-only command claim a key the shell
 * owns (016, FR-017d).
 */
export function terminalReservesKeydown(
  keybindings: Keybindings,
  e: ChordEventLike,
  findOpen: boolean,
  programOwnsKeyboard: boolean,
  /** The program has negotiated the kitty keyboard protocol — one of the two reasons it owns the keyboard. */
  kittyNegotiated = false,
): boolean {
  const action = terminalActionOf(keybindings, e);
  if (kittyNegotiated && keptFromKittyOnMacos(action, e)) return true;
  return reservedByTerminal(action, findOpen, programOwnsKeyboard);
}

/** The command a keydown resolves to in the terminal scope, matched physically like every other resolver. */
function terminalActionOf(keybindings: Keybindings, e: ChordEventLike): ActionId | null {
  return resolveKeydown(e, (ev) => resolveAction(keybindings, ev, 'terminal'));
}

/** The commands a terminal's own key handler runs, because they act on that terminal's view or pty. */
export type TerminalKeyCommand = 'terminal.paste' | 'terminal.pageUp' | 'terminal.pageDown' | 'terminal.copy' | 'terminal.selectionMode';

/**
 * The command a terminal's key handler runs for this keydown instead of handing it to the program, or null.
 *
 * 083 re-plan rows 15, 16 and D3: paste and the plain pager keys were hard-coded (Ctrl+V / Shift+Insert / Cmd+V, and
 * PageUp / PageDown), so they could not be rebound and Ctrl+V never reached the shell. They are registered commands
 * now, resolved from the live bindings. They run in the terminal's own handler, not the window listener, because a
 * paste from a terminal's find bar must paste into the bar.
 *
 * The pager commands keep their rule: they scroll only while no program owns the keyboard. A program reading input
 * (anything on the alternate screen, or one that negotiated kitty) gets the key as typed.
 */
export function terminalKeyCommand(
  keybindings: Keybindings,
  e: ChordEventLike,
  programOwnsKeyboard: boolean,
  /** The terminal holds a selection: only then is `terminal.copy` throng's (083 slice 1 row 12, D3). */
  hasSelection = false,
): TerminalKeyCommand | null {
  const action = terminalActionOf(keybindings, e);
  if (action === 'terminal.paste' || action === 'terminal.selectionMode') return action;
  // With nothing selected the chord reaches the shell: PSReadLine's own Ctrl+Shift+C copies its line.
  if (action === 'terminal.copy') return hasSelection ? action : null;
  if ((action === 'terminal.pageUp' || action === 'terminal.pageDown') && !programOwnsKeyboard) return action;
  return null;
}

/**
 * 070 FR-031a (2026-11-18, maintainer decision): on macOS, every scroll chord that carries Cmd scrolls throng's view
 * even while a program has negotiated the kitty keyboard protocol, as it does when no program owns the keyboard. The
 * shipped ones are Cmd+Home / Cmd+End and Shift+Cmd+Up / Shift+Cmd+Down; a user's own Cmd binding counts the same.
 *
 * Handing them over sent nothing the program could read, because xterm.js (which has no kitty encoder, and
 * `encodeModifiedKey` leaves these keys to it) cannot deliver Cmd in any form. Measured against bash 5.3 through
 * node-pty, each sequence then `echo RAN_OK`:
 *
 * - an Arrow with Cmd held is sent as nothing at all: xterm's encoder drops it, so the key was simply dead;
 * - Home / End with Cmd, and PageUp / PageDown with Ctrl+Cmd, carry a modifier of 9 or more (`CSI 1;9H`, `CSI 1;10F`,
 *   `CSI 5;13~`), which readline cannot decode: it leaves the tail on the line (`HFecho`, `0Fecho`, `13~echo`);
 * - PageUp / PageDown with Cmd but not Ctrl lose the Cmd and arrive as a plain PageUp / PageDown (Shift+Cmd scrolls
 *   xterm's own view and sends nothing).
 *
 * Claude Code binds no Cmd chord on these keys (its scroll is Ctrl+Home / Ctrl+End), so nothing it reads is taken.
 * The Windows and Linux scroll chords (Ctrl+Shift+Home / Ctrl+Shift+End since 083 re-plan row 14) send `CSI 1;6H` /
 * `CSI 1;6F`, which readline discards whole, so they still go to the program; and a program on the alternate screen
 * without kitty still receives them on every platform.
 */
function keptFromKittyOnMacos(action: ActionId | null, e: ChordEventLike): boolean {
  return hostTraits().os === 'macos' && (e.metaKey ?? false) && action !== null && SCROLLBACK_ACTIONS.includes(action);
}
