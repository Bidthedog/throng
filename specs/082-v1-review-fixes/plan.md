# Implementation Plan: v1.0.0 review fixes

**Branch**: `feature/S082-I694-v1-review-fixes` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/082-v1-review-fixes/spec.md`

## Summary

Close all 87 items of the v1.0.0 review (#694): one requirement group per area, each fix landing behind a test that
fails first (FR-158). The work is corrective almost everywhere; three pieces are new surface: the external-programs
setting with its first-start confirmation dialog (FR-014 to FR-014e), the **Ask before opening a file in the OS**
prompt (FR-001b, FR-001c) and the **Ask before a multi-line paste** prompt (FR-044 to FR-046). Both prompts reuse the
external-link prompt (080 FR-063, FR-070). Every other fix restores a guarantee an earlier spec already makes.

Following Q4, this plan names the files each item touches and the shape of the fix. It gives no exploit detail. The
repro steps and code leads live in the private findings record, which never leaves the workstation. Implementers read
it there.

## Technical Context

**Language/Version**: TypeScript 5.x (strict), Node 24 (bundled runtime), Electron (current pin)

**Primary Dependencies**: React 19 renderer, CodeMirror 6, xterm.js, node-pty, koffi (Windows FFI), better-sqlite3,
markdown-it, pdf.js, SheetJS, mermaid

**Storage**: SQLite store in the background component (`packages/persistence`), JSON config files (settings,
keybindings, themes) through the config store, per-file document state rows

**Testing**: Vitest projects `unit`, `unit-isolated`, `component`, `integration`, `contract`; Playwright E2E
(`packages/ui/tests/e2e`, tags `@core`/`@extended` plus a category). `td` drives each through
`.test-discipline/adapters.json`

**Target Platform**: Windows 10/11 x64, Linux (deb, rpm, AppImage), macOS (arm64, x64). All three together (Principle
II); macOS proven by CI only

**Project Type**: desktop app (Electron) in an npm-workspaces monorepo, with a detached background component and a
terminal host

**Performance Goals**: link detection linear per line (SC-057: 100k chars under 50 ms); keyboard-mode processing for
500 KB under 100 ms (SC-022); Markdown render linear (SC-025); task toggle under 200 ms; echo within 061 SC-002 and
SC-005

**Constraints**: Principle XII (no renderer or main-thread stall); no exploit detail in any public artifact before the
advisories; nothing pushed until every fix has landed (maintainer instruction, 2026-11-30); every gate runs locally
first

**Scale/Scope**: 87 review items, 36 stories and about 180 requirements across all nine packages, the installers and
four workflows

### Named constants (spec Assumptions)

| Constant | Value | Home | Why |
|---|---|---|---|
| `KITTY_KEYBOARD_STACK_MAX` | 32 | `packages/core/src/terminal/kitty-keyboard.ts` | Kitty's own implementation caps its stack; 32 exceeds any real nesting |
| `WORKBOOK_CELL_MAX` | 2,000,000 cells per sheet | `packages/ui/src/renderer/preview/providers/spreadsheet/workbook-read.ts` | Holds a densified 1 MB hostile workbook out; leaves real 100k-row sheets usable |
| `PDF_PAGE_PIXEL_MAX` | 16,777,216 (4096²) | `packages/ui/src/renderer/preview/providers/pdf/pdf-renderer.ts` | The bottom of the 16 to 33 MP range mainstream PDF viewers use (spec Assumptions) |
| copy bound | `MAX_IMAGE_PIXELS` (100,000,000), reused | `packages/ui/src/renderer/preview/blocks/picture.ts` | The spec bounds the copy at no more than the picture pixel bound; one constant, one rule |
| `PASTE_PROMPT_PREVIEW_LINES` | 12 | renderer paste prompt | First lines plus the total count (FR-044) |

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / gate | Verdict | How the plan meets it |
|---|---|---|
| I Project-first isolation | ✅ | FR-063, FR-094, FR-013 confine embeds, pastes and OS drags to the real project root |
| II Platform-abstracted core | ✅ | Executable classification, other-machine test, trash trust, endpoint ownership and program detection each sit behind a seam with a contract test every OS answers; all three platforms in one change |
| III Detached terminals | ✅ | FR-036/037/038 restore one shell per panel and correct host reconnects; FR-113 to FR-123 end sessions on every destroy route |
| IV Native terminals, auto-detection | ✅ | Detected shells become proposals the user confirms (8.6.0); detection skips launch and project folders |
| V Test-first (NON-NEGOTIABLE) | ✅ | Every task pair is failing test then fix, lowest layer first (FR-158); FR-018 and FR-075 add static guards |
| VI Discoverable UX | ✅ | Every new prompt carries the button that reveals its setting; the program-path dialog explains each program |
| VII Change review | ✅ | No change to the combined edit list |
| VIII SOLID/DRY/YAGNI | ✅ | Both new prompts reuse the external-link dialog; one program resolver; one real-file identity |
| IX DI and composition root | ✅ | The program resolver, classification seam and host-locality seam are constructor-injected from each composition root |
| X Externalised configuration | ✅ | Two new settings plus `externalPrograms.paths`, each with an editor descriptor; **external programs are the user's to confirm** (8.6.0 to 9.1.0) is met in full and its known-violations list closes |
| XI One document, one state | ✅ | FR-099 to FR-106 key documents by real file, share language and indentation across windows, order undo after pending keystrokes |
| XII Responsive UI | ✅ | Linear link detection, bounded kitty stack, linear Markdown and task toggle, bounded workbook and PDF paint |
| XIII Every failure leaves a trace | ✅ | Save All names skipped editors; refused undos, drops and toggles each raise one notice; the theme upgrade logs a skip |
| Config editors in sync | ✅ | Descriptors for `confirmations.openFileInOs`, `confirmations.multiLinePaste`, `externalPrograms.paths` |
| Themeable icon controls | ✅ | New dialogs use existing icon controls only |
| Digit grouping | ✅ | The paste prompt's line count and every bound notice use the shared formatter |
| Docs currency | ✅ | FR-014e, FR-160: guide pages for external programs and the two prompts, preferences.md, threat-model.md |
| Incremental delivery | ✅ | Area-by-area commits; push withheld until every fix lands (maintainer instruction) |

No violations. Complexity Tracking stays empty.

## Project Structure

### Documentation (this feature)

```text
specs/082-v1-review-fixes/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── settings.md
│   ├── ipc.md
│   └── platform-seams.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source code by area

