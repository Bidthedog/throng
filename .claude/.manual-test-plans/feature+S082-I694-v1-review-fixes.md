# Manual test plan: feature/S082-I694-v1-review-fixes

Spec: `specs/082-v1-review-fixes/spec.md`

| ID | Title | Status | Signed off at | Date | Reason |
|---|---|---|---|---|---|
| MT-01 | A link to a program file reveals it and does not run it | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-02 | Ask before opening a file in the OS | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-03 | A link to an application bundle reveals the bundle (macOS) | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-04 | A link to another machine asks first | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-05 | Where a terminal starts | signed off | b4a7d0ca3e59 | 2026-12-01 | |
| MT-06 | Confirm the programs throng may start | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-07 | Two accounts on one machine each get their own throng | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-08 | Paste, drop and clipboard in a terminal | signed off | b4a7d0ca3e59 | 2026-12-01 | |
| MT-09 | Long lines and heavy output keep the window responsive | signed off | b4a7d0ca3e59 | 2026-12-01 | |
| MT-10 | Large files in previews | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-11 | Edits in CSV and Markdown previews land where you aimed | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-12 | Installer keeps PATH and handles awkward folder names (Windows) | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-13 | Undo of a paste or drop | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-14 | Undo of a delete | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-15 | Undo of a delete in a non-English display language (Windows) | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-16 | Copies and saves keep permissions and stay in the project | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-17 | Per-file settings survive an offline drive | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-18 | One document per real file, and edit commands | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-19 | Closing throng or logging out keeps the last edit | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-20 | Destroy a tab or a sub-workspace | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-21 | Save All and auto-save reach hidden editors | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-22 | Sub-workspace windows and window position | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-23 | Drop several files on an editor | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-24 | Theme switching and Revert in Preferences | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-25 | Key Bindings reset and Notifications Revert | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-26 | A built-in theme file with a syntax error survives an upgrade | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-27 | A custom theme's link underline on hover | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-28 | Replace in Files writes only the chosen match | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-29 | Open a drive root as a project (Windows) | signed off | 74365d5f9726 | 2026-12-01 | |
| MT-30 | Hover popovers open where they fit | signed off | 74365d5f9726 | 2026-12-01 | |

## MT-01: A link to a program file reveals it and does not run it

Covers: FR-001, FR-002, FR-003, FR-003a, SC-001, SC-002
Paths: `packages/core/src/links/**`, `packages/core/src/abstractions/executable-extensions.ts`, `packages/core/src/abstractions/executable-probe.ts`, `packages/platform-node/src/node-executable-probe.ts`, `packages/ui/src/main/executable-rule.ts`, `packages/ui/src/main/file-link-resolver.ts`, `packages/ui/src/main/link-ipc.ts`, `packages/ui/src/renderer/links/**`, `packages/ui/src/renderer/editor/content-menu.ts`

### Steps
1. Setup: in a project, copy a compiled program (for example `/usr/bin/true`) in as `tool`. Add a Markdown file
   whose text and front matter mention `./tool`, and a script `run.sh` with execute permission. In Preferences, turn
   **Open unsupported files in the OS** on.
2. In an editor on the Markdown file, Ctrl+click `./tool`. The OS file manager opens with `tool` selected. The editor
   panel shows one notice saying throng did not run `tool`. The notice has no Run button.
3. Ctrl+click the same link again while the notice shows. The existing notice flashes; no second notice appears.
4. In a terminal panel, list the project folder and Ctrl+click `tool` in the output. Same result: file manager with
   `tool` selected, one notice in the terminal panel.
5. Open the Markdown preview. Ctrl+click the link in the body, then in the front matter. Each reveals `tool` and shows
   the notice in the preview panel.
6. Ctrl+click a link to `run.sh`. It opens in an editor as text.
7. Right-click the `./tool` link and choose **Open Program**. The program runs.
8. Turn **Open unsupported files in the OS** off and repeat step 2. Same result: reveal and one notice.

### Negative cases
- No follow of a link to `tool`, from any panel, starts it. Only **Open Program** runs it.
- A file with execute permission but a `.txt` name still counts as a program: Ctrl+click reveals it, if the editor
  refuses it as binary.

## MT-02: Ask before opening a file in the OS

Covers: FR-001a, FR-001b, FR-001c
Paths: `packages/ui/src/renderer/links/open-unsupported-in-os.ts`, `packages/ui/src/renderer/link-prompt/**`, `packages/ui/src/main/link-prompt.ts`, `packages/ui/src/main/link-prompt-seam.ts`, `packages/ui/src/renderer/explorer/file-tree.tsx`, `packages/ui/src/renderer/explorer/context-menu-items.ts`, `packages/core/src/config/settings-metadata.ts`, `packages/core/src/config/app-settings.ts`

### Steps
1. Setup: a project holding a file throng cannot open, such as a `.docx` or `.odt`. In Preferences, turn **Open
   unsupported files in the OS** on and **Ask before opening a file in the OS** on.
2. Double-click the file in File Explorer. The link prompt opens, names the file, and offers **Open in the OS**,
   **Cancel** and a button that shows the setting in Preferences. Nothing opens yet.
3. Press Esc. Nothing opens.
4. Select the file and press Enter, then confirm. The OS opens it in its default application.
5. Open the file from Quick Open, then drop it from the OS file manager onto a panel. Each route shows the same prompt
   first.
6. In the prompt, click the Preferences button. Preferences opens with **Ask before opening a file in the OS**
   revealed in the Confirmations group.
