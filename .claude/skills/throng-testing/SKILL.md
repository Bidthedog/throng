---
name: throng-testing
description: Run throng's tests and hands-on sessions without leaving processes behind. Use this EVERY time you are about to run E2E tests, launch the app to check something by hand, or drive a real terminal — and use it the moment something is "still running", a data folder will not delete, a port or pipe is taken, a test hangs on teardown, or a run behaves differently from the last one for no visible reason. Also use it when choosing WHICH layer to test at (unit vs integration vs E2E vs a real hands-on session), and when an E2E passes but the app still misbehaves for the user. It also carries the E2E suite's area knowledge — writing or converting a spec, the harness helpers, the tier and parallel plans, @admin and quarantine, temp-file lifecycle, a test that passes on retry, a hung teardown or orphaned processes.
---

# Testing throng without leaving a mess

## Where a test is allowed to run

Two rules. The second is the one that gets broken, and it gets broken by someone who has read the
first and is being reasonable.

**The workstation runs only the tests under the red-green-refactor cursor.** A handful of files, at
the lowest layer that reproduces the behaviour — which is what *Choosing the layer* below already
argues for, now with a boundary attached. Running one spec, one project or one file while iterating
is exactly right and needs no justification.

**The full suite runs on the gate runner. Always.** Not "preferably", not "when the machine is
free". `npm run gate` locally pins every core for the better part of an hour, steals focus for the
whole duration, and — measured — exhausts the interactive desktop heap after a few hundred Electron
launches, at which point Windows refuses to start processes at all (`0xC0000142`, surfacing in
Playwright as *"Process failed to launch"*).

### The commands that are never run locally

Named, because "the full suite" was read as `npm run gate` only — and the run that actually reached
the workstation was `npm run test:e2e`, which is not the gate, and pins every core for as long as it
runs.

| Never run locally | Run this instead |
|---|---|
| `npm run gate` | `gh workflow run pipeline.yml --ref <branch>` |
| `npm run test:e2e`, a tier (`THRONG_E2E_TIER`), or any batch of specs | push: PR CI runs the spec files the PR changes. For anything wider, dispatch `pipeline.yml` with `-f stages=e2e` (and `-f e2e_filter=…` to narrow it) |
| `npm run test:e2e:raw`, `npm run test:e2e:admin` | as above |
| Any `vitest run --project <p>` with **no path** | the same command with the file under the cursor |

**E2E is not run locally before a push.** At most, the one spec covering the change, at one worker —
`npx playwright test packages/ui/tests/e2e/<spec>.e2e.ts --workers=1` — and only when a lower layer
cannot show the failure. The root `CLAUDE.md` (*Running tests locally*) owns this rule.

For a single unit, component, integration or contract file, `td run --runner <unit|component|integration|contract> --scope file --target <path>`
is the preferred form; it records the telemetry `td audit` and `td rank` read.

**Every vitest run that does reach the workstation passes `--maxWorkers=50%`.** Vitest defaults to a
worker per core, so even a narrow run of a few component files pins the whole machine while it starts
— the maintainer saw every core max out mid-session (2026-10-02) from runs this table allows.
Half the cores leaves the desktop and every other session usable; the gate runner is unaffected.
This is throng's rule, not a general one — no other repo here spikes like it.

**From a worktree, run vitest through `npm --prefix <worktree> run test:<project> -- <files>`**, never
`npx --prefix <worktree> vitest run --root <worktree> …` from the main checkout. npm runs the script
with the worktree as its cwd; `npx --prefix` leaves the cwd where the shell is, and every test that
resolves the repo root from `process.cwd()` — `docs-currency.test.ts`, the component tests that read
`theme.css` — then reads the **main checkout's** files while the code under test is the worktree's.
It reports red for a doc you have already written, or green for one you have not.

**The only thing that lifts this is the user asking for it, in that turn.** Not a plan that concludes
the run is warranted, not a green set of cheaper layers, not "I expect it to pass". Those are
arguments for dispatching the gate, which is free and does not touch this machine.

### It binds every agent, subagent and script — and the dispatch is where it breaks

