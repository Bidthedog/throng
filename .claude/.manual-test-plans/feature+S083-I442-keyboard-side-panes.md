# Manual test plan: keyboard review, Phase 2a (side panes)

Spec: `specs/083-keyboard-review/spec.md`

| ID | Title | Status | Signed off at | Date | Reason |
|---|---|---|---|---|---|
| MT-01 | Projects pane and back | signed off | 353929920027 | 2026-12-05 | |
| MT-02 | File Explorer and back | needs retest | 353929920027 | 2026-12-05 | c33a5f25e touched packages/ui/src/renderer/explorer/empty-drag-image.ts |
| MT-03 | Quick Open and back | signed off | 353929920027 | 2026-12-05 | |
| MT-04 | Find in Files and back | signed off | 353929920027 | 2026-12-05 | |
| MT-05 | Tab stays in a panel | signed off | 353929920027 | 2026-12-05 | |
| MT-06 | No popovers while moving by keyboard | signed off | 353929920027 | 2026-12-05 | |
| MT-07 | The sub-workspaces list from the keyboard | signed off | 353929920027 | 2026-12-05 | |
| MT-08 | A sub-workspace's own menu | signed off | 353929920027 | 2026-12-05 | |
| MT-09 | A row's buttons from the keyboard | signed off | 353929920027 | 2026-12-05 | |
| MT-10 | Escape closes a colour picker | needs retest | 353929920027 | 2026-12-05 | 87b7396e0 touched packages/ui/src/renderer/common/colour-picker.tsx |
| MT-11 | The File Explorer toolbar from the keyboard | signed off | 353929920027 | 2026-12-05 | |
| MT-12 | The right pane's order and notifications from the keyboard | signed off | 353929920027 | 2026-12-05 | |
| MT-13 | Each pane header and the toolbar is one Tab stop, drawn selected | signed off | 353929920027 | 2026-12-05 | |
| MT-14 | One hover colour for every destroy, delete and remove | signed off | 353929920027 | 2026-12-05 | |
| MT-15 | Empty panes say so, centred, with a (?) | signed off | 353929920027 | 2026-12-05 | |
| MT-16 | The Notifications cog opens its settings | signed off | 353929920027 | 2026-12-05 | |
| MT-17 | Tab walks the window, section by section | signed off | 353929920027 | 2026-12-05 | |
| MT-18 | A File Explorer popover names a link's target, and shows over a cut-off name | signed off | 353929920027 | 2026-12-05 | |
| MT-19 | One highlight colour for the keyboard; section boxes fit their panes | signed off | 353929920027 | 2026-12-05 | |
| MT-20 | Properties' Show in file manager sits in its header | signed off | 353929920027 | 2026-12-05 | |
| MT-21 | Category headers fold with Left and Right; hiding a pane by keyboard focuses Show | signed off | 353929920027 | 2026-12-05 | |
| MT-22 | Esc closes Preferences and focus returns to what opened it | signed off | 353929920027 | 2026-12-05 | |
| MT-23 | Keyboard focus after naming, destroying, removing, picking a colour, switching project and showing a pane | needs retest | 353929920027 | 2026-12-05 | 87b7396e0 touched packages/ui/src/renderer/common/colour-picker.tsx |
| MT-24 | Focus Mode button keeps focus; rows stay ringed on their buttons; swatch ring stands clear | signed off | 353929920027 | 2026-12-05 | |
| MT-25 | Left and Right wrap round inside a group | signed off | 353929920027 | 2026-12-05 | |
| MT-26 | Cancelling an Add, File Explorer toolbar actions and returning to a group keep focus where you were | signed off | 353929920027 | 2026-12-05 | |
| MT-27 | Find in File Explorer on a link to the project's own folder | signed off | 353929920027 | 2026-12-05 | |
| MT-28 | The keyboard highlight box draws above the tab strip's tabs and the status bar | signed off | 353929920027 | 2026-12-05 | |
| MT-29 | File Explorer toolbar: Right after Quick Open, Esc from Find in Files, Delete twice | signed off | 353929920027 | 2026-12-05 | |
| MT-30 | Keyboard rings and section boxes are thin with rounded corners | signed off | 353929920027 | 2026-12-05 | |
| MT-31 | Choosing from the tab list and Quick Open by keyboard puts focus in the right place | signed off | 353929920027 | 2026-12-05 | |
| MT-32 | Mouse-selected frames match the keyboard ring: 1px, rounded | signed off | 353929920027 | 2026-12-05 | |
| MT-33 | Left and Right move between a dialog's buttons, with a clear ring | signed off | 353929920027 | 2026-12-05 | |
| MT-34 | Drop targets, the active tab and panel flashes are 1px and rounded | signed off | 353929920027 | 2026-12-05 | |
| MT-35 | Esc in Find in Files opened from the toolbar returns to its button | signed off | 353929920027 | 2026-12-05 | |
| MT-36 | Enter on a file selects its panel; Enter again goes in | signed off | 353929920027 | 2026-12-05 | |
| MT-37 | Shift+F10 after Esc opens the same row's menu | signed off | 353929920027 | 2026-12-05 | |
| MT-38 | Esc from a project's edit form returns to its Edit button | signed off | 353929920027 | 2026-12-05 | |
| MT-39 | Blank panel form: Enter moves on, and it starts on a type | signed off | 353929920027 | 2026-12-05 | |
| MT-40 | Ctrl+Shift+Alt+Z selects the panel from its content | signed off | 353929920027 | 2026-12-05 | |
| MT-41 | Blank panel form offers Find in Files and every preview | signed off | 353929920027 | 2026-12-05 | |
| MT-42 | Copy on a notice or banner shows Copied to clipboard | signed off | 353929920027 | 2026-12-05 | |
| MT-43 | Esc on any dialog returns focus to where it was opened | signed off | 353929920027 | 2026-12-05 | |
| MT-44 | Panel levels: app level and panel level | signed off | 353929920027 | 2026-12-05 | |

