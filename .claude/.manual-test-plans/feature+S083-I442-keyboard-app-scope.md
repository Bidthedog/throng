# Manual test plan: keyboard review, Phase 1 (app scope)

Spec: `specs/083-keyboard-review/spec.md`

| ID | Title | Status | Signed off at | Date | Reason |
|---|---|---|---|---|---|
| MT-01 | Open Settings with Ctrl+, | signed off | cf94984914d6 | 2026-12-03 | |
| MT-02 | Window zoom from the main keys on a German layout | signed off | cf94984914d6 | 2026-12-03 | |
| MT-03 | Reset the window zoom from the main row | signed off | cf94984914d6 | 2026-12-03 | |
| MT-04 | The Key Bindings editor shows the new defaults | signed off | cf94984914d6 | 2026-12-03 | |
| MT-05 | An existing install gains the new defaults | signed off | cf94984914d6 | 2026-12-03 | |

## MT-01: Open Settings with Ctrl+,

Covers: FR-008, FR-012
Paths: `packages/core/src/config/keybindings.ts`, `packages/core/src/config/keybindings-metadata.ts`

### Steps
1. On Windows, click into an editor and press **Ctrl+,**. Preferences opens on its Settings tab.
2. Close it, click into a terminal and press **Ctrl+,**. Preferences opens on its Settings tab.
3. Close it, click a row in the Projects pane and press **Ctrl+,**. Preferences opens on its Settings tab.
4. Repeat steps 1 to 3 on Linux. Same result each time.

### Negative cases
- After step 2, the terminal's prompt shows no `,` or other character from the chord.

## MT-02: Window zoom from the main keys on a German layout

Covers: FR-003, FR-009
Paths: `packages/core/src/config/chord-capture.ts`, `packages/ui/src/renderer/config/chord-key.ts`

### Steps
1. On Linux, switch the keyboard layout to German. With focus in an editor, press **Ctrl+Shift+Alt** with the **´** key (right of **ß**). The whole window zooms in.
2. Press **Ctrl+Shift+Alt** with **ß**. The window zooms back out.
3. Repeat steps 1 and 2 on Windows with the German layout. Same result.
4. Switch back to your usual layout. **Ctrl+Shift+Alt** with **=** and **-** still zoom the window in and out.

### Negative cases
- On Windows with the German layout, in an editor, press **AltGr+ß**. A `\` is typed, and no panel or window zoom changes.

## MT-03: Reset the window zoom from the main row

Covers: FR-016
Paths: `packages/core/src/config/keybindings.ts`

### Steps
1. Zoom the window in twice with **Ctrl+Shift+Alt++**, then press **Ctrl+Shift+Alt+0** on the main row. The window returns to its normal size.
2. Zoom in again, then press **Ctrl+Shift+Alt** with keypad **0**. The window returns to its normal size.
3. Zoom an editor panel with **Ctrl+Alt++**, then press **Ctrl+Shift+Alt+0**. The window zoom is unchanged and the panel keeps its zoom; **Ctrl+Alt+0** then resets the panel.

### Negative cases
- With focus in a terminal, **Ctrl+Shift+Alt+0** types nothing at the prompt.

## MT-04: The Key Bindings editor shows the new defaults

Covers: FR-008, FR-013
Paths: `packages/core/src/config/keybindings-metadata.ts`, `packages/core/src/config/keybindings.ts`

### Steps
1. On Windows, open **Cog › Key Bindings**. The **Application** group lists **Open Settings** with `Ctrl+,`.
2. The **Zoom** group lists **Reset zoom** with `Ctrl+Shift+Alt+Numpad0` and `Ctrl+Shift+Alt+0`.
3. Rebind **Open Settings** to another chord, then press its reset button. It shows `Ctrl+,` again.

## MT-05: An existing install gains the new defaults

Covers: FR-008
Paths: `packages/core/src/config/shipped-defaults.ts`

### Steps
1. Quit throng, back up your config folder, then start this build with your existing config. In **Cog › Key Bindings**, **Open Settings** shows `Ctrl+,` and **Reset zoom** shows both chords.
2. Restore the backup. Before starting this build, rebind **Reset zoom** in your installed throng to another chord and quit. Start this build: **Reset zoom** keeps your chord.