Each row names the files an item's fix lands in. Tests sit beside them under the package's `tests/<layer>/`.

| Area (stories) | Items | Files |
|---|---|---|
| A. Links and OS hand-off (US1, US2, US24) | R-0, R-7, R-8, R-24, R-71, R-84 | `packages/core/src/links/` (`executable.ts` new, `host-locality.ts` new, `sanitise.ts`, `protocol-uri.ts`); `packages/ui/src/renderer/links/link-actions.ts`, `terminal-link-activation.ts`; `packages/ui/src/main/file-link-resolver.ts`, `link-ipc.ts`, `electron-shell-integration.ts`, `external-url.ts`, `os-drag.ts`; `packages/ui/src/renderer/editor/use-editor.ts`, `terminal/terminal-panel.tsx`, `terminal/use-terminal.ts` (directory reports), `preview/preview-panel.tsx`, `preview/editor-open.tsx`; `packages/ui/src/renderer/explorer/` implicit-open routes, Quick Open, panel drop; platform seams for classification and locality |
| B. External programs, installers, shell integration (US3, US9, US34) | R-1, R-30, R-33, R-36, R-40, R-63, R-67 | `packages/core/src/config/external-programs.ts` new (catalogue, resolver contract); `packages/platform-*/src/*-program-detection.ts` new; every helper call site: `platform-node/src/git-ignore-oracle.ts`, `platform-windows/src/windows-shell-detection.ts`, `windows-file-manager-registration.ts`, `windows-font-enumeration.ts`, `windows-seams.ts`, `node-pty-host.ts`, `ui/src/main/recycle-bin-restore.ts`, `platform-macos/src/macos-simple-services.ts`, `macos-command-line-install.ts`, `platform-linux/src/linux-simple-services.ts`, `proc-table.ts`, `platform-node/src/posix/posix-shell-detection.ts`; `ui/src/main/daemon-lifecycle.ts`; `ui/src/renderer/external-programs/` new (dialog, Preferences editor); `packaging/installer.nsh`; `packages/core/src/config/msi-project.ts`; `daemon` reap-orphans; static guard test |
| C. Endpoints, process identity, persistence (US4, US13, US25) | R-6, R-17, R-18, R-28, R-39, R-66, R-73, R-75, R-76, R-78, R-79 | `packages/core/src/config/pipe-endpoint.ts`; `ui/src/main/composition-root.ts`, `daemon-lifecycle.ts`, single-instance; `daemon/src/composition-root.ts`, `pty-agent-entry.ts`, `pty-agent-host.ts`, `terminal-service.ts`, `terminal-events.ts`, `document-service.ts`; `platform-linux/src/linux-host.ts`, `platform-macos/src/macos-host.ts`, owner-only dir; `persistence/src/migration-runner.ts` and migrations; `core/src/resources/hierarchy.ts`; `platform-windows/src/windows-network-trace.ts`; `ui/src/renderer/explorer/use-explorer-data.ts` (prune caller) |
| D. Terminal input and output (US5, US6, US26) | R-11, R-12, R-13, R-14 | `core/src/terminal/kitty-keyboard.ts`, `negotiation-scan.ts`, `drop-paths.ts`; `ui/src/renderer/terminal/use-terminal.ts`, `terminal-panel.tsx`; paste prompt in `ui/src/renderer/terminal/paste-prompt.tsx` new (reuses the external-link dialog) |
| E. Previews (US7, US17, US30) | R-10, R-23, R-27, R-38, R-48, R-49, R-50, R-56, R-60, R-69, R-70, R-85, R-86 | `ui/src/renderer/preview/providers/spreadsheet/` (`workbook-read.ts`, `spreadsheet-body.tsx`, worker); `providers/markdown/wikilinks.ts`; `core/src/preview/task-toggle.ts`, `ui/src/renderer/preview/task-toggle.ts`, `ui/src/main/task-toggle-service.ts`; `providers/pdf/pdf-renderer.ts`, `pdf-body.tsx`; `preview/diagram/rasterise.ts`, `blocks/picture.ts`; `ui/src/main/preview-service.ts`; `providers/csv/csv-body.tsx`, `column-widths.ts`; `preview/open-in-editor.ts`; `ui/src/main/ghost-window.ts` and every theme-to-CSS path |
| F. CI, release, distribution (US8, US33, US36) | R-61, R-62, R-64, R-65 | `.github/workflows/release.yml`, `pipeline.yml`, `pages.yml`; `scripts/stage-runtime.mjs`, `scripts/site.mjs`, `scripts/artifact-set.mjs`, release preflight and notes renderer; `.claude/skills/throng-release/` runbook; workflow static tests |
| G. File operations (US10, US11, US12) | R-2, R-9, R-25, R-26, R-29, R-34, R-41, R-42, R-68, R-74, R-77 | `ui/src/main/transfer-service.ts`, `files-service.ts`, `node-file-system.ts`, `atomic-file-replace.ts`, `file-search-service.ts`, `recycle-bin-restore.ts`; `core/src/explorer/undo-stack.ts`, `file-index.ts`; `platform-windows/src/windows-seams.ts` (restore); `platform-linux/src/linux-trash.ts`; `ui/src/renderer/explorer/use-explorer-data.ts` |
| H. Editors, save, quit (US14, US15, US27) | R-19, R-21, R-22, R-31, R-46, R-47, R-58, R-59 | `ui/src/main/editor-coordinator.ts`, `editor-service.ts`, `main.ts` (session end, quit drain); `core` document authority; `ui/src/renderer/editor/` (`use-editor.ts`, `language-override.ts`, `commands.ts`, `editor-save-all.ts`, document replica) |
| I. Tabs, sub-workspaces, windows (US16, US28, US29) | R-3, R-4, R-43, R-44, R-45, R-51, R-52, R-72 | `ui/src/renderer/workspace/tab-group.tsx`, `panel-body.tsx`, `drop-target.tsx`; `ui/src/renderer/sidebar/subworkspaces-panel.tsx`, `subworkspaces-store.tsx`; `daemon/src/subworkspace-service.ts`; `ui/src/main/subworkspace-open.ts`, `main.ts` (properties, close); `core/src/display/static-display-info.ts` |
| J. Preferences and themes (US18, US19, US35) | R-5, R-20, R-35, R-54, R-55 | `ui/src/renderer/preferences/themes-tab.tsx`, `settings-tab.tsx`, `keybindings-tab.tsx`; `ui/src/main/shipped-defaults-service.ts`, `config-write-ipc.ts`; `core/src/config/shipped-defaults.ts` |
| K. Find, replace, link detection (US20, US21, US31) | R-15, R-16, R-37, R-53 | `core/src/search/replace-model.ts`; `ui/src/main/replace-commit-service.ts`; `ui/src/renderer/find-in-files/result-open.ts`, `commit-replace.ts`; `core/src/links/protocol-uri.ts`, `detect.ts`, `scan-line.ts` |
| L. Logs privacy (US22, US23, US32) | R-32, R-57, R-80, R-81, R-82, R-83 | `ui/src/renderer/common/notification.tsx`; `explorer/paste-failure-notice.ts`; `workspace/panel-error-boundary.tsx`; `print/print-failure.ts`; `ui/src/main/notice-log.ts`, `diagnostics-ipc.ts`, `daemon-lifecycle.ts`; `platform-node/src/node-file-log.ts`, `core` rotation |
| X. Cross-cutting | FR-158 to FR-161 | supersession notes in 005, 006, 010, 023, 024, 030, 032, 043, 045, 050, 054, 058, 067, 069, 074, 080; `docs/`, `site/guide/`, `docs/threat-model.md`; E2E harness seeding of `externalPrograms.paths` |