This rule does not get broken by someone reading it. It gets broken **one level down**: an
orchestrator writes a dispatch, hands a subagent the test baton, and adds *"the full run comes once,
at the end, as proof"* — and the subagent, correctly, does as it was told. The skill was never
consulted, because the subagent had an instruction that superseded it.

So:

- **A dispatch may not authorise a command from the table above.** Listing the permitted commands is
  not enough: a subagent reads a permission list as complete, so the forbidden ones must be named.
- **A subagent that believes a full local run is warranted says so and stops.** Its report is the
  right place for that opinion; the run is not its to start.
- **A script counts too.** A `verify.sh` ending in `npm run test:e2e` is the same violation with a
  file in front of it.
- The replacement proof is always the same: push, and let PR CI run once the PR is ready. A pull
  request is done on a green `CI verdict`; the full pipeline runs nightly and in a release.

### The loop

Red-green-refactor happens **here**. The green bar that says a pull request is done is its `CI verdict`;
the full pipeline runs nightly and in a release. A dispatch is for debugging what PR CI cannot see
(Windows, macOS, `@admin`, a flake), narrowed to it:

```bash
# 1. Iterate locally — one file, one project, seconds per cycle.
npx vitest run --project unit packages/core/tests/unit/<the-one>.test.ts

# 2. Push. PR CI runs once the PR is ready. To debug what it cannot see, dispatch narrowed:
git push
gh workflow run pipeline.yml --ref "$(git branch --show-current)" -f stages=e2e -f platforms=windows

# 3. Wait on it. ONE blocking watch, never a poll loop of short turns.
sleep 10
RUN=$(gh run list --workflow=pipeline.yml --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$RUN" --exit-status

# 4. ALWAYS re-query the conclusion. Never trust the watch's exit code alone — see below.
gh run view "$RUN" --json status,conclusion --jq '"\(.status)/\(.conclusion)"'
```

Say in one line what you are waiting on before starting the watch: *"Waiting on pipeline run `<id>`."*

**`gh run watch --exit-status` detaches early, and its exit code then lies in both directions.**
Observed twice on this repo's runner in one afternoon:

| what it returned | what the run had actually done |
|---|---|
| `0` | concluded **failure** |
| `1` | still `in_progress`, gate step running |

So the exit code answers "what did the watch see before it let go", not "how did the run end". Treat
it as a *wait*, and take the verdict from `gh run view --json status,conclusion`. If `status` is not
`completed`, the watch gave up early and the run is still going — re-attach rather than reporting a
result.

That distinction is the difference between "the gate is red" and "I stopped looking". Reporting the
first when the second is true is worse than saying nothing, because it sends someone to diagnose a
failure that has not happened yet.

### When one stage is red, run one stage

A dispatched run is fail-fast: the first failing job cancels the rest. Re-run only what failed:

```bash
gh workflow run pipeline.yml --ref "$(git branch --show-current)" -f stages=contract -f platforms=windows
```

`stages` takes any of `lint`, `typecheck`, `unit`, `component`, `integration`, `contract`, `e2e`, `admin`,
`calibration`, `package`, `verify`; `platforms` any of `windows`, `linux`, `macos`; `e2e_filter` and
`test_filter` narrow further, and `stress_spec` / `stress_grep` / `stress_rounds` repeat one E2E test
with retries off, on one platform (`windows`, `linux`, `macos-current` or `macos-previous`). Use them while fixing. A full run on a branch is never a merge condition.

### What a green run does and does not prove

**It is triggered against a REF**, so it proves that *commit* — not a working tree that has moved on
since. Quote the run URL and the SHA when reporting done, not just the stage summary.

**Performance SLAs are not adjudicated there.** The runner is not reference hardware, so those
ceilings are recorded rather than asserted — see [references/performance-sla.md](references/performance-sla.md).
A green gate is not a statement about the product's speed.

The tempting thought is *"just this once, locally, it'll be quicker"*. It will not be quicker. It
will be the better part of an hour during which nothing else on the machine works, which is the
entire reason the runner exists.

### Which lane runs where

