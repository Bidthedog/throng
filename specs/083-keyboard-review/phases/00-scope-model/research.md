# Phase 0 research

Six decisions. Each names what it reuses, because most of the guards Phase 0 needs already exist.

## R1. The scope register replaces the tier map

- **Decision**: Move `ACTION_TIER` out of `packages/core/tests/unit/keybindings-tiers.test.ts` into
  `packages/core/src/config/keybinding-scopes.ts` as `CHORD_SCOPE: Record<ActionId, ChordScope>`, with
  `ChordScope = 'app' | 'pane' | 'panel' | 'content'` and `FAMILY_OF_SCOPE` mapping app and pane to `window`,
  panel to `panel`, content to `content`. The exception set (`TIER_EXCEPTIONS`) moves with it as
  `CHORD_FAMILY_EXCEPTIONS`, each entry carrying the constitution clause that records it.
- **Rationale**: FR-001 already has a near-twin: the tier test gives every command a tier and fails a missing
  one. A full `Record<ActionId, …>` makes a missing command a compile error as well as a test failure. The audit
  generator (R2) reads the same register, so the register has to live outside the test.
- **Alternatives**: a second map beside the tier map (two places to disagree); keeping it in the test file (the
  generator cannot import a test).

## R2. The audit table is generated, with a drift test

- **Decision**: `scripts/keybinding-audit-lib.mjs` renders the table from the shipped defaults, the scope
  register and a hand-kept `specs/083-keyboard-review/audit-notes.json` (menu route and VS Code equivalent per
  command, the two facts no registry holds). `scripts/keybinding-audit.mjs` writes
  `specs/083-keyboard-review/audit.md` from `packages/core/dist`; a unit test renders it from source and fails
  when the file differs.
- **Rationale**: the `*-lib.mjs` plus thin CLI split is the repo's existing shape (`gate-lib.mjs`,
  `clear-dev-state-lib.mjs`). Menus are built per component, so no registry can supply the menu column.
- **Alternatives**: a vitest snapshot (unreadable as a review document); menu routes scraped from source
  (brittle, and the menus have no common shape).

## R3. Ten layouts, read from XKB

- **Decision**: The matrix covers the union of the issue's seven layouts and the AltGr check's seven: US, UK,
  German, French (AZERTY), Spanish, Italian, Nordic (Swedish), Polish, Swiss-German, Czech.
  `scripts/keyboard-layouts-fixture.mjs` compiles each with `setxkbmap -print | xkbcomp`, maps keysyms to
  characters through `keysymdef.h`, and writes `packages/ui/tests/shared/keyboard-layouts.json`: per layout, per
  physical `code`, the four levels (plain, Shift, AltGr, AltGr+Shift), dead keys as `Dead`.
- **Rationale**: the two lists disagree today (Spanish, Italian and Polish on one; US, Swiss-German and Czech on
  the other), and the amendment (R6) settles on one list. The existing fixture in
  `packages/ui/tests/shared/chord-event.ts` holds only the overrides 046 needed for five layouts. A generated
  fixture is checkable against its source; a hand-typed one is not. The JSON is committed, so CI on Windows
  and macOS needs no XKB.
- **Caveat**: XKB puts AltGr characters on more keys than Windows does (German AltGr+A, for one), so the matrix
  overstates Windows AltGr losses. It errs toward flagging, and each phase checks a flagged loss before acting.
- **Alternatives**: hand tables (unverifiable); Windows `.klc` files (not on this machine, and Linux needs XKB
  anyway).

## R4. How the matrix decides "reachable"

- **Decision**: For each default, platform and layout, a chord is reachable when some physical key, pressed
  with the chord's modifiers, makes the real `chordCandidates` return the chord. Windows reads AltGr as
  Ctrl+Alt (a `Ctrl+Alt+<key>` press produces the layout's AltGr character); Linux keeps AltGr apart; macOS
  goes through the `Meta` path. A two-stroke chord checks each stroke. An unreachable chord fails unless the
  matrix's recorded-alternatives list names it with its alternative. Phase 0 seeds that list with whatever
  the first run finds, so it passes against what ships and later phases only shrink the list.
- **Rationale**: the test drives the resolver that ships (`packages/ui/src/renderer/config/chord-key.ts`),
  not a model of it.

## R5. The desktop guard already exists

- **Decision**: No new desktop guard in Phase 0. `packages/core/tests/unit/keybindings-linux.test.ts` already
  fails a default on a chord in `DESKTOP_RESERVED_CHORDS` unless `KEYPAD_REACHABLE_CHORDS` exempts it, and
  the live GNOME settings match that list (scope model, *What the Linux desktop takes*). The stricter rule
  the scope model approved (no keypad exemption) lands in Phase 2b, with the four focus moves' new chords and
  an empty `KEYPAD_REACHABLE_CHORDS`.
- **Rationale**: tightening it now would turn four compliant defaults non-compliant and force a MAJOR bump
  (R6). Landing it with the fix keeps both amendments MINOR.

## R6. The Principle IV amendment is MINOR

- **Decision**: In Phase 0's PR, amend Principle IV and `constitution-chords.md`:
  1. Restate the three tiers as three families over four scopes: window (`Ctrl+Shift+Alt`, app and pane,
     including layout changes inside a pane), panel (`Ctrl+Alt`, one panel's own state: zoom, flag, viewport),
     content (one modifier or none).
  2. Narrow the panel family to `Ctrl+Alt`. The two `Ctrl+Shift` defaults the tier test classifies as tier 2,
     `file.newFolder` and `terminal.scrollLine*`, join the recorded exceptions, marked for review in Phases 4d
     and 4a.
  3. Replace the two seven-layout lists with the ten layouts of R3, and name the matrix test as the check.
  4. Point FR-001's register (R1) as the enforcement, replacing the test-local tier map.
- **Bump argument**: MINOR. No default that complies today stops complying: item 2 grandfathers the only two
  defaults it would catch, and items 1, 3 and 4 add obligations without withdrawing one. The 7.6.0 `help.open`
  entry and the multi-stroke amendment in `constitution-history.md` set the precedent: additions to an
  exhaustive exception list, and redrawn tier boundaries that move no shipped default, were both MINOR.
- **Alternatives**: dropping the keypad exemption now (MAJOR, see R5); leaving `Ctrl+Shift` in tier 2 (the
  scope model gives `Ctrl+Shift` no family, so tier 2 would keep two meanings).