7. Turn that setting off. Double-click the file. The OS opens it with no prompt.
8. Turn it back on. Right-click the file and choose **Open in OS Default Program**. The OS opens it with no prompt.

### Negative cases
- Cancel, Esc or closing the prompt opens nothing.
- With the ask setting off, a Ctrl+click on a link to a program file still only reveals it (MT-01).

## MT-03: A link to an application bundle reveals the bundle (macOS)

Covers: FR-004, SC-001
Paths: `packages/platform-macos/src/macos-file-info.ts`, `packages/platform-macos/src/macos-simple-services.ts`, `packages/core/src/links/executable.ts`, `packages/ui/src/main/file-link-resolver.ts`, `packages/ui/src/renderer/explorer/context-menu-items.ts`

### Steps
1. Setup: a project holding a copy of an application bundle, such as `Calculator.app`, and a Markdown file that links
   to it and to `/Applications/Calculator.app`.
2. Ctrl+click each link in the editor. Finder opens with the bundle selected in its parent folder. The editor panel
   shows the not-run notice. Calculator does not start.
3. Right-click the bundle in File Explorer and choose **Open in OS Explorer**. Finder shows the bundle selected.
   Calculator does not start.
4. Ctrl+click a link to a missing file inside `/Applications/Calculator.app/`. Finder reveals the bundle. Calculator
   does not start.

### Negative cases
- No link or reveal starts the application.

## MT-04: A link to another machine asks first

Covers: FR-005, FR-005a, FR-006, FR-007, FR-011, FR-012, SC-003, SC-005
Paths: `packages/core/src/links/host-locality.ts`, `packages/core/src/abstractions/host-locality.ts`, `packages/platform-node/src/node-host-locality.ts`, `packages/platform-windows/src/windows-host-locality.ts`, `packages/platform-macos/src/macos-host-locality.ts`, `packages/core/src/links/sanitise.ts`, `packages/core/src/links/protocol-uri.ts`, `packages/ui/src/main/link-ipc.ts`, `packages/ui/src/main/link-prompt.ts`, `packages/ui/src/renderer/link-prompt/**`, `packages/ui/src/renderer/links/**`

### Steps
1. Setup: a text file holding a `file://` link to a path on another computer on your network, by its host name, and
   one `file://localhost/` link to a file in the project.
2. Ctrl+click the other-machine link. The link prompt opens and shows the full address with the host name.
3. Choose **Cancel**. Nothing opens.
4. Ctrl+click it again and press Esc, then again and close the prompt. Nothing opens either time.
5. Right-click the link. The menu opens at once; the rows that need to look at the target show disabled.
6. Ctrl+click it and choose **Open**. throng follows the link as it would a local one of the same kind.
7. Ctrl+click the `localhost` link. It opens with no prompt.
8. If you have a project on a network share: Ctrl+click a link to another file on that share. It opens with no prompt.
9. Ctrl+click an ordinary web link. The prompt shows the address exactly as written in the file.

### Negative cases
- The prompt never appears for a link to this machine.
- Cancel, Esc and close open nothing.

## MT-05: Where a terminal starts

Covers: FR-008, FR-009, FR-010, SC-004
Paths: `packages/core/src/terminal/directory-report.ts`, `packages/core/src/terminal/start-directory.ts`, `packages/core/src/terminal/flavour.ts`, `packages/core/src/terminal/flavour-record.ts`, `packages/ui/src/renderer/terminal/directory-report.ts`, `packages/ui/src/renderer/terminal/use-terminal.ts`, `packages/daemon/src/terminal-service.ts`

### Steps
1. Open a bash terminal with shell integration on. `cd` into a subfolder of the project. Quit and restart throng. The
   terminal starts in that subfolder.
2. `cd /tmp` in the same terminal. Quit and restart throng. The terminal starts at the project root, and no notice
   says a folder vanished.
3. Open a terminal of a flavour that has shell integration off. `cd` into a subfolder. Quit and restart throng. The
   terminal starts where it started before, not in that subfolder.
4. In the bash terminal, `cat` a text file that contains folder paths. The panel's directory, shown in its title or
   status bar, does not change.

### Negative cases
- No notice about a missing start folder appears when the remembered folder lies outside the project.

## MT-06: Confirm the programs throng may start

Covers: FR-014, FR-014a, FR-014b, FR-014b1, FR-014b2, FR-014b3, FR-014c, FR-014d, FR-014f, FR-014g, FR-014h, FR-014i, FR-014j, FR-014k, FR-014l, FR-014m, FR-014n, FR-014o, FR-014p, FR-014q, FR-014r, FR-014s, FR-014t, FR-015, FR-016, SC-006, SC-062
Paths: `packages/core/src/config/external-programs.ts`, `packages/core/src/config/program-paths.ts`, `packages/core/src/config/program-notice.ts`, `packages/core/src/projects/launch-folder.ts`, `packages/platform-node/src/program-detection.ts`, `packages/platform-linux/src/linux-program-detection.ts`, `packages/platform-macos/src/macos-program-detection.ts`, `packages/platform-windows/src/windows-program-detection.ts`, `packages/platform-node/src/posix/posix-shell-detection.ts`, `packages/platform-windows/src/windows-shell-detection.ts`, `packages/daemon/src/external-program-resolver.ts`, `packages/ui/src/main/external-programs-service.ts`, `packages/ui/src/main/external-programs-ipc.ts`, `packages/ui/src/main/shell-detection-service.ts`, `packages/ui/src/renderer/external-programs/**`, `packages/ui/src/renderer/preferences/external-programs-editor.tsx`, `packages/platform-node/src/git-ignore-oracle.ts`