## MT-01: Projects pane and back

Covers: FR-010
Paths: `packages/ui/src/renderer/sidebar`, `packages/ui/src/renderer/panes`

### Steps
1. On Windows, click into a terminal and press **Ctrl+Shift+Alt+B**. The Projects pane's active row has the focus ring.
2. Press **Ctrl+Shift+Alt+N**. The caret is back in the terminal, and typing reaches the shell.
3. Click into an editor and repeat steps 1 and 2. The caret returns to the editor.
4. Hide the Projects pane, then press **Ctrl+Shift+Alt+B**. The pane reappears with its active row focused.
5. Repeat steps 1 to 4 on Linux. Same result each time.

### Negative cases
- After step 1, the terminal's prompt shows no character from the chord.

## MT-02: File Explorer and back

Covers: FR-010
Paths: `packages/ui/src/renderer/explorer`, `packages/ui/src/renderer/panes`

### Steps
1. On Windows, click into an editor and press **Ctrl+Shift+Alt+M**. The File Explorer tree has the focus, and **F2** starts renaming the highlighted entry.
2. Press **Escape** to cancel the rename, then **Ctrl+Shift+Alt+N**. The caret is back in the editor.
3. Hide the File Explorer, then press **Ctrl+Shift+Alt+M**. It reappears with the tree focused.
4. From the File Explorer, press **Ctrl+Shift+Alt+B**. Focus moves to the Projects pane; **Ctrl+Shift+Alt+M** moves it back.
5. Repeat steps 1 to 4 on Linux. Same result each time.

## MT-03: Quick Open and back

Covers: FR-010
Paths: `packages/ui/src/renderer/navigate`, `packages/ui/src/renderer/common/picker.tsx`

### Steps
1. On Windows, click into a terminal and press **Ctrl+Shift+T**. Quick Open opens with the caret in its query field.
2. Press **Escape**. Quick Open closes and the caret is back in the terminal.
3. Click a row in the File Explorer, then repeat steps 1 and 2. Focus returns to that row.
4. Repeat steps 1 to 3 on Linux. Same result each time.

## MT-04: Find in Files and back

Covers: FR-010, FR-018
Paths: `packages/ui/src/renderer/find-in-files`

### Steps
1. On Windows, select a word in an editor and press **Ctrl+Shift+F**. Find in Files opens with that word in its search input, selected.
2. Press **Escape**. The caret is back in the editor, at the selection.
3. Click into a terminal and press **Ctrl+Shift+F**, then **Escape**. The caret is back in the terminal, and typing reaches the shell.
4. Press **Ctrl+Shift+H**, then **Escape** with the caret in the replacement box. The caret goes back to where you pressed **Ctrl+Shift+H**.
5. Repeat steps 1 to 4 on Linux. Same result each time.

### Negative cases
- Open Find in Files from an editor with **Ctrl+Shift+F**, destroy that editor panel, then click into Find in Files' search box and press **Escape**. Nothing happens, and no error appears.

## MT-05: Tab stays in a panel

Covers: FR-017, FR-021
Paths: `packages/ui/src/renderer/common/panel-tab-stop.ts`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`, `packages/ui/src/renderer/notifications/notifications-panel.tsx`

### Steps
1. On Windows, click into Find in Files' search box and press **Tab** repeatedly. Focus walks through the panel's controls, including its header, then wraps to the first one; it never reaches another panel or the tab strip.
2. Press **Shift+Tab** repeatedly. Focus walks the same controls backwards and wraps the other way.
3. Click into Find in Files' search box and press **Shift+Tab**. The panel's **X** is focused.
4. Repeat steps 1 to 3 on Linux. Same result each time.

### Negative cases
- No **Tab** or **Shift+Tab** ever lands on a panel's title bar itself, or on an empty area with no visible control.
- In an editor, **Tab** still indents and **Shift+Tab** outdents.
- In a terminal, **Tab** still completes at the shell prompt.

## MT-06: No popovers while moving by keyboard

Covers: FR-019, FR-022
Paths: `packages/ui/src/renderer/common/hover-popup.ts`, `packages/ui/src/renderer/common/title-tooltips.tsx`, `packages/ui/src/renderer/sidebar/project-row-popover.tsx`, `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/explorer/tree-node.tsx`, `packages/ui/src/renderer/attention/holder-marks.tsx`

### Steps
1. On Windows, rest the mouse over the project list, click a project, then press **Down** and **Up** several times without touching the mouse. No popover or tooltip appears over the projects, the tabs or the File Explorer, however long you wait.
2. Press **Ctrl+Shift+Alt+PageDown** to switch project with the mouse still resting over a tab. No tab popover appears.
3. Nudge the mouse. Popovers come back: resting on a project or a tab shows its popover again.
4. Mark a panel for attention so a project and its category header show the mark. Arrow onto that project, then onto the header. No attention popover appears on either.
5. Rest the mouse on either mark. Its attention popover opens; **Escape** closes it.
6. Repeat steps 1 to 5 on Linux. Same result each time.

### Negative cases
- Over a Markdown link in a preview, holding **Ctrl** still changes its tooltip to the follow hint.

## MT-07: The sub-workspaces list from the keyboard

Covers: FR-020
Paths: `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. With at least three sub-workspaces, click the Sub-workspaces **+** button, close the name box with **Escape**, then press **Tab**. The first sub-workspace shows the same focus outline a focused project row does.
2. Press **Down**, **End** and **Home**. The outline moves to the next row, the last and the first.
3. Press **Enter**. The highlighted sub-workspace opens in its window.
4. Tab away and back. The outline returns to the row you last moved to.
5. Repeat steps 1 to 4 on Linux. Same result each time.

### Negative cases
- **Tab** never stops on a row's swatch, Open or Destroy button.

## MT-08: A sub-workspace's own menu

