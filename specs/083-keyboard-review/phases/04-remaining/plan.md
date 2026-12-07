# Keyboard review, re-planned: what is left after the centre pane and panel

Status: **approved** by the maintainer, 2026-12-06, with decisions D1–D5 below. It replaces the per-surface Phases 4a–4e, 5 and the
#26 phase in [spec.md](../../spec.md#phases), which predate the four keyboard modes and the Panel Body Mode Tab
loops.

Five read-only audits of the code as merged (terminal, editor, previews, File Explorer and Projects, transient
surfaces with the #26 baseline) found that most of the old phases' scope already works from the keyboard: menus and
submenus, every dialog, Go to, Find, the save family, outlining, link following and Back in previews, task boxes,
the PDF and HTML Tab loops, Print Preview, the status-bar pickers, Quick Open, the colour picker, and every focus
hand-off rule. No button lacks a name, and every focus-ring suppression draws a replacement. What remains is below,
grouped by what it costs a user rather than by surface.

## Slice 1: things a keyboard-only user cannot do today

| # | Where | Gap | Proposed fix |
|---|---|---|---|
| 1 | Preferences ▸ Key Bindings | A binding can be added only by double-clicking the row; the guide says to click a chord pill that has no handler | An "Add binding" button on each row; the guide fixed to match |
| 2 | Chord capture | Reassign is unreachable: capture records Tab and Enter as chords | Once a conflict shows, capture stops and focus goes to Reassign |
| 3 | Help window | The toolbar and the guide cannot reach each other; nothing focuses the guide; Esc does not close it | Tab and Shift+Tab cross between them at their edges; the guide is focused when it opens; Esc closes, as Preferences does |
| 4 | Sub-workspace windows | No keyboard model at all: no section ring, header arrows, modes or Esc stepping | Mount the same hooks the main window mounts |
| 5 | Split, side-pane and stack dividers | Resize is pointer-only | `role="separator"` with arrow keys, as the Resource Monitor's column divider already does |
| 6 | Tab strip, Projects, Sub-workspaces | Reorder is pointer-only | Move Up / Move Down (Left / Right on tabs) rows on their menus |
| 7 | File Explorer | Delete leaves no row focused, so the tree's keys do nothing until Home or a click | Focus the row after the deleted selection, else the one before |
| 8 | CSV grid | No key selects a whole row or column, and the keyboard menu is always the cell menu, so Delete Rows / Columns is unreachable | Shift+Space and Ctrl+Space (Excel's); with whole rows or columns selected, the keyboard opens their menu |
| 9 | Spreadsheet | Sheets cannot be switched: the tabs sit behind the grid, which keeps Tab | The sheet strip becomes an arrow-key group the body's Tab loop reaches, and a Sheet submenu on the body menu |
| 10 | Mermaid diagrams | A zoomed diagram cannot be panned | Arrows pan the focused diagram, Shift for a larger step, Home re-centres |
| 11 | Terminal | Links cannot be followed: the link menu opens only for a hovered link | A Links submenu on the body menu, listing the visible links (D1) |
| 12 | Terminal | Text cannot be selected, so nothing can be copied | A keyboard selection mode, as Windows Terminal's mark mode (`Ctrl+Shift+M`), and `terminal.copy` on `Ctrl+Shift+C` while text is selected, a recorded exception (D1, D3) |
| 13 | Markdown, PDF, HTML previews | Part of the text cannot be selected (Ctrl+A only) | Caret browsing per preview body on `F7`, as Chromium and Firefox: Shift+arrows select, Ctrl+C copies (D2) |

## Slice 2: chords that harm a shell, break a rule, or disagree

| # | Where | Gap | Proposed fix |
|---|---|---|---|
| 14 | Terminal | `Ctrl+Home` / `Ctrl+End` delete typed input in PSReadLine's Windows mode (confirmed from Microsoft's docs) and in cmd | **`Ctrl+Shift+Home` / `Ctrl+Shift+End`**, Windows Terminal's chord, recorded as a family exception; macOS keeps `Cmd+Home` / `Cmd+End` |
| 15 | Terminal | `Ctrl+V` is taken even when a program owns the keyboard, so vim's visual block and readline's quoted insert are lost | Paste moves to **`Ctrl+Shift+V`** on Windows and Linux (macOS keeps `Cmd+V`), so `Ctrl+V` always reaches the shell or program (D3) |
| 16 | Terminal | Paste and the plain pager keys are hard-coded, so they cannot be rebound (Principle X) | Register `terminal.paste`, `terminal.pageUp`, `terminal.pageDown`; the pager keys keep their idle-prompt-only rule |
| 17 | Editor | `Ctrl+[` / `Ctrl+]` indent through CodeMirror, not throng's indent command (one action, one code path) | Second defaults for `editor.outdentLines` / `editor.indentLines` |
| 18 | Editor | Column select on `Shift+Alt+Up/Down` shadows duplicate line, which has no other route | `editor.copyLineUp` / `editor.copyLineDown` with a body-menu row, shipped unbound |
| 19 | Editor | Match case and Whole word in the find bar are reachable only by Tab | `search.toggleCaseSensitive` `Alt+C`, `search.toggleWholeWord` `Alt+W` (VS Code's) |
| 20 | Editor | Set Language has no command, so it cannot be bound | `editor.setLanguage`, shipped unbound like the encoding commands |
| 21 | Projects, Sub-workspaces | F2 and Delete do nothing on a row, where the File Explorer's do | F2 renames, Delete asks to remove or destroy |
| 22 | File Explorer | New File has no command where New Folder has one; type-ahead breaks on Shift and capitals; Shift+Home / Shift+End do not extend the selection | `file.newFile` (unbound, as VS Code); the tree's capture handler fixes type-ahead and the two Shift keys |
| 23 | CSV grid, HTML preview | The grid matches `Shift+F10` itself, and in an HTML page `Shift+F10` and the Menu key open different menus | Both read `menu.open`; in a page it opens the menu of the focused element |
| 24 | Notifications | Esc returns from only one part of a focused toast; dismissing a focused toast drops focus to the page | Esc on the whole card; Esc and dismiss hand focus back, falling back to the last settled control |
| 25 | Preferences | The tab bar is a `tablist` with no arrow keys, holding four buttons | Arrow keys on the tabs; the buttons move to their own group |
| 26 | Shared picker, About | The picker's input is not announced as a combobox; the standalone About window ignores Esc | Copy `history-input.tsx`'s combobox wiring; Esc closes About |

## Slice 3: guards, docs and records

| # | What | Proposed |
|---|---|---|
| 27 | Terminal shell check | `terminal-reserved-keys.test.ts` gains each hosted flavour's default line-editor bindings (bash and zsh, fish, PSReadLine in both modes, cmd) and fails on a terminal-live default that takes one unrecorded; it would have caught row 14 |
| 28 | Compact keyboards (FR-016) | A unit test fails on a new numpad, Menu key, End or PageUp/PageDown default with no alternative and no entry on the accepted list (End splits, PageUp/PageDown cycling, F2 rename, F4 close); the list goes in the key bindings docs |
| 29 | Every control reachable and named (#26) | A static test over the renderer flags a clickable non-interactive element with no role, tabIndex or key handler, and a `tabIndex={-1}` with no `data-tab-skip` or roving group, each exception listed with its reason; a component test walks the main, sub-workspace and Preferences shells and asserts every enabled control takes focus and has an accessible name |
| 30 | FR-011 and T026 | FR-011's check is withdrawn and T026 closed (D4): manual test plans are the maintainer's local record, and nothing in the repo can read them |
| 31 | Docs | `docs/key-bindings.md` gains the editor's CodeMirror keys (toggle comment, move line, add cursor and the rest), the terminal's paste and pager keys, the Tab-moves-focus mode on `Ctrl+M`, and the stale toggle-menu line; `site/guide/files.md` the tree keys; the CSV and previews guides their keyboard routes; the scope model moves `Ctrl+Shift+N` to the kept conventions (it is Windows' New Folder) |
| 32 | Spec records | The phase table marks 2a, 2b and 3 built and replaces 4a–6 with these slices; `audit-notes.json`'s `markdown.toggleAll` menu claim is corrected |

## Delivery

Three PRs in this order, each with its manual test plan: Slice 2 with rows 27 and 28 (chords and their guards land
together), then Slice 1, then rows 29–32 as the close-out. The pre-existing per-surface decisions files are not
needed: each row above is its decision.

## Decisions (the maintainer, 2026-12-06)

- **D1**: build both: a keyboard selection mode with `terminal.copy`, and a Links submenu on the terminal's body menu.
- **D2**: caret browsing per preview body on `F7`.
- **D3**: terminal paste on `Ctrl+Shift+V` on every platform but macOS (`Cmd+V`); `Ctrl+V` always reaches the shell.
  Copy on `Ctrl+Shift+C` while text is selected.
- **D4**: FR-011's manual-plan check is withdrawn; T026 closes.
- **D5**: no chord moves between throng's windows; the OS's window switcher does it.

- **Shift+Insert** is dropped from terminal paste: one command, one chord.

## Decisions from Slice 2's hand-test (the maintainer, 2026-12-07)

- **D6**: terminal paste stays `Ctrl+Shift+V` in every shell flavour; `Ctrl+V` reaching PowerShell as `^V` is fine.
- **D7**: every PowerShell gets the Windows edit mode's word keys (Ctrl+Left/Right, Ctrl+Backspace/Delete) where its
  profile has not bound them, on every platform. Not Ctrl+Home/End, which that mode spends on deleting input: throng
  leaves them unbound where PowerShell does (Linux, macOS), and Windows keeps PowerShell's own. Startup statement, not gated on shell
  integration. Relates to #170.
- **D8**: Copy line down takes `Ctrl+D` in the editor, as in JetBrains' editors; Copy line up stays unbound.
- **D9**: Insert Line Break (LF / CR / CRLF) moves to the editor's body menu; the title menu keeps whole-file conversion.
- **D10**: while the key binding capture box is open no app binding runs; a conflict reads in the theme's danger colour;
  held modifiers preview by name.
- **D11**: Preferences as a panel draws its keyboard ring above its title bar.
- **D12**: F2 renames and Delete deletes a project category from its header; deleting one, by key or menu, asks once.
- **D13**: Ctrl+Shift+Alt+V draws its focus; inside a toast Tab and the arrows move round its stops and wrap, and Esc
  returns to where the chord was pressed. Supersedes 041 FR-023's "Tab leaves the toast".
- **D14**: Quick Open's title bar options are one Tab stop walked with Left and Right; the search box and its results
  are another, Up and Down moving the result with the caret left in the box.
- **D15**: every panel is drawn the same way in each keyboard mode, whatever it holds: Workspace Mode highlights its
  border; Panel Mode boxes the title bar, body or status bar Tab is on; Panel Body Mode boxes the body, drawn above the
  content; the border keeps its project colour in both. No content rings its whole surface. All of it is the
  keyboard's: reached with the pointer, only the panel's border shows.
