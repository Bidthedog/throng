# Phase 0: the scope model

Status: **approved** by the maintainer, 2026-12-03.
Approval is recorded in [spec.md](./spec.md) under Clarifications.

## What ships today

Every one of the 112 registered commands, grouped by what it changes:

| Scope | Commands | Modifiers in use today |
|---|---|---|
| App | 12 | `Ctrl+Shift+Alt` for all 6 bound app chords; `F1`, `F11` |
| Pane | 17 | `Ctrl+Shift+Alt` for 12 (pane focus and toggles, tabs, panel-to-panel moves); `Ctrl+Shift` for Quick Open, Find in Files, Replace in Files; `Ctrl+`` / `Ctrl+Shift+`` cycle |
| Panel | 11 | `Ctrl+Alt` for zoom (3) and flag; `Ctrl+Shift+Alt` for close and split (5); `Alt+Shift+Enter` maximise; `Shift+F10` menu |
| Content | 72 | one modifier or none for most; two modifiers for 10 (Save All, Save As, New Folder, terminal line scroll, column select, Replace All); 9 two-stroke chords (`Ctrl+M,…`, `Ctrl+E,W`) |

## Proposal: three chord families, four scopes

The route of least resistance keeps what ships and names it. App and pane already share `Ctrl+Shift+Alt`, and
moving the pane chords to `Ctrl+Shift` would cost 12 moves and the physical-key matching that spec 046 built for
non-US layouts.

| Family | Scopes | Modifiers | Rule |
|---|---|---|---|
| **Window** | App, Pane | `Ctrl+Shift+Alt+<key>`, matched on the physical key | Changes the window, the project shown, a pane, or the layout inside a pane (tabs, split, close, move between panels) |
| **Panel** | Panel | `Ctrl+Alt+<key>` | Changes one panel's own state, whatever its type, without changing the layout around it (zoom, flag) |
| **Content** | Content | one modifier, or none | Acts inside one panel type |

Close, split and maximise move from "panel" to "pane" in this reading, since they change the centre pane's layout.
That keeps all six where they are, and leaves the register with 12 app, 23 pane, 5 panel and 72 content commands
(`packages/core/src/config/keybinding-scopes.ts`).

**Moves needed to fit the model: none.** What remains off-model becomes a recorded exception, a convention fix or a
gap fix, each settled in its own phase:

- Conventions kept as exceptions: Quick Open `Ctrl+Shift+T` (ReSharper), Find/Replace in Files `Ctrl+Shift+F` / `H`,
  `Ctrl+`` cycle, maximise `Alt+Shift+Enter` (Visual Studio), column select `Shift+Alt+Arrow` (VS Code), Replace All
  `Ctrl+Alt+Enter` (VS Code), Save All / Save As, the two-stroke outlining chords (Visual Studio).
- Content chords with two modifiers and no convention behind them (New Folder `Ctrl+Shift+N`, terminal line scroll
  `Ctrl+Shift+Arrow`): reviewed in Phases 4a and 4d.

## Conventions

1. **VS Code first.** Where VS Code ships a default for the same action and it fits the family, throng uses it.
2. **Visual Studio and ReSharper next**, where VS Code has none or the Visual Studio / ReSharper chord is the one
   users carry.
3. **The terminal keeps its keys.** The constitution's reserved and shadowable terminal tiers override every family.
4. **The same chord on every platform**, unless the desktop takes it. On macOS, `Cmd` replaces `Ctrl` by the
   existing derivation rule.

## Guards every phase inherits

- Every default resolves on the ten reference layouts (US, UK, German, AZERTY, Spanish, Italian, Nordic, Polish,
  Swiss-German, Czech), or sits on the layout matrix's gap list with the phase that removes it.
- No command depends on a numpad key, the Menu key or a Home/End/PageUp/PageDown key without an alternative.
- No chord means two commands in overlapping scopes.

## What the Linux desktop takes

Read from `gsettings` on Ubuntu 26.04 (GNOME Shell 50.1, Ubuntu's default extensions), 2026-11-30. GNOME takes only
these keys under the window and panel families; every other letter, digit, `+` and `-` stays free.

| Modifiers | GNOME takes | Does throng bind it today? |
|---|---|---|
| `Ctrl+Alt` | `Arrow` (switch workspace), `Tab`, `Escape`, `Delete`, `T`, `D`, `F1`–`F12` | No. throng's 7 `Ctrl+Alt` defaults are `+`, `-`, `0`, `Numpad0`, `G`, `S`, `Enter` |
| `Ctrl+Shift+Alt` | `Arrow` (move the window to another workspace), `R` (screen recording), `Tab`, `Escape` | Yes: the four panel-to-panel moves on `Arrow` |

So both families stay usable on Linux, as long as no default uses the keys in the table. The arrow keys are the one
real loss: on the main arrow keys, a panel-to-panel move moves the whole throng window to another workspace.

Guard added for every phase: **no default in any family uses a key in this table**. throng already records exactly
this set as the Linux desktop's reserved chords, and it matches the live settings; Phase 0's tests read that list.

## Findings already visible

- **Linux, panel-to-panel moves:** GNOME takes `Ctrl+Shift+Alt+Arrow`, so the four moves work on Linux only from
  the keypad, and the main arrows move the window to another workspace. They need a non-arrow chord, on every
  platform so the chord stays the same everywhere. Phase 2b.
- **Settings:** `app.settings` has no Windows or Linux chord; VS Code uses `Ctrl+,`. Phase 1.
- **Tabs:** no next/previous tab chord. VS Code and Visual Studio use `Ctrl+PageDown` / `Ctrl+PageUp` and
  `Ctrl+Tab`. Phase 2b.
- **Save As:** VS Code uses `Ctrl+Shift+S` for Save As, where throng uses it for Save All. Phase 4b.

## Constitution impact

Principle IV's three tiers survive as the three families. The amendment rewords the tier definitions around the
four scopes, moves layout changes (split, close, maximise, tab moves) explicitly into the window family, and
narrows tier 2 from "`Ctrl+Alt` or `Ctrl+Shift`" to `Ctrl+Alt`. If no binding that complies today stops complying,
the bump is **MINOR**. The two cases to check are New Folder and terminal line scroll, the only `Ctrl+Shift` chords
outside the recorded exceptions; if either counts as tier-2 compliant today, the bump is MAJOR. Phase 0 drafts the
amendment and it lands in Phase 0's PR.
