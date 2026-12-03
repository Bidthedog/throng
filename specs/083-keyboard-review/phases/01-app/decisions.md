# Phase 1 decisions: the app scope

Status: **proposed**, awaiting the maintainer's approval (FR-007). Nothing here changes until it is approved.

The app scope holds 12 commands. Eight fit the window family or a recorded exception and stay as they are; the
[audit table](../../audit.md#app-12-ctrlshiftalt) lists them. These four rows change or need a decision.

| # | Command | Today | Proposed | Why | Supersedes |
|---|---|---|---|---|---|
| 1 | `app.settings` | unbound on Windows and Linux; `Cmd+,` on macOS | **`Ctrl+,`** on Windows and Linux, a recorded exception | VS Code's chord, and the same chord macOS already ships (Cmd for Ctrl). No default holds `Ctrl+,`, and it sends nothing a shell reads | 070 FR-027 (Settings… on the macOS app menu, with no chord elsewhere) |
| 2 | `zoom.in`, `zoom.out` | `Ctrl+Shift+Alt++` / `-`, keypad only on German, Spanish, Italian, Nordic, Swiss-German, Czech (Linux) | **No chord change.** Match the `=` and `-` keys physically under `Ctrl+Shift+Alt`, like every other window-family key | The window family is matched on the physical key, but these two keys still check the typed character, which those layouts put elsewhere. A resolver fix, not a new chord | 046 FR-105's typed-character guard, for the window family only (it stays for `Ctrl+Alt`, where AltGr types) |
| 3 | `zoom.reset` | `Ctrl+Shift+Alt+Numpad0` only | **Add `Ctrl+Shift+Alt+0`** (main row) beside it, a second chord like `panel.zoomReset`'s | No route on a keyboard without a keypad (FR-016). Your 046 decision ("the numpad zero, NOT the 0 key") stays the primary chord | 046 FR-114, one-chord rule exception added |
| 4 | `project.next`, `project.previous` | `Ctrl+Shift+Alt+PageDown` / `PageUp` | **Keep.** Laptops reach PageUp and PageDown through Fn | Flagged by FR-016's navigation-key check; recorded as an accepted dependency rather than moved | none |

**Hand tests if approved:** about 8 rows, on Windows and Linux: `Ctrl+,` from an editor, a terminal and the
Projects pane; window zoom in and out on a German layout from the main keys; `Ctrl+Shift+Alt+0` and
`Ctrl+Shift+Alt+Numpad0`; project cycling with Fn on a laptop.