### Steps
1. Start this build for the first time (an upgrade from an earlier build counts). One dialog, **Confirm the programs
   throng may start**, lists each helper program and shell with its detected path and what throng uses it for.
2. Press Esc, click outside the dialog, and look for a close button. The dialog stays; it has none.
3. Click **Confirm**. throng finishes opening. In Preferences, **External programs** shows every path as the dialog
   showed it, each in a system folder.
4. Quit and restart. The dialog does not appear.
5. In Preferences, change the `git` path to a file that does not exist. Open a project. One notice names git, says
   the explorer will not dim ignored files, and has a button that shows the setting. Ignored files show undimmed.
6. Click that button. Preferences opens on the `git` path.
7. Clear the `git` path. The explorer shows that dimming ignored files is off, with a link to the setting.
8. Set the path back to the real git. Ignored files dim again. Restart; the path stays as you set it.
9. Open a project folder from a shell started in that folder (`throng .`). It opens, the explorer lists it, and a
   terminal starts in it. Preferences still lists the same program paths.
10. In Preferences, **External programs**, click **Reset / show program dialog at startup**. No setting changes.
    Restart throng. The dialog appears and lists every program with its stored path.
11. Read the dialog's opening. It says "Thank you for choosing throng!", then that throng runs other programs in the
    background and has auto-detected the paths below, and asks you to confirm, change or deny each one.
12. Make the window 1920 pixels wide. The groups fill the dialog in three columns, terminals together. Narrow the
    window: the columns stack into two, then one, and every path stays readable.
13. Each entry reads "Without it, ..." as one sentence, for example "Without it, PowerShell terminals cannot start."
14. Hover each icon beside an entry. A popover names it: Browse, Clear, Restore the detected path, Deny.
15. Check the colours: a program whose path exists is green with a tick; click Clear on one and it turns orange with a
    warning triangle. Click Restore the detected path: the detected path is back and the entry is green again.
16. Click Deny on a program with a path. It turns red with a stop circle and its path stays in place. Click Allow; it
    returns to green.
17. Press F1 with focus in a path box, then on an icon. Each time the guide opens on the section about this dialog,
    and the dialog stays open.
18. Click **I'll do this later**. The dialog closes. Open a terminal: it says its shell is not set, with a link.
    Restart throng: the dialog appears again. Press Esc: it closes the same way.
19. Restart, deny one program, then Confirm. Restart again: the dialog does not appear. Reach a feature that relies
    on the denied program, such as the explorer's dimming of ignored files for git. A card says it is off, with a
    cog button and a dismiss button. No notice says the program is missing.
20. Click the cog: the program dialog opens, showing the denied program with its path kept. Close it with **I'll do
    this later**. Click the card's dismiss button: the card goes. Restart: the card is back.
21. Open Preferences, **External programs**. It is one entry that opens the program dialog, with no inline path
    boxes. Allow the denied program there and Confirm. The feature works again and the card is gone.
22. Change the theme in Preferences, then open the program dialog from Preferences. The green, orange and red follow
    the new theme's colours.

### Negative cases
- throng never changes a path you set or cleared.
- With a missing path, throng shows one notice, not one per use.

## MT-07: Two accounts on one machine each get their own throng

Covers: FR-026, FR-027, FR-029, FR-031, SC-011, SC-012, SC-014
Paths: `packages/platform-node/src/posix/**`, `packages/platform-node/src/node-user-context.ts`, `packages/core/src/abstractions/user-context.ts`, `packages/daemon/src/ipc-server.ts`, `packages/ui/src/main/daemon-client.ts`, `packages/ui/src/main/daemon-lifecycle.ts`, `packages/ui/src/main/daemon-peer-gate.ts`, `packages/ui/src/main/instance-guard.ts`, `packages/ui/src/renderer/statusbar/daemon-indicator.tsx`

### Steps
1. Setup: a second local account, added in the system's Users settings.
2. Sign in as the second account and start throng. Open a terminal and type a line. Switch user back to your own
   account without signing out.
3. Start throng. It opens, its terminals work, and the second account's terminal is not listed anywhere.
4. Quit both, then repeat in the other order. Both start and both terminals work.

### Negative cases
- Neither account sees the other's projects, terminals or output.
- No notice tells you to remove a folder.

## MT-08: Paste, drop and clipboard in a terminal

Covers: FR-042, FR-043, FR-044, FR-045, FR-046, FR-047, FR-048, FR-049, FR-050, FR-051, FR-055, FR-056, SC-020, SC-021, SC-023
Paths: `packages/core/src/terminal/bracketed-paste.ts`, `packages/core/src/terminal/drop-paths.ts`, `packages/ui/src/renderer/terminal/**`, `packages/core/src/config/settings-metadata.ts`, `packages/core/src/config/app-settings.ts`, `packages/ui/src/renderer/confirm-dialog.tsx`

### Steps
1. Copy two lines of text, each a harmless command such as `echo one` and `echo two`.
2. At a bash prompt, press Ctrl+V. Both lines sit on the command line; nothing runs. Press Ctrl+C.
3. Repeat with Shift+Insert, then with the terminal menu's **Paste**. Nothing runs before Enter.
4. Run `bind 'set enable-bracketed-paste off'` in that terminal and paste again. A dialog shows the text with
   **Change in Preferences**, **Cancel** (focused) and **Paste**. Nothing reaches the terminal yet.