Covers: FR-023
Paths: `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/sidebar/subworkspace-menu.ts`

### Steps
1. On Windows, right-click a sub-workspace in the Sub-workspaces panel. The menu offers **Rename**, **Change Colour**, **Open** (showing **Enter**) and **Destroy**, and no **Minimise**.
2. Choose **Rename**. The name box opens on that row; type a name and press **Enter**.
3. Right-click it again and choose **Change Colour**. The colour picker opens beside its swatch; pick a colour.
4. Right-click it and choose **Open**. Its window opens.
5. Right-click it and choose **Destroy**. The destroy confirmation appears; **Cancel** leaves it in place.
6. Right-click the panel's header and the empty space below the list. No menu opens.
7. Repeat steps 1 to 6 on Linux. Same result each time.

### Negative cases
- Minimise and restore still work from the header's button.

## MT-09: A row's buttons from the keyboard

Covers: FR-024
Paths: `packages/ui/src/renderer/common/row-controls.ts`, `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. On Windows, **Tab** into the project list without touching the mouse. The highlighted project shows its **Edit** and **Remove** buttons straight away.
2. Press **Right**. **Edit** has the focus ring; **Right** again moves it to **Remove**.
3. Press **Left** twice. The ring is back on the project row. Press **Right**, then **Escape**: back on the row.
4. Press **Right**, then **Down**. The next project is highlighted, with its buttons showing.
5. Press **Right** until **Remove** is focused and press **Enter**. The remove confirmation appears; cancel it.
6. **Tab** on into the sub-workspaces list. The highlighted sub-workspace shows its buttons; **Right** walks its swatch, **Open** and **Destroy**, and **Enter** on the swatch opens its colour picker.
7. Repeat steps 1 to 6 on Linux. Same result each time.

### Negative cases
- Clicking a project with the mouse does not leave its buttons showing once the pointer moves away.

## MT-10: Escape closes a colour picker

Covers: FR-025
Paths: `packages/ui/src/renderer/common/colour-picker.tsx`

### Steps
1. On Windows, click a sub-workspace's swatch, then press **Escape**. The picker closes and the swatch keeps focus.
2. Open the New project form, click its colour, press **Escape**. The picker closes and the form stays open; a second **Escape** closes the form.
3. In Preferences › Themes, open a colour setting's picker and press **Escape**. The picker closes; Preferences stays open.
4. In a diagram preview's backdrop settings, open a colour picker and press **Escape**. The picker closes; the settings stay open.
5. Put that diagram preview in Focus Mode (**Shift+Alt+Enter**) and repeat step 4. The picker closes and Focus Mode stays.
6. Repeat steps 1 to 5 on Linux. Same result each time.

## MT-11: The File Explorer toolbar from the keyboard

Covers: FR-026
Paths: `packages/ui/src/renderer/explorer/file-tree.tsx`, `packages/ui/src/renderer/explorer/toolbar.tsx`

### Steps
1. On Windows, open a folder in the File Explorer and click a file in it, so it is selected.
2. Press **Shift+Tab** to reach the File Explorer's toolbar, then **Left** or **Right** until **Collapse all** has the focus ring. Press **Enter**. The tree collapses; no file opens.
3. Select a folder, **Shift+Tab** to the toolbar, move to **New folder** with **Left** or **Right**, and press **Enter**. A new folder's name box appears in that folder, as a click on New folder does.
4. Repeat with **Space** instead of **Enter** on **Collapse all**. Same result.
5. Back in the tree, press **Enter** on a file. It opens.
6. Repeat steps 1 to 5 on Linux. Same result each time.

## MT-12: The right pane's order and notifications from the keyboard

Covers: FR-027, FR-028, FR-029, FR-037
Paths: `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/panes/file-explorer-pane.tsx`, `packages/ui/src/renderer/notifications/notifications-panel.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. On Windows, with a project open, focus **Project settings** in the File Explorer header and press **Right**. Focus goes to **Hide File Explorer**. **Tab** goes to the toolbar's **Expand**, and **Right** to **Collapse all**. The Hide button is drawn where it always was.
2. Hide and show the File Explorer. The button stays in the same place in both states.
3. With no notifications, look at **Dismiss all**. It is greyed out, and hovering it shows no highlight.
4. With two or more notifications in the panel, **Tab** into the list: the first notification is focused, and **Down** goes to the second, not to the first one's buttons. **Tab** leaves the list for the status bar.
5. On a focused notification, press **Right**. Its first button has the focus ring; **Right** and **Left** walk its buttons, **Left** from the first and **Escape** return to the notification.
6. With a notification's **Dismiss** focused, press **Enter**. That notification goes.
7. Repeat steps 1 to 6 on Linux. Same result each time.

## MT-13: Each pane header and the toolbar is one Tab stop, drawn selected