| lane | machine | when |
|---|---|---|
| `ci.yml` — build, lint, typecheck, unit, component, contract, critical-path integration, and the E2E spec files the PR changes; Linux | GitHub-hosted | Every push to a ready PR, and marking a draft ready; a draft gets no run |
| `pipeline.yml` dispatch — everything, every platform | GitHub-hosted | On demand, the loop above; fails fast |
| `pipeline.yml` nightly | GitHub-hosted | 01:00 UTC, master only; runs to completion, reports on one issue |
| `release.yml` — the full pipeline, then publish | GitHub-hosted | A pushed `v*` tag only |

Why all three are hosted — and why the self-hosted VM that once ran the dispatch lane was retired —
is in [references/gate.md](references/gate.md), with the stage order's reasoning. The nightly in
particular must stay hosted: an unattended health check must not depend on one machine being powered
on and logged in, because a nightly that goes quiet looks exactly like one that keeps passing.

## Never guess. Measure, then change one thing

**A fix reasoned from a plausible mechanism is a guess, however good the reasoning sounds. Get the
number first.**

This is not a counsel of perfection. It is the single most expensive habit in this repo's history,
and every instance looks identical from the inside: a mechanism is identified, it genuinely explains
the symptom, a fix follows from it, and the fix does not work — because the mechanism was real but
was not the *dominant* one.

### What it has actually cost

**A timing ceiling resized three times in a row, never once from data.** It was 2000 ms. A commit
titled *"stop timing the disk"* raised it to 5000 ms and explained why 5000 was fair — it did not
stop timing the disk. A slower machine then measured 5888 ms, so it became 8000 ms with a warm-read
argued from write-back behaviour; the next run measured 8522 ms. Only then did anyone print the
number on every run instead of only on failure, which produced **5888 / 8522 / 7317** — a ±20%
spread straddling every ceiling anyone had chosen, proving the whole approach wrong rather than the
number. The actual cause took one measurement: the test copied a **91,380,224-byte** stand-in for a
**454,656-byte** `powershell.exe`, two hundred times the binary production spawns. Replacing it took
the measurement to **153 ms**. Three rounds and roughly an hour of runner time to learn something one
`console.log` would have said at the start.

**A denylist written against one machine's install layout.** `PSModulePath` was filtered with
`-notmatch 'PowerShell\\7\\'`, which is correct for `C:\Program Files\PowerShell\7\Modules` — the
layout on the machine it was written on. The runner had installed PowerShell through winget, so its
modules live under `...\WindowsApps\Microsoft.PowerShell_7.6.5.0_x64__8wekyb3d8bbwe\Modules`. The
step reported success, changed nothing that mattered, and cost a full gate cycle.

### The rules that follow

- **Print the measurement on every run, not only when it fails.** A budget you only ever see
  violated is a budget you can only ever tune blindly. One `console.log` of the elapsed value turns
  three guesses into one decision.
- **Three samples before you believe a distribution.** One failing number tells you the ceiling was
  crossed; it does not tell you by how much, how often, or whether the spread makes any ceiling
  workable.
- **Change one variable per run.** Two changes at once and a green result tells you nothing about
  which mattered — and neither does a red one.
- **Prefer an allowlist to a denylist.** Naming what to exclude means enumerating every form it takes
  now and in future, on machines you have not seen. Naming what to keep does not.
- **A theory you cannot falsify cheaply is not ready to act on.** If checking costs a command, run
  the command. Two theories in this repo's history were refuted in under a minute each, and both had
  already been written into a commit message as fact.
- **Attack the cost, do not widen the tolerance.** A budget raised to fit a slow machine will be
  raised again for a slower one, until it is above the thing it was supposed to detect and passes
  while proving nothing.

### The tell

You are guessing whenever the sentence in your head is *"it must be X"* rather than *"I measured X"*.
Both feel the same while you are writing the fix. Only one of them survives the next machine.

## A fixed delay that decides is a deadline, not a debounce

**Waiting a fixed time and then READING state is only safe if the reader can tell "not yet" from
"no". Where it cannot, the delay has stopped being a debounce and has become a verdict deadline —
and its value is now a property of the machine rather than of the code.**

This is a sibling of *Never guess* above and not the same failure. That one is about a **tolerance**
tuned by hand: a ceiling raised until it fits. This one is about **sampling**: a single read of state
that has not settled, where two different situations produce identical bytes.