5. Press Esc. Nothing reaches the terminal. Paste again and click **Cancel**. Nothing reaches it.
6. Paste again and click **Paste**. The text reaches the terminal once, as copied, and focus returns to the terminal.
7. Paste again and click **Change in Preferences**. Preferences opens with **Ask before a multi-line paste** revealed.
   Turn it off and paste again. The text goes with no dialog.
8. Paste a single line. It goes with no dialog.
9. Drop a file named `report final.txt` from the OS file manager onto the terminal. The line gains the path in double
   quotes, then a space, cursor after it. Nothing runs.
10. Drop files whose names hold quotes, a dollar sign and other punctuation. Each lands on the line as one argument
    naming that file, or nothing lands and one notice says the name cannot be inserted. Nothing runs.
11. In a terminal, use a program that copies to the system clipboard through the terminal (for example nvim with
    OSC 52 clipboard). Then copy different text from an editor. Switch to another tab and back, and to another project
    and back. Paste in the editor. You get the editor text.

### Negative cases
- No paste or drop runs a command before you press Enter.
- Returning to a terminal never changes the clipboard.

## MT-09: Long lines and heavy output keep the window responsive

Covers: FR-053, FR-145, FR-146, FR-147, SC-022, SC-057
Paths: `packages/core/src/links/detect.ts`, `packages/core/src/terminal/kitty-keyboard.ts`, `packages/daemon/src/keyboard-snapshot.ts`, `packages/ui/src/renderer/terminal/keyboard-mode-store.ts`, `packages/ui/src/renderer/terminal/use-terminal.ts`

### Steps
1. Setup: a minified JavaScript or JSON file with one line of 100,000 characters or more, and a large log file of a
   few MB.
2. Open the long-line file in an editor. It draws at once. Click on the long line and type. Each character appears
   at once.
3. Open its Markdown preview, if it is Markdown, or paste the line into a Markdown file and preview it. The preview
   draws without a stall.
4. In one terminal, `cat` the large log file. While it prints, type in a second terminal in another tab or window.
   Echo stays prompt.
5. `cat` the long-line file in a terminal, then scroll and resize the panel. The terminal keeps taking input.
6. In ordinary text, Ctrl+hover a web link, an email address and a path in brackets. Each underlines with the same
   edges as before.

### Negative cases
- No window freezes while any of this draws.

## MT-10: Large files in previews

Covers: FR-057, FR-058, FR-059, FR-060, FR-061, FR-062, FR-063, FR-064, FR-069, FR-070, SC-024, SC-025, SC-026, SC-027, SC-028
Paths: `packages/ui/src/renderer/preview/providers/spreadsheet/**`, `packages/ui/src/renderer/preview/providers/markdown/**`, `packages/ui/src/renderer/preview/providers/pdf/**`, `packages/ui/src/renderer/preview/diagram/**`, `packages/ui/src/renderer/preview/task-toggle.ts`, `packages/core/src/preview/task-toggle.ts`, `packages/core/src/config/css-colour.ts`, `packages/core/src/config/theme.ts`, `packages/core/src/config/tint-colours.ts`, `packages/ui/src/renderer/theme.css`

### Steps
1. Open a large workbook (tens of thousands of rows) in a Spreadsheet preview. The grid appears, or one inline notice
   names the cell limit. The window keeps answering clicks and scrolling.
2. Open another large workbook and close the panel before it finishes loading. The resource monitor shows the
   window's CPU settle at once.
3. Open a Markdown file of a few MB in its preview. It renders in a few seconds; edit the source and the preview
   follows.
4. In a Markdown file with a task list, tick a checkbox in the preview. The box ticks at once and the source line
   changes.
5. Open a large-format PDF (a poster or drawing) and zoom to 800%. Pages paint, perhaps softer at the highest zoom.
   The window keeps answering.
6. Open a 400-page PDF and step from the first page to the last. Scroll back to an early page. It shows a spinner,
   then repaints at the same size. The resource monitor shows the window's memory stay level.
7. Open a large SVG in a preview and choose **Copy Image**. Paste into an image editor. The image arrives within a
   second.
8. In a Markdown file, embed a Mermaid file by a path that points outside the project. The preview shows the
   outside-project notice, whether or not that file exists.
9. In a custom theme's JSON tab, set a colour token to a word that is not a colour. Every window draws that token with
   its default colour.

### Negative cases
- No preview crashes its window or holds it unresponsive.
- An outside-project embed never shows that file's content.

## MT-11: Edits in CSV and Markdown previews land where you aimed

Covers: FR-065, FR-066, FR-067, FR-068, SC-029, SC-030
Paths: `packages/ui/src/renderer/preview/providers/csv/**`, `packages/core/src/csv/text-fingerprint.ts`, `packages/ui/src/main/csv-grid-service.ts`, `packages/ui/src/renderer/preview/task-toggle.ts`, `packages/core/src/preview/task-toggle.ts`, `packages/ui/src/main/drawn-task-lines.ts`, `packages/ui/src/main/task-toggle-service.ts`, `packages/ui/src/renderer/preview/open-in-editor.ts`

### Steps
1. Open a CSV of 50,000 rows in the CSV Preview Editor. Delete a row, then at once type into a cell of the next row
   and press Enter. The value lands in the row you see, or one notice refuses the edit. No other row changes.