Covers: FR-030, FR-032, FR-033, FR-037
Paths: `packages/ui/src/renderer/common/tab-groups.ts`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/panes/file-explorer-pane.tsx`, `packages/ui/src/renderer/explorer/toolbar.tsx`, `packages/ui/src/renderer/notifications/notifications-panel.tsx`, `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/panes/panes.css`

### Steps
1. On Windows, with a project open, click **Project settings**, then press **Tab**. Focus goes to the toolbar's first button, not to Hide File Explorer.
2. **Tab** again. Focus goes into the file tree. **Tab** again: the Notifications header's first button, the cog; **Right** moves along its buttons, skipping a greyed-out **Dismiss all**.
3. **Shift+Tab** back to the File Explorer header, on **Project settings**. **Right** moves to Hide File Explorer and stops there; **Tab** goes to the toolbar, where **Right**, **Home** and **End** walk its buttons.
4. Move to **Collapse all**, **Tab** away and **Shift+Tab** back to the toolbar. Focus returns to **Collapse all**.
5. Tab round to the Projects header. **Left** and **Right** move between **Hide** and **New project**. **Tab** goes to the project list, and **Tab** again to the Sub-workspaces header, whose **Right** moves to its **Minimise** button.
6. While the keyboard is in a header or the toolbar (steps 1 to 5), that one is drawn with a border in the highlight colour, the header and the toolbar each on their own. Click a header button with the mouse: no border.
7. With no project open, press **Ctrl+Shift+Alt+M**. The File Explorer takes the active outline, and no line is drawn under its toolbar.
8. Repeat steps 1 to 7 on Linux. Same result each time.

## MT-14: One hover colour for every destroy, delete and remove

Covers: FR-031, FR-034
Paths: `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/common/destructive.ts`, `packages/ui/src/renderer/common/icon-button.tsx`, `packages/ui/src/renderer/workspace/context-menu.tsx`, `packages/ui/src/renderer/explorer/toolbar.tsx`, `packages/ui/src/renderer/project-settings/project-settings-dialog.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. On Windows, rest the pointer on each of these. Each turns the same red as File Explorer's Delete: a project's **Remove**, a sub-workspace's **Destroy**, a tab's ✕, a panel's ✕ (titled Destroy panel), and in Project settings the ✕ beside a hidden path.
2. In Preferences, rest on a key binding's **Remove** and on a custom theme's **Delete**. Both turn red.
3. Right-click a project, a category, a sub-workspace, a file in File Explorer, a tab and a panel header. On **Remove**, **Delete Category**, **Destroy**, **Delete**, **Destroy Tab** and **Destroy Panel**, the row's icon turns red under the pointer, and when you reach the row with the arrow keys.
4. Rest on the editor status strip's language reset ✕, and on **Close Panel** in a synced panel's menu. Neither turns red.
5. Put a panel in Focus Mode and rest on its ✕, which is disabled there. It stays as it is.
6. With two tabs open, rest on a tab's ✕ for a few seconds. It stays red, and only its **Destroy Tab** title shows, never the tab popover. Move onto the tab's name: the tab popover appears. Move back onto the ✕: the popover goes.
7. Repeat steps 1 to 6 on Linux. Same result each time.

## MT-15: Empty panes say so, centred, with a (?)

Covers: FR-035
Paths: `packages/ui/src/renderer/common/pane-empty.tsx`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/panes/file-explorer-pane.tsx`, `packages/ui/src/renderer/notifications/notifications-panel.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. On Windows, start throng with no projects (or remove them all) and dismiss every notification. Each of Projects, Sub-workspaces, the Workspace pane, File Explorer and Notifications shows its message centred across and down its area, in the same muted colour.
2. Read each message: Projects "No projects created. Choose “New project” above to start.", Sub-workspaces "No sub-workspaces. Choose “New sub-workspace” or tear off a tab or panel from the main window to create one.", Workspace "Open a project to see its workspace here.", File Explorer "Open a project to see its files here.", Notifications "You have no notifications yet!".
3. Each ends in a (?) inline with its last word, covering no text on the line above, and the line spacing is even. Narrow the left pane until the Sub-workspaces message wraps: the (?) stays beside the last word.
4. Click each (?). Help opens at that pane's section: Add a project, Create and name a sub-workspace, Understand panes, tabs and panels, Browse your project's files, Read and act on notifications.
5. Repeat steps 1 to 4 on Linux. Same result each time.

## MT-16: The Notifications cog opens its settings

Covers: FR-036
Paths: `packages/ui/src/renderer/notifications/notifications-panel.tsx`, `packages/ui/src/renderer/notifications/open-notification-settings.ts`, `packages/ui/src/renderer/notifications/limit-warning.tsx`

### Steps
1. On Windows, find the cog at the left of the Notifications panel's buttons. Its hover title reads **Notification settings**.
2. Click it. Preferences opens on Settings with **Notifications** unfolded and its heading at the very top of the view.
3. Scroll Preferences elsewhere and leave it open, then click the cog again. It returns to the Notifications heading.
4. Repeat steps 1 to 3 on Linux. Same result each time.

## MT-17: Tab walks the window, section by section

