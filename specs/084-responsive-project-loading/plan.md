# Implementation Plan: Responsive Project Loading

**Branch**: `feature/S084-I922-responsive-project-loading` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/084-responsive-project-loading/spec.md`

## Summary

Stop project opens, switches and category toggles holding any window, and show what an unavoidable wait is for. The
measured causes ([research.md](research.md)) are the project's folder watch, rebuilt synchronously in UI main on every
switch; Markdown sanitising and layout in one task; panels mounted in one commit; and a category toggle that waits for
its save and a full reload. The fix keeps one watch per loaded project and opens it in slices, slices the Markdown draw,
mounts panels one per task, makes the toggle optimistic, and adds a per-project load store that feeds the row.

## Technical Context

**Language/Version**: TypeScript 7.x, Node 24 (ESM)

**Primary Dependencies**: Electron, React 19.3, markdown-it, DOMPurify, xterm.js. No new dependency.

**Storage**: None new. The daemon's SQLite schema is unchanged.

**Testing**: vitest (unit, component, integration, contract), Playwright E2E

**Target Platform**: Windows, Linux, macOS

**Project Type**: Desktop app, npm workspaces monorepo

**Performance Goals**: no task over 100 ms in UI main or a renderer during an open, a switch, a tab's first showing or a
category toggle

**Constraints**: slices of about 10 ms; 250 ms before progress shows; the row's geometry fixed

**Scale/Scope**: 15,000 folders and 70,000 files in a project; 50 projects in 5 categories

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| II Platform abstraction | The sliced walk lives in the Linux per-directory watch. Windows and macOS keep their native recursive watch, whose open is already immediate. The folder-watch limit is a fact of the platform package, absent where the OS has none. Keeping a watch per loaded project is common code. |
| V Test-first | Each story starts with a failing test at the lowest layer that shows it. One E2E measures long tasks in both processes. |
| VI Simple UX, one condition one notice | A failed toggle keeps the one project notice. A failed panel keeps its own banner. Progress is not a notice. |
| VIII SOLID, YAGNI | The slicer is one small helper per process. No scheduler, no background panels. |
| X Externalised configuration | 250 ms and the slice budget are named constants, not settings (spec Assumptions). |
| XI Dockable workspace | Panels stay mounted only while shown. |
| XII Responsive UI | The feature is this principle applied to loading. Measurements are in research.md and go in the PR. |
| XIII Failures leave a trace | A failed walk slice reaches the watch's existing failure route. Every new catch logs. |
| Themeable, accessible | The bar uses the row's own theme colours. `role="progressbar"`, `aria-busy`, a description, no live region. |
| Docs currency | Guide page on projects, `docs/architecture.md` (watch lifetime), owning skills. |

No violations. Re-checked after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/084-responsive-project-loading/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/loaded-roots.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/work/run-in-slices.ts  # the one slicer, for both processes
packages/ui/src/main/
├── directory-tree-watch.ts      # walk, rescope and close in slices; ensure(dir)
├── node-file-watcher.ts         # passes ensure through
├── shared-file-watcher.ts       # a reader below a watch ensures its folder first
├── explorer-watcher.ts          # one watch per loaded root, within the platform's limit
├── project-file-index.ts        # keeps the index of a loaded root
├── files-ipc.ts                 # throng:files:loadedRoots
└── main.ts                      # re-asks the watch only on a real change
packages/platform/src/               # the folder-watch limit
packages/ui/src/preload/preload.cts
packages/ui/src/renderer/
├── state/loaded-roots.tsx       # tells main which projects are loaded
├── state/projects-store.tsx     # optimistic toggle; begins a load
├── state/category-toggles.ts    # the unsaved-toggle model (pure)
├── state/workspace-store.tsx    # joins a layout load under way; layout part
├── state/project-load-model.ts  # parts, fraction, status text (pure)
├── state/project-load-store.ts  # per-project loads
├── workspace/mount-turns.ts     # one panel body per task
├── workspace/panel-body.tsx
├── sidebar/project-row-progress.tsx
├── sidebar/projects-panel.tsx
└── preview/providers/markdown/  # sliced sanitise and insertion
packages/ui/tests/{unit,component,integration,e2e}/
```

**Structure Decision**: Existing packages. Changes are in `packages/ui`, with one platform fact in `packages/platform` and
its interface in core. The daemon and the IPC contract package are untouched.

## Complexity Tracking

None.