2. Widen column B. Insert a column to the left of column A. The widened column, now C, keeps its width; the new
   column has the default width.
3. Restart throng. The same widths come back on the same columns.
4. Delete a column to the left of the widened one, then undo. The width moves with its column both times.
5. In a Markdown file, write a task `- [ ] Approve release`, and the same line again inside an HTML comment. In the
   preview, tick the visible checkbox. The visible line changes; the line in the comment stays unticked.
6. Open a large file in a standalone preview. Double-click **Open in Editor**. Exactly one editor opens beside the
   preview, and the preview becomes its child.

### Negative cases
- No edit or toggle lands on a row, column or line you did not choose.

## MT-12: Installer keeps PATH and handles awkward folder names (Windows)

Covers: FR-017, FR-020, FR-021, FR-022, SC-008, SC-009
Paths: `packaging/installer.nsh`, `packages/core/src/config/msi-project.ts`, `packages/ui/src/main/restart-installed-copy.ts`, `packages/platform-windows/src/windows-elevation.ts`

### Steps
1. Setup: in **Edit environment variables for your account**, add a PATH entry `%JAVA_HOME%\bin` and note the full
   PATH text. Do the same in the system variables.
2. Install throng with **Add to PATH** on, per-user. Open the variables dialog. PATH holds every entry as before plus
   throng's one entry; `%JAVA_HOME%\bin` is unchanged.
3. Change JAVA_HOME and open a new terminal. `java -version` follows the new JAVA_HOME.
4. Uninstall. PATH matches the text you noted.
5. Repeat steps 2 to 4 with a machine-wide install, checking the system PATH.
6. Save the MSI in a folder whose name holds a dollar sign, a backtick and a single quote. Run it, choose all users,
   accept the administrator prompt. The install proceeds.
7. With throng running from such a folder, start an upgrade. The installer names the running copy as in use.
8. Run the MSI, choose all users and decline the administrator prompt. The wizard stays open, says why, and returns
   to the scope choice.

### Negative cases
- No PATH entry other than throng's changes text or loses variable expansion.

## MT-13: Undo of a paste or drop

Covers: FR-080, FR-081, FR-082, FR-083, FR-083a, FR-084, FR-085, SC-035
Paths: `packages/ui/src/main/transfer-service.ts`, `packages/ui/src/main/files-service.ts`, `packages/core/src/explorer/transfer-contract.ts`, `packages/core/src/fileop-undo/undo-stack.ts`, `packages/platform-linux/src/linux-trash.ts`, `packages/platform-macos/src/macos-trash.ts`, `packages/platform-windows/src/recycle-bin-restore.ts`, `packages/ui/src/renderer/explorer/**`

### Steps
1. Drag a folder of three text files from the OS file manager into a project. Open one copied file, edit it and save.
2. Click File Explorer and press Ctrl+Z. Nothing changes on disk. One error notice names the edited file, says it
   changed since the paste, and says the paste can no longer be undone.
3. Press Ctrl+Z again. throng undoes the entry below it, not the paste.
4. Paste a folder into the project and add a new file inside it. Press Ctrl+Z. Nothing changes; the notice names the
   folder.
5. Paste a folder and press Ctrl+Z without changing it. The copies vanish from the project and appear in the Trash.
6. Paste a file over an existing one and choose **Replace**. Press Ctrl+Z. The pasted copy goes to the Trash and the
   original returns.
7. Paste a file over an existing one with **Replace** again. Empty the Trash. Press Ctrl+Z. The pasted copy stays.
   The notice says the original can no longer be recovered.

### Negative cases
- No undo deletes a copy for good.
- A refused undo changes no file.

## MT-14: Undo of a delete

Covers: FR-086, FR-087, FR-089, SC-036
Paths: `packages/ui/src/main/files-service.ts`, `packages/ui/src/renderer/explorer/delete-outcome.ts`, `packages/core/src/fileop-undo/undo-stack.ts`, `packages/platform-linux/src/linux-trash.ts`, `packages/platform-macos/src/macos-trash.ts`

### Steps
1. Setup: two files `a.txt` and `b.txt` in a project folder, and `c.txt` in a subfolder you made read-only in the OS
   file manager's permissions. Set a manual language on `a.txt` from the status bar.
2. Select all three in File Explorer and press Delete. One notice names `c.txt` as not deleted. `a.txt` and `b.txt`
   go to the Trash.
3. Press Ctrl+Z. `a.txt` and `b.txt` return to their paths. No earlier operation is undone.
4. Open `a.txt`. The status bar shows the detected language, not the manual one.
5. Delete a file and press Ctrl+Z. It returns from the Trash.

### Negative cases
- Ctrl+Z after a partly failed delete never undoes an older operation.

## MT-15: Undo of a delete in a non-English display language (Windows)

Covers: FR-088, SC-036
Paths: `packages/platform-windows/src/recycle-bin-restore.ts`, `packages/ui/src/main/files-service.ts`

### Steps
1. Set the Windows display language to German, sign out and back in.
2. Delete a file from File Explorer and press Ctrl+Z. The file returns to its path.
3. Paste a file over an existing one with **Replace**, then press Ctrl+Z. The original returns.
4. Repeat steps 2 and 3 in French.

### Negative cases
- No notice says the item cannot be found in the Recycle Bin.

## MT-16: Copies and saves keep permissions and stay in the project

