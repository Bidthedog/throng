# Phases 2b and 3 decisions: the centre pane and the panel

Status: **approved** by the maintainer, 2026-12-06. Built the same day. Row 2 took its fallback at first: PSReadLine binds
`Ctrl+PageDown` / `Ctrl+PageUp` to ScrollDisplayDownLine / ScrollDisplayUpLine on Windows. The maintainer then chose
`Ctrl+Shift+PageDown` / `Ctrl+Shift+PageUp` (2026-12-06), which no hosted shell or common TUI reads. The same day
the flag moved from `Ctrl+Alt+G` to `Ctrl+Alt+F` on Windows and Linux (row 3), macOS keeping `Option+Cmd+G`.

Phase 2a already built most of the keyboard routes these phases would have added: the section ring reaches the tab
strip and the workspace body (FR-037), a panel has an app level and a panel level (FR-074), Select panel steps out
of a panel (FR-068), and the tab strip, a panel's header and its status bar are arrow-key groups (FR-051). What is
left is the chords themselves, so the two phases share this one decisions file.

The pane scope's centre half (15 commands) and the panel scope (5 commands, `menu.open` among them) are listed in the
[audit table](../../audit.md#pane-26-ctrlshiftalt). The rows below change something or need a decision; every
other command keeps its chord.

## Chords

| # | Command | Today | Proposed | Why |
|---|---|---|---|---|
| 1 | `focus.left`, `focus.right`, `focus.up`, `focus.down` | `Ctrl+Shift+Alt+Arrow`; on Linux the keypad only, because GNOME moves the window to another workspace on the main arrows | **`Ctrl+Shift+Alt+J` / `L` / `I` / `K`** on every platform, the arrows kept as a second chord on Windows and macOS | The scope model's finding: the moves need a non-arrow chord, the same everywhere. I, J, K and L sit like the arrows. Empties `KEYPAD_REACHABLE_CHORDS`, the stricter Linux guard the scope model approved. Needs row 5, which frees J and K. The layout matrix checks the four keys on the ten layouts before anything is built |
| 2 | `tabs.next`, `tabs.previous` (new) | No chord; the section ring reaches the tab strip | **`Ctrl+PageDown` / `Ctrl+PageUp`**, a recorded exception | VS Code's and Visual Studio's chords. The scope model listed the gap. If the terminal tier test finds either shadowable, the fallback is no chord, since the tab strip is now one ring stop away |
| 3 | `panel.zoomIn`, `panel.zoomOut`, `panel.zoomReset`, `panel.toggleFlag` | `Ctrl+Alt++`, `-`, `0`, `G`: on Windows non-US layouts AltGr takes them, or only the keypad reaches `+` and `-` | **No chord change.** Match the panel family on the physical key, as Phase 1 did for window zoom; where a layout types a character on AltGr with that key, the character wins | Keeps the panel family. A user whose layout types a character there rebinds the chord, as the window family's cost already reads |
| 4 | `panel.splitDown` … `panel.splitLeft`, `panel.destroy`, `tabs.rename` | `Ctrl+Shift+Alt+End,Arrow`, `Ctrl+Shift+Alt+F4`, `Ctrl+Shift+Alt+F2` | **Keep.** Laptops reach End and the F-keys through Fn | FR-016 flags End; recorded as an accepted dependency, like project cycling's PageUp and PageDown in Phase 1. VS Code's `Ctrl+W` is a reserved terminal key |

## Bindings the new navigation could remove

| # | Command | Today | Proposed | Why |
|---|---|---|---|---|
| 5 | `view.toggleProjects`, `view.toggleExplorer` | `Ctrl+Shift+Alt+J` / `K` | **`Ctrl+Shift+Alt+U` / `O`** | Frees J and K for row 1. U and O sit either side of I, on the side of the pane each one toggles, and no default binding uses either. The layout matrix checks both keys with row 1's four |
| 6 | `focus.workspace` | `Ctrl+Shift+Alt+N` | **Keep** | Select panel goes to the active panel's frame; Go to Workspace goes straight into its content, one key instead of three |
| 7 | `focus.cycle`, `focus.cycleBack` | `` Ctrl+` `` / `` Ctrl+Shift+` `` | **Keep** | Layout order, which the directional moves and the section ring do not give |

Nothing else is made redundant: the remaining window-family chords each reach one surface directly, and the section
ring reaches it only after several presses.

## Keyboard routes (FR-010)

| From | To | Keys | Back |
|---|---|---|---|
| A panel's frame | The neighbouring panel's frame | `Ctrl+Shift+Alt+I` / `J` / `K` / `L` (and the arrows, not on Linux) | The opposite key |
| Anywhere | The next or previous tab | `Ctrl+Shift+PageDown` / `Ctrl+Shift+PageUp` | The other key |
| A panel-level stop (header, body, status bar) | That part's menu | `Shift+F10` | `Escape`, to the stop |
| A panel's content | Its frame | `Ctrl+Shift+Alt+Z`, twice | `Enter`, twice |

**Hand tests if approved:** about 10 rows, on Windows and Linux: the four moves on I, J, K and L, and on the arrows
outside Linux; next and previous tab from an editor and a terminal; panel zoom and flag on a German layout from the
main keys; `Shift+F10` on a panel's header, body and status bar; showing and hiding both side panes without J and
K.
