# Phase 0 findings

What the first matrix run found, by the phase that owns each row. The full list is
`packages/ui/tests/shared/layout-matrix-known.json`; a phase that fixes a row removes it there.

**Windows rows come from XKB's AltGr level**, which puts characters on keys Windows leaves empty (UK `AltGr+S` and
`AltGr+0`, German `AltGr+G`). A Windows row needs a press on a real Windows layout before a phase acts on it.

| Phase | Command | Chord | Where it fails |
|---|---|---|---|
| 1 (fixed) | `zoom.in`, `zoom.out` | `Ctrl+Shift+Alt++` / `-` | Keypad only: Linux on German, Spanish, Italian, Nordic, Swiss-German, Czech (`-` on French too); Windows on every non-US layout (XKB) |
| 1 (fixed) | `zoom.reset` | `Ctrl+Shift+Alt+Numpad0` | Keypad only, every layout and platform. No route on a compact keyboard (FR-016) |
| 1 (fixed) | `app.settings` | none on Windows and Linux | VS Code uses `Ctrl+,` (scope model) |
| 2b (fixed) | `focus.left/right/up/down` | `Ctrl+Shift+Alt+Arrow` | GNOME takes the main arrows; keypad only on Linux (scope model) |
| 3 (Linux fixed) | `panel.zoomIn`, `panel.zoomOut` | `Ctrl+Alt++` / `-` | Keypad only: Windows on every non-US layout (XKB); Linux on Swiss-German (`+`) |
| 3 (Linux fixed) | `panel.zoomReset` | `Ctrl+Alt+0` | Lost to AltGr on Windows non-US (XKB); needs Shift for the digit on French and Czech, so unreachable there on Linux |
| 3 (kept) | `panel.toggleFlag` | `Ctrl+Alt+G` | Lost to AltGr on Windows non-US (XKB) |
| 4b | `editor.saveAs` | `Ctrl+Alt+S` | Lost to AltGr on Windows non-US (XKB); real on Polish (`ś`) |
| 4b | `navigate.back`, `navigate.forward` | `Cmd+[` / `Cmd+]` | macOS: brackets need Option on German, French, Spanish, Italian, Nordic, Swiss-German, Czech |

Phases 2b and 3 matched the panel family on the physical key, so the Linux rows closed. The Windows rows stay on
the list by decision: where AltGr types a character on the key, the character wins, and the user rebinds the chord
or uses the keypad, Ctrl+Wheel or Ctrl+MiddleClick.

## Accepted navigation-key dependencies (FR-016)

Kept by decision, because a laptop reaches these keys through Fn:

| Phase | Commands | Key |
|---|---|---|
| 1 | `project.next`, `project.previous` | PageDown, PageUp |
| 2b | `panel.splitDown` … `panel.splitLeft` | End (the first stroke) |
| 2b | `panel.destroy`, `tabs.rename` | F4, F2 |

## Characters the Phases 2b and 3 chords cost on Windows

Window-family chords take an AltGr+Shift character on the same key. Of the ten reference layouts, only Polish
(programmer's) loses any to the new letters: **Ł** to `focus.right` (L) and **Ó** to `view.toggleExplorer` (O). Off
the ten, US-International loses **Í** (I), **Ú** (U), **Ø** (L) and **Ó** (O), and Romanian (Programmers) **Î** (I).
J and K carry no AltGr+Shift character on any of them.
