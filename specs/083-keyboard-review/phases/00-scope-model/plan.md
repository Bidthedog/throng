# Phase 0 plan: scope model tooling

**Spec**: [../../spec.md](../../spec.md), FR-001 to FR-005 | **Model**: [../../scope-model.md](../../scope-model.md)
(approved 2026-12-03) | **Decisions**: [research.md](./research.md)

Phase 0 moves no default. It builds the guards every later phase relies on, and amends Principle IV to match
the approved model. Nothing in it needs a hand test, so it has no `manual-tests.md`.

## Deliverables

| # | What | Where | Requirement |
|---|---|---|---|
| D1 | Scope register: every command's scope and family, plus the family exceptions | `packages/core/src/config/keybinding-scopes.ts` | FR-001, R1 |
| D2 | Tier test rewritten as the family test, reading D1 | `packages/core/tests/unit/keybindings-tiers.test.ts` | FR-001, SC-002 |
| D3 | Audit generator, its hand notes and the generated table | `scripts/keybinding-audit-lib.mjs`, `scripts/keybinding-audit.mjs`, `specs/083-keyboard-review/audit-notes.json`, `specs/083-keyboard-review/audit.md` | FR-002, R2 |
| D4 | Audit drift test | `packages/ui/tests/unit/keybinding-audit.test.ts` | FR-002, SC-001 |
| D5 | Ten-layout fixture and its generator | `scripts/keyboard-layouts-fixture.mjs`, `packages/ui/tests/shared/keyboard-layouts.json` | FR-003, R3 |
| D6 | Layout-matrix test across three platforms, with the seeded alternatives list | `packages/ui/tests/unit/keybinding-layout-matrix.test.ts` | FR-003, SC-003, R4 |
| D7 | Principle IV amendment, `constitution-chords.md`, sync impact report | `.specify/memory/constitution.md`, `.claude/skills/throng-config-preferences/references/constitution-chords.md`, `.specify/memory/constitution-history.md` | FR-005, R6 |
| D8 | Docs: the families in the key bindings page, the audit's location in the testing page | `docs/key-bindings.md`, `docs/testing.md` | FR-013 |

## Data shapes

- `ChordScope`: `app | pane | panel | content`. `ChordFamily`: `window | panel | content`.
- `CHORD_SCOPE`: `Record<ActionId, ChordScope>`. An unbound command still has a scope.
- `CHORD_FAMILY_EXCEPTIONS`: `{ action, chord, clause }[]`. Keyed by action and chord as the tier test's set
  is today, so a new command on the same chord gets no free pass.
- `audit-notes.json`: `{ [ActionId]: { menu: string | null, vscode: string | null } }`. A missing key fails
  the drift test, so a new command cannot skip the audit.
- `keyboard-layouts.json`: `{ [layout]: { [code]: [plain, shift, altGr, altGrShift] } }`.

## Order

1. D1 and D2 together, test first: point the test at the register before the register exists, watch it fail,
   then move the map. Classify by the approved model: close and split are `pane`.
2. D5, then D6: the first matrix run seeds the alternatives list. Every seeded row goes into
   [findings.md](./findings.md) with the phase that owns it.
3. D3 and D4: notes for all 112 commands, then the table.
4. D7 and D8 last, quoting the registers D1 and D6 built.

## Done when

- `td run --runner unit` passes for the files above; lint and typecheck are clean.
- PR CI's `CI verdict` is green, then one full `pipeline.yml` run on the branch head.
- The maintainer approves the amendment text in the PR. The PR merges to master; Phase 1 starts from there.

## Quickstart

```bash
node scripts/keyboard-layouts-fixture.mjs        # Linux only; rewrites the layout fixture from XKB
node scripts/keybinding-audit.mjs                # after a core build; rewrites audit.md
td run --runner unit --scope file --target packages/core/tests/unit/keybindings-tiers.test.ts
td run --runner unit --scope file --target packages/ui/tests/unit/keybinding-layout-matrix.test.ts
td run --runner unit --scope file --target packages/ui/tests/unit/keybinding-audit.test.ts
```
