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