**Structure Decision**: Existing monorepo layout. New files only where a new seam or surface needs one: the
executable and host-locality modules in core, the external-programs catalogue and resolver, per-platform detection,
the program-path dialog and its Preferences editor, the paste prompt. Everything else edits existing modules.

## Implementation boundaries

The implement step routes work by application boundary (orchestration rule: at most five agents):

| Boundary | Areas | Owning skills |
|---|---|---|
| main-files | G, C (persistence, prune, migrations), L | throng-explorer-fileops, throng-daemon-persistence, throng-failure-notices |
| terminal-platform | B, C (endpoints, host, identity, resources), D | throng-terminal-pty, throng-daemon-persistence, throng-config-preferences |
| renderer-workspace | H, I, J | throng-editor-documents, throng-renderer-ui, throng-config-preferences |
| links-previews | A, E, K | throng-renderer-ui, throng-explorer-fileops |
| release-ci | F, X (docs, supersession notes, guide) | throng-release, throng-docs, throng-guide-upkeep, throng-spec-governance |

The E2E harness change (seeding `externalPrograms.paths`) belongs to terminal-platform, which owns the setting, and
lands before any E2E work that launches the app.

## Delivery and verification

- Commits land area by area on this branch. **Nothing is pushed** until every item is fixed (maintainer instruction,
  2026-11-30). The spec's area-PR delivery (Assumptions) starts after that.
- Every gate runs locally first: lint, typecheck per package, unit, component, contract, the integration files the
  change touches, then the E2E specs covering each user-visible change at one worker. The full `pipeline.yml` run on
  three platforms comes only after the maintainer pushes.
- Windows- and macOS-specific fixes (FR-159's list) get their contract and unit tests locally. Their platform proof is
  the `pipeline.yml` dispatch after push.

## Complexity Tracking

No constitution violations to justify.
