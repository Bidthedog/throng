# Keyboard routes (FR-010)

Every route between important surfaces, with the test that proves it. Each phase adds its scope's rows; Phase 5
proves the table end to end. A test calls the route's command and asserts where focus lands; the keybinding tests
own the chord-to-command step.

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
| Find in Files | The panel focus came from | **Open** | none yet |

The tests live in `packages/ui/tests/component/`.

**Find in Files has no way back yet.** The approved table gave it `Ctrl+Shift+Alt+N`, but Find in Files is a panel,
and opening it makes it the active panel (`open-find-in-files.ts` calls `setActivePanel`), so `N` returns focus to
Find in Files itself. Opening a result reaches `openFileInTab`, which focuses a new or already-open editor but has no
test proving the caret leaves Find in Files on every branch. Quick Open adds its own `requestPanelFocus` after the
open for that reason.