Covers: FR-037, FR-038
Paths: `packages/ui/src/renderer/common/app-sections.ts`, `packages/ui/src/renderer/common/tab-groups.ts`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`, `packages/ui/src/renderer/workspace/panel-frame.ts`, `packages/ui/src/renderer/workspace/tab-focus-hold.ts`, `packages/ui/src/renderer/editor/use-editor.ts`, `packages/ui/src/renderer/terminal/use-terminal.ts`, `packages/ui/src/renderer/keybindings/window-dispatcher.tsx`, `packages/ui/src/renderer/statusbar/status-bar.tsx`, `packages/ui/src/renderer/title-bar/title-bar.tsx`, `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/panes/panes.css`, `packages/ui/src/renderer/explorer/toolbar.tsx`, `packages/ui/src/renderer/panes/file-explorer-pane.tsx`, `packages/ui/src/renderer/common/setting-toggle-button.tsx`, `packages/core/src/config/keybindings.ts`

### Steps
1. On Windows, open a project with two tabs, one holding two panels side by side and one a terminal. Focus **Hide** in the Projects header.
2. Press **Tab** thirteen times. Focus visits, in order: the project list, the Sub-workspaces header, the sub-workspace list, the tab strip, the active panel, the File Explorer header, its toolbar, the file tree, the Notifications header, the notification list, the status bar, the window controls, and back to the Projects header. Each draws its own highlight and no other box shows: no frame round a whole side panel. **Shift+Tab** walks the ring backwards.
3. Tab to the tab strip. **Left** and **Right** move between the tabs and then the strip's buttons, never onto a tab's ✕. Press **Enter** on another tab: it opens, and focus stays on its tab, the editor or terminal tab included. Click a tab instead: focus goes into its panel.
4. Tab to the workspace body. The active panel's border is highlighted. Press the arrow keys alone: nothing moves. Press **Ctrl+Shift+Alt+Right** and **Left**: the highlight moves between the two panels, and focus stays off their content.
5. Press **Enter** on a panel. Focus goes into it. On the terminal's tab, **Tab** completes at the prompt.
6. From inside the terminal, press **Ctrl+Shift+Alt+S**. Focus goes to the File Explorer header. Press **Ctrl+Shift+Alt+A**: back to the panel's frame.
7. Hide the left pane and Tab round. The ring skips the project and sub-workspace lists, stopping on the pane's Show button.
8. Close every project. Each File Explorer toolbar button is greyed out, Follow the active file included, and its hover title says no project is open. Tab goes from the File Explorer header straight to the empty-pane message.
9. Repeat steps 1 to 8 on Linux. Same result each time.

### Negative cases
- Landing on a section never opens anything or moves focus by itself: a project is not opened, a terminal does not take focus.
- A click on a section's control draws no keyboard highlight.

## MT-18: A File Explorer popover names a link's target, and shows over a cut-off name

Covers: #803
Paths: `packages/ui/src/main/node-file-system.ts`, `packages/core/src/explorer/node.ts`, `packages/ui/src/renderer/explorer/use-explorer-data.ts`, `packages/ui/src/renderer/explorer/tree-node.tsx`, `packages/ui/src/renderer/explorer/path-popover.tsx`, `packages/ui/src/renderer/common/use-anchored-position.ts`, `packages/ui/src/renderer/theme.css`

### Steps
1. On Windows, in a project, make a link to a folder outside it (`mklink /J docs-link C:\some\folder`) and a link to a file. Rest the pointer on each in the File Explorer. Under the link's own path, the popover reads **Links to** and the full target path.
2. Delete the link's target, refresh, and rest on the link again. The popover shows the path the link still names.
3. Rest on an ordinary file. Its popover has no **Links to** line.
4. Create a file with a name far longer than the File Explorer is wide, so the tree scrolls sideways. Rest on it: the popover appears, no wider than about 400 pixels, with the path wrapped onto several lines.
5. Repeat steps 1 to 4 on Linux, making the links with `ln -s`. Same result each time.

## MT-19: One highlight colour for the keyboard; section boxes fit their panes

Covers: FR-039
Paths: `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/notifications/notifications.css`, `packages/ui/src/renderer/explorer/explorer.css`, `packages/ui/src/renderer/common/colour-picker.css`, `packages/ui/src/renderer/common/notification.css`, `packages/ui/src/renderer/common/panel-failure-banner.css`, `packages/ui/src/renderer/preferences/preferences.css`, `packages/ui/src/renderer/common/input-modality.ts`

### Steps
1. On Windows, switch to the Debian theme. Open a project and Tab round the window, pressing **Left** and **Right** in each header, the toolbar, the tab strip and the window controls. Every focused button, tab and row is ringed in the theme's highlight colour; none shows a white ring.
2. Tab to the project list. Its box frames the whole pane below the Projects header, with no gap under the last row, and runs unbroken over the active project's row. Click a file in File Explorer, then Tab to the tree: its box runs unbroken over the selected row.
3. Close every project and show the File Explorer. Tab to the File Explorer's empty message, then the Notifications' empty message. Each box sits whole inside its pane: the File Explorer's stops above the Notifications header, and the Notifications box's bottom edge shows above the status bar. Each message stays centred.
4. Click any button with the mouse, then press **Tab** once. The section focus lands in draws its box straight away.
5. In Preferences, Tab to a section heading and a slider. Each is ringed in the same highlight colour.
6. Repeat steps 1 to 5 on Linux. Same result each time.

## MT-20: Properties' Show in file manager sits in its header

Covers: FR-040
Paths: `packages/ui/src/renderer/common/modal.tsx`, `packages/ui/src/renderer/common/modal.css`, `packages/ui/src/renderer/explorer/properties-dialog.tsx`

### Steps
1. On Windows, right-click a file in File Explorer and choose **Properties**. The header reads, left to right: the title, the (?), **Show in file manager**, then the ✕. The button is no longer below the details.
2. Press **Show in file manager**. The OS file manager opens on the file.
3. Select two files and open **Properties**. **Show in file manager** is greyed out, and its hover says to select one item.
4. Repeat steps 1 to 3 on Linux. Same result each time.

## MT-21: Category headers fold with Left and Right; hiding a pane by keyboard focuses Show

Covers: FR-041
Paths: `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/panes/use-focus-show-after-hide.ts`

### Steps
1. On Windows, with a project in a category of its own, Tab to the project list and arrow to that category's header. Press **Left**: it folds. Press **Left** again: nothing changes. Press **Right**: it unfolds; **Right** again changes nothing.
2. Arrow to the default category's header and press **Left** and **Right**: nothing happens and focus stays on it.
3. Tab to the Projects header, press **Left** to reach Hide and press **Enter**. The pane collapses and its Show button is focused, ringed in the highlight colour. Press **Enter**: the pane comes back.
4. Press **Ctrl+Shift+Alt+K**. The File Explorer collapses and its Show button is focused and ringed.
5. Click the Projects pane's Hide button with the mouse. The pane collapses; no ring appears on its Show button.
6. Repeat steps 1 to 5 on Linux. Same result each time.

## MT-22: Esc closes Preferences and focus returns to what opened it

Covers: FR-042
Paths: `packages/ui/src/renderer/preferences/preferences-app.tsx`, `packages/ui/src/renderer/preferences/preferences-panel-host.tsx`

### Steps
1. On Windows (Preferences opens as its own window), Tab to the Notifications header and press **Enter** on its cog. Preferences opens. Press **Esc**: it closes, and the cog is focused and ringed, the Notifications header highlighted.
2. Tab to the window controls, press **Enter** on the cog, choose **Settings** with the arrows and **Enter**. Press **Esc** in Preferences: it closes, and the title bar's cog is focused, ringed and highlighted.
3. Open Preferences, go to the JSON tab and make the document invalid. Press **Esc**: Preferences stays open and says why.
4. On Linux under Wayland (Preferences opens inside the main window), repeat steps 1 to 3. Same result.
5. Press **Ctrl+,** from inside an editor, then **Esc**: Preferences closes and the caret is back in the editor.

## MT-23: Keyboard focus after naming, destroying, removing, picking a colour, switching project and showing a pane

Covers: FR-043, FR-044, FR-045, FR-046, FR-047
Paths: `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/sidebar/projects-panel-commands.ts`, `packages/ui/src/renderer/common/colour-picker.tsx`, `packages/ui/src/renderer/workspace/side-pane-actions.ts`, `packages/ui/src/renderer/panes/use-focus-pane-toggle.ts`, `packages/ui/src/renderer/app.tsx`

### Steps
1. Tab to the Sub-workspaces header and press **Enter** on **+**. Type a name and press **Enter**: no window opens, the row shows the name, and **+** is focused and ringed. Do it again with the mouse: the same.
2. Arrow to a sub-workspace row, press **Shift+F10**, choose **Rename**, type and press **Enter**: the row is focused and ringed. Repeat with **Esc**: the name stays and the row is focused.
3. On a row press **Right** to its swatch and **Enter** to open the picker. Press **Enter**: the picker closes and the swatch is ringed. Open it again, type `zzz` in the hex box and press **Enter**: the picker stays open with the box outlined.
4. With three sub-workspaces, **Right** to the middle one's Destroy, **Enter**, and confirm twice with **Enter**: the row below it is focused and ringed. Destroy the last row the same way: the row above is focused.
5. Remove a project from the keyboard (**Shift+F10**, Remove, confirm twice): the project below it is focused and ringed.
6. Click into a panel, then press **Ctrl+Shift+Alt+PageDown**: the next project opens and its row in the project list is focused and ringed. Hide the Projects pane and press it again: the pane shows, with the new project's row focused.
7. Tab to the File Explorer's Hide button and press **Enter**: Show is ringed. Press **Enter**: the pane is back and Hide is ringed. Do the same with **Ctrl+Shift+Alt+J**.

## MT-24: Focus Mode button keeps focus; rows stay ringed on their buttons; swatch ring stands clear

Covers: FR-048, FR-049, FR-050
Paths: `packages/ui/src/renderer/workspace/focus-hold.ts`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`, `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/notifications/notifications.css`