### The instance

`missing-file-watcher.tsx` waited `SCAN_DELAY_MS` (300 ms) after a tab activated, then reported every
editor panel whose `fileMissing` or `unloadable` was true. Both flags are false when the file is
fine. Both flags are *also* false while the panel's initial `load()` has not come back. The scan read
those as one state.

The effect re-arms only on a tab change or a settings change, so a panel that answered at 301 ms was
not reported late — **it was never reported at all**. Not a delay, a silent drop.

On the reference workstation the open answers well inside 300 ms, so it passed everywhere it was ever
run. On the gate runner (~2.5× slower, cold disk) two restored editors were both still loading when
the scan fired: the user got a banner in each panel and the file tree's own notice, and the
consolidated notice that must **supersede** the tree's was never raised. That is the exact
duplicate-notice storm consolidation exists to end: one cause that defeats several panels raises one
notice per project, not one per panel. `notice-a11y.e2e.ts:115` (since merged into
`notice-consolidation.e2e.ts`) failed 3/3, waiting the full 90 s for an element that could no longer appear. Filed as #369.

### How to spot it before a slow machine does

Ask two questions of any `setTimeout(…)` that is followed by a read:

1. **Can the reader distinguish "no" from "not yet"?** If the same values mean both, the delay is
   load-bearing and the code is wrong on some machine you have not met.
2. **What happens to a late answer?** If the answer is "nothing — there is no second look", the delay
   is not a debounce. A debounce that fires early costs latency; this costs the report entirely.

### The fix is a third state, never a bigger number

Publishing "this has not decided yet" as a **fact** — here, `EditorUiState.openPending` — lets the
reader wait for an *answer* rather than for a *duration*. The delay survives as a genuine debounce
(how soon the first report may go out) and stops deciding whether one goes out at all.

Any larger constant is the same defect with a different threshold, and it will be raised again for
the next machine. **There is no number that is correct here, which is how you know a number is the
wrong tool.**

### The trap when fixing it

The obvious repair is to subscribe to the state and report whatever breaks. That reintroduces the
rule the component exists for: **it must never report a file deleted under a tab the user is
already looking at** (that editor's own banner reports it). The watch has to be scoped to the panels that were *still pending when the scan
sampled*, each leaving the set as it answers — so a settled panel is never looked at again.

Write the anti-vacuity control for that in the same commit. Without it, "watch the pending ones" and
"watch everything" are indistinguishable, and the test proving the fix passes under a fix that reports
the file the user is looking at.

## The thing that catches everyone

throng's daemon is **designed to outlive its window** (Principle III — terminals keep running when the
UI closes). So a finished E2E run, or an app you closed, routinely leaves behind:

- `node …/packages/daemon/dist/main.js` — the daemon
- `node …/packages/daemon/dist/pty-agent-entry.js` — its de-elevated helper
- the shells those terminals started, and a `conhost.exe` per shell

They hold the dev data folder open, so the next run either inherits stale state or fails to delete
it. This is not hypothetical: a defect chased for hours turned out to be a daemon left over from a
previous test run, and clearing it made the symptom vanish.

**After any run that launched the app, check.** It takes a second:

```powershell
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*<your-worktree>*' -and $_.CommandLine -match 'daemon|pty-agent|dist.main' } |
  Select-Object ProcessId, Name
```

On Linux the probe is `pgrep -af "<your-worktree>"`, there is no `conhost`, and a shell's children stand in for it.

To clear everything, use the sibling skill **throng-clear-dev-state**, which stops those processes in
the right order (children first, so nothing is orphaned) and removes the dev data folders.

### Never kill by image name

**`taskkill /IM <name>` is machine-wide.** It does not know about your worktree, your test run or
your session, and every process of that name dies — including the user's.

This is not a hypothetical either. Aiming at a test run that had not started yet:

```bash
taskkill /F /IM electron.exe /T     # "not found" - nothing was running
taskkill /F /IM conhost.exe /T      # killed THREE of the user's live Claude sessions
```

`conhost.exe` is the console host behind **every** console application on Windows, so a blanket kill
takes out the user's terminals, their editors' integrated shells, and anything running inside the
throng they actually use. `electron.exe` is no better: the installed throng is Electron, and so is
every other Electron app on the machine.