Covers: FR-013, FR-090, FR-090a, FR-091, FR-092, FR-093, FR-094, FR-095, SC-005, SC-037, SC-038
Paths: `packages/ui/src/main/atomic-file-replace.ts`, `packages/ui/src/main/node-file-system.ts`, `packages/platform-node/src/node-protection-copy.ts`, `packages/platform-windows/src/windows-protection-copy.ts`, `packages/ui/src/main/transfer-service.ts`, `packages/ui/src/main/files-service.ts`, `packages/ui/src/main/linked-ancestors.ts`, `packages/ui/src/main/os-drag.ts`, `packages/ui/src/renderer/explorer/os-drag-notice.ts`

### Steps
1. Setup: in a project, a script with execute permission and a notes file readable by you only, both set in the OS
   file manager's Properties, Permissions tab.
2. Open the notes file, edit it and save. Its permissions in the file manager are unchanged.
3. Copy and paste the script into another folder. The copy is still executable. Copy and paste the notes file. The
   copy is still readable by you only.
4. Cut the script and paste it onto another drive (a USB stick), then move it back with **Keep both**. Each result is
   executable and keeps the original's modified time.
5. In the project, create a link `shared` to a folder outside the project, using the file manager's **Make Link**.
   Paste a folder named `shared` into the project root. The clash prompt lists `shared` as one item. Choose
   **Replace**. The link is gone and the pasted folder is in its place. The outside folder is unchanged.
6. Create a link in the project to a file outside it. Drag that row out of throng onto the desktop. Nothing is
   dropped; one notice names the item that lies outside the project.
7. Drag an ordinary project file out onto the desktop. A copy lands there.

### Negative cases
- No paste or drop changes anything outside the project folder.
- A drag of several rows, one of them outside the project, hands over none of them.

## MT-17: Per-file settings survive an offline drive

Covers: FR-032, SC-015
Paths: `packages/daemon/src/document-service.ts`, `packages/persistence/src/**`

### Steps
1. Open a project that lives on a USB stick. Set a manual language on one file and widen a column in a CSV preview.
2. Quit throng and unplug the stick. Start throng, wait a minute, then quit.
3. Plug the stick in and start throng. The file keeps its manual language and the CSV column keeps its width.
4. Delete the file with the manual language from the stick and restart. The CSV width stays.

### Negative cases
- An unplugged drive never clears the project's stored settings.

## MT-18: One document per real file, and edit commands

Covers: FR-099, FR-100, FR-101, FR-102, FR-103, FR-104, FR-105, FR-106, SC-040, SC-041, SC-042
Paths: `packages/ui/src/main/real-file-key.ts`, `packages/ui/src/main/editor-coordinator.ts`, `packages/ui/src/main/editor-service.ts`, `packages/ui/src/main/document-authority.ts`, `packages/core/src/editor/document-sync.ts`, `packages/ui/src/renderer/editor/**`, `packages/ui/src/renderer/state/document-client.ts`

### Steps
1. Setup: a project with `AGENTS.md` and `CLAUDE.md` as a link to it, made with **Make Link** in the file manager.
2. Open `AGENTS.md`, then open `CLAUDE.md` from File Explorer. throng focuses the `AGENTS.md` editor; no second
   editor opens.
3. With the editor clean, change the file in another program. The editor reloads. Type in the editor without saving,
   then change the file outside again. The changed-on-disk notice appears.
4. Mirror the editor into a sub-workspace window. Set the language to Go in one window. Both windows show Go. Press
   Tab in each. Both insert the same indentation.
5. In an empty file mirrored into two windows, paste indented text in one window, then open the second view. Tab
   inserts the same indentation in both.
6. Paste a large block, type a character at once, then press Ctrl+Z. The character goes first. Ctrl+Y brings it back.
7. Put the caret on a line and press Ctrl+X twice quickly. Two lines go. Paste: you get the second line.

### Negative cases
- A save through either name never writes older text over the other.

## MT-19: Closing throng or logging out keeps the last edit

Covers: FR-110, FR-111, FR-112, SC-044
Paths: `packages/ui/src/main/exit-flush.ts`, `packages/ui/src/main/session-end.ts`, `packages/ui/src/main/main.ts`, `packages/ui/src/main/window-manager.ts`

### Steps
1. Type a line in an unsaved editor and press Alt+F4 at once. Start throng. The line is there and the tab shows
   unsaved.
2. Repeat with the window's close button, and with **Quit** from the menu.
3. Move and resize the window, change a split, leave an editor with unsaved text and a terminal with an attention
   mark. Log out of the desktop with throng open.
4. The logout goes ahead with no question from throng. Log in and start throng. Window size, position, layout, the
   unsaved text and the attention mark come back.

### Negative cases
- throng never blocks or delays a logout with a question.

## MT-20: Destroy a tab or a sub-workspace

Covers: FR-113, FR-114, FR-115, FR-116, FR-117, FR-118, FR-119, FR-120, FR-121, FR-122, FR-123, SC-045, SC-046
Paths: `packages/ui/src/renderer/workspace/**`, `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/daemon/src/subworkspace-service.ts`, `packages/daemon/src/terminal-service.ts`, `packages/daemon/src/owned-shell-ledger.ts`, `packages/core/src/workspace/sub-workspace.ts`

### Steps
1. Setup: in a second tab, a terminal running a dev server on a port, and an editor with unsaved text. Sync the
   terminal panel into a sub-workspace and open its window.
2. Destroy the tab. A save prompt names the unsaved file before any destroy confirmation. Choose **Cancel**. Nothing
   changes.
