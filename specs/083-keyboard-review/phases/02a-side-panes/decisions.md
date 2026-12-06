# Phase 2a decisions: side panes, Find in Files and Quick Open

Status: **approved** by the maintainer, 2026-12-04, with two amendments the same day: Find in Files' way back is
Escape (FR-018), and Tab stays inside the panel or pane (FR-017). Later amendments, 2026-12-05, added three window-family
chords: `focus.nextSection` (`Ctrl+Shift+Alt+S`) and `focus.previousSection` (`Ctrl+Shift+Alt+A`) for the section ring
(FR-037), and `focus.panel` (`Ctrl+Shift+Alt+Z`, FR-068). [routes.md](../../routes.md) holds the routes.

Eight pane-scope commands. All eight fit the window family or a recorded exception, the layout matrix finds no gap,
and each is the same chord on every platform (Cmd for Ctrl on macOS). The
[audit table](../../audit.md#pane-23-ctrlshiftalt) lists them.

## Chords: no change

| # | Command | Today | Proposed | Why |
|---|---|---|---|---|
| 1 | `navigate.quickOpen` | `Ctrl+Shift+T` | **Keep** | VS Code's `Ctrl+P` is readline's previous-history, a shadowable chord in a terminal. `Ctrl+Shift+T` is ReSharper's Go to File, already a recorded exception |
| 2 | `search.findInFiles`, `search.replaceInFiles` | `Ctrl+Shift+F` / `Ctrl+Shift+H` | **Keep** | VS Code's own chords, already recorded exceptions |
| 3 | `view.toggleProjects`, `view.toggleExplorer` | `Ctrl+Shift+Alt+J` / `K` | **Keep** | VS Code's `Ctrl+B` is readline's back-a-character, a shadowable chord. J and K sit left to right like the panes |
| 4 | `focus.projects`, `focus.workspace`, `focus.explorer` | `Ctrl+Shift+Alt+B` / `N` / `M` | **Keep** | Left to right like the three surfaces. VS Code's `Ctrl+Shift+E` would leave the window family |

## What the window family costs on Windows

Where AltGr+Shift types a character on B, J, K, M or N, the chord takes it on Windows (Linux keeps AltGr apart). XKB
lists more than Windows layouts carry (curly quotes on B and N, `&` on K, `º` on M on most of the ten). The confirmed
one among the ten, **Ń** (N) on Polish programmer's, is already in the key bindings docs. No change proposed; a user
who types one rebinds the chord.

## Keyboard routes (FR-010)

Phase 2a starts the route table, `specs/083-keyboard-review/routes.md`. Each route names the test that proves it;
most exist already (`side-pane-focus-commands.test.ts`, `quick-open-header.test.ts`, the Find in Files tests).

| From | To | Keys | Back |
|---|---|---|---|
| Any surface | Projects pane | `Ctrl+Shift+Alt+B` | `Ctrl+Shift+Alt+N` |
| Any surface | File Explorer | `Ctrl+Shift+Alt+M` | `Ctrl+Shift+Alt+N` |
| A side pane | The active panel | `Ctrl+Shift+Alt+N` | `Ctrl+Shift+Alt+B` / `M` |
| Any surface | Quick Open | `Ctrl+Shift+T` | `Escape`, to where focus was |
| Any surface | Find in Files | `Ctrl+Shift+F` | `Escape`, to the panel it was opened from |

Routes without a test get one at the lowest layer that can see the focus move.

**Hand tests if approved:** about 6 rows, each route there and back, on Windows and Linux.