The rules:

- **Filter by the worktree path**, always. The `Get-CimInstance` probe above already does — it matches
  `CommandLine` against the worktree — and killing is the same query with `Stop-Process`.
- **Prefer stopping the thing that spawned them.** A runaway suite is stopped by stopping the agent or
  the background task running it; the processes then exit on their own. Reach for a process kill only
  for what is genuinely orphaned afterwards.
- **Never `/T` on a shared image.** The tree flag turns one wrong target into a subtree of them.
- **Look before you kill.** `tasklist` first, and if the count is larger than the run could plausibly
  have produced, the filter is wrong — not the machine.
- **`throng-clear-dev-state` already does this correctly.** Use it instead of hand-rolling a kill.

## Closing the app properly

throng asks what to do about running terminals when it closes, and the answer matters:

- **Terminate all** — the clean choice when finishing a test. Nothing survives.
- **Leave running** — keeps the daemon and its terminals alive on purpose. Choose this only when you
  mean to reattach; otherwise it is exactly how orphans accumulate.

A Playwright run that kills the Electron process without that dialog leaves the daemon behind by
design. That is why teardown checking matters more here than in an ordinary web app.

## Choosing the layer

**The lowest layer that can prove the behaviour owes the assertion. This is a rule, not a
preference** — Constitution Principle V, and the build enforces the consequences.

| Question | Layer | Why |
|---|---|---|
| Does this pure decision hold? | `vitest --project unit` (milliseconds) | No app, no daemon, no cleanup |
| What does this component render, focus or announce? | `--project component` (jsdom) | A DOM, no window, no app |
| Do two components agree? Does it persist, reload, survive a restart? | `--project integration` / `--project contract` | Real files, real daemon, no window |
| Can ONLY a running application show it? | Playwright E2E | Real app, real daemon, **real cost** |
| Does it work with a REAL program (claude, vim)? | E2E driving that program | The only layer that can answer it |

**What qualifies for E2E**, and nothing else does: real window lifecycle and multiple windows, focus
and z-order, native menus and dialogs, OS drag-and-drop, PTY/ConPTY keyboard and rendering fidelity,
process-tree hygiene, real keyboard and input dispatch, and real layout and rendered appearance. If
your assertion is not in that list, it belongs lower down. The reserve's traps, the `@reserve:*` tag
each test carries, and the replace-before-delete rule are in
[references/e2e-reserve-and-tags.md](references/e2e-reserve-and-tags.md).

**Before you write an E2E, answer this in one sentence: what would a unit, component or integration
test be unable to see?** If you cannot answer it, you are writing the test at the wrong layer. Two
tells that you already are: the test drives the UI only to reach a value it then asserts on disk
(that is integration), and the test asserts a computed style, a class, an aria attribute or a focus
move inside one component (that is component).

**Every E2E test carries exactly one significance tag — `@core` or `@extended` — and at least one
category tag.** `@core` is a critical journey, `@extended` a regression check; both run in every full
pipeline run and neither on a pull request. The build fails on a
test that carries neither, and on a suite that exceeds its declared budget. Adding an E2E therefore
means deciding, out loud, whether breaking it would make the product unusable.

**Deleting an E2E is allowed, and it has one rule:** write the replacement at the lower layer, watch
it FAIL against a deliberately broken implementation, then delete. A replacement observed only
passing is not evidence, and a replacement covering part of what the E2E asserted is not a
replacement.

```bash
npx vitest run --project <layer> <the replacement test file>
npx playwright test packages/ui/tests/e2e/<spec>.e2e.ts --workers=1
```

**Pass the full path, with the `.e2e.ts` — a bare stem runs the whole suite.** Check any filter
with `npx playwright test <your filter> --list | tail -1`, which launches nothing; see
[references/measuring-durations.md](references/measuring-durations.md).

## When an E2E passes but the user says it is broken

This has happened repeatedly, and the reason is nearly always the same: **the harness is not the
app**. `runApp` overrides `THRONG_CONFIG_ROOT`, `THRONG_DATABASE_PATH` and `THRONG_PIPE_NAME`, so a
test never loads the real dev config, the real database, or the real daemon — and it starts from an
empty layout every time.

