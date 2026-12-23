---
name: throng-failure-notices
description: Load before working on how failures reach the user — the shared failure-cause model, notifications and notices, panel banners, exit notices and terminal exit codes, daemon-death reporting, notice suppression and de-duplication, and diagnostics logging. Triggers include a raw error string appearing in the UI, a failure that vanishes silently, duplicate or stacked notifications, "what should this say", an operation that half-fails, and log rotation or log level work.
---

# throng — failure presentation and diagnostics

Two layers: the failure-cause model, and the notice model that presents it. Read
`packages/core/src/failure/cause.ts` first: its header explains the whole design in twenty lines.

## The failure-cause model

A failure deep in the stack must not reach the user as whatever raw string was thrown. A **cause** is
a *reason* derived from the error, distinct from the error:

- The set of kinds is **CLOSED** — `held`, `path-missing`, `permission-denied`, `not-empty`,
  `daemon-stopped`. Closed is the design: it has a completion signal and can be tested to
  exhaustion. Anything unmatched keeps today's raw message **exactly**, so a classifier that declines
  to guess cannot make anything worse.
- The operation kind disambiguates errno: `lock` (rename/move/delete → HELD is the likely meaning)
  versus `access` (read/list/create → an ACL refusal).
- The cause **owns the wording** and supplies the **suppression key**, so the same object settles both
  the copy and the de-duplication.
- It lives in `core` because the daemon classifies, main classifies and reports, and the renderer
  renders. It is pure — errno strings are data here, not platform calls, which is what keeps
  Principle II satisfied.

Do not add a sixth kind casually; widening a closed set is a spec-level decision.

A daemon call that ran out of time is not one of the kinds: the daemon is there, only slow. `isDaemonTimeout`
and `DAEMON_TIMEOUT_MESSAGE` in `cause.ts` recognise and word it, and `speakFailure` applies them, so no notice
shows `RPC "<method>" timed out`.