### Steps
1. Reach a panel's Focus Mode button from the keyboard and press **Enter**: the panel fills the tab and the button stays focused and ringed. Press **Enter** again: the panel goes back and the button is still ringed. Try it on an editor and on a terminal panel.
2. On a project row press **Right**: Edit is ringed and the row keeps its ring. **Right** again to Remove: same.
3. On a sub-workspace row press **Right**: the swatch is ringed with a clear gap between the ring and the colour, and the row keeps its ring. **Right** to Open and Destroy: the row keeps its ring.
4. With a notification showing, Tab to it and press **Right**: its button is ringed and the notification keeps its ring.

## MT-25: Left and Right wrap round inside a group

Covers: FR-051
Paths: `packages/ui/src/renderer/common/tab-groups.ts`

### Steps
1. Tab to the tab strip and press **Right** until the last control: one more **Right** focuses the first tab. **Left** there focuses the last control again.
2. Do the same on the Projects header, the File Explorer toolbar and the window controls: each wraps round.
3. In the project list, **Down** on the last row stays on it.

## MT-26: Cancelling an Add, File Explorer toolbar actions and returning to a group keep focus where you were

Covers: FR-052, FR-053, FR-054, FR-055
Paths: `packages/ui/src/renderer/sidebar/projects-panel.tsx`, `packages/ui/src/renderer/explorer/toolbar.tsx`, `packages/ui/src/renderer/explorer/file-tree.tsx`, `packages/ui/src/renderer/explorer/use-explorer-data.ts`, `packages/ui/src/renderer/common/return-focus-when-done.ts`

### Steps
1. Tab to the Projects header, **Right** to **+**, **Enter**, then **Esc** in the form: the form closes and **+** is ringed. Again with **Cancel**: same.
2. In the File Explorer toolbar, **Enter** on **New folder**, then **Esc**: New folder is ringed. Again, type a name and **Enter**: same.
3. Select a file, then **Enter** on the toolbar's **Delete**: the confirmation lists the file's full path. Press **Enter**: the file goes and Delete is ringed.
4. **Enter** on **Quick Open**, then **Esc**: Quick Open is ringed.
5. In the toolbar press **Right** to Collapse all, **Tab** into the tree, then **Shift+Tab**: Collapse all is ringed again. In the Notifications header press **Right** to Order, **Shift+Tab** into the tree, then **Tab**: Order is ringed again.

## MT-27: Find in File Explorer on a link to the project's own folder

Covers: FR-056
Paths: `packages/ui/src/renderer/links/file-link-menu.ts`, `packages/ui/src/renderer/explorer/file-tree.tsx`

### Steps
1. Open a project whose folder name has spaces (for example `J-2053 - Adecco - Solution Architect`). In a terminal in it, run `pwd` and then `echo "$PWD/"`.
2. Right-click the printed path with the trailing `/`: the menu offers **Find in File Explorer**. Choose it: the File Explorer's root row is selected and focused.
3. Do the same on the path without the trailing `/`: same.
4. Right-click a printed path to a folder outside the project: no Find in File Explorer.

## MT-28: The keyboard highlight box draws above the tab strip's tabs and the status bar

Covers: FR-057
Paths: `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/workspace/tab-group.tsx`

### Steps
1. Press Tab until the workspace tabs are the highlighted section. The box runs unbroken along the bottom, under the tabs, at 100% and at a zoomed window (Ctrl+= twice).
2. Press Tab until the status bar is highlighted. The box is unbroken along its top.

