# Implementation Plan: Keyboard review

**Branch**: `feature/S083-I442-keyboard-review` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

This file holds what every phase shares: the technical context and the Constitution Check. Each phase's own
plan lives in its folder and is written when that phase starts.

| Phase | Plan | Status |
|---|---|---|
| 0 | [phases/00-scope-model/plan.md](./phases/00-scope-model/plan.md) | Built |
| 1, 2a | Their decisions files: [phases/01-app/decisions.md](./phases/01-app/decisions.md), [phases/02a-side-panes/decisions.md](./phases/02a-side-panes/decisions.md) | Built |
| 2b, 3 | [phases/02b-03-centre-and-panel/decisions.md](./phases/02b-03-centre-and-panel/decisions.md) | Decisions approved; not started |
| 4, 5 | `phases/NN-<name>/` | Not started |
| 6 | `phases/06-keyboard-only/`, from issue #26 | Not started |

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22, Electron renderer (React 19)
**Primary Dependencies**: none new
**Storage**: shipped defaults in `packages/core/src/config/keybindings.ts`; user bindings in the config store
**Testing**: vitest (`unit`, `component`), Playwright E2E only where a real window is under test
**Target Platform**: Windows, Linux (GNOME reference desktop), macOS (CI only)
**Project Type**: desktop application, npm workspaces monorepo
**Performance Goals**: no runtime cost; the guards are tests
**Constraints**: v1.0.0 freeze (review, correct, verify; no new feature); one PR per phase; the maintainer
hand-tests every binding a phase creates, changes or removes
**Scale/Scope**: 112 registered commands, 3 platform tables, 10 keyboard layouts

## Constitution Check

| Principle | Gate | Status |
|---|---|---|
| IV, modifier tiers | Every default fits its tier or a recorded exception | Pass today (`keybindings-tiers.test.ts`). Phase 0 restates the tiers as families; see its plan |
| IV, terminal tiers | No phase takes a reserved chord; shadowable ones need a recorded exception | Checked per phase |
| IV, same chord everywhere | Differs only where the desktop reserves it and nothing else reaches it | Pass today; Phase 2b retires the keypad-only route |
| V, test-first | Each phase writes its failing guard before it moves a default | Planned per phase |
| VI, discoverable UX | Every moved default keeps its menu item and appears in the docs and in-app help | Per phase (FR-013) |
| VII, change review | Maintainer approves the scope model and each phase's decisions before any default moves | Scope model approved 2026-12-03 |
| X, externalised config | Moves go through the shipped-defaults upgrade; user bindings stay | Per phase (FR-008) |
| Incremental delivery | Known violations are listed with their phase, never left silent | Phase 0's amendment lists them |

No violations to justify, so Complexity Tracking is empty.
