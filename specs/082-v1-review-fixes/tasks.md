---
description: "Tasks for spec 082, v1.0.0 review fixes"
---

# Tasks: v1.0.0 review fixes

**Input**: `specs/082-v1-review-fixes/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: Required. FR-158 makes every review item land with a test at the lowest layer that fails before the fix.
Each test task comes before its fix, and the test must be run and seen failing for the reported reason before the fix
starts. Implementers read the item's repro and code leads in the private findings record
(`.claude/worktrees/I694-review-private/findings.md`, section `## <n>.` for R-n) and, for D8, D10 and D13, the
private design note beside it. Both stay in place until every task here is ticked: no worktree clean-up may remove
that folder before then. Neither file is ever committed, and no test name, comment or commit message may carry
more detail than spec.md.

**Organization**: One phase per user story, in spec priority order. The boundary in each phase header is the
implementing agent (plan.md, *Implementation boundaries*).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with the task before it (different files, no dependency)
- Test paths follow the repo layout: `packages/<pkg>/tests/{unit,component,integration,contract}/`

---

## Phase 1: Setup

- [x] T001 Add the private-material guard: a unit test that fails when any tracked file under `specs/082-v1-review-fixes/` or `docs/threat-model.md` contains a string from a denylist the test reads from the private findings record when present and skips when absent, in `packages/ui/tests/unit/spec-082-disclosure.test.ts`

---

## Phase 2: Foundational (blocks US1, US3, US5 and every E2E launch)

**Boundary**: terminal-platform (T002 to T016), links-previews (T017 to T019)

- [x] T002 Write failing unit tests for the external-programs catalogue and resolver states (`ok`, `notSet`, `missing`; data-model.md `ExternalProgram.*`, `ProgramResolution`, `externalPrograms.paths` states) in `packages/core/tests/unit/external-programs.test.ts`
- [x] T003 Implement the catalogue (every helper id and `shell:<flavourId>`, with purpose, withoutIt, candidates, searchName) and the pure resolver in `packages/core/src/config/external-programs.ts`, exported from `packages/core/src/index.ts`
- [x] T004 Write failing unit tests for the settings descriptors `externalPrograms.paths`, `externalPrograms.autoEmpty`, `confirmations.openFileInOs` and `confirmations.multiLinePaste` (contracts/settings.md), including that shipped defaults never write an `externalPrograms.paths` key, in `packages/core/tests/unit/settings-metadata-082.test.ts`
- [x] T005 Add the four descriptors and a new External programs group in `packages/core/src/config/settings-metadata.ts`, the settings schema entries in `packages/core/src/config/settings.ts`, and keep the shipped-defaults generator from emitting `externalPrograms.paths` in `packages/core/src/config/shipped-defaults.ts`
- [x] T006 Write a failing contract test for the `ProgramDetection` seam (contracts/platform-seams.md): skips relative and `.` PATH entries, the launch folder and project roots, never spawns, in `packages/platform/tests/unit/program-detection-contract.ts` run from `packages/platform-windows/tests/contract/program-detection.test.ts`, `packages/platform-linux/tests/contract/program-detection.test.ts` and `packages/platform-macos/tests/contract/program-detection.test.ts`
- [x] T007 Implement `ProgramDetection` in `packages/platform/src/program-detection.ts` (interface) and `packages/platform-windows/src/windows-program-detection.ts`, `packages/platform-linux/src/linux-program-detection.ts`, `packages/platform-macos/src/macos-program-detection.ts`, wired in each composition root
- [x] T008 Write a failing unit test for the start gate in main: an unconfirmed set holds terminal attach and helper calls; a fully seeded settings file shows no dialog (FR-014b, FR-014b3); later finds list only absent and `autoEmpty` ids (FR-014b2) in `packages/ui/tests/unit/external-programs-gate.test.ts`
- [x] T009 Implement the gate and IPC `throng:externalPrograms:state` / `:confirm` (contracts/ipc.md) in `packages/ui/src/main/external-programs-service.ts`, registered from `packages/ui/src/main/main.ts` and `packages/ui/src/preload/preload.cts`, with shapes in `packages/ipc-contract/src/external-programs.ts`
- [x] T010 Write a failing contract test for the `externalPrograms.configure` daemon message and that the daemon starts no helper or shell before it arrives in `packages/daemon/tests/contract/external-programs-configure.test.ts`
- [x] T011 Implement the daemon-side resolver and the configure handler in `packages/daemon/src/external-program-resolver.ts`, wired in `packages/daemon/src/composition-root.ts`; the UI sends the map at connect and on change from `packages/ui/src/main/daemon-lifecycle.ts`
- [x] T012 Write failing component tests for the first-start dialog: no close button, Esc and backdrop inert, Confirm stores every row as shown, clearing a row stores `""` (FR-014b, FR-014b1) in `packages/ui/tests/component/external-programs-dialog.test.ts`
- [x] T013 Implement the dialog in `packages/ui/src/renderer/external-programs/external-programs-dialog.tsx`, mounted before workspace restore in `packages/ui/src/renderer/app.tsx`
- [x] T014 Write failing component tests for the External programs Preferences editor (Browse, Clear, refuses relative or bare names; data-model.md `externalPrograms.paths` validation) in `packages/ui/tests/component/external-programs-editor.test.ts`
- [x] T015 Implement the editor in `packages/ui/src/renderer/preferences/external-programs-editor.tsx` and register it for `externalPrograms.paths` in `packages/ui/src/renderer/preferences/settings-tab.tsx`
- [x] T016 Seed `externalPrograms.paths` for every catalogue id from the runner's own detection before every launch in the E2E harness (`packages/ui/tests/e2e/support/` seed helper, both `openApp()` and `runOwnApp`), and assert in a unit test that the seed covers the whole catalogue in `packages/ui/tests/unit/e2e-seed-external-programs.test.ts`
- [x] T017 Write failing tests for a generalised consent prompt on the external-link prompt's channel: the ask carries a kind (title, item text, confirm label, the setting key Change in Preferences reveals), Cancel is focused, one prompt at a time, window close is Cancel; main side in `packages/ui/tests/unit/link-prompt-kinds.test.ts`, renderer side in `packages/ui/tests/component/link-prompt-host-kinds.test.ts`
- [x] T018 Generalise the ask in `packages/ui/src/main/link-prompt.ts` (exported `askConsent(deps, kind, item)`; `askToOpenLink` becomes the `externalLink` kind) and draw every kind in `packages/ui/src/renderer/link-prompt/link-prompt-host.tsx`; expose a renderer-local ask for prompts the renderer raises itself (the paste prompt)
- [x] T019 Run the existing link-prompt tests narrowly and fix any assertion on the old shape in the same commit (the tests covering the change)

**Checkpoint**: settings, resolver, gate, dialog, editor and the harness seed exist; the consent prompt is shared.

---

## Phase 3: US1 - A link never runs a program (P1) 🎯 MVP

**Boundary**: links-previews

- [x] T020 [US1] Write failing unit tests for executable classification over the fixed tables: PATHEXT plus the shipped high-risk list on Windows, execute bit, binary headers and launcher types on POSIX, application bundles as executable folders, macro documents not (FR-003, FR-003a, FR-004) in `packages/core/tests/unit/links/executable.test.ts`
- [x] T021 [US1] Implement the classifier in `packages/core/src/links/executable.ts` and replace the old classification it supersedes (045 FR-039a) at its call sites
- [x] T022 [US1] Write a failing contract test for the `ExecutableProbe` seam (never executes) in `packages/platform/tests/unit/executable-probe-contract.ts` run from each platform's `tests/contract/executable-probe.test.ts`
- [x] T023 [US1] Implement `ExecutableProbe` per platform in `packages/platform-node/src/node-executable-probe.ts` (shared POSIX and Windows stat plus a 4-byte read), wired in `packages/ui/src/main/composition-root.ts`
- [x] T024 [US1] Write failing unit tests that a followed link to an executable the editor refuses, and to an application bundle or a missing path under one, returns `revealed-not-run` and reveals, never opens, for every link route, with Open unsupported files in the OS on and off (FR-001, FR-002, FR-004, SC-001) in `packages/ui/tests/unit/file-link-resolver-executable.test.ts`
- [x] T025 [US1] Implement the `revealed-not-run` outcome and the bundle check on the folder and parent-reveal routes in `packages/ui/src/main/file-link-resolver.ts`, `packages/ui/src/main/link-ipc.ts` and `packages/ui/src/main/electron-shell-integration.ts`, with the result shape in `packages/ipc-contract`
- [x] T026 [US1] Write failing component tests for the not-run inline notice: one per panel and path, a repeat flashes, no Run button, Open Program still runs (FR-002, SC-002) in `packages/ui/tests/component/link-not-run-notice.test.ts`
- [x] T027 [US1] Raise the notice from `packages/ui/src/renderer/links/link-actions.ts` for editor, terminal, preview body and front matter routes (`editor/use-editor.ts`, `terminal/terminal-panel.tsx`, `preview/preview-panel.tsx`, `preview/editor-open.tsx`)
- [x] T028 [US1] Write a failing unit test that File Explorer's Open in OS Explorer on a bundle reveals it selected in `packages/ui/tests/unit/open-in-os-explorer-bundle.test.ts`
- [x] T029 [US1] Route Open in OS Explorer for bundles through the reveal in `packages/ui/src/main/electron-shell-integration.ts`
- [x] T030 [US1] Write failing component tests for the implicit-route prompt (explorer double-click and Enter, Quick Open, panel drop, a followed link to a non-executable refused file): prompt first, Cancel hands nothing over, confirm behaves as Open in OS Default Program, setting off skips it, explicit route never asks (FR-001a to FR-001c) in `packages/ui/tests/component/open-in-os-consent.test.ts`
- [x] T031 [US1] Ask in main before every implicit hand-off (`askConsent` openInOs kind in `packages/ui/src/main/link-ipc.ts`, `throng:links:open`), route the explorer, Quick Open, panel drop and link follow through the one renderer route `packages/ui/src/renderer/links/use-open-in-os.ts`, and mark Open in OS Default Program `route: explicit` [derived: main-side asking replaces the renderer consent token]

---

## Phase 4: US2 - Links and terminal output stay on this machine (P1)

**Boundary**: links-previews (T032 to T037), terminal-platform (T038 to T041)

