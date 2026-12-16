# Default chords and the chord families — constitution detail

Binding: constitution Principle IV (`.specify/memory/constitution.md`, *IV. Native Terminal Support & Auto-Detection › Three chord families*). The
constitution keeps a one-line MUST for each rule below and points here for its detail, which was
moved verbatim from v7.4.0 at v7.4.1. This file is part of the constitution: change it only through
a constitution amendment (`throng-spec-governance`), and keep the constitution's one-line MUST in
step with it. "Above" and "below" in the text refer to this file, or to the constitution where the
rule named is not here.

## Three chord families over four scopes

**Three chord families over four scopes: `Ctrl+Shift+Alt` for the window, `Ctrl+Alt` for a
panel, one modifier for the content.** (Amended at 9.2.0; older records call the families
tier 1, tier 2 and tier 3.) A user who knows what a command does should be able to guess
its modifiers. Every command has one scope, and the scope names its family:

| Scope | What the command changes | Family |
|---|---|---|
| **App** | The window or the application: window zoom, full screen, Help, Settings, the project shown, notices | Window, `Ctrl+Shift+Alt+<key>` |
| **Pane** | Which pane or panel has focus, a side pane shown or hidden, and the layout inside a pane: tabs, split, close, maximise, moves between panels | Window, `Ctrl+Shift+Alt+<key>` |
| **Panel** | One panel's own state, whatever its type, leaving the layout around it alone: its zoom, its flag, its viewport, its menu | Panel, `Ctrl+Alt+<key>` |
| **Content** | What one panel type shows: editing, the clipboard, find and replace, save, scrollback, history, selection, file operations | Content, one modifier (`Ctrl+`, `Alt+` or `Shift+`) or none |

- The test is **what the command changes, not where it is live**.
- The register is `CHORD_SCOPE` in `packages/core/src/config/keybinding-scopes.ts`, with the
  recorded exceptions beside it (`CHORD_FAMILY_EXCEPTIONS`). It is a `Record` over every command,
  so a command without a scope fails to compile, and `packages/core/tests/unit/keybindings-tiers.test.ts`
  fails a default outside its family that is not on the exceptions.
- `Ctrl+Shift+<key>` belongs to no family. The defaults on it are recorded exceptions: New Folder (Windows' own
  chord) and the terminal's scroll, paste, copy and text-selection chords (Windows Terminal's and the Linux terminals'), and a
  preview's caret browsing on the terminal's text-selection chord (one key for Caret Selection Mode), each live only where
  no shell or editor loses a key.
- **A terminal-live default MUST NOT take a key a hosted shell's line editor binds by default** (bash, zsh, fish,
  PSReadLine in Windows and Emacs mode, cmd) unless the loss is recorded with its reason in
  `packages/core/tests/unit/terminal-line-editor-keys.test.ts`, which holds each flavour's table.

## The window and panel families are matched on the physical key

- **The window family is matched on the physical key.** Every `Ctrl+Shift+Alt` chord MUST be
  matched on the physical key (`KeyboardEvent.code`), never on the character the keypress
  produces, in every resolver and in the Key Bindings capture modal. On Windows `Ctrl+Alt` IS
  AltGr, and on some layouts (Polish among them) AltGr+Shift produces a character, so a
  produced-character match would fire on one layout and miss on the next.
  - What it costs: where AltGr+Shift types a character on a key that carries a window-family
    default, the chord can take that character. The spec that ships a window-family default
    MUST name those losses on the ten reference layouts below.
- **The panel family is matched on the physical key too, and a character AltGr types wins.**
  Every `Ctrl+Alt` chord without Shift MUST be matched on the physical key in every resolver and
  in the capture modal: a letter by its US position, a digit by the digit whether or not the
  layout needs Shift for it, the `=` and `-` keys as the same-binding `+` and `-`, and the
  keypad as below. On Windows `Ctrl+Alt` IS AltGr, so where it types a character or a dead key on
  the key, the character types and the chord does not fire. Linux keeps AltGr a key of its own,
  so there every press is physical. The one rule lives in `panelPhysicalKey`
  (`packages/core/src/config/chord-capture.ts`).

## The ten reference layouts and the layout matrix

- **The ten reference layouts** are US, UK, German, French (AZERTY), Spanish, Italian, Nordic
  (Swedish), Polish, Swiss-German and Czech.
- **The layout matrix** (`packages/ui/tests/unit/keybinding-layout-matrix.test.ts`) presses every
  shipped default on every reference layout, on Windows, Linux and macOS, through the resolver
  that ships. The characters each layout produces come from XKB
  (`scripts/keyboard-layouts-fixture.mjs`), which overstates the AltGr characters Windows layouts
  carry, so a Windows row is confirmed on a real Windows layout before a default moves for it.