## MT-29: File Explorer toolbar: Right after Quick Open, Esc from Find in Files, Delete twice

Covers: FR-054a
Paths: `packages/ui/src/renderer/common/return-focus-when-done.ts`, `packages/ui/src/renderer/explorer/toolbar.tsx`, `packages/ui/src/renderer/explorer/use-explorer-data.ts`

### Steps
1. Tab to the File Explorer toolbar, put focus on Quick Open and press Enter, then Esc. Focus is back on Quick Open. Press Right once: Find in Files is highlighted.
2. On Find in Files press Enter, then Esc before typing anything. Find in Files is highlighted again; the panel does not take focus.
3. Select a file in the tree, move to Delete and press Enter, then confirm. Press Enter on Delete again: no dialog opens.

## MT-30: Keyboard rings and section boxes are thin with rounded corners

Covers: FR-058
Paths: `packages/ui/src/renderer/theme.css`

### Steps
1. Press Tab through the window: every section box is a 1px line with slightly rounded corners.
2. Press Left and Right in a toolbar and Up and Down in the project list: each focused button and row wears the same thin, rounded ring.
3. Open Preferences and Tab through it, and open a colour picker: the same ring.

## MT-31: Choosing from the tab list and Quick Open by keyboard puts focus in the right place

Covers: FR-059
Paths: `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/workspace/focus-hold.ts`, `packages/ui/src/renderer/navigate/quick-open.tsx`, `packages/ui/src/renderer/common/return-focus-when-done.ts`, `packages/ui/src/renderer/common/picker.tsx`

### Steps
1. Open enough tabs that the strip shows its arrows and **▾**. Tab to the strip, move to **▾** with Right and press Enter. Choose another tab with the arrows and Enter: that tab is active, and **▾** keeps the highlight.
2. In the File Explorer toolbar, press Enter on **Quick Open**, type a file name and press Enter: the file's panel takes focus, and the Quick Open button never shows highlighted on the way.
3. Do it again but press Esc: the Quick Open button is highlighted.

## MT-32: Mouse-selected frames match the keyboard ring: 1px, rounded

