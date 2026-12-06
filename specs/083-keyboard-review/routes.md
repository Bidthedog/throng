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
