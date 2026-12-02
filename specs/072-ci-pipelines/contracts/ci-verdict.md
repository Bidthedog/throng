# Contract: `ci.yml` and the `CI verdict` check

## Trigger

`pull_request` to `master`, types `opened, synchronize, reopened, ready_for_review`. No draft guard, no
`workflow_dispatch`, no `push`, no `schedule`. Concurrency `ci-<PR number>`, cancel-in-progress.

## Jobs (all `runs-on: ubuntu-24.04`)

| Job id | Name | Runs |
|---|---|---|
| `lint` | Lint & type-check | `npm run lint`, `npm run typecheck` |
| `unit` | Unit | vitest `unit` (+ `unit-isolated`) project |
| `component` | Component (`n`/2) | vitest `component` project, `--shard=n/2` |
| `contract` | Contract | vitest `contract` project |
| `integration` | Integration (critical path) | `npm run build`, vitest `integration` project `--tags-filter=critical-path` |
| `e2e` | E2E (changed specs) | *(2026-12-02, FR-006a)* the E2E spec files the pull request changes, `--workers=1 --retries=0 --max-failures=1`; skipped when it changes none |
| `verdict` | CI verdict | `needs` every job above, `if: always()`, exits 1 unless every need's result is `success`, except a skipped `e2e` when no spec changed |

No job fails fast (FR-002); inside `e2e` the first failing test ends that job. No E2E but the changed specs (FR-006a,
superseding FR-006 in part). No Windows or macOS (FR-007).

## Branch protection

master's required status checks are exactly `["CI verdict"]` (FR-004).

## Guarantees (asserted by `ci-workflow.test.ts`)

The trigger set above, every job on Linux, no Playwright invocation, the verdict's `needs` covering every other job,
and no `fail-fast: true` / run-cancel step.
