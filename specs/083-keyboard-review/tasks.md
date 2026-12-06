# Tasks: Keyboard review

**Input**: [plan.md](./plan.md), [phases/00-scope-model/plan.md](./phases/00-scope-model/plan.md),
[research.md](./phases/00-scope-model/research.md)

This file holds the current phase's tasks. Phase 0 serves User Story 1 (approve the scope model before anything
moves) and lays the guards User Stories 2 to 4 rely on. Each later phase appends its own section when it starts,
after its decisions file is approved (FR-007).

Format: `- [x] T0NN [P?] [Story] Description, file`. Tests come first in each pair.

## Phase 0: Scope model tooling (User Story 1)

**Goal**: every command has a scope, every default is checked against its family and the ten layouts, the audit
table exists, and Principle IV states the model.

**Independent test**: `keybindings-tiers.test.ts`, `keybinding-layout-matrix.test.ts` and
`keybinding-audit.test.ts` pass, and the constitution reads 9.2.0.

### Scope register (D1, D2; FR-001, SC-002)

- [x] T001 [US1] Rewrite the tier guard as the chord-family guard (every registered command in exactly one scope, every default in its family), importing the register before it exists, and watch it fail, in `packages/core/tests/unit/keybindings-tiers.test.ts`
- [x] T002 [US1] Create `CHORD_SCOPE`, `FAMILY_OF_SCOPE`, `CHORD_FAMILY_EXCEPTIONS` and `fitsFamily`, close and split in the pane scope, in `packages/core/src/config/keybinding-scopes.ts`
- [x] T003 [US1] Export the register from `packages/core/src/index.ts`
- [x] T004 [US1] Allow the `markdown.*` fold ids in the register, in `packages/ui/tests/unit/preview-surfaces-name-no-provider.test.ts`

### Layout matrix (D5, D6; FR-003, SC-003)

- [x] T005 [P] [US1] Write the XKB fixture generator for the ten layouts in `scripts/keyboard-layouts-fixture.mjs`, and generate `packages/ui/tests/shared/keyboard-layouts.json`
- [x] T006 [US1] Write the matrix test, which fails a keypad-only or unreachable default not on the gap list, with its modelling pins in `packages/ui/tests/unit/keybinding-layout-matrix.test.ts`, failing against an empty known list
- [x] T007 [US1] Implement reachability through `resolveKeydown` and `windowProducedEvent` in `packages/ui/tests/shared/layout-matrix.ts`
- [x] T008 [US1] Seed `packages/ui/tests/shared/layout-matrix-known.json` from the first run, and record each gap by owning phase in `specs/083-keyboard-review/phases/00-scope-model/findings.md`

### Audit table (D3, D4; FR-002, SC-001)

- [x] T009 [US1] Write the drift test in `packages/ui/tests/unit/keybinding-audit.test.ts`
- [x] T010 [P] [US1] Write the renderer in `scripts/keybinding-audit-lib.mjs` and the CLI in `scripts/keybinding-audit.mjs`
- [x] T011 [US1] Collect menu routes and VS Code chords for all 112 commands in `specs/083-keyboard-review/audit-notes.json`, and generate `specs/083-keyboard-review/audit.md`

### Constitution and docs (D7, D8; FR-005, FR-013)

- [x] T012 [US1] Amend Principle IV to three families over four scopes, with the two `Ctrl+Shift` defaults as recorded exceptions, in `.specify/memory/constitution.md` (9.2.0) and `.claude/skills/throng-config-preferences/references/constitution-chords.md`
- [x] T013 [P] [US1] Move the 9.1.1 Sync Impact Report to `.specify/memory/constitution-history.md` and write 9.2.0's
- [x] T014 [P] [US1] Rename the tiers in `.claude/skills/throng-terminal-pty/references/constitution-terminals.md` and the new-keybinding checklist in `.claude/skills/throng-config-preferences/SKILL.md`
- [x] T015 [P] [US1] Restate the convention as families in `docs/key-bindings.md`, and point `docs/testing.md` at the guards' reference

## Dependencies

T001 → T002 → T003. T005 → T006 → T007 → T008. T002 → T009 → T010 → T011. T012 follows T002 and T008, since it
quotes the register and the matrix. Phase 1 starts after this PR merges and its decisions file is approved.

## Phase 1: App scope (User Stories 2 and 3)

**Goal**: the four approved rows of [phases/01-app/decisions.md](./phases/01-app/decisions.md) ship, tested, with a
hand-test plan. **Independent test**: `keybindings-083-app-scope.test.ts`, `window-zoom-physical-keys.test.ts` and the
layout matrix pass, and the manual test plan is signed off.