A call that ran out of time also turns the daemon link red, so its notice says what a stopped daemon's does
(`DAEMON_DOWN_MESSAGE`), under the same key (`daemon-stopped:throng`): the user meets one notice about the daemon,
whichever way it failed. The link is `daemon-link.ts` in core (the rules), `main/daemon-link-monitor.ts` (fed by
every `DaemonClient` call, plus a heartbeat) and `renderer/common/daemon-link.ts` (the window's copy). While it is
red, a renderer action that needs the daemon calls `refuseWhileDaemonDown()` before it changes anything: refused,
the status bar's daemon status flashes and raises that one notice again, and the action raises none of its own.
Quitting never asks. A new daemon-dependent route calls it first, before any dialog, form or name box opens, and again
after a dialog is answered when what follows ends a session or drops text. A change no user action started and
that is told only once (a terminal's exit, a panel destroyed or typed in another window) goes through `followDaemon()`,
which skips that refusal; a main-process call that ends something (a detach, a kill) passes `evenWhenDown`.

A control whose action needs the daemon also says so before it is pressed:

- a button or row spreads `NEEDS_DAEMON` (`needsDaemonIf(…)` when only some of its states need it). One window listener
  blocks its press while the link is red, and the stylesheet draws the not-allowed cursor;
- a menu row sets `needsDaemon: true`, on the parent and on each row of its submenu, and is drawn disabled;
- a drag whose drop the daemon keeps uses `DaemonPointerSensor` (`common/daemon-drag.ts`), never dnd-kit's own
  `PointerSensor`; its handle spreads `DRAG_NEEDS_DAEMON` when a press on it does something else too.

## Where presentation lives

- `packages/core/src/failure/` — `cause.ts`, `daemon-state.ts`, `daemon-link.ts`.
- `packages/core/src/notice/` — the pure notice model, and the first place to look before
  writing anything about what a notice *says*: `display-mode.ts` (the three modes, the 3000–30000 ms
  bounds and the total `parseNotificationSettings`), `subject.ts` (`NoticeSubject` and the one
  `formatSubject` every rendered name goes through), `grouping.ts` (which failures are one notice),
  `affected.ts` (the panels a cause defeated, ordered and de-duplicated), `severity.ts`,
  `log-level.ts`, `log-record.ts`.
- `packages/ui/src/renderer/common/` — `notification.tsx`, `notice-suppression.ts`,
  `notice-text.ts` (the ONE ordered part list that both the render and the clipboard walk),
  `panel-failure-banner.tsx` + `.css`, `panel-retry.ts`, `clipboard-copy.ts`,
  `use-hover-suppression.ts`.
- `packages/ui/src/renderer/workspace/panel-failure-notice.ts` — where a defeated panel is reported;
  it is what turns one panel into a row of a consolidated notice.
- Panel-level surfaces — every panel type's failure state IS the shared banner, so there is
  no per-type banner component any more; `unloadable-banner.tsx` was deleted with the markup it
  named. What remains is the editor's `editor-notice-store.ts` / `editor-notice-dialog.tsx` (kept
  deliberately: the *missing-file* path left the dialog, the dialog stayed) /
  `file-changed-notice.ts` / `editor-missing-notice.ts`, and the terminal's exit notices.
- `packages/ui/src/main/diagnostics.ts` and `packages/core/src/diagnostics/`
  (`log-format`, `log-level`, `rotation`), driven by `THRONG_LOG_DIR` / `THRONG_LOG_LEVEL` /
  `THRONG_LOG_MAX_KB` / `THRONG_LOG_KEEP_DAYS` / `THRONG_LOG_MAX_TOTAL_MB`.

Tests that pin the behaviour. The pure model is proven at the unit layer, in
`packages/core/tests/unit/notice/` — `subject`, `display-mode`, `grouping`, `affected`, `log-level`,
`log-record` — because by the time a notice reaches the renderer there is nothing left to decide
about it but which elements to emit. The renderer's own: `notice-models`, `notice-suppression`,
`notice-subject-required` (the subject source guard), `exit-notice-severity`, `exit-store`,
`file-changed-notice`, `panel-retry`. E2E: `daemon-death-notice`, `notice-stacking`,
`notice-consolidation`, `notice-logging`, `panel-failure-banner`, `failure-copy`,
`notification-prefs`.

## Rules

Every failure leaving a trace in the diagnostic log has its binding text in
[references/constitution-failure-trace.md](references/constitution-failure-trace.md) (binding:
constitution Principle XIII).

- **A failure is never silent.** An unexpected terminal exit shows its output and exit code
  (Principle III); a dead daemon is reported **once**, not as a cascade of unrelated errors; a
  partially-failed batch reports per item.
- **De-duplicate by cause key**, not by message text.
- Wording is part of the model, not the call site — if two places phrase the same failure
  differently, the cause is the thing to fix.
- A notice is UI: it needs coverage at the lowest layer that can prove it (Principle V). What it
  renders, how it stacks, what it announces and where focus goes inside it is a **component test**;
  that it was written to the diagnostics log is an **integration test**. Reserve E2E for a notice
  whose behaviour needs a real window — and if such a spec is clickable or focus-stealing, check the
  parallel-plan rules in `throng-testing` (its `references/e2e-harness.md`).
- **Never dump a raw thrown string into a notice** as a shortcut. The cause model exists to close that
  defect. The raw error still reaches the user, exactly once each through Copy and the diagnostics
  log, never through the rendered text. Where affected panels carry raw errors of their own, each
  reaches the clipboard with its row; a consolidated notice that supersedes a surface-level one
  inherits the raw error that one carried.
- **A notice names what it is about, and the name goes through `formatSubject`**. A
  source guard enforces it: `notice-subject-required.test.ts` compiles fixtures with `tsc` and fails
  the build on a raise that names no subject, or on a placeholder phrase like "this item". Truncation
  lives in `subject.ts` and nowhere else, so a row rendering `panelName` straight to the DOM bypasses
  the 48-character bound and breaks the notice's height.
- **The shared banner declares no literal colour**, and `default-themes.e2e.ts` proves it by reading
  the rendered element's own class list and auditing every stylesheet rule that mentions one. A
  hard-coded hex here fails the build — and so does a rule that matches nothing.

## Not yours

The filesystem operations that produce causes → `throng-explorer-fileops`. Terminal exit mechanics →
`throng-terminal-pty`. Daemon reachability and reconnection → `throng-daemon-persistence`. Notice
*visual* design and theming → `throng-renderer-ui`.
