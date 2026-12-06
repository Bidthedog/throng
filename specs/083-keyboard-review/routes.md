# Keyboard routes (FR-010)

Every route between important surfaces, with the test that proves it. Each phase adds its scope's rows; Phase 5
proves the table end to end. A test calls the route's command and asserts where focus lands; the keybinding tests
own the chord-to-command step.

Tab never moves between surfaces: it stays inside the panel or side pane that holds focus and wraps at its ends
(FR-017, `panel-tab-stop.test.ts`).

## Phase 2a: side panes, Quick Open, Find in Files

| From | To | Keys | Test |
|---|---|---|---|
| Any surface | Projects pane, active row | `Ctrl+Shift+Alt+B` | `side-pane-focus-commands.test.ts`: *focus.projects reveals the left pane…* |
| Any surface | File Explorer tree | `Ctrl+Shift+Alt+M` | `side-pane-focus-commands.test.ts`: *a following F2 dispatches file.rename…* |
| Projects pane | The active panel | `Ctrl+Shift+Alt+N` | `side-pane-focus-commands.test.ts`: *from a focused Projects pane…* |
| File Explorer | The active panel | `Ctrl+Shift+Alt+N` | `side-pane-focus-commands.test.ts`: *from a focused File Explorer…* |
| Any surface | Quick Open's query | `Ctrl+Shift+T` | `picker.test.ts`: *takes focus into its own query input…* |
| Quick Open | Where focus was | `Escape` | `picker.test.ts`: *gives it back to the control that had it…* |
| Any surface | Find in Files' search input | `Ctrl+Shift+F` | `find-in-files-entry.test.ts`: *pre-fills the input from a single-line selection…* |
| Find in Files' inputs | The panel it was opened from | `Escape` | `find-in-files-escape-return.test.ts` (FR-018) |

The tests live in `packages/ui/tests/component/`.

Find in Files is a panel like any other, so Phase 2b's `Ctrl+Shift+Alt` panel moves reach it and leave it as well.
`Ctrl+Shift+Alt+N` does not leave it: opening Find in Files makes it the active panel, so `N` lands in it.

## Phases 2b and 3: the centre pane and the panel

| From | To | Keys | Test |
|---|---|---|---|
| A panel (frame or content) | The neighbouring panel | `Ctrl+Shift+Alt+I` / `J` / `K` / `L` (and the arrows, not on Linux) | `centre-and-panel-chords.test.ts`: *L, K, J and I each move the active panel one step…*; `window-arrow-chords.test.ts`: *right, down, left and up each move it one panel* |
| Anywhere | The next or previous tab | `tabs.next` / `tabs.previous`, `Ctrl+Shift+PageDown` / `Ctrl+Shift+PageUp`; the tab menu's Next Tab and Previous Tab | `centre-and-panel-chords.test.ts`: *runs from a chord the user binds…*, *the tab menu rows step…* |
| A panel-level stop (header, body, status bar) | That part's menu | `Shift+F10` | `centre-and-panel-chords.test.ts`: *reaches the header, the body and the status bar each on its own* |
| A panel's content | Its frame | `Ctrl+Shift+Alt+Z`, twice | `section-chords.test.ts`: *Ctrl+Shift+Alt+Z leaves a focused terminal for its body stop, and again for its frame…* |

The next and previous tab take `Ctrl+Shift+PageDown` / `Ctrl+Shift+PageUp` (maintainer, 2026-12-06): VS Code's
`Ctrl+PageDown` / `Ctrl+PageUp` are PSReadLine's ScrollDisplayDownLine / ScrollDisplayUpLine on Windows, Vim's tab
switch and Emacs's sideways scroll.