- [x] T016 [US2] Write failing tests for `Ctrl+,`, the second `zoom.reset` chord, version 47 and its upgrade in `packages/core/tests/unit/keybindings-083-app-scope.test.ts`, and for the physical `=` and `-` in `packages/ui/tests/unit/window-zoom-physical-keys.test.ts` and `packages/core/tests/unit/chord-capture.test.ts`
- [x] T017 [US2] Ship `Ctrl+,` and `Ctrl+Shift+Alt+0` in `packages/core/src/config/keybindings.ts`, and match `=` and `-` physically in the window family in `packages/core/src/config/chord-capture.ts`
- [x] T018 [US2] Bump shipped defaults to 47 with the `V46_KEYBINDINGS` and `V46_MACOS_KEYBINDINGS` guard sources in `packages/core/src/config/shipped-defaults.ts`
- [x] T019 [US2] Give Settings its Key Bindings row on every platform in `packages/core/src/config/keybindings-metadata.ts`
- [x] T020 [US2] Re-pin every test asserting the old values (version pins, `zoom.reset`'s single chord, Settings unbound, the 070 digest), each as a supersession
- [x] T021 [US2] Record `app.settings` `Ctrl+,` in `CHORD_FAMILY_EXCEPTIONS`, and `zoom.reset` in the tier test's one-chord exceptions
- [x] T022 [US2] Judge the layout matrix per command, and shrink `packages/ui/tests/shared/layout-matrix-known.json`; regenerate `specs/083-keyboard-review/audit.md`
- [x] T023 [US2] Amend the constitution to 9.3.0 and `constitution-chords.md`
- [x] T024 [P] [US2] Update `docs/key-bindings.md`, `site/guide/preferences.md` and `site/guide/layout.md`
- [x] T025 [US3] Write the manual test plan in `.claude/.manual-test-plans/feature+S083-I442-keyboard-app-scope.md`
- [x] T026 [US3] ~~Build FR-011's check that a phase's manual test plan matches its defaults difference~~ Withdrawn 2026-12-06 (re-plan D4)

## Phase 2a: Side panes (User Stories 3 and 4)

**Goal**: the approved [phases/02a-side-panes/decisions.md](./phases/02a-side-panes/decisions.md) ships as a route
table, with no chord changes. **Independent test**: every Phase 2a row of [routes.md](./routes.md) names a passing
test, and the manual test plan is signed off.

- [x] T027 [US4] Start the route table in `specs/083-keyboard-review/routes.md`, each Phase 2a route naming its test
- [x] T028 [US4] Write a failing test that Escape in Find in Files' inputs returns to the panel it was opened from
  (FR-018) in `packages/ui/tests/component/find-in-files-escape-return.test.ts`
- [x] T029 [US4] Record the origin in `open-find-in-files.ts` and return to it on Escape through
  `packages/ui/src/renderer/find-in-files/find-in-files-origin.ts`, registered by `find-in-files-chrome.tsx`
- [x] T030 [US4] Re-pin `packages/ui/tests/component/panel-tab-stop.test.ts` to wrap at a panel's ends and loop a side
  pane across its sections (FR-017, superseding 082's T11 stop and 044 FR-096b), and watch it fail
- [x] T031 [US4] Wrap in `packages/ui/src/renderer/common/panel-tab-stop.ts`, and give both side panes the handler in
  `packages/ui/src/renderer/app.tsx`
- [x] T032 [P] [US4] Update the key bindings docs and the user guide for Escape in Find in Files and Tab (FR-013)
- [x] T033 [US3] Write the manual test plan in `.claude/.manual-test-plans/feature+S083-I442-keyboard-side-panes.md`
- [x] T034 [US4] Write failing tests that keyboard navigation and a switch pause hover popups until the pointer really
  moves (FR-019) in `packages/ui/tests/component/hover-popup.test.ts` and `projects-panel-popover.test.ts`
- [x] T035 [US4] Pause them in `packages/ui/src/renderer/common/hover-popup.ts`, installed by
  `use-hover-suppression.ts`, and gate the title tooltips, the project row, tab and tree row popovers on it
- [x] T036 [US4] Write failing tests that the sub-workspaces list is one Tab stop with arrow, Home, End and Enter
  (FR-020) in `packages/ui/tests/component/subworkspaces-panel.test.ts`
- [x] T037 [US4] Give the list roving focus in `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx`, the project
  row's focus ring in `theme.css`, and `ColourField` a `tabIndex`
- [x] T038 [P] [US4] Update the user guide for FR-019 and FR-020, and add both to the manual test plan

The maintainer's hand testing of Phase 2a added FR-021 to FR-074, each built with its tests as it was agreed.

- [x] T039 [US4] Tab stops that act, dimmed disabled header actions, attention popovers on hover alone, no tab popover
  over its ✕ (FR-021, FR-022, FR-027, FR-034)
- [x] T040 [US4] Sub-workspace row menu, arrows along a row's buttons, the colour picker's Esc and Enter, the swatch's
  ring, rows kept open while the keyboard is on a button (FR-023, FR-024, FR-025, FR-044, FR-049, FR-050)
- [x] T041 [US4] File Explorer header and toolbar: Enter and Space, drawn order, separate stops, disabled with no
  project, focus back after New folder, Delete, Quick Open and Find in Files, Delete's full paths, Shift+F10, a link
  to the project's own folder (FR-026, FR-029, FR-033, FR-038, FR-053, FR-054, FR-054a, FR-056, FR-063, FR-065)
- [x] T042 [US4] Notifications: one stop each, the header's settings cog, the Copied to clipboard flyout (FR-028,
  FR-036, FR-071)
- [x] T043 [US4] Side pane headers: one stop each, their highlight, focus on Hide or Show, danger colour on hover,
  empty panes (FR-030, FR-031, FR-032, FR-035, FR-047)
- [x] T044 [US4] The section ring with `focus.nextSection` and `focus.previousSection`, wrapping groups that remember
  their member, the highlight above its section, one ring width, mouse frames that match (FR-037, FR-039, FR-051,
  FR-055, FR-057, FR-058, FR-060) in `common/app-sections.ts` and `common/tab-groups.ts`
- [x] T045 [US4] Projects and sub-workspaces: category arrows, focus after a remove or destroy, project cycling moves
  focus, Enter commits a new name, Add and Edit cancels return focus (FR-041, FR-043, FR-045, FR-046, FR-052, FR-066)
- [x] T046 [US4] Dialogs: Properties' Show in file manager, arrows between buttons, focus returned on dismiss,
  Esc closes Preferences (FR-040, FR-042, FR-061, FR-072)
- [x] T047 [US4] Workspace: Focus Mode keeps focus, the Show all tabs list, drop highlights, an opened file selects
  its panel (FR-048, FR-059, FR-062, FR-064)
- [x] T048 [US4] The blank panel form: Enter moves on, the type defaults, every type offered, an empty preview that
  takes a matching file, the former preview restored (FR-067, FR-069, FR-070)
- [x] T049 [US4] Select panel and a panel's two keyboard levels (FR-068, FR-073, FR-074) in `common/panel-chrome.ts`
- [x] T050 [P] [US4] Key bindings docs, the user guide, the keyboard skill and manual test groups MT-04 to MT-44 for
  FR-021 to FR-074

## Phases 2b and 3: Centre pane and panel (User Stories 2, 3 and 4)

**Goal**: the approved [phases/02b-03-centre-and-panel/decisions.md](./phases/02b-03-centre-and-panel/decisions.md)
ships, tested, with a hand-test plan. **Independent test**: `keybindings-083-centre-and-panel.test.ts`,
`centre-and-panel-chords.test.ts` and the layout matrix pass, and the manual test plan is signed off.

- [x] T051 [US2] Write tests for the I/J/K/L panel moves, the U/O toggles, the unbound tab commands, version 48 and its
  upgrade, and the panel family's physical key in `packages/core/tests/unit/keybindings-083-centre-and-panel.test.ts`
- [x] T052 [US2] Ship the moves and the toggles in `packages/core/src/config/keybindings.ts`, the Linux letters in
  `LINUX_BINDING_OVERRIDES`, and an empty `KEYPAD_REACHABLE_CHORDS`
- [x] T053 [US2] Bump shipped defaults to 48 with the `V47_KEYBINDINGS` and `V47_MACOS_KEYBINDINGS` guard sources
- [x] T054 [US2] Run the terminal tier check on `Ctrl+PageDown` / `Ctrl+PageUp`: PSReadLine binds them on Windows, so
  `tabs.next` and `tabs.previous` ship unbound (the decision's fallback)
- [x] T055 [US4] Add `tabs.next` and `tabs.previous` (register, scope, metadata, window dispatcher) and the tab menu's
  Next Tab and Previous Tab, both through `packages/ui/src/renderer/workspace/tab-step.ts`
- [x] T056 [US2] Match the panel family on the physical key unless AltGr types there, in `panelPhysicalKey`
  (`packages/core/src/config/chord-capture.ts`), shared by `chord-key.ts` and the capture modal; shrink
  `layout-matrix-known.json` by its two Linux rows
- [x] T057 [US2] Re-pin every test asserting the old values (version pins, the J/K toggles, the arrow-only moves, the
  070 digest, the 048 window set), each as a supersession, and drop the audit's keypad flag
- [x] T058 [US4] Write the route tests in `packages/ui/tests/component/centre-and-panel-chords.test.ts` and add the
  Phases 2b and 3 rows to [routes.md](./routes.md)
- [x] T059 [US2] Amend the constitution to 9.5.0 and `constitution-chords.md`
- [x] T060 [P] [US2] Update `docs/key-bindings.md`, `docs/linux.md`, `site/guide/layout.md`, `site/guide/quick-start.md`,
  the guide map and the keyboard skill; regenerate `audit.md`
- [x] T062 [US2] Run the terminal tier check on `Ctrl+Shift+PageDown` / `Ctrl+Shift+PageUp` (PSReadLine in all three
  edit modes, cmd, readline, zsh, fish, reedline, Vim, Neovim, tmux: none reads them) and ship them for `tabs.next` /
  `tabs.previous`, a recorded exception, through shipped-defaults version 49 (maintainer, 2026-12-06)
- [x] T063 [US2] Move `panel.toggleFlag` to `Ctrl+Alt+F` on Windows and Linux, macOS keeping `Option+Cmd+G`, through
  shipped-defaults version 50 (maintainer, 2026-12-06)
- [x] T061 [US3] Write the manual test plan in `.claude/.manual-test-plans/feature+S083-I442-keyboard-centre-and-panel.md`