- A default that is keypad-only or unreachable on a reference layout MUST be on the matrix's
  recorded list (`packages/ui/tests/shared/layout-matrix-known.json`). The test fails a new gap
  and a closed gap that stays listed, so the list only shrinks.
- **The audit table** lists every command with its scope, its default per platform, its menu
  route and VS Code's chord. `node scripts/keybinding-audit.mjs` writes it after a core build (the
  script's output path names the file), and `packages/ui/tests/unit/keybinding-audit.test.ts` fails
  when it and the defaults disagree.

## One chord per command, the keypad, and command groups

- **One keyboard chord per command, plus at most one mouse gesture.** A second keyboard chord
  for the same command is a second thing to learn and a second thing to collide. The exceptions
  are `menu.open`, which keeps both `Shift+F10` and the dedicated Menu key (`ContextMenu`): the
  Menu key is a single-purpose hardware key, not a second chord; the two zoom resets' main-row
  `0`, below; and the four panel moves (`focus.left`, `focus.right`, `focus.up`, `focus.down`),
  which ship Ctrl+Shift+Alt with J, L, I and K first and the matching arrow second, on Windows and
  macOS. Linux ships the letter alone, since the desktop reserves Ctrl+Shift+Alt with the arrows.
- **The keypad `+` and `-` are the same binding as the main-row key**, never a second chord:
  every binding on `+` or `-` fires from the keypad key with the same modifiers. Every
  resolver, and the capture modal, MUST treat these keys identically wherever they sit, so a
  press is never recorded or matched differently by where the key is. They are written
  `Ctrl++`, `Ctrl+Alt++` and `Ctrl+Shift+Alt++` — the modifiers, plus the `+` key — and never
  `Ctrl+Num+` or `Ctrl+Plus`, in the docs and in the UI alike.
- **The keypad `0` is a key of its own.** `Numpad0` is a separate, physical-only match for
  every command, never folded into the main-row `0`, and is written with its name
  (`Ctrl+Alt+Numpad0`). Both zoom resets ship the keypad zero first and the main-row `0` beside
  it, the one-chord rule's exceptions after `menu.open`: `panel.zoomReset` ships `Ctrl+Alt+Numpad0`
  and `Ctrl+Alt+0`, the latter matched on the physical digit unless AltGr types a character
  there, so an AltGr+0 that types a character never fires it; `zoom.reset` ships `Ctrl+Shift+Alt+Numpad0` and
  `Ctrl+Shift+Alt+0`, the latter matched on the physical digit like every
  window-family key, so a keyboard without a keypad can reset the window zoom.
- **In the window family, the `=` and `-` keys are matched physically** like every other key:
  `Ctrl+Shift+Alt++` fires from the key in the US `=` position whatever the layout
  types there. The panel family matches them physically too, unless AltGr types a character
  there (above).
- **A group of related commands uses one set of modifiers.** Zoom in, zoom out and zoom
  reset MUST share modifiers within each zoom, so that learning one teaches the other two.
  A group MUST NOT mix families.

## Outside the families

- **Outside the families:**
  - function keys (`F2`, `F3` / `Shift+F3`, `F11`, `Shift+F10`, `Ctrl+F5`), which carry
    OS and editor conventions of their own;
  - mouse gestures;
  - **multi-stroke chords** (a first stroke, then a second key, such as `Ctrl+E,W` or
    `Ctrl+M,M`), categorically: no multi-stroke chord is judged by the three families, and none
    needs a recorded exception for its modifiers. The terminal tiers above still apply.
    A multi-stroke chord's FIRST stroke is judged by the terminal tiers above as though it
    were the whole chord, because a pending prefix consumes that stroke. A multi-stroke
    chord whose first stroke is in the reserved tier (`Ctrl+E`, `Ctrl+K`, …) MUST NOT be
    live in any scope that includes a terminal.

## The AltGr check, and the end state

- **The AltGr check.** A `Ctrl+Alt+<letter>` or `Ctrl+Alt+<digit>` default MUST pass it: on
  Windows `Ctrl+Alt` IS AltGr, so on a layout where that key has an AltGr character, the
  character is typed and the chord never fires.
  - The spec that ships the default MUST name the reference layouts on which the chord is
    unreachable; the layout matrix lists them.
  - It MUST NOT choose a letter that is unreachable on UK or German when a free letter is
    reachable on all ten.
  - The keypad has no AltGr characters, so a panel-family chord on `+` or `-` stays reachable
    from the keypad on a layout where the main-row key is lost.
- This is an **end-state requirement** under the Incremental Delivery rule, binding on new
  work immediately. A default that moves to meet it follows *Moving a shipped default* above.
