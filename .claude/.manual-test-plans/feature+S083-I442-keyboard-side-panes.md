# Manual test plan: keyboard review, Phase 2a (side panes)

Spec: `specs/083-keyboard-review/spec.md`

| ID | Title | Status | Signed off at | Date | Reason |
|---|---|---|---|---|---|
| MT-01 | Projects pane and back | untested | | | |
| MT-02 | File Explorer and back | untested | | | |
| MT-03 | Quick Open and back | untested | | | |
| MT-04 | Find in Files and back | untested | | | |
| MT-05 | Tab stays in the panel or pane | untested | | | |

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

## MT-05: Tab stays in the panel or pane

Covers: FR-017
Paths: `packages/ui/src/renderer/common/panel-tab-stop.ts`, `packages/ui/src/renderer/app.tsx`

### Steps
1. On Windows, click into Find in Files' search box and press **Tab** repeatedly. Focus walks through the panel's controls, including its header, then wraps to the first one; it never reaches another panel or the tab strip.
2. Press **Shift+Tab** repeatedly. Focus walks the same controls backwards and wraps the other way.
3. Click a row in the Projects pane and press **Tab** until you pass the last project. Focus moves into the Sub-workspaces section, and past its last control returns to the top of the Projects pane.
4. Click into the File Explorer tree and press **Tab** repeatedly. Focus stays inside the File Explorer pane and wraps.
5. Repeat steps 1 to 4 on Linux. Same result each time.

### Negative cases
- In an editor, **Tab** still indents and **Shift+Tab** outdents.
- In a terminal, **Tab** still completes at the shell prompt.