- [x] T032 [US2] Write failing unit tests for host locality: UNC, `//host`, `file://host`, mapped drives and network mounts are remote; localhost, loopback, own host name, own addresses and WSL hosts are local; nothing is contacted (FR-005a) in `packages/core/tests/unit/links/host-locality.test.ts`
- [x] T033 [US2] Implement `packages/core/src/links/host-locality.ts` and the `HostLocality` seam per platform (`packages/platform-node/src/node-host-locality.ts`) with a contract test in each platform's `tests/contract/host-locality.test.ts`
- [x] T034 [US2] Write failing unit tests that following a remote target returns `needs-confirm` before any filesystem call, Open re-follows by class rule, the menu does no existence check for remote targets, and the project-root host and the terminal's directory host do not prompt (FR-005 to FR-007, SC-003) in `packages/ui/tests/unit/file-link-resolver-remote.test.ts`
- [x] T035 [US2] Implement the remote check before resolution and the menu skip in `packages/ui/src/main/file-link-resolver.ts` and `packages/ui/src/main/link-ipc.ts`
- [x] T036 [US2] Write failing unit tests that a remote follow asks the `externalLink` consent kind naming the full target with its host, governed by `confirmations.openExternalLink`, and that Cancel, Esc or window close contacts nothing, in `packages/ui/tests/unit/link-remote-prompt.test.ts`
- [x] T037 [US2] Ask from main before resolving in `packages/ui/src/main/link-ipc.ts` through `askConsent` (`packages/ui/src/main/link-prompt.ts`); the renderer's `packages/ui/src/renderer/links/link-actions.ts` needs no new branch
- [x] T038 [US2] Write failing unit tests that directory reports are accepted only from a flavour with shell integration on, that output a program prints does not change the panel directory, and that relative, other-scheme and malformed reports are ignored while share paths are accepted (FR-008, FR-009, SC-004) in `packages/ui/tests/unit/terminal-directory-reports.test.ts`
- [x] T039 [US2] Implement the acceptance rule in `packages/ui/src/renderer/terminal/use-terminal.ts` and `packages/ui/src/renderer/terminal/cwd-store.ts`
- [x] T040 [US2] Write a failing unit test that a remembered directory outside the project starts at the root with no stat and no vanished notice (FR-010) in `packages/ui/tests/unit/terminal-start-directory.test.ts`
- [x] T041 [US2] Implement the containment-before-stat order in `packages/ui/src/renderer/terminal/terminal-panel.tsx` and the start-directory helper it uses

---

## Phase 5: US3 - Opening a folder or running an installer never runs a planted program (P1)

**Boundary**: terminal-platform

- [x] T042 [US3] Write a failing static-guard unit test that fails on any `spawn`/`execFile`/`exec`/`fork` in `packages/*/src` whose program is not a resolver result, a throng binary or an allowlisted absolute OS path, and on NSIS `nsExec`/`ExecWait` of a bare name (FR-018, SC-006) in `packages/ui/tests/unit/external-program-guard.test.ts`
- [x] T043 [US3] Route `git` and `xcode-select` through the resolver, keeping today's behaviour when absent (FR-016), in `packages/platform-node/src/git-ignore-oracle.ts`
- [x] T044 [US3] Route `reg` through the resolver in `packages/platform-windows/src/windows-shell-detection.ts` and `packages/platform-windows/src/windows-file-manager-registration.ts`
- [x] T045 [US3] Route `powershell.exe`, `taskkill`, `whoami.exe`, `explorer.exe` and `rundll32.exe` through the resolver in `packages/platform-windows/src/windows-font-enumeration.ts`, `windows-seams.ts`, `node-pty-host.ts` and `packages/ui/src/main/recycle-bin-restore.ts`
- [x] T046 [US3] Route `osascript`, `mount`, `stat`, `id` and `dscacheutil` through the resolver in `packages/platform-macos/src/macos-simple-services.ts`, `macos-command-line-install.ts` and the macOS seams that start them
- [x] T047 [US3] Route `fc-list`, `getconf` and `/bin/sh` through the resolver in `packages/platform-linux/src/linux-simple-services.ts`, `packages/platform-linux/src/proc-table.ts` and the Linux restart path
- [x] T048 [US3] Write failing unit tests that shell detection proposes paths only from absolute entries outside the launch and project folders, runs no detected shell before confirmation, and that a custom flavour refuses a bare name, in `packages/platform-node/tests/unit/shell-detection-confirmed.test.ts`
- [x] T049 [US3] Implement in `packages/platform-windows/src/windows-shell-detection.ts`, `packages/platform-node/src/posix/posix-shell-detection.ts` and the flavour validation in `packages/core/src/config/settings.ts`
- [x] T050 [US3] Write a failing unit test that the background component never falls back to a bare `node` (FR-014) in `packages/ui/tests/unit/daemon-runtime-path.test.ts`
- [x] T051 [US3] Remove the fallback and raise the one missing-runtime notice in `packages/ui/src/main/daemon-lifecycle.ts`
- [x] T052 [US3] Write failing unit tests for the guard: a `missing` path starts nothing, raises one notice per program with a Show setting button, and the feature degrades; a `notSet` feature renders disabled with a link (FR-014b1, FR-014d) in `packages/ui/tests/unit/external-program-notices.test.ts`
- [x] T053 [US3] Implement the notice in `packages/ui/src/renderer/external-programs/program-notice.ts` and the disabled states at each dependent feature's surface
- [x] T054 [US3] Write failing unit tests that orphan clean-up ends only processes attributable to an earlier throng component of the same account and leaves foreign headless hosts and other accounts' processes alone, while still ending throng's own (FR-019, SC-007) in `packages/daemon/tests/unit/reap-orphans-attribution.test.ts`
- [x] T055 [US3] Implement attribution in `packages/daemon/src/reap-orphans.ts` and `packages/platform-windows/src/windows-seams.ts`
- [x] T056 [US3] Write failing unit tests over `packaging/installer.nsh` text: PATH edit uses only absolute OS tools, keeps value kind and every other entry, removes only throng's entries (FR-017, FR-020, SC-008) in `packages/ui/tests/unit/installer-path-edit.test.ts`
- [x] T057 [US3] Rewrite the PATH edit and every other helper invocation in `packaging/installer.nsh`
- [x] T058 [US3] Write failing unit tests that the MSI custom actions carry paths with `$`, a backtick or `'` intact and that a failed elevation returns to the scope page with a message (FR-021, FR-022, SC-009) in `packages/core/tests/unit/msi-project-paths.test.ts`
- [x] T059 [US3] Fix argument passing and the elevation failure path in `packages/core/src/config/msi-project.ts`
- [x] T060 [US3] Write a failing unit test that release builds of the installer write no shared-location file (FR-023) in `packages/ui/tests/unit/installer-setup-log.test.ts`
- [x] T061 [US3] Compile the setup log only into verification builds under the account's own folder in `packaging/installer.nsh`, and point `scripts/verify-hand-tests.mjs` at the new location

---

## Phase 6: US4 - Your background component and terminals answer only to you (P1)

**Boundary**: terminal-platform

