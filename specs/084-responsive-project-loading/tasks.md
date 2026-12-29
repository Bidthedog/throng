# Tasks: Responsive Project Loading

**Input**: Design documents from `specs/084-responsive-project-loading/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/loaded-roots.md, quickstart.md

**Tests**: Required (constitution, Principle V). Each is written first and seen to fail for the reason reported.

**Organization**: By user story. Paths are from the repository root; `ui` is `packages/ui`.

## Phase 1: Setup

- [x] T001 Write the measuring E2E in `ui/tests/e2e/project-load-responsiveness.e2e.ts`: a large fixture project, long
  tasks in the renderer and event-loop stalls in UI main, printed for a first open, both switches and a category toggle,
  asserted under 100 ms through `helpers/sla.ts`; a tab first shown and a long preview updated; tags, `e2e-budget.json` and `parallel-plan.json`. Run it: it fails with
  the numbers in research.md (FR-001, SC-001, SC-002, SC-003)

## Phase 2: Foundational

- [x] T002 Unit test, then implement, the one slicer both processes use (run work for a budget, then yield; cancellable) in
  `packages/core/src/work/run-in-slices.ts`, tests in `packages/core/tests/unit/run-in-slices.test.ts`

## Phase 3: User Story 1 - Keep working while a project opens (P1)

**Goal**: no open or switch holds a window. **Independent test**: T001's open and switch figures.

- [x] T003 [US1] Failing tests in `ui/tests/integration/directory-tree-watch-slices.integration.test.ts`: a walk of many folders lets
  timers run between slices; a file created in a folder not yet reached is reported; `ensure` follows a folder at once;
  nothing is reported after `close`; the watch limit met mid-walk fails once (FR-005)
- [x] T004 [US1] Walk and rescope in slices, `ensure`, and a folder count, in `ui/src/main/directory-tree-watch.ts`,
  passed through `ui/src/main/node-file-watcher.ts` and used by a reader below a watch in `ui/src/main/shared-file-watcher.ts`
- [x] T005 [US1] Failing tests in `ui/tests/unit/explorer-watcher-loaded-roots.test.ts` and `shared-file-watcher-scope.test.ts`: a loaded root keeps its watch across `setRoot`;
  leaving the loaded set closes it; only the active root's changes are emitted to windows while Find in Files hears all;
  the inactive budget releases the longest unseen; a refused watch frees the inactive ones and retries once (FR-004,
  FR-004a, FR-006)
- [x] T006 [US1] One watch per loaded root in `ui/src/main/explorer-watcher.ts`; the limit as a platform fact in
  `packages/platform/src` with its test, handed over in `ui/src/main/main.ts`
- [x] T007 [US1] Failing test, then keep a loaded root's index after its last subscriber leaves, in
  `ui/src/main/project-file-index.ts` and `ui/tests/integration/project-file-index.integration.test.ts`
- [x] T008 [US1] Channel `throng:files:loadedRoots` in `ui/src/main/files-ipc.ts`, `ui/src/preload/preload.cts` and
  `ui/src/renderer/global.d.ts`, sent by `ui/src/renderer/state/loaded-roots.tsx`; component test `loaded-roots.test.ts` that the set follows
  opens, unloads, removals and folder changes
- [x] T009 [US1] Re-ask the watches only when a hidden or excluded list changed, in `ui/src/main/main.ts`, with the
  decision as a tested function (FR-007)
- [x] T010 [US1] Failing component test, then join a layout load under way when its project is returned to, moves heard
  meanwhile included, in `ui/src/renderer/state/workspace-store.tsx` (FR-003)
- [x] T011 [US1] Failing tests, then mount panel bodies one per task, active first, in
  `ui/src/renderer/workspace/mount-turns.ts` and `ui/src/renderer/workspace/panel-body.tsx`, focus on a switch and a failing
  panel beside a good one included, in `ui/tests/component/panel-mount-turns.test.ts` (FR-002)
- [x] T012 [US1] Failing tests in `ui/tests/unit/markdown-pieces.test.ts` (pieces cut at top-level blocks, never inside
  open raw HTML) and `ui/tests/component/markdown-sliced-draw.test.ts` (sliced output equals the whole; newer text abandons
  older; nothing half-drawn is visible) (FR-008)
- [x] T013 [US1] Slice sanitising and insertion in `ui/src/renderer/preview/providers/markdown/pipeline.ts` and
  `markdown-body.tsx`

**Checkpoint**: T001's open and switch figures are under 100 ms.

## Phase 4: User Story 2 - Collapse a category at once (P1)

**Goal**: a toggle moves on the next frame. **Independent test**: the save held open, then failed.

- [x] T014 [P] [US2] Failing unit tests, then the toggle model (data-model.md `Unsaved toggle.wanted`,
  `Unsaved toggle.saving`, `Unsaved toggle.saved`), in
  `ui/src/renderer/state/category-toggles.ts` and `ui/tests/unit/category-toggles.test.ts` (FR-011)
- [x] T015 [US2] Failing component tests in `ui/tests/component/projects-category-toggle.test.ts`: changed while the save is
  held, by click, Enter and arrow key; back with one notice on failure; last of several toggles wins; a stale list read does
  not undo it; no spinner; other windows told (FR-009 to FR-013)
- [x] T016 [US2] Optimistic toggle in `ui/src/renderer/state/projects-store.tsx`; update every existing test that asserts the
  category's spinner or its reload

## Phase 5: User Story 3 - See how far a project has loaded (P2)

**Goal**: a noticeable load explains itself on its row. **Independent test**: each part held open in turn.

- [x] T017 [P] [US3] Failing unit tests, then the load model (data-model.md `Project load.projectId`,
  `Project load.parts`, `Project load.best`: fraction, status order, highest reached, abandon) in `ui/src/renderer/state/project-load-model.ts` and `ui/tests/unit/project-load-model.test.ts`
  (FR-014, FR-016, FR-017, FR-019)
- [x] T018 [US3] The store with its 250 ms delay (data-model.md `Project load.startedAt`, `Project load.visible`) in `ui/src/renderer/state/project-load-store.ts`, tested with fake timers in
  `ui/tests/unit/project-load-store.test.ts` (FR-015)
- [x] T019 [US3] Failing component tests in `ui/tests/component/project-load-parts.test.ts` for begin, abandon, each part
  settling, a dormant terminal, a panel leaving the screen and a tab's first showing; then feed it: begin and abandon in `projects-store.tsx`, layout in `workspace-store.tsx`, files in
  `explorer/use-explorer-data.ts`, panels in `workspace/panel-body.tsx`, `terminal/terminal-panel.tsx`,
  `editor/use-editor.ts` and `preview/preview-panel.tsx`; a tab's first showing (FR-018, FR-020)
- [x] T020 [US3] Failing component tests in `ui/tests/component/project-row-progress.test.ts`, then the row in
  `ui/src/renderer/sidebar/project-row-progress.tsx`, `projects-panel.tsx` and `theme.css`: path replaced and returned, two
  rows at once, busy and described, theme colours on an ordinary and the active row, reduced motion; and, in T001's file, an E2E
  that holds a load and measures the row and the list before, during and after, and that a file changed in a project not
  shown is in its tree on return (FR-006, FR-021 to FR-023)

## Phase 6: Polish

- [x] T021 Docs in the same change: `docs/architecture.md` (watch lifetime), the guide's projects page and guide map, and the
  skills `throng-explorer-fileops`, `throng-renderer-ui` and `throng-editor-documents`
- [x] T022 Run T001 on this machine and record the figures in the PR; lint, typecheck, unit and component suites green

## Dependencies

- T001 first. T002 before T004 and T013. T003 → T004 → T005 → T006 → T008. T007 after T004.
- US2 needs nothing from US1. US3 uses the seams of T008, T010 and T011.
- T014 and T017 can be done at any time.

## Implementation strategy

US1 is the MVP. US2 is independent and small. US3 last, since its bar cannot move while a window is held.