3. Destroy the tab again, choose **Discard**. The confirmation warns that the panel leaves the sub-workspace and names
   it. Confirm. The server stops, its port is free (the page no longer loads in a browser), and the panel vanishes
   from the sub-workspace window.
4. If that was the sub-workspace's only panel, the sub-workspace is gone from the Sub-workspaces panel.
5. Set the Destroy Tab confirmation level to none. Destroy a tab holding an unsaved editor. The save prompt still
   appears.
6. Open a file in two tabs and leave it unsaved. Destroy one tab. No save prompt mentions it; the other tab keeps it.
7. With several tabs holding unsaved editors, use **Destroy Other Tabs**. One prompt names every unsaved file.
8. In a sub-workspace window holding a cloned project terminal and its own terminal, destroy the tab. The project
   terminal keeps running in the project; the owned one ends.
9. Give a sub-workspace its own running terminal and an unsaved editor. Close its window. Choose **Destroy** on its
   row in the Sub-workspaces panel. The save prompt names the file. Confirm. The terminal's process ends. Repeat with
   its window open.
10. Restart throng. No destroyed panel reappears.

### Negative cases
- Cancel at the save prompt leaves every tab, panel, terminal and document unchanged.
- No destroyed terminal leaves a process running in the resource monitor.

## MT-21: Save All and auto-save reach hidden editors

Covers: FR-107, FR-108, FR-109, SC-043
Paths: `packages/ui/src/renderer/editor/editor-save-all.ts`, `packages/ui/src/renderer/editor/save-all-notice.ts`, `packages/ui/src/renderer/editor/use-editor.ts`, `packages/ui/src/renderer/state/document-client.ts`

### Steps
1. Edit a file in one tab. Switch to a second tab and edit another. Press Ctrl+Shift+S. Both files save; both unsaved
   dots clear.
2. Set the Save All scope to all projects. Leave an edit unsaved in another project and run Save All. That file saves
   too.
3. Make a file read-only in the OS file manager, edit it in throng, and run Save All. One notice names that editor;
   the rest save.
4. Turn auto-save on. Type in a file and switch tab at once. Wait a few seconds and return. The tab shows clean and the
   file on disk holds the edit.
5. Repeat step 4, but drag the panel to another split, then again hiding it with Focus Mode. Each time the edit
   reaches disk.

### Negative cases
- Save All never skips an editor without naming it.

## MT-22: Sub-workspace windows and window position

Covers: FR-124, FR-125, FR-126, FR-127, FR-128, SC-047, SC-048, SC-049
Paths: `packages/ui/src/main/subworkspace-open.ts`, `packages/ui/src/main/window-manager.ts`, `packages/ui/src/main/window-raise.ts`, `packages/ui/src/main/electron-display-info.ts`, `packages/core/src/abstractions/display-info.ts`, `packages/core/src/display/static-display-info.ts`, `packages/ui/src/renderer/workspace/detach-context.tsx`, `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/explorer/properties-dialog.tsx`, `packages/ui/src/main/properties-listeners.ts`

### Steps
1. Double-click a closed sub-workspace's Open control quickly. One window opens and comes to the front.
2. Open it again. The same window comes forward.
3. Close the main window. Every sub-workspace window closes and throng exits.
4. With two monitors: move a window so its title bar sits on the second monitor, quit, unplug that monitor and start
   throng. The whole title bar, window controls included, lands on the remaining monitor.
5. Repeat step 4 but leave throng running when you unplug, then launch throng again. The window comes forward with its
   whole title bar on screen.
6. Place a window with its title bar on screen and its lower part off the bottom edge. Restart. The window stays where
   it was.
7. Tear a tab off into a sub-workspace. Back in the main window, press another tab, move it a little and release
   inside the window. The tab is selected; no sub-workspace appears.
8. Open and close the Properties dialog on a large folder 20 times. Each opens and closes normally. Close the window
   while a size calculation runs; the calculation stops.

### Negative cases
- A sub-workspace never has two windows.

## MT-23: Drop several files on an editor

Covers: FR-129, FR-130, FR-131, SC-050
Paths: `packages/ui/src/renderer/editor/drop-target.tsx`, `packages/ui/src/renderer/editor/open-dropped-files.ts`, `packages/ui/src/renderer/editor/editor-open.tsx`

### Steps
1. Select three files in the OS file manager and drop them on a clean editor panel. The panel shows the first; the
   second and third open in new editor panels in the same tab, in order. Back in the target panel goes to the file it
   had before.
2. Open one of the three elsewhere first, then drop all three. throng focuses the existing editor for that one and
   opens the others.
3. Drop three files, one of which the panel cannot take. One notice names it; the other two open.
4. Type in the editor without saving and drop three files on it. One unsaved-changes prompt names the editor and the
   first file. Whatever you choose, the second and third open.
5. Repeat step 4 and choose **Cancel opening**. The editor keeps its unsaved text.

### Negative cases
- A multi-file drop never shows more than one unsaved-changes prompt.

## MT-24: Theme switching and Revert in Preferences

Covers: FR-132, FR-133, FR-134, SC-051
Paths: `packages/ui/src/renderer/preferences/themes-tab.tsx`, `packages/ui/src/renderer/preferences/preferences-app.tsx`, `packages/ui/src/renderer/config/**`, `packages/ui/src/main/config-write-ipc.ts`, `packages/ui/src/main/config-store.ts`