So when a test disagrees with the user, reproduce under `npm start` conditions instead: launch
`packages/ui/dist/main/main.js` with the environment **unmodified** and drive it with Playwright.
That difference is what finally reproduced a defect five passing tests had missed.

### The environment you launch from leaks into the terminal

If you drive throng from inside a Claude Code session, every `CLAUDE_CODE_*` variable reaches the
`claude` running in the terminal — and it behaves differently: it announces `inherited
CLAUDE_CODE_CHILD_SESSION marker`, and it takes the ALTERNATE SCREEN, which a user's claude does
not. A whole day was lost to this. Every measurement was of a claude in a mode the user is never in,
so a chord that was broken for them worked in every test, and the diagnostics disagreed on
`altBuffer` without either side being wrong.

Strip them before launching anything that will run claude:

```js
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^CLAUDE|^ANTHROPIC/i.test(k)) delete env[k];
```

The tell is in the diagnostics: a real user's claude session shows `altBuffer: false` and NO `1049`
in the mode log. If your run shows `1049`, you are testing the wrong thing.

Other differences worth suspecting, in rough order of how often they have mattered:

1. **Environment** — the harness's `THRONG_*` overrides; env vars inherited from whatever launched
   the test that a user's shell would not have.
2. **A restored layout** — a real project has terminals already running from a previous session; a
   test starts empty.
3. **How a program was started** — a startup command runs before the shell edits a line; a user types
   the command at a prompt, which changes what the shell has negotiated with the terminal by then.
4. **Leftover processes** — see above.

## Measuring what actually reached the program

Assertions on rendered text are weak for terminal work: the screen keeps every earlier attempt, so a
later check can inherit an earlier one's verdict. Two habits fix it:

- **Use a unique token per attempt** (`kilo1z`, `kilo2z`, …) with a distinctive final character, so
  "nothing deleted", "one character deleted" and "the word deleted" are three different observations
  rather than one ambiguous one. Results that flip between runs are usually this, not real flakiness.
- **Read the diagnostics** rather than the screen where you can:

```js
window.__throngTerminalDiagnostics()
```

Per panel it gives reconciliation counts, input written/acked, and the last twenty keypresses with
what throng decided and the exact bytes it sent. In DevTools (F12 in a dev instance), `copy(...)`
puts it on the clipboard and returns `undefined` — that is the helper's return value, not a failure.

## The claude-driven tests

`packages/ui/tests/e2e/terminal-claude-keys.e2e.ts` drives the real `claude` binary. It needs a
logged-in claude and spends a little quota, so it is opt-in and never runs on CI:

```bash
THRONG_CLAUDE_E2E=1 npx playwright test packages/ui/tests/e2e/terminal-claude-keys.e2e.ts --workers=1
```

It pre-accepts claude's folder-trust dialog through `~/.claude.json` and removes the entry afterwards
— without that, every keystroke lands on a modal and the test measures nothing while looking like it
failed.

## Known-failing specs

**There are none. Do not add any.**