- [x] T062 [US4] Write a failing contract test for the `EndpointSecurity` seam (contracts/platform-seams.md; FR-026) in `packages/platform/tests/unit/endpoint-security-contract.ts` run from each platform's `tests/contract/endpoint-security.test.ts`
- [x] T063 [US4] Implement `EndpointSecurity` per platform (private design note D8) in `packages/platform-windows/src/windows-endpoint-security.ts` and `packages/platform-node/src/posix/posix-endpoint-security.ts`
- [x] T064 [US4] Write failing unit tests that the UI sends nothing and ends no process until the peer is confirmed, and raises one could-not-reach notice at once (FR-027 to FR-029, SC-012; SC-011's two-account proof is the post-push pipeline run) in `packages/ui/tests/unit/daemon-peer-confirmation.test.ts`
- [x] T065 [US4] Apply the seam to the background component and single-instance endpoints in `packages/core/src/config/pipe-endpoint.ts`, `packages/ui/src/main/composition-root.ts`, `packages/ui/src/main/daemon-lifecycle.ts` and `packages/daemon/src/composition-root.ts`
- [x] T066 [US4] Write a failing integration test that the elevated terminal host serves only the component that started it (FR-030, SC-013) in `packages/daemon/tests/integration/pty-agent-single-client.test.ts`
- [x] T067 [US4] Implement in `packages/daemon/src/pty-agent-entry.ts` and `packages/daemon/src/pty-agent-host.ts`
- [x] T068 [US4] Write failing contract tests for `RuntimeDir`: an unusable preferred folder falls back to a user-only location with no instruction the user cannot follow (FR-031, SC-014) in `packages/platform-linux/tests/contract/runtime-dir.test.ts` and `packages/platform-macos/tests/contract/runtime-dir.test.ts`
- [x] T069 [US4] Implement in `packages/platform-linux/src/linux-host.ts`, `packages/platform-macos/src/macos-host.ts` and the owner-only directory helper

---

## Phase 7: US5 - Paste and drop never run a command you did not submit (P1)

**Boundary**: terminal-platform

- [x] T070 [US5] Write failing unit tests for `sendPaste`: bracketed when the tracked mode is on, content cannot end the bracket early, single-line sends with no prompt, line breaks of every kind trigger the prompt when the mode is off and the setting on, setting off sends, empty sends nothing (FR-042 to FR-047, SC-020) in `packages/ui/tests/unit/terminal-send-paste.test.ts`
- [x] T071 [US5] Implement `sendPaste` (private design note D10) in `packages/ui/src/renderer/terminal/send-paste.ts` and route Ctrl+V, Shift+Insert and the menu's Paste through it in `packages/ui/src/renderer/terminal/use-terminal.ts`
- [x] T072 [US5] Write failing component tests for the paste prompt: preview of the first 12 lines and the grouped total count, Cancel focused, Esc and terminal exit send nothing, Paste sends once and refocuses, Change in Preferences reveals `confirmations.multiLinePaste`, a second paste flashes the open prompt (FR-044, FR-045) in `packages/ui/tests/component/terminal-paste-prompt.test.ts`
- [x] T073 [US5] Implement the prompt on the shared consent prompt in `packages/ui/src/renderer/terminal/paste-prompt.tsx`
- [x] T074 [US5] Write failing unit tests for drop argument building per flavour (one literal argument per name, refuse the whole drop with one notice when impossible, ordinary names keep 024 FR-005's form, wrapped under bracketed paste) (FR-048 to FR-051, SC-021) in `packages/core/tests/unit/terminal/drop-paths.test.ts`
- [x] T075 [US5] Implement in `packages/core/src/terminal/drop-paths.ts` and the drop handler in `packages/ui/src/renderer/terminal/terminal-panel.tsx`

---

## Phase 8: US6 - Terminal output cannot freeze throng's terminals (P1)

**Boundary**: terminal-platform

- [x] T076 [US6] Write failing unit tests: the history never exceeds `KITTY_KEYBOARD_STACK_MAX`, a push on a full stack evicts the oldest, over-pop falls back to no enhancement, and 100,000 pushes finish under 100 ms (FR-052, FR-053, SC-022) in `packages/core/tests/unit/terminal/kitty-keyboard-bound.test.ts`
- [x] T077 [US6] Implement the bounded in-place ring (data-model.md Kitty keyboard history) in `packages/core/src/terminal/kitty-keyboard.ts`
- [x] T078 [US6] Write a failing unit test that snapshot, adopt and the remembered history clamp to the bound (FR-054) in `packages/daemon/tests/unit/kitty-history-clamp.test.ts`
- [x] T079 [US6] Clamp in `packages/daemon/src/terminal-service.ts` and the view's adopt path in `packages/ui/src/renderer/terminal/use-terminal.ts`

---

## Phase 9: US7 - A hostile file cannot freeze, exhaust or escape a preview (P1)

**Boundary**: links-previews

- [x] T080 [US7] Write failing unit tests that a sparse wide workbook parses to sparse cells and an over-bound sheet returns `overBound` (data-model.md Workbook parse result; FR-057, FR-058, SC-024) in `packages/ui/tests/unit/preview/workbook-read-sparse.test.ts`
- [x] T081 [US7] Implement the sparse read and `WORKBOOK_CELL_MAX` in `packages/ui/src/renderer/preview/providers/spreadsheet/workbook-read.ts` and the over-bound notice in `spreadsheet-body.tsx`
- [x] T082 [US7] Write failing unit tests that Markdown render with unclosed `[[` and `![[` grows linearly (N vs 2N within 2.5x) and wikilinks still resolve (FR-059, SC-025) in `packages/ui/tests/unit/preview/wikilinks-linear.test.ts`
- [x] T083 [US7] Bound the closing search to the inline run in `packages/ui/src/renderer/preview/providers/markdown/wikilinks.ts`
- [x] T084 [US7] Write failing unit tests that locating a task line with a 200,000-whitespace line finishes within the toggle budget (FR-060) in `packages/core/tests/unit/preview/task-toggle-linear.test.ts`
- [x] T085 [US7] Make the task-line match linear in `packages/core/src/preview/task-toggle.ts`
- [x] T086 [US7] Write failing unit tests that a page paint never exceeds `PDF_PAGE_PIXEL_MAX` at any zoom and density, painting at the highest in-bound scale stretched to layout (FR-061, SC-026) in `packages/ui/tests/unit/preview/pdf-pixel-bound.test.ts`
- [x] T087 [US7] Implement the bound in `packages/ui/src/renderer/preview/providers/pdf/pdf-renderer.ts`
- [x] T088 [US7] Write failing unit tests that Copy Image and rich copy rasterise within `MAX_IMAGE_PIXELS`, keeping aspect ratio (FR-062, SC-027) in `packages/ui/tests/unit/preview/rasterise-bound.test.ts`
- [x] T089 [US7] Scale before rasterising in `packages/ui/src/renderer/preview/diagram/rasterise.ts`
- [x] T090 [US7] Write failing unit tests that a Mermaid embed reference is confined in decoded form before any stat, outside reports outside whether or not it exists, and no outside path is inspected (FR-063, SC-028) in `packages/ui/tests/unit/preview-service-embed-confine.test.ts`
- [x] T091 [US7] Reorder decode and containment in `packages/ui/src/main/preview-service.ts`
- [x] T092 [US7] Write failing unit tests that a theme colour value that is not a colour falls back to the token default and produces no markup, style rule or script in the ghost window and every theme-to-CSS path (FR-064) in `packages/ui/tests/unit/theme-colour-sanitise.test.ts`
- [x] T093 [US7] Validate colours at the shared theme-to-CSS boundary in `packages/core/src/config/` (the colour validator) and escape in `packages/ui/src/main/ghost-window.ts`

---

## Phase 10: US8 - Only master can sign or publish (P1)

**Boundary**: release-ci

- [x] T094 [US8] Write failing static tests over `.github/workflows/release.yml`: the signing job installs no package and runs no non-built-in module anywhere in the job, and refuses artifact names that do not match the declared form (FR-073 to FR-075, SC-032) in `packages/ui/tests/unit/release-signing-job.test.ts`
- [x] T095 [US8] Restructure the signing job to take artifact names as outputs from a secretless job and validate them, with no install step, in `.github/workflows/release.yml`
- [x] T096 [US8] Write failing unit tests that the release preflight refuses a missing or too-loose release-tag rule (FR-072) in `packages/ui/tests/unit/release-preflight.test.ts`
- [x] T097 [US8] Add the ruleset check to the preflight script and the runbook step that applies the rule in `scripts/release-preflight.mjs` and `.claude/skills/throng-release/` references (FR-071); record the ruleset JSON in `.github/rulesets/release-tags.json`

---

## Phase 11: US9 - Installing and uninstalling change only what throng owns (P1)

Covered by T056 to T061 (US3 phase shares the installer files). **Boundary**: terminal-platform

- [x] T098 [US9] Write a failing unit test that the in-use check finds a running copy under a folder whose name holds `$`, a backtick or `'` (FR-021, SC-009) in `packages/core/tests/unit/msi-in-use-paths.test.ts`
- [x] T099 [US9] Fix the in-use script's argument handling in `packages/core/src/config/msi-project.ts`

---

## Phase 12: US10 - Undoing a paste or drop never destroys work (P1)

**Boundary**: main-files

- [x] T100 [US10] Write failing integration tests against a temp folder: undo after an edit or an added file refuses and changes nothing; an unchanged undo trashes copies and restores replaced items; legacy entries refuse; refusal pops the entry with a can-no-longer-be-undone notice; a trash-unavailable refusal keeps it (FR-080 to FR-083a, SC-035) in `packages/ui/tests/integration/transfer-undo-safety.test.ts`
- [x] T101 [US10] Record `placed` at placement (data-model.md `PasteUndoEntry.placed`, `PlacedItem.*`) in `packages/ui/src/main/transfer-service.ts` and the persisted entry in `packages/core/src/fileop-undo/undo-stack.ts`
- [x] T102 [US10] Implement validate-then-act undo with recoverability check, trash instead of delete, and refusal results (contracts/ipc.md) in `packages/ui/src/main/transfer-service.ts`, and pop-on-refusal in `packages/ui/src/renderer/explorer/use-explorer-data.ts`
- [x] T103 [US10] Write failing integration tests that a step failing after validation puts back every step taken and names any item it could not (FR-084) in `packages/ui/tests/integration/transfer-undo-rollback.test.ts`
- [x] T104 [US10] Implement rollback in `packages/ui/src/main/transfer-service.ts`
- [x] T105 [US10] Write a failing integration test that a failed copy removes only what it created (FR-085) in `packages/ui/tests/integration/transfer-copy-failure-cleanup.test.ts`
- [x] T106 [US10] Track created entries and remove only those in `packages/ui/src/main/transfer-service.ts`

---

## Phase 13: US11 - Undo of a delete brings back your own file (P1)

**Boundary**: main-files

- [x] T107 [US11] Write failing integration tests that a partly failed delete records one undo entry for the recycled items, clears their language overrides, and an all-failed delete records nothing (FR-086, FR-087, SC-036) in `packages/ui/tests/integration/delete-partial-undo.test.ts`
- [x] T108 [US11] Return `{ removed, failed }` from `packages/ui/src/main/files-service.ts` and record the entry and clear overrides in `packages/ui/src/renderer/explorer/use-explorer-data.ts`
- [x] T109 [US11] Write a failing unit test that Windows restore is independent of the display language (FR-088) in `packages/platform-windows/tests/unit/recycle-restore-locale.test.ts`
- [x] T110 [US11] Restore by a locale-independent route in `packages/platform-windows/src/windows-seams.ts` and `packages/ui/src/main/recycle-bin-restore.ts`
- [x] T111 [US11] Write failing contract tests that Linux restore trusts only trash locations the freedesktop spec permits for the user and refuses otherwise (FR-089) in `packages/platform-linux/tests/contract/trash-trust.test.ts`
- [x] T112 [US11] Implement the trust checks in `packages/platform-linux/src/linux-trash.ts`

---

## Phase 14: US12 - Saves, copies and searches respect what a file is (P1)

**Boundary**: main-files

- [x] T113 [US12] Write failing integration tests that during a save no other account could read new content (protection present before the first byte), the result keeps mode, group and ACL, and the content is synced before replace (FR-090, FR-090a, FR-091, SC-037) in `packages/ui/tests/integration/atomic-save-protection.test.ts`
- [x] T114 [US12] Implement the `ProtectionCopy` seam and the save order (private design note D13) in `packages/ui/src/main/atomic-file-replace.ts`, `packages/platform-node/src/node-protection-copy.ts` and `packages/platform-windows/src/windows-protection-copy.ts`, with contract tests in each platform's `tests/contract/protection-copy.test.ts`
- [x] T115 [US12] Write failing integration tests that copies and copy-then-remove moves keep source mode and moved items keep mtime (FR-092, FR-093, SC-038) in `packages/ui/tests/integration/transfer-keeps-mode.test.ts`
- [x] T116 [US12] Copy mode and mtime in `packages/ui/src/main/node-file-system.ts` and the copy-then-remove path in `packages/ui/src/main/transfer-service.ts`
- [x] T117 [US12] Write failing integration tests that a paste, drop or merge never touches anything outside the root through an in-project link, a clashing link is one item and Replace disposes of the link (FR-094, FR-095) in `packages/ui/tests/integration/transfer-link-confinement.test.ts`
- [x] T118 [US12] Confirm every landing location's real path and treat links as items in `packages/ui/src/main/transfer-service.ts`
- [x] T119 [US12] Write failing integration tests that Find in Files skips non-regular entries (directly or through a link), counts them as skipped, finishes, and does not delay a concurrent save (FR-096, FR-097, SC-039) in `packages/ui/tests/integration/file-search-non-regular.test.ts`
- [x] T120 [US12] Skip non-regular entries in `packages/core/src/explorer/file-index.ts` and `packages/ui/src/main/file-search-service.ts`
- [x] T121 [US12] Write a failing unit test that opening a non-regular entry in an editor refuses it without reading (FR-098) in `packages/ui/tests/unit/editor-open-non-regular.test.ts`
- [x] T122 [US12] Refuse in the editor load path in `packages/ui/src/main/editor-service.ts`

---

## Phase 15: US13 - Stored state survives an offline drive and an interrupted upgrade (P1)

**Boundary**: main-files

- [x] T123 [US13] Write failing integration tests that prune removes nothing when the root is unreachable and only absent files' rows when reachable (FR-032, SC-015) in `packages/daemon/tests/integration/document-prune-offline.test.ts`
- [x] T124 [US13] Check reachability in `packages/daemon/src/document-service.ts` and the caller in `packages/ui/src/renderer/explorer/use-explorer-data.ts`
- [x] T125 [US13] Write failing integration tests: a stop between each step and its stamp recovers to latest; every migration replays as a no-op; repair restores every later-added column; the race loser exits as expected (FR-033 to FR-035, SC-016) in `packages/persistence/tests/integration/migration-durability.test.ts`
- [x] T126 [US13] Stamp inside the transaction, make v2 and v3 idempotent and extend repair in `packages/persistence/src/migration-runner.ts` and `packages/persistence/src/migrations/`; map the race error in `packages/daemon/src/main.ts`

---

## Phase 16: US14 - One file stays one document (P1)

**Boundary**: renderer-workspace

- [x] T127 [US14] Write failing integration tests that two spellings of one real file give one document, focus the one editor, and an external write through either reaches it (FR-099 to FR-101, SC-040) in `packages/ui/tests/integration/editor-real-file-identity.test.ts`
- [x] T128 [US14] Key documents by real file (data-model.md Document identity) in `packages/ui/src/main/editor-coordinator.ts` and every open-state decision it serves
- [x] T129 [US14] Write failing component tests that a language override and its indentation reach a mirrored view in another window before its next keystroke, and indentation is inferred once per document (FR-102, FR-103, SC-041) in `packages/ui/tests/component/editor-language-mirror.test.ts`
- [x] T130 [US14] Publish override and effective indentation through the document authority in `packages/ui/src/renderer/editor/language-override.ts`, `use-editor.ts` and `packages/ui/src/main/editor-coordinator.ts`
- [x] T131 [US14] Write failing unit tests with delayed authority replies: undo after buffered typing undoes it, redo restores it, views equal the authority after each step, selection stays inside (FR-104, FR-105, SC-042) in `packages/ui/tests/unit/editor-undo-ordering.test.ts`
- [x] T132 [US14] Flush the replica before Undo/Redo and adopt the authority text in `packages/ui/src/renderer/editor/document-replica.ts` and `use-editor.ts`
- [x] T133 [US14] Write failing unit tests that two quick cuts with a slow clipboard remove lines N and N+1 and leave N+1 on the clipboard, and a cut never deletes text it did not copy (FR-106) in `packages/ui/tests/unit/editor-cut-remap.test.ts`
- [x] T134 [US14] Re-map the cut range after the clipboard write in `packages/ui/src/renderer/editor/commands.ts`

---

## Phase 17: US15 - Closing throng or a session end keeps every edit (P1)

**Boundary**: renderer-workspace

- [x] T135 [US15] Write a failing unit test that every quit path flushes pending recovery before exit (FR-110, SC-044) in `packages/ui/tests/unit/editor-recovery-flush.test.ts`
- [x] T136 [US15] Implement `flushRecovery()` in `packages/ui/src/main/editor-coordinator.ts` and await it on every quit path in `packages/ui/src/main/main.ts`
- [x] T137 [US15] Write failing unit tests that session-end events run save-on-quit with geometry first and no prompt, on every platform's route (FR-111, FR-112) in `packages/ui/tests/unit/session-end-save.test.ts`
- [x] T138 [US15] Wire `query-session-end`, `session-end` and `powerMonitor` shutdown to the shared save-on-quit in `packages/ui/src/main/main.ts`

---

## Phase 18: US16 - Destroying a tab or sub-workspace ends what it holds (P1)

**Boundary**: renderer-workspace

- [x] T139 [US16] Write failing component tests, one per route (Destroy Tab, Destroy Other Tabs, last tab and last panel of a sub-workspace, sidebar Destroy with window open and closed): the dirty prompt names every file first at every confirmation level, Cancel or a failed Save changes nothing, a document another panel shows is not named, sessions end once, clones leave sub-workspaces and an emptied one is deleted, sub-workspace-local destroys keep project clones running (FR-113 to FR-123, SC-045, SC-046) in `packages/ui/tests/component/destroy-routes.test.ts`
- [x] T140 [US16] Implement `destroyPanels` and the shared dirty prompt in `packages/ui/src/renderer/workspace/destroy-panels.ts` and use them from `packages/ui/src/renderer/workspace/tab-group.tsx`
- [x] T141 [US16] Extend the Destroy Tab confirmation with the sub-workspace warning in `packages/ui/src/renderer/workspace/tab-group.tsx`
- [x] T142 [US16] Route the sidebar delete through the same path in `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx` and `subworkspaces-store.tsx`, and end owned sessions in `packages/daemon/src/subworkspace-service.ts` with a contract test in `packages/daemon/tests/contract/subworkspace-delete.test.ts`

---

## Phase 19: US17 - An edit made in a preview lands where the user aimed (P1)

**Boundary**: links-previews

- [x] T143 [US17] Write failing component tests that a CSV edit during a held re-parse lands on the shown record or is refused with one notice (FR-065, SC-029) in `packages/ui/tests/component/csv-edit-stale-parse.test.ts`
- [x] T144 [US17] Hold or refuse stale input in `packages/ui/src/renderer/preview/providers/csv/csv-body.tsx`
- [x] T145 [US17] Write failing unit tests that stored widths follow columns through insert, delete, cut, paste, undo and redo and survive a restart (data-model.md CSV column widths; FR-066) in `packages/ui/tests/unit/preview/csv-width-steps.test.ts` and `packages/ui/tests/component/csv-width-follow-column.test.ts`
- [x] T146 [US17] Re-index widths per operation in `packages/ui/src/renderer/preview/providers/csv/column-widths.ts`
- [x] T147 [US17] Write failing unit tests over the toggle fixtures (no-break space, nested marker, marker alone, the same text inside an HTML comment): the toggle changes its own line or refuses with one notice, and the preview draws as a task only what the toggle can locate (FR-067, SC-030) in `packages/core/tests/unit/preview/task-toggle-agreement.test.ts`
- [x] T148 [US17] Make drawing and locating agree in `packages/core/src/preview/task-toggle.ts`, `packages/ui/src/renderer/preview/task-toggle.ts` and `packages/ui/src/main/task-toggle-service.ts`
- [x] T149 [US17] Write a failing unit test that two Open in Editor requests place one editor (FR-068) in `packages/ui/tests/unit/preview/open-in-editor-once.test.ts`
- [x] T150 [US17] Join in-flight requests in `packages/ui/src/renderer/preview/open-in-editor.ts`

---

## Phase 20: US18 - Revert and edits in Preferences touch only what was asked (P1)

**Boundary**: renderer-workspace

- [x] T151 [US18] Write failing component tests over a stub config bridge: switching theme leaves Revert disabled; Revert All re-activates A and writes nothing to B; an immediate edit to B applies to B's own content; theme Revert restores B's entry content (data-model.md Theme baseline; FR-132 to FR-134, SC-051) in `packages/ui/tests/component/themes-tab-baseline.test.ts`
- [x] T152 [US18] Keep per-theme baselines and queue edits until the active theme loads in `packages/ui/src/renderer/preferences/themes-tab.tsx`
- [x] T153 [US18] Write a failing component test that a grouped Toast/Panel Revert that leaves both clear asks the Never display question once before writing (FR-135) in `packages/ui/tests/component/settings-tab-group-revert.test.ts`
- [x] T154 [US18] Decide the question from the action's combined result in `packages/ui/src/renderer/preferences/settings-tab.tsx`
- [x] T155 [US18] Write failing component tests that a background Reset survives an immediate edit and the tab shows reset bindings before accepting edits (FR-136, FR-137, SC-052) in `packages/ui/tests/component/keybindings-tab-reset-race.test.ts`
- [x] T156 [US18] Add `throng:config:setBinding` (contracts/ipc.md) in `packages/ui/src/main/config-write-ipc.ts` and use it from `packages/ui/src/renderer/preferences/keybindings-tab.tsx`, reloading after Reset

---

## Phase 21: US19 - An upgrade leaves a broken theme file alone (P1)

**Boundary**: renderer-workspace

- [x] T157 [US19] Write failing integration tests that the startup upgrade leaves an unparsable, empty or unreadable built-in theme byte for byte, logs the skip, still adds a deleted one, and Restore All Themes still restores (FR-138, SC-053) in `packages/ui/tests/integration/shipped-defaults-broken-theme.test.ts`
- [x] T158 [US19] Distinguish absent from unreadable in `packages/ui/src/main/shipped-defaults-service.ts`

---

## Phase 22: US20 - Replace writes only the match you chose (P1)

**Boundary**: links-previews

- [x] T159 [US20] Write failing unit tests that an edited-away row is refused when only another occurrence could explain the shift, across replacements lengthening by 1 to 5, ledger-explained moves still resolve, and every row is reported once (FR-141 to FR-143, SC-055) in `packages/core/tests/unit/search/replace-reresolve.test.ts`
- [x] T160 [US20] Restrict re-resolution to ledger shifts in `packages/core/src/search/replace-model.ts` and report every row in `packages/ui/src/main/replace-commit-service.ts`

---

## Phase 23: US21 - A long line never freezes the window (P1)

**Boundary**: links-previews

- [x] T161 [US21] Write failing timing tests on 20k, 40k and 80k runs of each class (hex, dots, letter-dot pairs, each bracket kind, local-part characters): under budget and ratio at most 2.5, and the same spans as before on ordinary lines (FR-145 to FR-148, SC-057) in `packages/core/tests/unit/links/scan-linear.test.ts`
- [x] T162 [US21] Rewrite the email and scheme scanners as single passes in `packages/core/src/links/protocol-uri.ts`
- [x] T163 [US21] Replace the bracket recount with running balances in `packages/core/src/links/detect.ts`

---

## Phase 24: US22 - A log a user can send without exposing names (P1)

**Boundary**: main-files

- [x] T164 [US22] Write failing tests that feed a real anonymiser seeded names and assert none reaches the log for each of the five records (consolidated growth, multi-item paste failure, paste progress, panel crash, debug print failure), with one token per name per file, while the notice and Copy keep names (FR-149 to FR-153, SC-058) in `packages/ui/tests/unit/log-names-tokenised.test.ts`
- [x] T165 [US22] Tokenise in `packages/ui/src/renderer/common/notification.tsx`, `packages/ui/src/renderer/explorer/paste-failure-notice.ts`, `packages/ui/src/renderer/workspace/panel-error-boundary.tsx` and `packages/ui/src/renderer/print/print-failure.ts`

---

## Phase 25: US23 - The logs folder is safe to zip while throng runs (P1)

**Boundary**: main-files

- [x] T166 [US23] Write failing integration tests that the background component's error output, its last-resort report and oversize output reach the logs folder only anonymised or cut with a record (FR-154 to FR-156, SC-059) in `packages/ui/tests/integration/daemon-stderr-anonymised.test.ts`
- [x] T167 [US23] Pipe stderr through the anonymising writer in `packages/ui/src/main/daemon-lifecycle.ts`, and anonymise the last-resort report in `packages/platform-node/src/node-file-log.ts`

---

## Phase 26: US24 - What you hand over is what you saw (P2)

**Boundary**: links-previews

- [x] T168 [US24] Write failing unit tests that targets carrying invisible formatting characters are not links and the prompt shows the handed-over characters in order (FR-011, FR-012, SC-005) in `packages/core/tests/unit/links/sanitise-format-chars.test.ts`
- [x] T169 [US24] Reject such targets in `packages/core/src/links/protocol-uri.ts` and `packages/core/src/links/sanitise.ts`, and isolate direction in the prompt in `packages/ui/src/renderer/links/external-link-prompt.tsx`
- [x] T170 [US24] Write a failing unit test that an OS drag refuses any item whose real path lies outside the root and names it (FR-013) in `packages/ui/tests/unit/os-drag-confine.test.ts`
- [x] T171 [US24] Resolve real paths in `packages/ui/src/main/os-drag.ts` and raise the notice from `packages/ui/src/renderer/explorer/file-tree.tsx`

---

## Phase 27: US25 - Every process throng starts is tracked, ended and timed truly (P2)

**Boundary**: terminal-platform

- [x] T172 [US25] Write a failing integration test that terminals failed after a connect lapse never start when a host connects later (FR-036) in `packages/daemon/tests/integration/pty-agent-lapse.test.ts`
- [x] T173 [US25] Drop queued commands for failed terminals in `packages/daemon/src/pty-agent-host.ts`
- [x] T174 [US25] Write a failing integration test that overlapping attaches for one panel give one shell and a balanced folder lock (FR-037, SC-017) in `packages/daemon/tests/integration/terminal-attach-coalesce.test.ts`
- [x] T175 [US25] Coalesce pending starts in `packages/daemon/src/terminal-service.ts`
- [x] T176 [US25] Write a failing unit test that a relaunched host's first message is read on a fresh buffer (FR-038) in `packages/daemon/tests/unit/pty-agent-reconnect-buffer.test.ts`
- [x] T177 [US25] Reset the line buffer on reconnect in `packages/daemon/src/pty-agent-host.ts`
- [x] T178 [US25] Write failing unit tests that the hierarchy attributes a shell only by identity beyond pid and offers no action on an unconfirmed process under a stale roster (FR-039, SC-018) in `packages/core/tests/unit/resources/hierarchy-identity.test.ts`
- [x] T179 [US25] Match on pid plus start time in `packages/core/src/resources/hierarchy.ts`
- [x] T180 [US25] Write a failing unit test that the next elevated collector stops any earlier throng trace regardless of pid reuse and no other trace (FR-040) in `packages/platform-windows/tests/unit/network-trace-leak.test.ts`
- [x] T181 [US25] Implement in `packages/platform-windows/src/windows-network-trace.ts`
- [x] T182 [US25] Write failing unit tests that output batching and attention intervals are unaffected by clock steps either way (FR-041, SC-019) in `packages/daemon/tests/unit/terminal-events-monotonic.test.ts`
- [x] T183 [US25] Use a monotonic clock in `packages/daemon/src/terminal-events.ts` and the attention timer it feeds

---

## Phase 28: US26 - Coming back to a terminal leaves your clipboard alone (P2)

**Boundary**: terminal-platform

- [x] T184 [US26] Write failing unit tests that history replay applies no clipboard write, a live write after the history applies once, and the working directory after replay is the newest (FR-055, FR-056, SC-023) in `packages/ui/tests/unit/terminal-replay-osc.test.ts`
- [x] T185 [US26] Mute OSC 52 and stale directory reports during replay in `packages/ui/src/renderer/terminal/use-terminal.ts`

---

## Phase 29: US27 - Save All and auto-save reach every editor (P2)

**Boundary**: renderer-workspace

- [x] T186 [US27] Write failing component tests that Save All saves dirty editors in background tabs, other windows and Focus Mode under each scope, and names any it could not save (FR-107, FR-108, SC-043) in `packages/ui/tests/component/editor-save-all-hidden.test.ts`
- [x] T187 [US27] Save through the coordinator rather than mounted views in `packages/ui/src/renderer/editor/editor-save-all.ts`
- [x] T188 [US27] Write a failing component test that unmounting inside the debounce still writes the edit (FR-109) in `packages/ui/tests/component/editor-autosave-unmount.test.ts`
- [x] T189 [US27] Move the pending auto-save off the view lifecycle in `packages/ui/src/renderer/editor/use-editor.ts`

---

## Phase 30: US28 - One window per sub-workspace, always reachable (P2)

**Boundary**: renderer-workspace

- [x] T190 [US28] Write failing unit tests that repeated opens before the first window appears give one window, and closing the main window closes the rest and exits (FR-124, FR-125, SC-047) in `packages/ui/tests/unit/subworkspace-open-once.test.ts`
- [x] T191 [US28] Track in-flight opens in `packages/ui/src/main/subworkspace-open.ts`
- [x] T192 [US28] Write failing unit tests that visibility requires the whole title bar on displays, with shortest move and shrink-to-fit, for restore and second launch (FR-126, SC-048) in `packages/core/tests/unit/display/title-bar-visible.test.ts`
- [x] T193 [US28] Implement in `packages/core/src/display/static-display-info.ts` and the second-launch raise in `packages/ui/src/main/main.ts`
- [x] T194 [US28] Write a failing component test that a stale pointer from an earlier drag does not detach a tab (FR-127, SC-049) in `packages/ui/tests/component/tab-drag-stale-pointer.test.ts`
- [x] T195 [US28] Reset the pointer per drag in `packages/ui/src/renderer/workspace/tab-group.tsx`
- [x] T196 [US28] Write a failing unit test that 20 Properties open and close cycles hold no listener and closing the window stops a running calculation (FR-128) in `packages/ui/tests/unit/properties-listeners.test.ts`
- [x] T197 [US28] Remove the listener on close in `packages/ui/src/main/main.ts` (properties handlers)

---

## Phase 31: US29 - A multi-file drop opens every file (P2)

**Boundary**: renderer-workspace

- [x] T198 [US29] Write failing component tests that dropping N files gives N settled outcomes, one dirty prompt for the first file only, and focus for already-open files (FR-129 to FR-131, SC-050) in `packages/ui/tests/component/editor-multi-drop.test.ts`
- [x] T199 [US29] Open the first in place and the rest in new editor panels in `packages/ui/src/renderer/workspace/panel-body.tsx` and `packages/ui/src/renderer/editor/drop-target.tsx`

---

## Phase 32: US30 - Long reading sessions release what they no longer show (P2)

**Boundary**: links-previews

- [x] T200 [US30] Write failing unit tests with a fake PDF engine that painted pages stay bounded, far pages release, and a returning page repaints at its size (FR-069, SC-026) in `packages/ui/tests/unit/preview/pdf-release.test.ts`
- [x] T201 [US30] Release beyond the margin in `packages/ui/src/renderer/preview/providers/pdf/pdf-body.tsx`
- [x] T202 [US30] Write a failing unit test that close, source change or a newer parse terminates the worker (FR-070) in `packages/ui/tests/unit/preview/spreadsheet-worker-terminate.test.ts`
- [x] T203 [US30] Terminate in `packages/ui/src/renderer/preview/providers/spreadsheet/spreadsheet-body.tsx`

---

## Phase 33: US31 - Opening a result after a Replace lands on the match (P2)

**Boundary**: links-previews

- [x] T204 [US31] Write failing component tests that opening a pending row after a different-length commit selects its current position and a committed row selects its replacement (FR-144, SC-056) in `packages/ui/tests/component/find-result-open-after-commit.test.ts`
- [x] T205 [US31] Map ranges through the ledger in `packages/ui/src/renderer/find-in-files/result-open.ts`

---

## Phase 34: US32 - The logs folder stays inside its size cap (P2)

**Boundary**: main-files

- [x] T206 [US32] Write a failing unit test with a fixed clock inside one day: the folder never exceeds cap plus open files, open files survive, and each trim is recorded (FR-157, SC-060) in `packages/platform-node/tests/unit/node-file-log-cap.test.ts`
- [x] T207 [US32] Run retention after every rotation in `packages/platform-node/src/node-file-log.ts`

---

## Phase 35: US33 - The bundled runtime is the current patch (P2)

**Boundary**: release-ci

- [x] T208 [US33] Write failing static tests that packaging resolves the newest patch once per run and passes it to every platform job, fails when it cannot confirm it, and the release body names it (FR-076, FR-077, SC-033) in `packages/ui/tests/unit/pipeline-runtime-version.test.ts` and `packages/core/tests/unit/release-notes.test.ts`
- [x] T209 [US33] Add the resolve job and `check-latest` in `.github/workflows/pipeline.yml`, the version check in `scripts/stage-runtime.mjs`, and the footer line in the release notes renderer

---

## Phase 36: US34 - Open a drive root from the file manager (P3)

**Boundary**: terminal-platform

- [x] T210 [US34] Write failing unit tests that a drive-root argument with any quoting of its trailing separator resolves to the root, and the registration command passes it intact (FR-024, FR-025, SC-010) in `packages/ui/tests/unit/launch-drive-root.test.ts`
- [x] T211 [US34] Fix parsing in `packages/core/src/projects/launch-folder.ts` and the command string in `packages/platform-windows/src/windows-file-manager-registration.ts` and `packaging/installer.nsh`

---

## Phase 37: US35 - A theme's link underline keeps its own colour (P3)

**Boundary**: renderer-workspace

- [x] T212 [US35] Write failing unit tests that a custom theme's hover underline derives from its own resting underline or accent at full opacity, the upgrade writes that value and leaves a present one alone, and built-ins keep their shipped values (FR-139, FR-140, SC-054) in `packages/core/tests/unit/config/link-underline-hover.test.ts`
- [x] T213 [US35] Implement in `packages/core/src/config/shipped-defaults.ts` and the upgrade path in `packages/ui/src/main/shipped-defaults-service.ts`

---

## Phase 38: US36 - Workflows treat tag names and outputs as data (P3)

**Boundary**: release-ci

- [x] T214 [US36] Write failing tests that the site build refuses a tag with anything after a well-formed version and accepts prereleases, and that no workflow `run:` interpolates a tag, release name, ref name or step output (FR-078, FR-079, SC-034) in `packages/ui/tests/unit/workflow-data-not-code.test.ts` and `packages/ui/tests/unit/site-latest-tag.test.ts`
- [x] T215 [US36] Pass values through `env:` in `.github/workflows/pages.yml` and every other workflow the test flags, and tighten `scripts/site.mjs`

---

## Phase 39: Polish and cross-cutting

**Boundary**: release-ci unless noted

- [x] T216 Add supersession notes pointing at spec 082's FRs in every superseded spec listed under spec.md *Supersessions* (`specs/005-*`, `006-*`, `010-*`, `023-*`, `024-*`, `030-*`, `032-*`, `043-*`, `045-*`, `050-*`, `054-*`, `058-*`, `067-*`, `069-*`, `074-*`, `080-*`) (FR-161)
- [x] T217 Document the three settings in `docs/preferences.md` and any new environment variable in `docs/environment.md`, and run `packages/ui/tests/unit/docs-currency.test.ts` (FR-160)
- [x] T218 Add the user guide page for external programs (each program, its use, what fails without it) and update the guide pages for links, paste, drop, destroy and multi-file drop under `site/guide/`, following `throng-guide` and `throng-guide-upkeep` (FR-014e, FR-160)
- [x] T219 Update the residual-risk lines in `docs/threat-model.md` with no more detail than FR-014 to FR-019 (FR-160)
- [x] T220 Update the constitution-configuration reference's known-violations list to **none open** for external programs once T043 to T061 land, in `.claude/skills/throng-config-preferences/references/constitution-configuration.md` (constitution X; a PATCH-free update since it records compliance, not a rule change)
- [x] T221 Run `throng-docs`' audit and record what changed in each doc
- [x] T224 Replace the ambient program-path registry (`installProgramPaths` and module-level `resolveExternalProgram` in `packages/core/src/config/program-paths.ts`) with an `IExternalProgramResolver` interface constructor-injected into every consumer and built once in each composition root (`packages/ui/src/main/composition-root.ts`, `packages/daemon/src/composition-root.ts`, the terminal host entry) [derived: constitution IX forbids service locators and ambient singletons]
- [x] T225 Replace `setProtectionCopy` in `packages/ui/src/main/atomic-file-replace.ts` with an `IProtectionCopy` constructor dependency of the save and config-write owners, wired from `packages/ui/src/main/composition-root.ts` [derived: constitution IX]
- [x] T222 Run the local short gates (lint, typecheck per package, unit, component, contract) and the integration files the branch touches; fix every failure through its owning task
- [x] T223 Run the E2E specs covering each user-visible change at one worker after a build, re-seed `packages/ui/tests/e2e/e2e-budget.json` and `parallel-plan.json` for any added spec, and fix failures through their owning tasks

---

## Proven after the maintainer pushes (not tasks)

These need the remote, which this run does not touch: FR-159 (Windows and macOS `pipeline.yml` dispatches for the
platform-specific fixes), SC-011 (two accounts on each OS), SC-031 (the live ruleset; the runbook applies it at the
next release), and SC-061 (the full pipeline on master's head). Local contract and unit tests stand in until then.

## Dependencies and execution order

- Phase 1 first; Phase 2 blocks US1 (consent prompt), US3 (resolver), US5 (consent prompt) and every task that launches the app (T016 harness seed).
- US3 phase and US9 phase share `packaging/installer.nsh` and `msi-project.ts`: run them in one boundary, in order.
- US16, US28 and US29 share `tab-group.tsx` and `panel-body.tsx`: same boundary, in order.
- US10, US11 and US12 share `transfer-service.ts`: same boundary, in order.
- US7, US17, US30 share preview providers; US21 and US24 share `protocol-uri.ts`: same boundary, in order.
- T220 after T043 to T061. T222 and T223 last.

## Parallel opportunities

The five boundaries run side by side. Within a boundary, tasks run in order: almost every pair shares a file, so no
task carries `[P]`.

## Implementation strategy

MVP is Phase 2 plus US1. Then the P1 stories by boundary, then P2, then P3, then polish. Nothing is pushed until
T223 is green (maintainer instruction, 2026-11-30).

## Phase 40: Convergence

- [x] T226 CRITICAL: Pass the anonymiser into `reportOwnFailure` and `guardOutputStream` explicitly and delete the module-level `ownFailureAnonymiser` in packages/platform-node/src/node-file-log.ts per Constitution IX (contradicts)
- [x] T227 CRITICAL: Report daemon- and terminal-host-side `notSet`/`missing` program results to UI main so each raises the one program notice, and reopen the external-programs known-violations list in .claude/skills/throng-config-preferences/references/constitution-configuration.md until this lands, per Constitution X and FR-014d (partial)
- [x] T228 CRITICAL: Add shared `protection-copy` and `trash-restore` contract suites in `@throng/core/testing` and run each from the Windows, Linux and macOS packages per Constitution II/V and contracts/platform-seams.md (partial)
- [x] T229 CRITICAL: Make the v5 sub-workspace-order migration idempotent (skip the backfill when the column exists, as v3 does) in packages/persistence/src/migrations/v5-subworkspace-order.ts, and seed rows in migration-durability.test.ts to assert data unchanged on replay, per FR-034 and the constitution's idempotent-migration rule (partial)
- [x] T230 CRITICAL: Match owned panels on `subworkspace:<id>` in the daemon delete, the sidebar Destroy and `releaseSubWorkspacePanels`, with real-shape fixtures in subworkspace-delete and destroy-routes tests driving sidebar Destroy end to end (window open and closed), per FR-122, FR-123 and US16-AC9 (contradicts)
- [x] T231 CRITICAL: Classify the target on the preview-body link route (editor-open.tsx `detail.link`) and reveal an executable with the not-run notice instead of handing it to the OS, per FR-001, FR-002 and US1-AC1 (contradicts)
- [x] T232 CRITICAL: Refuse a non-absolute custom flavour `file` at settings parse and at launch, showing the flavour disabled with a link to its setting, per FR-014, US3-AC3 and Constitution X (partial)
- [x] T233 Make `protection: IProtectionCopy` a required constructor parameter of FileConfigStore and NodeFileSystem (no `new NodeProtectionCopy()` default) per Constitution IX and T225 (contradicts)
- [x] T234 Run external-program detection off UI main's thread (async stat) so the state IPC handler never blocks, per Constitution XII and FR-014a (contradicts)
- [x] T235 Introduce the `RuntimeDir` seam with `ipcDirectory()`, implemented per OS, with one shared contract suite, per contracts/platform-seams.md (contradicts)
- [x] T236 Capture and reapply macOS ACLs, or make `applyTo` answer false when a macOS file carries one, with a contract test, per FR-090a (contradicts)
- [x] T237 Return false from the POSIX protection copy when the group cannot be set, and assert the group in atomic-save-protection.test.ts, per FR-090 and FR-090a (contradicts)
- [x] T238 Treat an incoming link as one item in transfer-service `place()` and never merge from it, with a cut-merge test, per FR-094 (contradicts)
- [x] T239 Key the themes tab's "loaded" state on a load generation, not the stored name, and test rename-then-edit of the active theme, per FR-132, FR-133, FR-134 and T152 (contradicts)
- [x] T240 Resolve built-in shell and custom flavour paths through the reporting resolver before attach, refusing a missing path with the one program notice, per FR-014d and US3-AC10 (partial)
- [x] T241 Route the File Explorer's implicit open-in-OS hand-off through `throng:links:open` (implicit, consent applies), keeping the files channel for the explicit menu item, per FR-001b and US1-AC7 (missing)
- [x] T242 Accept a directory report only when it is attributable to the shell's integration, not to program output, per FR-008 and US2-AC7 (partial)
- [x] T243 Add a macOS host locality that lists network mounts from the OS mount table without contacting a host, per FR-005a and US2-AC1 (partial)
- [x] T244 Derive the Windows daemon and instance endpoint names from the account SID, per FR-026 and T065 (partial)
- [x] T245 Hold the could-not-reach state in UI main and deliver it to each window when it subscribes, per FR-029 and US4-AC2 (partial)
- [x] T246 Cap the wikilink head and target reads as embeds do, with a many-openers-one-closer timing case, per FR-059 and US7-AC2 (partial)
- [x] T247 Replace the task-line body pattern with a linear scan, with a long-whitespace timing case, per FR-060 and US7-AC3 (partial)
- [x] T248 Decode an SVG at the bounded size before any bitmap is allocated in rasterise.ts, per FR-062 and US7-AC5 (partial)
- [x] T249 Pass diagram theme colours through `cssColourOr` and validate the font family before mermaid, per FR-064 and US7-AC7 (partial)
- [x] T250 Implement `canRestore` on MacosTrash so a Replace-paste undo refuses before acting and drops the entry, per FR-083, FR-083a and US10-AC4 (partial)
- [x] T251 Release the editor, find state and Find in Files state when the last panel of a sub-workspace closes, per FR-122 and FR-123 (partial)
- [x] T252 Purge all destroyed panel ids in one load/strip/save pass per sub-workspace, with last-panel, closed-layout strip and emptied-deletion tests, per FR-114, FR-115 and FR-123 (partial)
- [x] T253 Report each refused Replace row by its offsets and word a partly written file as such, per FR-143 and US20-AC4 (partial)
- [x] T254 Send the grid's text fingerprint with each CSV operation and refuse in main on mismatch, per FR-065 and US17-AC1 (partial)
- [x] T255 Write a pending auto-save when the window holding it closes, with a test, per FR-109 and T189 (partial)
- [x] T256 Pass `matrix.*` values derived from step outputs through `env:` in pipeline.yml and extend workflow-data-not-code.test.ts to flag `matrix.` in `run:`, per FR-078 and SC-034 (partial)
- [x] T257 Hand the terminal host a launch-time secret held only by the starting component and require it in the hello, per FR-030 and US4-AC4 (partial)
- [x] T258 Extend external-program-guard.test.ts to fail on a generated MSI ExeCommand that starts a program outside the system or install folder, per FR-018 (partial)
- [x] T259 Keep the open-prompt flag per window in the consent provider so a later paste is dropped and the open prompt flashes, per FR-044 (partial)
- [x] T260 Name the placed folder, with its reason, when a placed folder gained a child, per FR-081 and US10-AC2 (partial)
- [x] T261 Hold the language override on the coordinator's document, relay it to every view and include it in a mounting view's state, per FR-102 and US14-AC3 (partial)
- [x] T262 Invalidate the real-file-key cache on a filesystem change for the path, per FR-099 and FR-100 (partial)
- [x] T263 Mark the session as ending so macOS `before-quit` during logout neither prevents the quit nor prompts, per FR-112 and US15-AC4 (partial)
- [x] T264 Exclude documents a surviving panel still shows from the sidebar Destroy dirty list, per FR-119 (partial)
- [x] T265 Compare like with like in Revert All's differs check, tested with a theme file missing a token, per FR-133 and US18-AC2 (partial)
- [x] T266 Block only edits to the actions being reset, gate Reset to Defaults the same way, and test an edit made while a reset is pending, per FR-137 and US18-AC5 (contradicts)
- [x] T267 Treat a failed or timed-out `getfacl` as unreadable, never as "no ACL", per FR-090a and FR-091 (partial)
- [x] T268 Stage the configuration multi-file write beside the link's real target and rename onto it, per FR-091 (partial)
- [x] T269 Flush the in-place save route before reporting success, and record in research.md that throng writes in place whenever it cannot read a file's ACLs (no ACL tool), per FR-090a and FR-091 (partial)
- [x] T270 Hold Open in Editor's join until main reports the document registered, and correct open-in-editor-once.test.ts, per FR-068 and US17-AC5 (partial)
- [x] T271 Refuse Replace rows in a file whose text changed since the scan other than by the panel's own ledger (scan-time fingerprint), per FR-141 and US20-AC1 (partial)
- [x] T272 Derive the task toggle's undrawn lines from the preview's own Markdown parse, per FR-067 and US17-AC4 (partial)
- [x] T273 Replace the per-token linear overlap search in link detection with an interval walk, with a repeated-link timing class, per FR-145 and US21 (partial)
- [x] T274 Release PDF text layers and page data beyond the margin while Find is active, and let Find read page text without keeping pages, per FR-069 and US30-AC1 (partial)
- [x] T275 Hold helper resolution until programs are confirmed, so no not-set notice appears behind the first-start dialog, per FR-014b and T008 (partial)
- [x] T276 Resolve a custom theme's missing hover underline through `atFullStrength` at render time as well, per FR-139 and SC-054 (partial)
- [x] T277 Rebase the result's line and send the replacement text for a committed row in result-open.ts, per FR-144 and SC-056 (partial)
- [x] T278 Regenerate site/guide/preferences.md's program table from the catalogue (drop whoami and getconf, add getfacl and setfacl), per FR-014e and T218 (contradicts)
- [x] T279 Bind ExternalProgramsService and its IPC registration in the UI composition root, per Constitution IX and T009 (partial)
- [x] T280 Decode each `%XX` on its own in `hasFormatCharacter`, so a stray `%` cannot hide an encoded mark, per FR-011 and T169 (partial)
- [x] T281 Guard the daemon's output before any other import, or anonymise its startup file in the parent with no window open, per FR-154 and US23-AC1 (partial)
- [x] T282 Raise one notice for every refused OS drag and word an unresolvable item as such, per FR-013 and US24 (partial)
- [x] T283 Add Windows app-package extensions (.appx, .msix, their bundles, .appinstaller) to the high-risk list, per FR-003a (partial)
- [x] T284 Honour `THRONG_E2E_LINK_PROMPT` only in test builds, per FR-001b, FR-005 and FR-014b3 (unrequested)
- [x] T285 Refuse to render a release body when the runtime version is missing, per FR-077 (partial)
- [x] T286 State in the destroy confirmation which sessions end and which keep running, per FR-117 and US16-AC4 (partial)
- [x] T287 Update data-model.md `PlacedItem` to the shipped shape (absolute `to`, `tree` kind, tree digest without content hashes), per data-model (contradicts)
- [x] T288 Add `throng:externalPrograms:browse` and `throng:externalPrograms:changed` to contracts/ipc.md, per contracts/ipc.md (unrequested)
- [x] T289 Add the missing test cases: quit paths flush recovery (T135); no prompt on session end (T137); dirty editor through another spelling (T127); delete-partial undo entry and cleared overrides (T107); EXDEV undo move-back keeps mode and mtime (FR-092); outside-project refusal named (T117); warning-row Toast-only revert (T153); broken-theme reason, unreadable log and older marker (T157); CSV width cut and restart cases with the task path corrected (T145); coordinator-level Save All across windows, tabs and Focus Mode (T186), per the named tasks (partial)

## Phase 41: Convergence

- [x] T290 Classify a preview-link target as executable regardless of the open-unsupported-in-OS setting, and reveal it with the not-run notice before any consent prompt, per FR-001, FR-002 and US1-AC1 (partial)
- [x] T291 Deliver git-bash's directory token in a form the shell's child processes do not inherit (an unexported shell variable set by the integration snippet), per FR-008 and US2-AC7 (partial)
- [x] T292 Read the macOS mount table before the first locality question is answered, so a network mount is never counted as this computer, per FR-005a and US2-AC1 (partial)
- [x] T293 Replace the task-line body tail with a linear scan, with a long-whitespace-then-U+2028 timing case, per FR-060 and US7-AC3 (partial)
- [x] T294 Release PDF text layers beyond the paint margin while Find is active, with Find reading page text without keeping the layer, per FR-069 and US30-AC1 (partial)
- [x] T295 Serve the stored-path existence checks in the external-programs state from what `prepare()` gathered, with no synchronous stat on UI main, per Constitution XII and FR-014a (partial)
- [x] T296 Key the themes tab's loaded state on a load generation bumped per activation, per FR-132, FR-133, FR-134 and T152 (partial)
- [x] T297 Raise the one program notice, with a link to the setting, for a custom flavour whose file is missing, per FR-014d and US3-AC10 (partial)
- [x] T298 Serialise sub-workspace purge passes so each load/strip/save finishes before the next loads, per FR-114, FR-115 and FR-123 (partial)
- [x] T299 Pass the log's anonymiser into `renderArg`'s last-resort report in node-file-log.ts, per FR-155 (contradicts)
- [x] T300 Drop cached real-file keys when the folder holding a link spelling changes and for paths with no open document, per FR-099 and FR-100 (partial)
- [x] T301 Hold Open in Editor's join until main reports the document registered or the placed editor is gone, not for a fixed time, per FR-068 and US17-AC5 (partial)
- [x] T302 Refuse a task toggle whenever the drawn occurrence count differs from main's match count, the single-match case included, per FR-067 (partial)
- [x] T303 Report a not-set helper wherever the user reaches its feature once the first-start dialog has been confirmed, including helpers a newer release adds, per FR-014b1 (contradicts)
- [x] T304 Reword the getfacl and setfacl "without it" text in the catalogue and the guide to say saves write into the existing file, per FR-014e and FR-090a (contradicts)
- [x] T305 Anonymise the daemon's startup output file even when no window is open, or guard the streams ahead of every import, per FR-154 and US23-AC1 (partial)
- [x] T306 Raise the one refused-drag notice also when there is no active root or an item is the root itself, per FR-013 and US24 (partial)

## Phase 42: Convergence

- [x] T307 Drop the held find-only text of pages beyond the paint margin when the Find query clears, at any zoom, per FR-069 and T294 (partial)
- [x] T308 Invalidate a pinned real-file key when a linked ancestor folder of the opened spelling changes, per FR-099, FR-100 and T300 (partial)

## Phase 43: Iterate (MT-06 feedback, local E2E run, #757)

- [x] T309 [US3] Store a denied external program as its own value, distinct from a cleared path: resolver answers `denied`, detection and FR-014b2 skip it, no FR-014d notice, every reliant feature disabled with a link to the setting, per FR-014j in packages/core/src/config/external-programs.ts and its callers
- [x] T310 [US3] Record the dialog as seen outside settings on Confirm, show it at start when the record is cleared (listing every program with its stored value, no re-detection), keep a seeded settings file counting as seen, per FR-014l and FR-014b3 in packages/ui/src/main/
- [x] T311 [US3] Group the catalogue's programs (Terminals, Version control, Files and folders, Fonts, System) per FR-014g in packages/core/src/config/external-programs.ts
- [x] T312 [US3] Rebuild the dialog: FR-014f text and width, group headers, per-entry state colour and icon from the theme's success, warning and danger tokens with an accessible name, Deny and undo-deny, themed controls, per FR-014f to FR-014j in packages/ui/src/renderer/external-programs/
- [x] T313 [US3] Open the guide's dialog section on `help.open` anywhere in the dialog, leaving it open, per FR-014k in packages/ui/src/renderer/external-programs/
- [x] T314 [US3] Add the Preferences button that shows the dialog again at the next start and a way to lift a denial, per FR-014l and FR-014j in packages/ui/src/renderer/preferences/external-programs-editor.tsx
- [x] T315 [US3] Write the guide section on the dialog and each entry state per FR-014k and FR-014e in site/guide/preferences.md and docs/preferences.md
- [x] T316 Declare `projectsByRoot` before `bindExternalPrograms` reads it, so confirmed programs reach the background component, in packages/ui/src/main/main.ts
- [x] T317 Seed external programs in every E2E spec that launches Electron itself, keep `externalPrograms` in every mid-run settings write, give the first-run spec an opt-out of the seed and confirm the dialog in the malformed-settings spec, in packages/ui/tests/e2e/
- [x] T318 Expect FR-130's single `os-drop-rejected` notice in packages/ui/tests/e2e/os-drop-subworkspace.e2e.ts, and make the settings file itself unwritable on POSIX in packages/ui/tests/e2e/preferences-reset.e2e.ts
- [x] T319 Place every hover popover where it fits whole, trying down-right, down-left, up-right, up-left, and show none when none fits, per #757 in packages/ui/src/renderer/common/
- [x] T320 Let Confirm complete when settings.json cannot be read or parsed: keep the choices for this session, record the dialog as seen, release the gate, and leave the user's file untouched, so FR-043's repair path stays reachable, per FR-014b and FR-043 in packages/ui/src/main/external-programs-service.ts

## Phase 44: Iterate (MT-06 second pass)

- [x] T321 [US3] Keep a denied program's path: store denials as `externalPrograms.denied` (program ids) beside `paths`, read a legacy `false` as an empty path plus a denial, and resolve a denied id as denied whatever its path, per FR-014q in packages/core/src/config/ and packages/ui/src/main/external-programs-service.ts
- [x] T322 [US3] Let the dialog close without confirming: "I'll do this later" and Esc store nothing, the gate stays shut, the dialog returns at every start until Confirm, per FR-014m in packages/ui/src/main/ and packages/ui/src/renderer/external-programs/
- [x] T323 [US3] Rewrite each catalogue entry's consequence to follow "Without it, " as one sentence (shells: "<Name> terminals cannot start."), per FR-014p in packages/core/src/config/external-programs.ts
- [x] T324 [US3] Fill the dialog's width with up to three responsive columns of groups; make each entry's actions icon buttons with popovers (Browse, Clear, Restore the detected path, Deny/Allow), per FR-014n and FR-014o in packages/ui/src/renderer/external-programs/
- [x] T325 [US3] Replace the inline External programs editor in Preferences with one entry that opens the dialog, and rename the reset button to "Reset / show program dialog at startup", per FR-014r and FR-014s in packages/ui/src/renderer/preferences/
- [x] T326 [US3] Show a feature turned off by a program as a dismissable card with a cog icon button that opens the program dialog, per FR-014t in packages/ui/src/renderer/ (explorer and every other FR-014b1 surface)
- [x] T327 [US3] Update the guide and docs for FR-014m to FR-014t in site/guide/preferences.md and docs/preferences.md
- [x] T328 [US3] Remove the reset button's note; disable and grey the button while the dialog is set to appear at the next start, from a main-side flag in the programs state, per FR-014u in packages/ui/src/renderer/preferences/external-programs-editor.tsx and packages/ui/src/main/external-programs-service.ts
- [x] T329 [US3] Make the program dialog's content fill its width in up to three columns without scrolling at 1080 pixels high, proven in a real window, per FR-014n in packages/ui/src/renderer/external-programs/external-programs.css and a new E2E spec
- [x] T330 [US3] Offer the detected path for every program each time the dialog opens, so Restore the detected path works after a Clear, without storing it, per FR-014o in packages/ui/src/main/external-programs-service.ts
- [x] T331 [US3] Lay the program groups out in column flow that re-flows on resize, and pin the dialog's buttons to the bottom right while only the list scrolls, proven in a real window, per FR-014n in packages/ui/src/renderer/external-programs/external-programs.css and packages/ui/tests/e2e/external-programs-layout.e2e.ts
- [x] T332 [US3] Fill every available column before the program list scrolls: groups may continue into the next column, headers stay with their first entry, entries never split, proven in a real window, per FR-014n in packages/ui/src/renderer/external-programs/external-programs.css and packages/ui/tests/e2e/external-programs-layout.e2e.ts
- [x] T333 [US3] Put each program group in its own card with a distinct theme colour that is not a state colour, kept in every column a group spans, per FR-014g in packages/ui/src/renderer/external-programs/
- [x] T334 Add a unit guard that every program id passed to the resolver is a catalogue id, per Constitution X (9.0.0) Catalogue clause, in packages/ui/tests/unit/
- [x] T335 Add the (?) control at the top right of every modal dialog and window with a guide section, opening the section F1 opens, starting with the program dialog; record the audit in research.md, per FR-162 in packages/ui/src/renderer/
- [x] T336 [US3] (Withdrawn 2026-12-01: the maintainer confirmed git was genuinely not set; no defect) Fix the explorer reporting git as not set while its path is set, per FR-014b1 in packages/ui/src/renderer/external-programs/ and packages/ui/src/main/
- [x] T337 [US3] Merge programs that are the same file into one entry and setting (Linux sh helper and POSIX sh terminal; Windows powershell helper and Windows PowerShell terminal), per FR-014v in packages/core/src/config/external-programs.ts and its callers
- [x] T338 [US3] Reword every program message to lead with the problem, then what it stops, then what to do, per FR-014w in packages/core/src/config/program-notice.ts and its callers
- [x] T339 Audit every notice, toast, card and banner and rewrite each to open with the problem, then what it stops, then what to do; record the audit in research.md, per Constitution 9.1.0 Notice wording, across packages/*/src
- [x] T340 Draw the (?) in window title bars and at a modal's top right at full icon size, and add one to the main window right of the cog menu, per FR-162 as amended, in packages/ui/src/renderer/
- [x] T341 [US3] Word every not-set program message as "<Name> is not configured." then what it stops, then "Set its path in Settings."; a terminal reads exactly "<Name> is not configured. Set its path in Settings.", per FR-014x in packages/core/src/config/program-notice.ts and packages/ui/src/main/terminal-ipc.ts
- [x] T342 [US3] Give every program notice a cog control in its top-right group, left of the others, that opens the program dialog at that program's entry, per FR-014y in packages/ui/src/renderer/notifications/ and packages/ui/src/renderer/external-programs/
- [x] T343 [US3] Remove inline notices from the blank panel form; keep unconfigured terminals selectable and raise one app warning when one is chosen, per FR-014z in packages/ui/src/renderer/panel-type/
- [x] T344 [US3] Give the explorer's program card and every explorer message comfortable spacing matching the other notice cards, per FR-014aa in packages/ui/src/renderer/explorer/ and packages/ui/src/renderer/external-programs/program-reason-card.css
- [x] T345 [US3] Opened from inside throng, the program dialog drops the welcome line and reads Cancel and Save, per FR-014ab in packages/ui/src/renderer/external-programs/
- [x] T346 [US3] Show the in-app program dialog as a modal of the Preferences window (opening it at External programs), like the glob exclusions list editor, never in the main window, per FR-014ac in packages/ui/src/main/ and packages/ui/src/renderer/preferences/
- [x] T347 [US3] Raise one warning, with the cog, when an unusable terminal is started: the start refusal and the blank-panel pre-check are one condition, per FR-014y and FR-014z in packages/ui/src/renderer/panel-type/ and packages/ui/src/main/terminal-ipc.ts
- [x] T348 Name a notice's place once: no heading or Details that repeats the place or the panel title, per FR-163 in packages/ui/src/renderer/notifications/ and the notice builders
- [x] T349 [US3] Give the program card (explorer and every other surface) the warning look in the theme's warning colours, per FR-014t in packages/ui/src/renderer/external-programs/program-reason-card.css
- [x] T350 F1 opens the guide at what has focus (pane, panel type, blank panel, inline element), per FR-164 in packages/ui/src/renderer/keybindings/window-dispatcher.tsx and packages/core/src/help/guide-map.ts
- [x] T351 [US3] Restart the explorer's ignored-file dimming as soon as git becomes usable (set, fixed or allowed), without reloading the project, per FR-014b1 and FR-014c in packages/ui/src/main/ and packages/platform-node/src/git-ignore-oracle.ts
- [x] T352 Log each expected condition once per run per subject, and stop program detection logging absent candidates, per FR-165 in packages/core/src/diagnostics/caught.ts and the program-detection probe
- [x] T353 [US3] Replace the External programs entry's reset button with the standard Reset and Revert controls acting on the show-at-start flag, per FR-166 in packages/ui/src/renderer/preferences/external-programs-editor.tsx
- [x] T354 [US3] Right-align the External programs entry's summary as the glob exclusions entry's is, per FR-167 in packages/ui/src/renderer/preferences/
- [x] T355 Put General first in Preferences' Settings categories, per FR-168 in packages/core/src/config/ and packages/ui/src/renderer/preferences/
- [x] T356 [US3] Show Preferences as a movable in-window panel under native Wayland, keeping the separate window elsewhere, per FR-169 in packages/ui/src/main/preferences-window.ts and packages/ui/src/renderer/
- [x] T357 [US3] Show About throng as an in-window blocking modal under native Wayland, keeping its app-modal window elsewhere, per FR-170 in packages/ui/src/main/about-window.ts and packages/ui/src/renderer/
- [x] T358 F1 in a sub-workspace window opens the sub-workspaces guide page, per FR-171 in packages/ui/src/renderer/help/help-focus.ts
- [x] T359 [US3] Let every side-pane panel (Projects, Sub-workspaces, File Explorer, Notifications) take focus by click and keyboard with the shared highlight, per FR-172 in packages/ui/src/renderer/sidebar/
- [x] T360 F1 on a focused side-pane panel opens its own guide page; retitle Files to File Explorer and give Notifications its own page, per FR-173 in packages/core/src/help/, site/guide/ and packages/ui/src/renderer/help/help-focus.ts
- [x] T361 [US3] Give the program dialog a close (X) and ask Save / Discard / Keep editing before any unsaved close with pending changes, per FR-174 in packages/ui/src/renderer/external-programs/external-programs-dialog.tsx
- [x] T362 [US3] Defect: after Preferences opens at a setting, switching tabs re-scrolls to that setting; each tab keeps its own scroll position, per 014 FR-013 in packages/ui/src/renderer/preferences/
- [x] T363 [US3] Defect: dragging the in-window Preferences panel lags (React state per pointer move re-renders the whole Preferences tree); move it by transform per animation frame and store the position on release, per FR-169 in packages/ui/src/renderer/preferences/preferences-panel-host.tsx
- [x] T364 [US3] F1 on a focused setting, theme or key-binding control opens the help its (?) opens, per FR-175 in packages/ui/src/renderer/preferences/
- [x] T365 [US3] Defect: About throng's first open in a session flashes a small element in the middle of the window before the dialog; remove it, per FR-170 in packages/ui/src/renderer/about/
- [x] T366 [US3] Animate in-window dialogs and the Preferences panel in from the control that opened them, skipped for reduced motion, per FR-176 in packages/ui/src/renderer/common/modal.tsx and packages/ui/src/renderer/preferences/preferences-panel-host.tsx
- [x] T367 Fix the terminal-shell-flavours integration flake (sh reports the runner's folder, not its launch folder, under load) in packages/daemon/
- [x] T368 F1 over an editor opens the top of the Editing page; a help target may name a page without a section, per FR-177 in packages/core/src/help/ and packages/core/src/editor/panel-type.ts
- [x] T369 [US3] Add the five remember-view settings (PDF, CSV, SVG, image, HTML; on by default) and the per-user remembered-view store, per FR-178 in packages/core/src/config/ and packages/ui/src/main/
- [x] T370 [US3] Record each preview type's last view change and start new previews with no view of their own from it, leaving open previews and inline previews untouched, per FR-178 and FR-179 in packages/ui/src/renderer/preview/
- [x] T371 F1 over Projects and over a preview panel opens the top of its page, per FR-180 in packages/core/src/help/ and the preview provider descriptors
- [x] T372 [US3] F1 in Preferences: tab page top, search section, hovered row, per FR-181 and FR-183 in packages/ui/src/renderer/preferences/ and packages/ui/src/renderer/help/
- [x] T373 [US3] Highlight every setting, theme and key-binding row on hover, as Key Bindings rows do, per FR-182 in packages/ui/src/renderer/preferences/
- [x] T374 [US3] A PDF opened other than by back/forward opens at the top; only back/forward restore an entry's scroll, per FR-184 in packages/ui/src/renderer/preview/providers/pdf/
- [x] T375 [US3] Defect: F1 does nothing with a terminal panel selected but its terminal unfocused (title bar clicked); only a focused terminal passes F1 to its program, per FR-164 and 080 FR-010 in packages/ui/src/renderer/keybindings/scope.ts
- [x] T376 The Preferences and Resource Monitor title-bar (?) open the top of their guide pages, per FR-180's page-top pattern in packages/ui/src/renderer/help/modal-help-sections.ts
- [x] T377 [US3] About throng's title bar has equal space above and below its content, matching the other title bars, per FR-170 in packages/ui/src/renderer/about/
- [x] T378 [US3] F1 over a hovered section title or outline entry in Preferences opens that section's help, per FR-185 in packages/ui/src/renderer/help/preferences-help.ts and packages/ui/src/renderer/preferences/