Covers: FR-060
Paths: `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/panes/panes.css`, `packages/ui/src/renderer/preview/diagram/diagram.css`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`

### Steps
1. Click into a panel: its frame is a single 1px line in the project's colour, rounded with the panel's corners, the same weight beside the title and the body.
2. Click into the File Explorer, the Projects list and Notifications: each pane's frame is 1px with rounded corners.
3. Switch to another window: the active panel's frame dims and stays 1px. Click a diagram in a preview: its frame is 1px and rounded.

## MT-33: Left and Right move between a dialog's buttons, with a clear ring

Covers: FR-061
Paths: `packages/ui/src/renderer/common/modal.tsx`, `packages/ui/src/renderer/common/modal.css`

### Steps
1. Select a file and press Delete on the File Explorer toolbar. In the dialog, press Left and Right: focus moves between Cancel and Delete, wrapping at the ends, and the focused button has a ring standing clear of it, Delete's red fill included.
2. Open other dialogs (close a project with unsaved changes, New Project's form, Properties, Go to Line): Left and Right move between the buttons in a row; in a text field they move the caret.

## MT-34: Drop targets, the active tab and panel flashes are 1px and rounded

Covers: FR-062
Paths: `packages/ui/src/renderer/theme.css`, `packages/ui/src/renderer/editor/drop-target.css`, `packages/ui/src/renderer/explorer/explorer.css`

### Steps
1. The active tab's top edge is a 1px line.
2. Drag a tab over another tab and over New Tab, a panel over a split zone and an outer edge, a file over a panel and a tree file over a folder: each highlight is 1px, with rounded corners where it draws a box.
3. Open a file from the File Explorer into an existing panel, and start split mode (Ctrl+Shift+Alt+End): the flash and the pulse are 1px.

## MT-35: Esc in Find in Files opened from the toolbar returns to its button

Covers: FR-063
Paths: `packages/ui/src/renderer/find-in-files/find-in-files-origin.ts`, `packages/ui/src/renderer/explorer/toolbar.tsx`

### Steps
1. Tab to the File Explorer toolbar, move to Find in Files and press Enter, then Esc: the Find in Files button is highlighted, and neither the file list nor a panel takes focus on the way.
2. Do it again with the Find in Files panel already open: same.
3. Open Find in Files with its chord from an editor and press Esc: focus returns to the editor.

## MT-36: Enter on a file selects its panel; Enter again goes in

Covers: FR-064
Paths: `packages/ui/src/renderer/workspace/panel-focus.ts`, `packages/ui/src/renderer/explorer/file-tree.tsx`, `packages/ui/src/renderer/editor/editor-open.tsx`, `packages/ui/src/renderer/navigate/quick-open.tsx`

### Steps
1. In the File Explorer, move to a file with the arrows and press Enter: the file opens, and its panel's frame is highlighted, with no caret in the editor.
2. Press Enter: the caret is in the file.
3. Back in the tree, press Enter on a file that is already open: its panel is selected the same way.
4. Choose a file in Quick Open with Enter: its panel is selected the same way.
5. Click a file in the tree: the keyboard stays in the tree, as before.

## MT-37: Shift+F10 after Esc opens the same row's menu

Covers: FR-065
Paths: `packages/ui/src/renderer/explorer/tree-menu-target.ts`, `packages/ui/src/renderer/keybindings/window-dispatcher.tsx`

### Steps
1. In the File Explorer, move to a file with the arrows, press Shift+F10, then Esc, then Shift+F10 again: both menus are the file's (Rename, Delete), not the root folder's.

## MT-38: Esc from a project's edit form returns to its Edit button

Covers: FR-066
Paths: `packages/ui/src/renderer/sidebar/projects-panel.tsx`

### Steps
1. In the project list, move to a project, press Right to its Edit button and press Enter. Press Esc: the form closes, and the Edit button on that row is highlighted, with the row ringed.
2. Do it again, pressing Cancel instead of Esc: same.

## MT-39: Blank panel form: Enter moves on, and it starts on a type

Covers: FR-067
Paths: `packages/ui/src/renderer/panel-type/panel-type-form.tsx`, `packages/ui/src/renderer/workspace/panel-focus.ts`

### Steps
1. Split a panel: the new blank panel's Panel Type shows Terminal, with its inputs, and the list has no "Choose a type" entry.
2. In Shell arguments press Enter: focus moves to Startup command; Enter again moves to the first checkbox, and Enter on each checkbox moves to the next, then to Clear and Confirm.
3. Open an editor, close it (discard if asked): the blank form shows Editor. Close a terminal: it shows Terminal.
4. Choose Editor, then press Clear: the form is back on Terminal.

## MT-40: Ctrl+Shift+Alt+Z selects the panel from its content

Covers: FR-068
Paths: `packages/ui/src/renderer/keybindings/window-dispatcher.tsx`, `packages/core/src/config/keybindings.ts`

### Steps
1. Click into an editor and press Ctrl+Shift+Alt+Z: the caret leaves the editor and the panel's frame is highlighted. Enter puts the caret back.
2. Do the same in a terminal: the terminal shows no "Z" and the panel's frame is highlighted. Enter goes back in.
3. From the File Explorer, press Ctrl+Shift+Alt+Z: the active panel is selected.
4. Preferences → Key Bindings → Navigate lists Select panel with Ctrl+Shift+Alt+Z.

## MT-41: Blank panel form offers Find in Files and every preview

Covers: FR-069, FR-070
Paths: `packages/ui/src/renderer/panel-type/panel-type-form.tsx`, `packages/ui/src/renderer/preview/empty-preview-panel.tsx`, `packages/ui/src/renderer/editor/tree-drop-target.tsx`, `packages/ui/src/renderer/editor/open-router.ts`, `packages/ui/src/renderer/preview/open-preview.ts`, `packages/ui/src/renderer/workspace/panel-body.tsx`, `packages/core/src/panel-type/assignment.ts`

### Steps
1. Split a panel. Panel Type lists Terminal, Editor Panel, Find in Files, then Markdown, Mermaid, CSV, Spreadsheet, Image, SVG, PDF and HTML Preview.
2. Choose Markdown Preview and Confirm: the panel is titled Markdown Preview and shows one centred line naming .md and .markdown files.
3. Drag a .png from the File Explorer onto it: the panel flashes, no notice appears, and it stays empty.
4. Drag a .md file onto it: the panel shows that file's preview.
5. Make another empty Markdown Preview, click it, then open a .md file in the File Explorer (click, or Enter): it opens in that panel, not in the first preview.
6. Choose Find in Files and Confirm: the panel is a Find in Files search.
7. Close a CSV preview so the panel goes blank: Panel Type shows CSV Preview.

### Negative cases
- With the empty Markdown Preview active, open a .ts file from the File Explorer: it opens in an editor as before, and the empty preview stays empty.

## MT-42: Copy on a notice or banner shows Copied to clipboard

Covers: FR-071
Paths: `packages/ui/src/renderer/common/copied-flyout.ts`, `packages/ui/src/renderer/common/copied-flyout.css`, `packages/ui/src/renderer/common/use-copy.ts`, `packages/ui/src/renderer/common/notification.tsx`, `packages/ui/src/renderer/notifications/notifications-panel.tsx`, `packages/ui/src/renderer/common/panel-failure-banner.tsx`

### Steps
1. Raise a notice (for example, rename a file to a name that already exists) and click its Copy: "Copied to clipboard" appears centred above the button, then rises and fades within about a second.
2. In the Notifications panel, move to a notice's Copy with the arrow keys and press Enter: the same.
3. On a panel failure banner, click Copy details: the same.
4. Click Copy on a notice at the very top of the window: the message shows below the button instead, inside the window.

## MT-43: Esc on any dialog returns focus to where it was opened

Covers: FR-072
Paths: `packages/ui/src/renderer/common/modal.tsx`, `packages/ui/src/renderer/common/settled-focus.ts`

### Steps
1. Open a file in an editor. With the keyboard, move to the panel header's Open in OS Default Program and press Enter. Press Esc on the dialog: the header button is focused again, ringed.
2. On the same button, press Shift+F10, choose Open in OS Default Program from the menu, then Esc on the dialog: the header button is focused again.
3. From a File Explorer row, press Shift+F10, choose Delete, then Esc: the row is focused again.

## MT-44: Panel levels: app level and panel level

Covers: FR-073, FR-074
Paths: `packages/ui/src/renderer/common/panel-chrome.ts`, `packages/ui/src/renderer/common/app-sections.ts`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`, `packages/ui/src/renderer/workspace/panel-frame.ts`, `packages/ui/src/renderer/editor/status-strip.tsx`, `packages/ui/src/renderer/preview/preview-status-bar.tsx`, `packages/ui/src/renderer/terminal/terminal-status-bar.tsx`, `packages/ui/src/renderer/keybindings/window-dispatcher.tsx`, `packages/ui/src/renderer/theme.css`

### Steps
1. Click into an editor showing a file and press Ctrl+Shift+Alt+Z: the body alone is boxed (not the title bar or status bar).
2. Press Ctrl+Shift+Alt+Z again: the whole panel is selected. Tab moves on to the File Explorer header; Shift+Tab comes back to the whole panel.
3. Press Enter: the body alone is boxed. Tab: the status bar is boxed and a button ringed. Right and Left move along it and stay in it.
4. Tab: the title bar is boxed; Right and Left stay in it. Tab: back to the body. Shift+Tab goes the other way round. Tab never leaves the panel.
5. On the body press Enter: the caret is in the editor.
6. Repeat in a terminal and in a Markdown preview.
