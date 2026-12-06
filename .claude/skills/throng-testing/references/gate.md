# `npm run gate` in detail

Read when you need the reasoning behind the gate — its stage order, why it runs hosted, why the self-hosted VM was retired, and what it clears. On CI the gate is `pipeline.yml`: the same stages, one job per stage and platform. The dispatch-and-watch loop itself is in SKILL.md.

Part of the `throng-testing` skill; the contributor overview is [`docs/testing.md`](../../../../docs/testing.md).

## `npm run gate` — the one command that says the work is done

**It runs on GitHub-hosted runners, not on a workstation.** Dispatch the full pipeline against a ref
and wait:

```bash
gh workflow run pipeline.yml --ref <branch>
gh run watch <run-id> --exit-status        # one blocking watch
```

A workstation runs only the tests under the red-green-refactor cursor — one spec, one file, one
project layer. The full gate locally pins every core for the better part of an hour, steals focus
throughout, and eventually exhausts the interactive desktop heap, at which point Windows refuses to
start processes at all. It is not a faster route to the same answer.

**While fixing one red stage, run one stage.** A dispatch is fail-fast — the first failing job cancels
the run — so re-run only what failed:

```bash
gh workflow run pipeline.yml --ref <branch> -f stages=contract -f platforms=windows
```

The inputs (`stages`, `platforms`, `e2e_filter`, `test_filter`, `shards`, `stress_*`, `hand_tests`,
`trace`, `run_to_completion`) are declared, each with its description, under `workflow_dispatch:
inputs` in `.github/workflows/pipeline.yml`. A run with every stage and
platform and no filter is named `pipeline (full)`, and only that run says done.

**Fail fast or run to completion — choose per dispatch.**

- **`-f run_to_completion=true`** when the point of the run is to FIND failures: a platform not yet green, a sweep
  after a broad or cross-cutting change, or a backlog of failures expected. One run then reports every failure, where
  fail-fast reports one per round (a hosted macOS round is ~20 minutes).
- **Fail fast (the default)** when the point is to PROVE something: a fix for one known failure, a narrowed
  `e2e_filter` run, the done-ness run on a tree believed green, or a stress run. The first failure is the answer, and
  stopping there frees the runners.

**Dispatch one pipeline per branch at a time.** A newer dispatch on the same branch cancels the one
before it, whatever its inputs, so two dispatched together leave one run. Only `stress_spec` runs sit
outside this. To sample repeatedly, wait for each verdict before dispatching the next.

**Three workflows, all hosted:**

| workflow | when |
|---|---|
| `ci.yml` — build, lint, typecheck, unit, component, contract, critical-path integration, and the E2E spec files the PR changes (one worker, retries off, stops at the first failure; skipped when none changed); Linux | Every push to a ready PR, and marking a draft ready; a draft gets no run |
| `pipeline.yml` — everything, every platform; dispatch fails fast, the nightly runs to completion | On demand, and 01:00 UTC on master |
| `release.yml` — the full pipeline, then publish | A pushed `v*` tag only |

**A self-hosted Windows VM was tried for the dispatch lane and retired.** Its single-threaded stages
ran markedly slower than hosted, and some runs died mid-job leaving no log. The one thing it could do
that a hosted runner cannot is run the `skipIfElevated()` sites, because a hosted `windows-2022`
runner is an administrator with **UAC disabled** — there is no filtered token to drop to, so
`schtasks /RL LIMITED` has nothing to fall back on and `runas /trustlevel` produces nothing. That
capability did not pay for the rest.

Because the workflow is dispatched against a **ref**, a green run is evidence about that *commit* and
not about a working tree that has moved on since — so quote the run URL and the SHA when reporting
done.

The full pipeline is reached only by `workflow_dispatch`, `schedule` and a tag's release call, none of
which a fork can trigger, and it never reads the signing key on any of them.

What the command itself does, wherever it runs:

```
npm run gate
```

Eight stages in CI's order, **fail-fast**: **lint → typecheck → build → unit → component →
integration → contract → e2e**. One line per stage, and it stops at the first failure rather than
reporting a tidy summary of a broken branch.

The order is the point. The cheap stages run first precisely so the expensive one is only ever
reached by code that has already earned it — a full E2E run behind an unverified typecheck spends
the most expensive stage to be told something a cheap command already knew.

**Component sits fifth, not last among the cheap stages**, and its position is a decision rather
than an accident: it is the second-cheapest layer in the repo — jsdom, no app, no daemon, no shell —
and it now carries many assertions that each used to cost an Electron launch. Putting it after
the OS-heavy layers would spend minutes to learn something available in seconds, which is the same
argument the whole ordering rests on.

It also **clears the processes a run leaves behind** — app, daemon, pty-agent, Playwright — on
success, on failure, and on Ctrl+C. An interrupted run otherwise leaves workers holding cores, and
the next suite inherits a machine that is already busy.

Three things worth knowing:

- **Fail-fast means stop, fix, re-run** — not read on. Run the tests covering the change while
  iterating (*Where a test is allowed to run* in [SKILL.md](../SKILL.md#where-a-test-is-allowed-to-run));
  it is claiming *done* off the back of them that the gate exists to prevent.
- **A green gate goes stale the moment you edit.** Quote the stage summary when you report done, and
  re-run if anything changed after it.
- **The E2E stage is the expensive one.** Never skip it to make the gate finish sooner — that
  expense is exactly why it is inside the gate rather than optional. How it splits into tiers is in
  [tiers-and-workers.md](tiers-and-workers.md).