### Steps
1. Setup: a custom theme B with its own colours. Theme A is active.
2. Open Preferences, Themes. Pick B. The theme Revert is disabled and no row shows as changed.
3. Click **Revert All Preferences** and confirm. A is active again. Open B's JSON tab: it holds its own colours.
4. Pick B again and at once edit one token. B's JSON shows that one change on B's own colours, none of A's.
5. Click the theme Revert and confirm. B's JSON returns to what it held when Preferences opened.

### Negative cases
- Switching themes never writes one theme's colours into another's file.

## MT-25: Key Bindings reset and Notifications Revert

Covers: FR-135, FR-136, FR-137, SC-052
Paths: `packages/ui/src/renderer/preferences/keybindings-tab.tsx`, `packages/ui/src/renderer/preferences/binding-reset-gate.ts`, `packages/ui/src/renderer/preferences/settings-tab.tsx`, `packages/ui/src/renderer/preferences/form-controls.tsx`

### Steps
1. Rebind two actions, A and B. Reset A, then at once remove a chord from B. A shows its shipped chord; B lost only
   that chord. Reopen Preferences; both stay that way.
2. Click **Reset to Defaults** and at once edit one binding. Every other binding shows its shipped chord.
3. Setup: error Toast and Panel both off. Open Preferences, turn both on. Click the error row's Revert. throng asks
   whether error notices should stop showing. Decline. Both stay on.
4. Setup: warning Toast and Panel both off. Open Preferences, turn Toast on. Click the warning row's Revert. throng
   asks once.

### Negative cases
- A reset is never undone by the next edit.

## MT-26: A built-in theme file with a syntax error survives an upgrade

Covers: FR-138, SC-053
Paths: `packages/ui/src/main/shipped-defaults-service.ts`, `packages/core/src/config/shipped-defaults.ts`

### Steps
1. On the previous release, edit a built-in theme's JSON in a text editor and leave a stray comma. throng draws that
   theme with its defaults.
2. Install this build and start it. Open the theme file in a text editor. Your text is still there, comma included.
3. Remove the comma and save. Your colours come back.
4. Break the file again and choose **Restore All Themes to Default**. The theme returns to its shipped values.

### Negative cases
- The upgrade never replaces a theme file it cannot read.

## MT-27: A custom theme's link underline on hover

Covers: FR-139, FR-140, SC-054
Paths: `packages/core/src/config/theme.ts`, `packages/core/src/config/shipped-defaults.ts`, `packages/ui/src/renderer/theme.css`

### Steps
1. Create a custom theme that sets only its accent, red. Activate it.
2. In a terminal and an editor, look at a link. Its dashed underline is faint red. Point at it. The solid underline
   is red at full strength.
3. Set the theme's resting link underline to green and leave the hover underline unset. Point at a link. The hover
   underline is green at full strength.
4. Delete the hover underline on the theme's JSON tab. Point at a link. It follows the theme's own link colour.
5. Activate a built-in theme. Link underlines draw in its shipped colours.

### Negative cases
- A custom theme's hover underline is never throng's default blue.

## MT-28: Replace in Files writes only the chosen match

Covers: FR-141, FR-142, FR-143, FR-144, SC-055, SC-056
Paths: `packages/core/src/search/replace-model.ts`, `packages/ui/src/main/replace-commit-service.ts`, `packages/ui/src/renderer/find-in-files/**`

### Steps
1. In a file holding `foo` twice, run Find in Files for `foo`, turn Replace on and type `food`.
2. In the file's editor, retype the first `foo` as `bar`. Click Replace on the first row. throng refuses it as gone.
   The second `foo` is unchanged and its row still pending.
3. Close the editor. Change the file in another program so the second `foo` is gone. Commit its row. throng writes
   nothing to the file.
4. Run Replace All on a search where one row's match has gone. The outcome lists every row as written or refused.
5. In a file holding `foo foo foo`, replace the first with `longer-text`. Double-click the third row. The editor
   selects the third `foo`. Double-click the first row. The editor selects `longer-text`.

### Negative cases
- A refused row never changes another occurrence.

## MT-29: Open a drive root as a project (Windows)

Covers: FR-024, FR-025, SC-010
Paths: `packages/platform-windows/src/windows-file-manager-registration.ts`, `packages/core/src/projects/launch-folder.ts`, `packages/ui/src/main/instance-guard.ts`

### Steps
1. Install throng with the file-manager item, per-user. Plug in a USB stick.
2. With throng closed, open the stick in Windows Explorer, right-click the background and choose **Open as throng
   project**. throng opens the drive root as a project.
3. With throng running, right-click the drive in This PC and choose the same item. The running throng opens the drive
   root; no second instance starts.
4. Repeat with a machine-wide install.

### Negative cases
- No error about an invalid path appears.

## MT-30: Hover popovers open where they fit

Covers: #757
Paths: `packages/ui/src/renderer/common/**`, `packages/ui/src/renderer/notifications/place-popover.tsx`, `packages/ui/src/renderer/sidebar/project-row-popover.tsx`

### Steps
1. Open Preferences and narrow the window until a row's icon sits near the right edge. Hover the icon. The popover
   opens below and to the left of it, at full width.
2. Scroll so an icon near the right edge sits near the bottom of the window. Hover it. The popover opens above and to
   the left.
3. Hover an icon near the bottom left. The popover opens above and to the right.
4. Hover an icon with room all round. The popover opens below and to the right.
5. Shrink the window until no popover could fit anywhere around an icon, then hover it. No popover shows.

### Negative cases
- No popover is ever squashed against an edge or cut off.
