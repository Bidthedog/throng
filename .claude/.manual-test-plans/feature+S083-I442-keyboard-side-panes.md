# Manual test plan: keyboard review, Phase 2a (side panes)

Spec: `specs/083-keyboard-review/spec.md`

| ID | Title | Status | Signed off at | Date | Reason |
|---|---|---|---|---|---|
| MT-01 | Projects pane and back | untested | | | |
| MT-02 | File Explorer and back | untested | | | |
| MT-03 | Quick Open and back | untested | | | |
| MT-04 | Find in Files and back | untested | | | |
| MT-05 | Tab stays in a panel | untested | | | |
| MT-06 | No popovers while moving by keyboard | untested | | | |
| MT-07 | The sub-workspaces list from the keyboard | untested | | | |
| MT-08 | A sub-workspace's own menu | untested | | | |
| MT-09 | A row's buttons from the keyboard | untested | | | |
| MT-10 | Escape closes a colour picker | untested | | | |
| MT-11 | The File Explorer toolbar from the keyboard | untested | | | |
| MT-12 | The right pane's order and notifications from the keyboard | untested | | | |
| MT-13 | Each pane header and the toolbar is one Tab stop, drawn selected | untested | | | |
| MT-14 | One hover colour for every destroy, delete and remove | untested | | | |
| MT-15 | Empty panes say so, centred, with a (?) | untested | | | |
| MT-16 | The Notifications cog opens its settings | untested | | | |
| MT-17 | Tab walks the window, section by section | untested | | | |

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
3. Each ends in a small raised (?), never alone on a line, and the line spacing is even. Narrow the left pane until the Sub-workspaces message wraps: the (?) stays beside the last word.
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

Covers: FR-037
Paths: `packages/ui/src/renderer/common/app-sections.ts`, `packages/ui/src/renderer/common/tab-groups.ts`, `packages/ui/src/renderer/app.tsx`, `packages/ui/src/renderer/workspace/tab-group.tsx`, `packages/ui/src/renderer/workspace/panel-placeholder.tsx`, `packages/ui/src/renderer/workspace/panel-frame.ts`, `packages/ui/src/renderer/keybindings/window-dispatcher.tsx`, `packages/ui/src/renderer/statusbar/status-bar.tsx`, `packages/ui/src/renderer/title-bar/title-bar.tsx`, `packages/ui/src/renderer/theme.css`, `packages/core/src/config/keybindings.ts`

### Steps
1. On Windows, open a project with two tabs, one holding two panels side by side and one a terminal. Focus **Hide** in the Projects header.
2. Press **Tab** thirteen times. Focus visits, in order: the project list, the Sub-workspaces header, the sub-workspace list, the tab strip, the active panel, the File Explorer header, its toolbar, the file tree, the Notifications header, the notification list, the status bar, the window controls, and back to the Projects header. Each draws its own highlight and no other does. **Shift+Tab** walks the ring backwards.
3. Tab to the tab strip. **Left** and **Right** move between the tabs and then the strip's buttons, never onto a tab's ✕. Press **Enter** on another tab: it opens, and focus stays on its tab.
4. Tab to the workspace body. The active panel's border is highlighted. Press the arrow keys alone: nothing moves. Press **Ctrl+Shift+Alt+Right** and **Left**: the highlight moves between the two panels, and focus stays off their content.
5. Press **Enter** on a panel. Focus goes into it. On the terminal's tab, **Tab** completes at the prompt.
6. From inside the terminal, press **Ctrl+Shift+Alt+S**. Focus goes to the File Explorer header. Press **Ctrl+Shift+Alt+A**: back to the panel's frame.
7. Hide the left pane and Tab round. The ring skips the project and sub-workspace lists, stopping on the pane's Show button.
8. Repeat steps 1 to 7 on Linux. Same result each time.

### Negative cases
- Landing on a section never opens anything or moves focus by itself: a project is not opened, a terminal does not take focus.
- A click on a section's control draws no keyboard highlight.
