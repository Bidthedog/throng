<!--
Before opening this PR, read CONTRIBUTING.md. PRs will be rejected that do not respect this guide.
-->

## Linked issue

<!-- A maintainer-AGREED issue is REQUIRED before a PR may be raised.
     Use `Closes #` for a PR that finishes the work. Use `Related to #` when it deliberately does
     not — a reproduction-only PR is the normal case, because a `Closes` would come true on merge
     with no fix behind it. -->
Closes #

- [ ] This issue exists and a maintainer **agreed it** before this PR was opened — in a comment, or by ticking the **Maintainer agreement** box on their own issue.
- [ ] The issue is **labelled** — exactly one type (`bug` / `enhancement` / `tweak` / `documentation`), at least one `area:*`, and an `os:*` for each OS the work is specific to — and its title reads `[Type] Summary`. See [Labelling](../CONTRIBUTING.md#labelling).
- [ ] **This PR carries its own labels (type, area, OS) and milestone**, mirroring the issue(s) it closes — `gh pr create` inherits neither, and a PR with no milestone never appears on the board a maintainer merges from.

## Intent (what & why, in human terms)

<!-- Plain language: what does a user need and why? What problem does this solve or capability does it add?
     A reviewer who has never seen the code should be able to restate this. -->

## Outcomes (what changed, in human terms)

<!-- Plain language: what does the change now do from the user's point of view? What behaviour changed?
     What was verified and how do we know it works? -->

## Testing (observed passing — paste/attach evidence)

<!-- A box is ticked on OBSERVED output. PR CI runs the build, the unit, component and contract tests,
     the critical-path integration subset and the E2E spec files this PR changes; tick those once its
     `CI verdict` is green. Anything run elsewhere, link the run instead of ticking blind — a linked
     green CI run is evidence, an assumption is not. -->

- [ ] **This PR is a REPRODUCTION and its new test is meant to be RED** — the failing output below is the deliverable, and the stages that cover it are expected to fail until the fix lands. Tick this and the stage boxes are N/A; everything else in this section still applies.
- [ ] Build — green in PR CI, with **no renderer chunk over 500 kB**. The build fails on one (`packages/ui/vite.config.ts`); split it with a `chunkFor` rule, never by raising the limit.
- [ ] Unit and component tests — green in PR CI
- [ ] Contract tests and the critical-path integration subset — green in PR CI
- [ ] E2E — every spec file this PR changes is green in PR CI's `E2E (changed specs)` job, or the PR changes none
- [ ] Windows- or macOS-specific behaviour verified by a `pipeline.yml` dispatch for that platform, **or** N/A — link the run: `________`
- [ ] Every change ships passing coverage at the **lowest layer that can prove it**, and no E2E test is added for what a lower layer could assert (constitution Principle V).
- [ ] New OS-abstraction seams have **contract tests**.
- [ ] `@admin` / elevation-dependent behaviour verified by the `admin` job of a `pipeline.yml` dispatch, **or** N/A — link its run: `________`

<details>
<summary>Test output</summary>

```
paste relevant passing output here
```

</details>

## Documentation

<!-- Constitution Development Workflow: documentation MUST be brought current in the same change. -->

- [ ] The **`throng-docs` audit** was run: each user-visible change is documented in its one home under [`docs/`](../docs/README.md) — [key bindings](../docs/key-bindings.md), [preferences](../docs/preferences.md), [environment](../docs/environment.md), [architecture](../docs/architecture.md), [installation](../docs/installation.md) — and `docs-currency.test.ts` is green. *(Or: "docs unaffected".)*
- [ ] **The [user guide](../site/guide/quick-start.md)** teaches the change: the task that covers it in `site/guide/` is updated or added, with its `GUIDE_MAP` entry in `packages/core/src/help/guide-map.ts` — **or** no user can see the change, and this description has a line starting `No user-facing change: ` with the reason. CI refuses a source change with neither (080 FR-018).
- [ ] **`README.md`** is still a short entry point (a new major feature gets one line in its feature list, nothing more).
- [ ] **`CONTRIBUTING.md`** updated if the process, toolchain, testing bar, or setup changed.

## Constitution compliance

- [ ] Change complies with the [project constitution](../.specify/memory/constitution.md); any deviation is justified in the plan's Complexity Tracking.
- [ ] SOLID/DRY/YAGNI (VIII), constructor DI via one composition root per boundary (IX), and injected configuration (X) are respected.

## Toolchain & review

- [ ] **Authoring (tick one):**
  - [ ] Produced with **Claude Code + Spec Kit** (test-first, spec-driven discipline), driven by **Claude Opus 4.8 or a more capable model** (minimum). Model used: `________`
  - [ ] Produced with **Claude Code, without Spec Kit** — the change specifies no new behaviour, so no spec was written. The same test-first discipline applies. Driven by **Claude Opus 4.8 or a more capable model** (minimum). Model used: `________`
  - [ ] **Hand-written / non-AI** — and tested **at least as thoroughly** (unit + integration + E2E) as the AI workflow would produce for this change.
- [ ] Every artifact passed human review before commit.

## AI Code -> Spec Kit artifacts

<!-- Tick ONE of the two routes. A branch's `S<NNN>` segment names a spec directory that exists or
     is about to; work with no spec to write carries no `S` segment at all, and neither route
     implies a `specs/NNN-*` directory that was never created. -->

- [ ] **This PR specifies no new behaviour** — a defect fix, a test, a chore, a tooling or config change. There is no spec directory and the checklist below is N/A. What made it correct instead: `________`
- [ ] **This PR implements a spec.** Spec directory: `specs/<NNN-feature-slug>/`
  - [ ] `spec.md` is **fully specified** — no unresolved `[NEEDS CLARIFICATION]` markers.
  - [ ] `/speckit-clarify` was run and its answers encoded back into the spec.
  - [ ] `/speckit-plan` produced `plan.md`, `research.md`, `data-model.md`, `contracts/`.
  - [ ] `/speckit-tasks` produced a dependency-ordered `tasks.md`.
  - [ ] `/speckit-analyze` was run; **no critical/high-severity** cross-artifact findings remain.
  - [ ] Implemented via **`/speckit-implement`** (test-first TDD), not a one-shot run.
  - [ ] `/speckit-converge` was run and the codebase agrees with spec/plan/tasks.
  - [ ] Manual testing of all new features carried out.

## Licensing

- [ ] I have read and agree to the **[Contributor Licence Agreement](../CLA.md)**.
- [ ] My contribution is my original work (or its source and AGPL-3.0-compatible license are identified), and preserves any upstream copyright/license notices.