This list used to name seven: `editor-feedback3`, `editor-move-repoint` (AC6),
`editor-undo-recovery`, `error-dismiss`, `terminal-persistence`, `terminal-reattach` and
`titlebar-chrome`. A measured baseline run of the suite found all seven pass; the two that had an issue (#251)
were failing to resource starvation, and the other five had no issue at all — they existed only
here, in a file a developer was expected to consult before believing a red.

That is why the list is gone rather than merely corrected. **A register of reds you are supposed to
ignore is not documentation, it is a habit**, and the cost is not the seven specs — it is that a
real failure lands inside a bar people have learned to look past. That baseline found 18 false
results in one run, so the register had never been the true list anyway.

**When a spec fails, it is a defect until measured otherwise.** The measurement is cheap and the
question is nearly always the same one: *does it fail because the machine is busy?*

```bash
# Red inside a loaded CI or gate run, passes alone at one worker → contention, not a defect.
THRONG_E2E_RETRIES=0 npx playwright test packages/ui/tests/e2e/<spec>.e2e.ts --workers=1
```

A spec that fails only under load is starvation; a defect fails the *same* test every time. If
it is starvation, the answer is a budget or a tier — **not** an entry here. See
[references/budgets.md](references/budgets.md), which records the six clocks and what each is
derived from, and [references/tiers-and-workers.md](references/tiers-and-workers.md) for the tier
boundary.

### When the starvation test cannot answer

The comparison above discriminates only where load is the variable. **A spec in the SERIAL tier
already runs at one worker**, so running it alone at one worker again proves nothing.

That is where a red is most likely to be misread as flakiness, and it happened: five serial-tier
specs appeared to fail in a rotating set across gate runs on the self-hosted runner, which reads
exactly like contention. It was not. The membership changed because the suite is fail-fast and each
run stopped at a different point — four separate real defects, fixed one at a time, and the last one
standing (`notice-a11y.e2e.ts:115`) then failed **3/3 with identical output**, which is a defect
signature and not a flake one.

So for a serial-tier red, the discriminator is **repetition, not workers**:

```bash
# Three identical failures with the same message is a defect. Three different ones, or a pass
# among them, is a race — and see `running-tests`' flake-forensics for that.
THRONG_E2E_RETRIES=2 npx playwright test <spec> --workers=1
```

And read what the failure actually says before reaching for either. `notice-a11y`'s error named a
locator that was never in the DOM, and the `error-context.md` artifact Playwright writes beside it
held the full aria snapshot — which showed both panels reporting their failure inline while the
consolidated notice was simply absent. That artifact answered in one read what a worker sweep could
not have answered at all.

A green CI is still not proof for `@admin` specs, which only verify when elevated.

## References — read the one the task needs

Each holds one topic in full; this file only points at them. `docs/testing.md` is the contributor
overview.

| Reference | Read it when |
|---|---|
| [constitution-test-discipline.md](references/constitution-test-discipline.md) | the binding text of the test layers, the E2E reserve, tags, budget, reported defects, suite runs and `@admin` (binding: constitution Principle V) |
| [e2e-harness.md](references/e2e-harness.md) | writing or converting an E2E spec, the harness helpers, the tier and parallel plans, diagnosing a flake — the area knowledge behind this skill's process |
| [e2e-reserve-and-tags.md](references/e2e-reserve-and-tags.md) | adding, demoting or deleting an E2E; paying for a new declaration under the budget; choosing its `@reserve:*` tag |
| [build-guards.md](references/build-guards.md) | a renderer↔main channel changes, or the bridge-parity or renderer-typecheck guard goes red |
| [gate.md](references/gate.md) | you need why the gate is ordered and hosted as it is (the loop is above) |
| [performance-sla.md](references/performance-sla.md) | writing or changing a wall-clock assertion; an `sla-not-measured` annotation appears |
| [no-headless.md](references/no-headless.md) | someone proposes hidden or off-screen E2E windows |
| [environment-variables.md](references/environment-variables.md) | a run needs a `THRONG_*` knob, or a spec depends on one the harness sets |
| [tiers-and-workers.md](references/tiers-and-workers.md) | choosing a tier or worker count, placing a spec in the serial tier |
| [elevation.md](references/elevation.md) | a spec depends on admin rights; adding `skipIfElevated()`; elevated and non-elevated runs disagree |
| [writing-e2e.md](references/writing-e2e.md) | writing or converting a spec: config-root writes, one app per file, the harness helpers |
| [flakes.md](references/flakes.md) | a test passes on retry; before stress-testing one spec |
| [flake-case-studies.md](references/flake-case-studies.md) | a waited-for value is empty or stale; a flake vanishes under instrumentation; a watch test misses a change on macOS; a terminal spec asserts DEC modes |
| [budgets.md](references/budgets.md) | before raising any E2E timeout |
| [measuring-durations.md](references/measuring-durations.md) | measuring a spec file's cost, or before any run with a positional filter |
| [quarantine.md](references/quarantine.md) | before tagging `@quarantine`; "what are we not testing?" |
| [global-os-resources.md](references/global-os-resources.md) | a spec launches Electron directly, or a run touches the clipboard or shell history |
| [temp-files.md](references/temp-files.md) | a run leaves a `throng_e2e_<runhash>` folder behind |
