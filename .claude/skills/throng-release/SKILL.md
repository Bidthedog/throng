---
name: throng-release
description: Cut a throng release end to end, UNATTENDED — settle the version (the one named, or the next on the current prerelease track), have independent agents run adversarial code and security reviews of everything changed since the last release and another agent verify and fix what they find, sweep the dependencies (npm audit and the open Dependabot alerts, patch and minor updates) as the release branch's first commit, write the release notes into CHANGELOG.md, bump the root manifest and the six workspaces that follow it, bring the docs, the user guide and the website (its text and screenshots) current, run the full pipeline, tag it, watch release.yml build, verify and publish every artifact with no human gate, and fix whatever breaks through its own PR and go again until a release is published. USE THIS EVERY TIME a release is in play, whatever words are used — "do a release", "cut alpha5", "ship 1.0.0-rc.1", "release this", "tag a new version", "publish the build", "get an installer out", "bump the version", "prepare release notes", "what's in the next release", "the release pipeline failed", "the publish job is stuck", "re-run the release", "why was publishing refused" — and reach for it even when only one part is named, because the parts bind to each other through a four-way version match that fails late and loudly. A release request is the whole authorisation; never stop to ask for the version, a sign-off, a merge or a re-run — the only stops are the ones in "When to stop". This skill OWNS releases in this repository and supersedes the generic github-workflow:release skill and release-manager agent, which know nothing about throng's declared artifact set, its CHANGELOG-derived notes, or its five publish gates. It also carries the build pipeline's area knowledge — tsc project references, the Vite renderer build, electron-builder and the NSIS installer, the bundled host-Node runtime, native module ABI errors, "the packaged app cannot find X", and GitHub Actions workflow edits.
---

# Releasing throng

This is the running order, the commands, and the things that have actually gone wrong. *Why* the
pipeline is shaped the way it is lives in [`references/`](references/) — see
[Where the detail lives](#where-the-detail-lives); `docs/releasing.md` is the maintainer-facing
overview.

## A release runs unattended

**The maintainer asks once, and the next thing they hear is a published release or a stop report.**
Nobody signs off, approves a merge, or answers a question on the way. The request is the
authorisation for every run this skill starts — `pipeline.yml` dispatches, the tag's `release.yml` run,
re-runs, `release-discard.mjs` — and every PR
it opens and merges, the dependency PR and fix PRs included.

So: never end a turn mid-release to report progress or ask. A one-line progress note, then the next
step. The long wait is the tag's `release.yml` run, which runs the full pipeline before it publishes: one
blocking watch, and a `PushNotification` only for the final result or a stop.

**The tag's run is the release's full pipeline. Nothing runs it on the release branch.** The preflight wants the head of
master proved by a full pipeline already, so the tag's run has only the release's own commits to fault. The release PR merges on
its own PR CI (`CI verdict`), exactly as any PR does: a PR never waits on a run it cannot see. The tag is
then cut and watched. A tag stays disposable until its run has built, tested, verified **and published**:
a run that fails before `publish` is fixed through an ordinary PR, the tag is deleted, and the same
version is tagged again on the new master commit, as many times as it takes
([re-cutting](#re-cutting-an-unpublished-tag)). Only a published release's tag is immutable.

### When to stop

Only these end a release before it publishes. Each ends with a report: what failed, what was tried,
what decision is needed.

- **A fix needs the maintainer's decision**: a major upgrade (other than one clearing an advisory —
  [step 5](#5-sweep-the-dependencies--the-release-branchs-first-commit)), an advisory
  reaching what ships that its upgrade cannot clear, a requirement that has to change (a
  supersession), a test that would have to be weakened or benched.
- **The same failure survives three fix attempts.** Three different fixes for one symptom means the
  diagnosis is wrong; stop rather than thrash.
- **Something outside the repo is down**: GitHub Actions, npm, the Pages deployment, after a re-run.
- **The tree has uncommitted work that isn't yours** (preflight). It is the user's; never stash it.
- **A guard refuses a change the release needs**: applying the `release` Environment's setting, or
  the force-push after a rebase. Report exactly what was refused; never route around it.

**The reviews of [step 1a](#1a-review-everything-changed-since-the-last-release) are never a stop, and never a question.**
This session runs the agents, sees every fix through and patches every security hole. The maintainer reads what the
reviews found and fixed once, in the final report.

## Settle the version first

**One authoritative version: `version` in the root `package.json`.** Everything else derives from it,
and four values must agree at publish time — installer filename, package version, the version the
installed app reports, and the tag.

Never ask. The rule:

| Request | Version |
|---|---|
| Names one — "release alpha15", "ship 1.0.0-rc.1", "release 1.0.0" | Exactly that, suffix included. |
| Names none — "do a release", "the next alpha", "release the current work" | The next on the current track: `1.0.0-alpha14` → `1.0.0-alpha15`. |
| "The next beta" / "the next rc" | `beta1` / `rc.1` if that track has not started, otherwise its successor. |

The current version is the highest published tag (`gh release list`), not the manifest — a failed
release can leave the manifest ahead. A version with no prerelease suffix is released **only when
named**: it publishes as the repository's *latest* release and the install docs point people at it.
State the version in the first progress line.

How prerelease suffixes are compared and published: [references/versioning.md](references/versioning.md#prereleases).

## The shape of it

```
preflight checks and their fixes → code and security reviews of everything since the last release → verify and
  fix (own PR) → review the fixes → a full pipeline proves master's head → branch → dependency sweep (own commit) → CHANGELOG → version bump → docs, guide and website
  → test-suite audit → local checks → commit → PR (CI verdict) → merge → tag
  → release.yml (on-master → full pipeline: every test, package, reconcile, verify every combination,
  coexistence, render body → sign → publish → repositories) → target milestone's description
a failure before the tag → fix (own PR, merged) → rebase the release branch → back to the earliest step it invalidates
a tag run failing before publish → fix (own PR, merged) → delete the tag → tag the same version on master again
```

Publication is refused unless all five conditions in
[`docs/releasing.md` → What fails a release](../../../docs/releasing.md#what-fails-a-release) hold.
There is no override path; how they are evaluated is
[references/publishing.md](references/publishing.md).

## 1. Preflight

```sh
git status --porcelain -uall     # must be empty
git fetch origin --tags
git log --oneline origin/master -1
git tag --sort=-creatordate | head -5
gh release list --limit 5
node scripts/release-preflight.mjs   # exit 0, or a line for each thing to fix
```

- **Every line `release-preflight` prints is yours to fix, before the version is settled. Do not ask.**
  Exit 2 means it could not read the facts: an outside fault, retried once.
  - `[master]` is a red latest full pipeline on master, a green only on a re-run, a green of a commit older than
    master's head when a file CI reads has changed since, or an open
    "Nightly pipeline failed on master" issue. Treat it as a [failure to fix](#12-fix-and-go-again); a
    flake gets a real fix, with the issue closed by its PR. Then do [step 1a](#1a-review-everything-changed-since-the-last-release), whose
    fixes move master's head, and only then `gh workflow run pipeline.yml --ref master -f run_to_completion=true`,
    wait for it (a full green run on master's head closes the issue), and run the preflight again.
    **Always run it to completion.** A pull request runs only the E2E specs it changes, on Linux, so what a merge breaks
    elsewhere first shows in a full run, and a tag's run stops at the first failure it meets: 1.0.0-rc1 met them
    one at a time and needed five tags. Fix everything the run lists, then prove master again.
  - `[environment]` means the `release` Environment drifted from its required shape: no required
    reviewers, deployments from `v*` tags only. Apply it yourself: `PUT`
    `repos/{owner}/{repo}/environments/release` with no reviewers and `custom_branch_policies: true`,
    then `POST` `v*` (type `tag`) to its `deployment-branch-policies`. A guard refusing that is a
    [stop](#when-to-stop). Never approve a waiting deployment.
  - `[ruleset]` means the repository's tag rule is missing, does not cover every `v*` tag, or lets anyone
    beyond the maintainer role create, update, delete or bypass it. The rule backs the on-`master` refusal
    with a setting no commit can change, so a tagged commit that edits `release.yml` still cannot sign or
    publish. Apply it yourself, the same way: `POST` `.github/rulesets/release-tags.json` to
    `repos/{owner}/{repo}/rulesets` (`gh api --input`), or `PUT` it to `rulesets/<id>` when a ruleset of that
    name exists with drifted content. It adds no reviewer and no human act. A guard refusing that is a
    [stop](#when-to-stop). Run the preflight again.
  - `[ruleset]` naming master means no branch rule makes master take only pull requests whose `CI verdict`
    passed, merged without a merge commit, with the admin role able to skip it only on a pull request.
    Apply `.github/rulesets/master.json` the same way, by `POST`, or `PUT` to the "Master branch"
    ruleset's id when it has drifted.
- The tree must be clean. Uncommitted work belongs to the user — never stash or discard it to make a
  release tidy; stop and report it.
- `master` must be the release base and must be up to date with `origin/master`.
- The version must not already be released. A published version is immutable and the publish gate
  refuses to re-publish one. A tag whose release never published is a failed attempt, not a release:
  see [Re-cutting an unpublished tag](#re-cutting-an-unpublished-tag).
- A release ships what is on `master`. Open PRs are not waited for, and the release says nothing to
  them.

## 1a. Review everything changed since the last release

**Every release gets an adversarial code review and an adversarial security review of the whole range from the
last published tag to `origin/master`**, a release candidate and a one-line release included. Run them once
step 1's checks and fixes are done, and **before dispatching the `pipeline.yml` run that proves master**: their fixes
move master's head, which would void that run.

[references/release-reviews.md](references/release-reviews.md) holds the split, the three briefs and the report
formats. Read it before sending an agent. In order:

1. **Split** the changed files into segments, each file in exactly one.
2. **Review.** Two new agents per segment, one for code and one for security, in parallel. They are never forks of this
   session, and each is sent its brief with the blanks filled and nothing added. They write reports and change no code.
3. **Verify, then fix.** One more new agent, which reviewed nothing, tries to disprove every finding, then fixes each
   one it confirms, with a failing test first. This session does neither job itself.
4. **Merge** the fixes through their own PR ([fix and go again](#12-fix-and-go-again), step 3).
5. **Review the fixes** as a new round, until a round confirms nothing above low severity. From the third round on, the
   release carries on while the round runs, and only a serious finding holds the tag
   ([another round](references/release-reviews.md#another-round)). Note master's head then as the **reviewed commit**.

Waiting for a background agent is not ending the turn mid-release: say what is awaited, and carry on when it reports.

PR CI and a green pipeline do not stand in for this step, and neither does a review an earlier PR had.
Then run `node scripts/release-preflight.mjs` again, and prove the new head of master if it asks.

## 2. Branch

Never commit release prep to `master` directly.

```sh
git switch -c release/v<version> origin/master
```

`release/v<version>` is the established name (`release/v1.0.0-alpha4` was alpha4's). Its first commit
is the dependency sweep (step 5), and the release commit goes on top of it. Work
in the main checkout rather than a fresh worktree: the local checks need an installed `node_modules`,
which a bare worktree would have to build from nothing.

## 3. The release notes are `CHANGELOG.md`, and they are written before the tag

The pipeline reads the section for the version being published and puts it above a fixed footer. It
**never writes prose and never falls back** to another version's notes, so the diff on this file is
the review that matters.

1. **Sweep for what is missing.** The `## Unreleased` section accumulates as work merges, but it is
   routinely incomplete — alpha4's was missing an entire feature. Reconcile it against what actually
   landed:

   ```sh
   git log --oneline v<previous>..origin/master
   gh pr list --state merged --limit 30 --json number,title,mergedAt
   gh issue list --state closed --limit 50 --search "closed:>=<date-of-previous-tag>"
   ```

   Anything a user would notice and cannot find in `## Unreleased` gets an entry.

2. **Rename the heading and put a fresh one back, in the same edit.**

   ```
   ## Unreleased          →     ## Unreleased
                                 
                                ## <version> — <YYYY-MM-DD>
   ```

   The empty `## Unreleased` above it is load-bearing:
   `packages/ui/tests/unit/release-notes-cli.test.ts:97` asserts the file carries one. alpha4 shipped
   the rename on its own and needed a follow-up commit (`cf559f42`) to put the heading back — do both
   at once.

3. **Write entries the way the parser and the reader both need.** `### Added` / `### Fixed` /
   `### Changed` / `### Removed` / `### Known issues`; `-` list items, one line each, in user terms
   rather than commit terms, each linking the issue it closes. A release with genuinely nothing
   user-visible carries exactly one line — `- No user-visible changes in this release.` Anything else
   empty is a refusal, so an unwritten changelog cannot pass as an uneventful release.

4. **The date is the date it will publish**, in `YYYY-MM-DD`. Get it from `date "+%Y-%m-%d"`, not
   from memory. It is checked again before every tag push ([step 10](#10-tag)), because a release that
   runs past midnight publishes on a later day than the one it was written on.

## 4. The version bump — one decision, eight files

The root manifest is the decision; every workspace and the lockfile follow it, and
`packages/core/tests/contract/product-version.contract.test.ts` fails the build if any disagrees.

```sh
npm version <version> --workspaces --include-workspace-root --no-git-tag-version
```

That rewrites the root and all six workspace manifests. Confirm the lockfile moved with them —
`git diff --stat` must show `package-lock.json` alongside the seven manifests; if it did not, run
`npm install --package-lock-only` and check again.

Nothing else carries the version, and it is **not** `BUILD_ID` — how each process reads it, and
why the two differ: [references/versioning.md](references/versioning.md).

## 5. Sweep the dependencies — the release branch's first commit

**Run this straight after cutting the release branch** — it is numbered 5 for history, not order.
Every release sweeps: an advisory found after the tag costs the whole pipeline.

The sweep is a **commit of its own** on `release/v<version>`, before the release commit, and reaches
master in the release PR — never a PR of its own, so a release waits on one PR, not several.
Keeping it a separate commit is what stops a dependency failure reading as
a release failure: the release PR rebase-merges, so the sweep lands on master as its own commit.

On the release branch:

```sh
npm audit                      # 0 vulnerabilities is the bar, not "none critical"
npm outdated                   # current / wanted / latest
gh api "repos/{owner}/{repo}/dependabot/alerts?state=open&per_page=100" \
  --jq '.[]|"\(.number) \(.security_advisory.severity) \(.dependency.package.name) \(.dependency.scope) <\(.security_vulnerability.first_patched_version.identifier // "no fix") \(.security_advisory.ghsa_id)"'
```

**The repository's open Dependabot alerts are advisories too**, and every one is worked like an
`npm audit` finding below, in every release. The two lists disagree: `npm audit` groups or misses
advisories Dependabot raises one by one (1.0.0-beta4's sweep saw one `tar` advisory; Dependabot held
sixteen). An alert that was accepted last release is attempted again, because its consumer may since
have released a version that takes the fix: `npm view <consumer> dependencies.<package>`. Dependabot
closes an alert by itself once master's lockfile no longer holds a vulnerable version; never dismiss
one to make the list empty.

**Fix every advisory.** `npm audit fix` where it stays in range; a minor or patch upgrade where it does
not.

**An advisory whose only fix is a major: attempt the major, and prove it.** For a
transitive package, a version-scoped `overrides` entry lifts only the affected line —
`"minimatch@>=7.0.0 <11.0.1": "^11.0.5"` was alpha15's (PR #595). Read the major's changelog for
removed APIs and grep the consumers for them, run the local checks, and compare before and after
whatever the package governs: for a packaging tool, build the Linux unpacked tree under each version
and diff the file lists (`stage:runtime` needs an official Node — the installed throng's
`resources/runtime/node` will do). If it holds, it ships in this sweep.

**If it fails, or the advisory has no fix**, ask what reaches it:
`npm ls <package> --omit=dev`.

- **Empty — development tooling only**: roll the attempt back, accept the advisory, carry on, and
  name it in the final report with what was tried, why it failed and a corrective action (wait for
  the consumer's release that takes the fix, file an upstream issue, replace the tool), with the
  Dependabot alert numbers it leaves open. Not a stop, and the next release attempts it again.
- **Anything listed — it ships**: a [stop](#when-to-stop). Name the package, the severity and what
  reaches it.

A major taken here that fails later — the gate, `release.yml`'s packaging or verification — is removed
from the sweep commit (amend it, then rebase and force-push the release branch as in
[fix and go again](#12-fix-and-go-again) step 4), and the advisory is then accepted or stops the
release by the same test.

**Take every patch and minor update, leave the majors.** `npm update --save` takes what each declared
range already allows; `npm-check-updates --target minor` raises ranges that stop short of the latest
minor (`~`, exact pins). It runs at the exact version named here, which has no dependencies of its own; raise that
version by hand, in a pull request:

```sh
npm update --save
npx --yes npm-check-updates@23.1.1 --target minor --upgrade --workspaces --root
npm install
npm audit                      # again, on the tree that will ship
```

**Then commit it on the release branch.** Run the local checks below and commit with **git-commit**
(`chore(deps): Take patch and minor updates before <version>`). The release PR's checks and the tag's
release run (step 11) prove it with everything else. A local check that fails is a
[failure to fix](#12-fix-and-go-again): a defect the update exposes is fixed through its own PR as
usual, while a package that will not hold is pinned back by an `overrides` entry inside the sweep
commit and named in the release PR. A sweep with nothing to take (no advisory, nothing outdated within
range) makes no commit.

Two traps, both from the alpha5 run:

- **`npm update --save` rewrites the workspaces' internal `@throng/*` references from `"*"` to a
  concrete range.** That is monorepo wiring rather than a dependency range, and pinning it means
  rewriting six manifests on every version bump. Put them back to `"*"` and re-run `npm install`
  before you commit — `git diff -- packages/*/package.json | grep @throng` is the check.
- **A major upgrade does not belong on a release branch** (except one clearing an advisory, above).
  ESLint 10, TypeScript 7, Vitest 5, Electron 44 and their kind each deserve their own PR and their
  own gate, because the failure mode is discovering at tag time that one of them does not hold. List
  them in the release PR as deliberately deferred, and in the final report.

`better-sqlite3` 13 carries one N-API prebuild per platform inside the package, with no install step
(#520). `electron-builder.yml` excludes the platforms throng does not ship. A new platform or
architecture means deleting its exclude there, or the packaged daemon cannot open its database.

**Prove it locally before committing, because native code moved.** Electron and `koffi` ship binaries the
daemon loads under the bundled host-Node runtime, so a patch bump is not a no-op. The OS-heavy layers
are proved by the tag's release run (step 11), which runs the full pipeline on the tree this sweep leaves:

```sh
npm run build && npm run typecheck && npm run lint
npm run test:unit && npm run test:component
```

Capture the output to a scratch file rather than filtering it — the **running-tests** skill owns
how. If anything moved that a user would notice, it gets an entry in this release's changelog section; a
patch sweep that clears no advisory and changes no behaviour needs no entry, and saying so in the
commit message is enough.

## 6. Documentation, guide and website currency — the step that gets skipped

The constitution requires the docs to be current with any user-facing, setup, architecture or
capability change, and a release is the last place that debt can be repaid cheaply. Do it on the
release branch, **before the gate and the tag**.

**Load the `throng-docs` skill and run its audit** — it owns what each doc must hold and how to check
it. Say in the PR which files needed nothing.

**Then prove the user guide current for this release** — its text and its screenshots, against everything
a user can see that changed since the previous tag:

1. **List the changes.** The `### Added`, `### Changed` and `### Removed` entries of this release's
   `CHANGELOG.md` section, and the user-visible surfaces in `git diff --stat <previous-tag>..HEAD -- packages/*/src`
   (settings, bindings, commands, menu items, panel and preview types, theme settings, dialogs, workflows).
2. **Check the text.** Load `throng-guide-upkeep` and confirm, for each change, everything its table says must
   change (the task's steps and breadcrumb, the reference section, the guide map, the one-line description).
   Fix what lags on the release branch, written by `throng-guide`. Then run upkeep's *The checks that hold it*.
3. **Check the screenshots.** `npm run guide:screens-stale -- --since <previous-tag>` lists every screenshot
   whose screen (its source, named in `site/guide/images/screens.json`) changed since the previous release while
   the image did not, and exits 1. Re-run `npm run guide:screenshots` on the release branch, commit the images,
   and run the check again until it exits 0 (`throng-guide` owns the generator, the cases and the map). Open
   each changed image and confirm it shows what its task's steps say. A change to a pictured surface with no
   screenshot case gets one.
4. **Say it in the PR**: which guide pages changed, which screenshots were regenerated, or "guide current, no
   change needed".

**Then prove the website's home page current** — `site/index.html`, `site/llms.txt` and the pictures in
`site/assets/shots/`. The deployment publishes them from the tag, so what is stale at the tag stays stale until the
next release. `guide:screens-stale` does not look at these pictures.

1. **Check the text.** Read `site/index.html` and `site/llms.txt` against the list of changes above and against
   `README.md`: the feature copy, counts (languages, themes), supported systems, install steps, package commands and
   links. Correct what the release makes untrue. A new headline feature gets its place in the copy; an ordinary change
   does not.
2. **List the pictures whose screen changed** since the picture was last committed, which can be several releases ago:

   ```sh
   git log -1 --format='%h %ad' --date=short -- site/assets/shots/<picture>.webp
   git diff --stat <that commit>..HEAD -- <its screens>
   ```

   | Picture | Its screens, under `packages/ui/src/renderer/` |
   |---|---|
   | `hero.webp`, `hero-full.webp` | `title-bar/`, `sidebar/`, `workspace/`, `panes/`, `explorer/`, `editor/`, `preview/`, `terminal/`, `statusbar/` |
   | `projects.webp` | `sidebar/` |
   | `panels.webp` | `workspace/`, `panes/`, `editor/`, `preview/`, `terminal/` |
   | `terminals.webp` | `terminal/`, `panes/` |
   | `editor.webp`, `editor-full.webp` | `editor/`, `preview/`, `panes/` |

   The theme is part of each: `theme.css` and `theme/` there, and `packages/core/src/config/default-themes/`.
3. **Open each listed picture beside the app as built.** Retake it when a reader would see a difference: a control
   added, moved or removed, a new icon, a changed colour or layout. A code change that draws the same keeps its picture.
4. **Retake with the generator, on its demo workspace**, never from a real session: a picture is public, and a
   real one shows project names, paths and terminal output. `npm run guide:screenshots -- home-page` (Linux only) takes
   them all from `packages/ui/tests/guide-screenshots/home-page-demo.ts`, whose prepared output stands in for an agent
   and a build, and leaves PNGs in `packages/ui/test-results/home-page/`. Read each one for a user name, a machine name
   or a toast before converting it: a shell's own window title once put both names in a notification. Convert to WebP
   under the same file name (`magick <shot>.png -quality 85 <picture>.webp`); `hero.webp` and `editor.webp` are their
   `-full` copy at `-resize 1600x`. Set `width`, `height` and `alt` in `site/index.html` to match.
5. **Look at the page.** `npm run site:preview` serves it at `http://127.0.0.1:8080/`: each picture loads, is sharp,
   and enlarges where it has a link. Run `npx vitest run --project unit packages/ui/tests/unit/site-files.test.ts`.
6. **Say it in the PR**: the text corrected, the pictures retaken, and for each listed picture that was kept, why.

A release whose guide or home page lags a change it ships does not tag.

Two things the audit does not cover, because they belong to this skill:

- If the *pipeline itself* changed this cycle, this skill and its `references/` move in the same
  change (see [Keeping this skill true](#keeping-this-skill-true)).
- Every configurable option added this cycle is named in the changelog entry.
- `README.md`'s badges match what this release ships. A platform, architecture or package channel
  added or dropped this cycle gets its badge added or removed. The latest-release badge is never
  hand-edited: shields reads it from the release, and step 13 checks it moved. `docs-currency.test.ts`
  guards its query and the per-platform badges.

## 7. Test-suite audit — keep the runs from growing out of hand

Every release audits the test suite, so its cost is looked at once a cycle rather than when CI has
already become slow. Do it on the release branch, alongside the docs audit, **before the gate**.

1. **Measure.** `td` (test-discipline) runs every layer through `.test-discipline/adapters.json`.
   Record a fresh smoke-tier run per vitest runner — `td run --runner <unit|component|integration|contract> --tier smoke --no-bail` —
   and read the E2E stage and per-job durations from the last green full `pipeline.yml` run. Never run the E2E
   suite locally for this.
2. **Audit.** Dispatch the `test-discipline:test-auditor` agent, per the `writing-tests` skill's
   `references/suite-audit.md` (*Dispatching the audit*). For a large suite, segment it into disjoint
   file sets (by layer, and the E2E specs by category tag) and run one auditor per segment in parallel.
3. **Report, don't apply.** Put the findings in the release PR description under **Test-suite audit**:
   the per-layer counts and wall-clock against the last release's, each tier against its `td` budget,
   and the proposed actions (delete, move down a layer, share setup, re-tier) with predicted savings.
   Applying them is ordinary work on its own branch after the release, never part of the release
   commit — the release ships the tree the gate tested.
4. **Carry the proposals into the final report**, not a question mid-release. A suite that grew since
   the last release, or a tier newly over budget, is listed first. Nothing waits on them.

## 8. Prove it locally before spending a runner

```sh
npm run build                                                   # release-notes.mjs imports @throng/core
node scripts/release-notes.mjs render --version <version> --runtime "$(node -p process.versions.node)" --guide-links  # exit 0, and READ what it prints; exit 5 names an Added/Changed entry with no guide link: link it to its guide task, or the release does not tag
npx vitest run --project contract product-version
npx vitest run --project unit release-notes-cli
npm run lint
```

`render` exits 2 when there is no section for that version, 3 when the section is empty. Either means
the publish job would refuse — find out here, not after a tag.

Read the rendered body rather than only its exit code. It is what ships.

## 9. Commit, PR, gate, merge

Author the commit message into a file and use `git commit -F` — never `-m`, which lets the shell eat
backticks and `$(…)` from the message while the commit succeeds. Follow the **git-commit** skill.

Precedent for the subject: `chore(release): <version>, with its changelog section`.

The body says what the reader needs: that the bump touches the same manifests by the same mechanism,
that it must land **before** the tag because the publish gate compares filename == package ==
verdict == tag, and what the release carries over the previous one.

```sh
git push -u origin release/v<version>
gh pr create --title "chore(release): <version>" --body-file <file>      # PR CI runs on every push
```

First look for [changes after the reviewed commit](references/release-reviews.md#changes-after-the-reviewed-commit):
the release branch may carry code no reviewer has read.

Merge once the PR's `CI verdict` passes on the head commit: `gh pr merge <n> --rebase` (merge commits are
disabled). A red `CI verdict` is a [failure to fix](#12-fix-and-go-again). **Dispatch no `pipeline.yml` run
for the release branch**: the tag's `release.yml` run is the release's full pipeline, run in
full on the tagged tree before anything is signed or published, so no pre-tag gate exists, and a PR never waits on a run that is invisible to it.

## 10. Tag

The tag is cut on `master`, after the merge, and pushing it is what starts the release.

**Before every tag push, the first and each re-cut, check the section's date against the day it will
publish.** The tag's run takes about 1.5 h, so a tag pushed after 22:30 publishes the next day: the date
is that day. 1.0.0-beta5 was dated 2026-12-08 when its release commit merged, was re-cut three times
after midnight, and published on 2026-12-09 under the old date.

```sh
git show origin/master:CHANGELOG.md | grep -m1 "^## <version> "   # the heading's date
date "+%Y-%m-%d"                                                  # today; tomorrow's after 22:30
```

A date that no longer matches is fixed before the tag, through its own PR that changes the heading line
only, merged on its CI verdict. Then tag the new master commit.

**Before the same tag pushes, look again for [changes after the reviewed
commit](references/release-reviews.md#changes-after-the-reviewed-commit)**: a fix for a failed tag run is one.

```sh
git switch master && git pull
git log -1 --oneline                                 # the release-prep commit
git tag -a v<version> -m "throng v<version>"
git push origin v<version>
```

Never force-push a tag, and never move one that has published. The tagged commit must be on `master`:
`sign-index` and `publish` refuse any other, before either reads a secret.

### Re-cutting an unpublished tag

**A tag is immutable only once its run has published.** A tag whose `release.yml` run failed **before
`publish` created the release** was never released, so the version is still free,
and it is deleted and cut again on the fixed master commit as many times as it takes. No question, no
new version. What to do depends on the failure:

- **An infrastructure fault** — a runner lost, a dependency download failed: re-run the failed jobs of
  the same run on the same tag, `gh run rerun <run-id> --failed`. No re-tag.
- **A test or build failure**: discard the attempt, fix it, and tag the same version again.

```sh
node scripts/release-discard.mjs v<version> --dry-run   # the plan; exit 3 means it is published
node scripts/release-discard.mjs v<version>             # deletes the tag and that attempt's installers
git tag -d v<version>
# fix through its own PR (step 12): ordinary PR CI, merged on its CI verdict
# then step 10 again, on the new master commit, and step 11's watch
```

The fix PR carries no version bump and no changelog section: the release commit is already on master. If
the fix changes what a user sees, its own `## Unreleased` entry moves into the version's section in the
same PR.

`release-discard.mjs` keeps the test evidence and refuses a published release. If `publish` created the
release, the version is spent: the fix goes into the next version. A failure in `deploy-repositories`
alone never needs a re-cut — re-run that job.

## 11. Watch `release.yml`

```sh
gh run list --workflow release.yml --limit 3
gh run watch <run-id> --exit-status                              # one blocking watch, ~1.5 h
gh run view <run-id> --json status,conclusion,jobs --jq '{status,conclusion,failed:[.jobs[]|select(.conclusion=="failure")|.name]}'
```

**One run starts**: `release.yml` triggers on a `v*` tag and nothing else — nothing runs on the merge.

The jobs, each gating the next (`needs` in brackets). Everything up to the body runs inside the called
pipeline, so its jobs read `pipeline / <job>` in the run view, and it fails fast: the first failing job
cancels the run.

0. **On master** `on-master` — refuses a tag whose commit is not on `master`, before anything else.
1. **The full pipeline** `pipeline` [on-master] — `pipeline.yml` called with every stage on every
   platform: lint, typecheck, unit, component, integration, contract, E2E sharded per platform, `@admin`,
   calibration, then the build and verification jobs below. A red test means no publication.
2. **Work out the verification matrix** `combinations` (ubuntu, beside the E2E) — emits
   `artifact-set.mjs list --combinations --json`.
3. **Build the release artifacts** `build-installer` — `npm run package`, then
   `artifact-set.mjs reconcile`, which fails in **both** directions: a declared artifact that was not
   built, and a built artifact nobody declared. Four uploads, the Windows roles (`throng-setup`, `throng-msi`,
   `throng-portable`, `throng-archive`); a guard step fails if the declared roles and the uploads
   differ. ~5 min.
4a. **Build the Linux packages** `build-linux` and **Verify `deb`/`rpm`/`tarball`** `verify-linux` ×3 —
   on `ubuntu-22.04` and `ubuntu-24.04`, the `.rpm` in a Fedora container. `render-body` and `publish` need both.
   Detail: [references/verification.md](references/verification.md#linux).
4b. **Build the macOS copies** `build-macos` and **Verify `dmg`/`macarchive`** `verify-macos` ×4 — each
   copy on both runners in `.github/macos-runners.json` (current and previous macOS). `render-body` and `publish`
   need both. Detail: [references/verification.md](references/verification.md#macos).
4. **Verify `<combination>`** `verify-installer` ×6 [build-installer, combinations] — one fresh runner
   per combination, `fail-fast: false`, 40-minute timeout. Each installs (or extracts, or unpacks),
   launches, version-checks, journey-tests (project → terminal → reopen → reattach), checksums and
   removes, plus the scope steps in [references/verification.md](references/verification.md#scopes-add-steps).
   Uploads `verdict-<id>`.
5. **Verify coexistence** `coexistence` [build-installer, verify-installer] — only when the whole
   matrix is green. Uploads `verdict-coexistence`.
6. **Render the release body** `render-body` [all of the above, `!cancelled()`] — runs the gate
   (any refusal fails it), writes `unproven` steps to the job summary, and uploads `release-body`
   (`release-body-preview.md` + `verification-gaps.json`).
6a. **Build the repository indexes** `index-build` [on-master, pipeline] — holds no secret. Builds the unsigned
   indexes, validates the `.deb` and `.rpm` names and hands them on as job outputs.
7. **Sign the repository indexes** `sign-index` [on-master, pipeline, index-build] — the first job that can read the
   signing key. Refuses a tag not on `master`, re-checks the names, then signs and uploads the `repo-index-bundle`
   run artifact. It runs no third-party package code at any step: no package install, no tool fetched from npm, only Node built-ins and `gpg`. No approval.
8. **Publish** [on-master, pipeline, index-build, sign-index] — the same on-`master` check, then ~3 min to
   compute the checksums, compose the body and create the release with the signed
   `throng-repo-index-<version>.tar.gz` attached. It has to go in at creation: the repository has immutable releases
   on, so nothing can be added afterwards (#571, which is why v1.0.0-alpha13 never reached the repositories).
9. **Update the package repositories** `deploy-repositories` [publish] — dispatches `pages.yml` on `master`. If it
   failed, the release is out and the repositories are on the previous version: re-run the failed job.

**Verify the repository** `verify-repositories` ×2 [build-linux] is one more gate on `publish`: the apt and dnf routes on
clean machines, with a throwaway key. What it proves: [`docs/releasing.md`](../../../docs/releasing.md#the-package-repositories).

**What a passing verdict looks like**, so a skipped check is not mistaken for a clean one. The
vocabulary is 21 steps, and every verdict but coexistence lists all of them. Applicable counts: `setup-user` **15**, `msi-user` **15**, `setup-machine`
**18**, `msi-machine` **17**, `portable`, `archive` and `tarball` **8** (13 `not-applicable`), `deb` and `rpm` **13** (8 `not-applicable`),
`dmg-current` and `dmg-previous` **13**, `macarchive-current` and `macarchive-previous` **12**. The coexistence
verdict has **5** copies and **7** steps, all `passed`. `second-account` and `not-elevated-launch` are expected to read
`unproven` on hosted runners — the GUI half is never attempted there, and the runner's desktop is high integrity; the daemon half carries the
proof. `gatekeeper-first-launch` reads `unproven` on the four macOS verdicts, because no hosted runner can click Open
Anyway. All of these gaps are listed in the body. Any other shape deserves a look: a `not-applicable` on an
installer combination, `unproven` on any other step, or fewer results than the counts above is a
check that did not run.

```sh
gh run download <tag-run-id> --pattern 'verdict-*' --dir <scratch>
gh run download <tag-run-id> --name release-body --dir <scratch>
```

Those carry the fourteen verdicts (six Windows, three Linux, four macOS, coexistence) and `release-body-preview.md`. Read them when a job fails, and summarise
them in the final report.

The declared roles are listed in
[`docs/releasing.md` → The artifact set](../../../docs/releasing.md#the-artifact-set); why nothing
globs or resolves by extension is [references/artifact-set.md](references/artifact-set.md). What
each verification step proves, and the four-outcome verdict model, is
[references/verification.md](references/verification.md).

## 12. Fix and go again

**Any failure — a local check, `CI verdict`, a `release.yml` job — is diagnosed, fixed through its own PR,
and the release resumes**, until a release publishes. Nothing is handed back unless a
[stop condition](#when-to-stop) holds.

1. **Read the failure from its log**, not its summary: `gh run view <id> --log-failed`, captured to a
   scratch file (**running-tests**). Name the job, the step and the line.
2. **Classify it.** A flake gets the **throng-testing** skill's treatment — a test that fails then
   passes is a defect, fixed, never re-run into green. A product, test or pipeline defect gets a fix.
   An infrastructure fault (runner lost, network, GitHub outage) gets **one** re-run of that job:
   `gh run rerun <id> --failed`.
3. **Fix it on its own branch** from `origin/master` (**branch-naming**; a bug gets **replicating-bugs**'
   failing test first, without waiting for confirmation — the release request is the go-ahead), PR it
   as a non-draft, wait on its required checks, and `gh pr merge --squash` once green. Its PR CI is its
   proof: a changed E2E spec runs there. Dispatch a stress run only to show a flake no
   longer fails on demand. Never fix it on the release branch: the release commit carries only the
   release.
4. **Resume from the earliest step the fix invalidates.** Before the merge: rebase the release branch on
   `origin/master` (never merge it), re-run step 8's local checks, push with
   `git push --force-with-lease origin release/v<version>` as a command of its own (nothing chained,
   never a bare `--force`), and merge on its `CI verdict`. After the tag: [discard and re-cut
   it](#re-cutting-an-unpublished-tag) on the new master commit.
5. **Count attempts per failure.** The third fix for the same symptom that still fails is a stop.

Every fix PR and its link goes in the final report.

## 13. After it publishes

```sh
gh release view v<version> --json name,isPrerelease,assets,publishedAt \
  --jq '{name, isPrerelease, assets: [.assets[].name]}'
```

Confirm, and report:

- nine assets attached (setup, MSI, portable, archive, `.deb`, `.rpm`, `.tar.gz`, `.dmg`, macOS `.zip`), named for this version, plus the
  `throng-repo-index-<version>.tar.gz` bundle, which is not part of the declared set;
- `isPrerelease: true` for any version carrying a suffix;
- `https://throng-ide.com/apt/dists/<channel>/InRelease` names this version's channel, and its `Packages` this version;
- `https://throng-ide.com/` and `https://throng-ide.com/guide/` show `v<version>` in the header, and the home page
  serves the pictures step 6 retook. Still the previous version once the `pages.yml` run is green means the CDN's
  cache: allow it ten minutes. A failed run is re-run once;
- at the first full release, `docs/install-linux.md`'s commands change from `prerelease` to `stable`;
- the body carries this release's notes, one SHA-256 row per artifact against its own filename, and
  the source revision;
- `## Unreleased` is back on `master`, empty, ready for the next cycle;
- the open Dependabot alerts (step 5's command) are exactly the advisories the sweep accepted: one the sweep
  fixed has closed now that master holds the fix. One still open that the sweep did not name is a missed
  advisory: report it, and fix it through its own PR;
- `README.md`'s latest-release badge reads `v<version>`. Render the badge URL from `README.md` and read
  the SVG's `<title>`. Shields caches the answer, so allow it up to an hour. Still the previous version
  after that means the badge's query is wrong, not the cache (`sort=semver` once pinned it to alpha9:
  semver compares `alpha16` and `alpha9` as text). Fix it through its own PR.

**Then bring the target milestone's description up to date.** The target is the milestone the version
releases toward: the version without its prerelease suffix (`1.0.0-alpha16` → `v1.0.0`). Load
**milestone-planning** and run its *Sync the description* step on that milestone. That skill owns the
format and when a box is ticked, which keeps the description to headline goals with the detail left in
the milestone's issue list. Unattended rules apply here too: settle each unlisted issue by that
format, never by asking, and move no issue. Put any move it suggests in the final report. A full release
that closes its milestone also runs that skill's *a milestone is about to be closed* sync first, as this
skill stands in for `release-manager` in its table.

Then say it plainly, in one report: the version, the release URL, the release run URL (and each discarded attempt's),
the milestone's changed lines and any suggested issue moves,
the fix PRs (links), the reviews (range, rounds, agents, and the count confirmed, refuted and fixed, with any security
hole that an already published version still carries), what the sweep took and held back, majors deliberately deferred, majors taken to clear an
advisory, any dev-only advisory accepted (with its failed attempt, a suggested corrective action and the
Dependabot alerts it leaves open),
the test-suite audit proposals,
and anything left undone. Send a `PushNotification` with the version and release URL.

## When something breaks

| Symptom | What it means | What to do |
|---|---|---|
| `release-notes` exits 2 | No `## <version>` section | The heading does not match the version exactly — check the suffix and the em-dash form. |
| `release-notes` exits 3 | Section is empty | Write entries, or the single literal "no user-visible changes" line. |
| `reconcile` names an unexpected filename | A target's output changed | Fix `electron-builder.yml`'s `artifactName`. **Never** loosen the declaration. |
| `reconcile` names a missing artifact | A target did not run | Read the packaging log; do not publish a partial set. |
| Publish gate: "verdict missing" | A role verified but its verdict was not uploaded, or a role was skipped | A partial verdict set is a refusal, not a partial pass. Re-run verification. |
| A tag run is green, but `sign-index`, `publish` and `deploy-repositories` show **skipped** | A publishing job lost its status function, so GitHub's implicit `success()` skipped it behind the skipped `e2e-full` (the E2E verdict was reused). alpha16's first tag did exactly this | Nothing was released, so [re-cut the tag](#re-cutting-an-unpublished-tag) after the fix. A green tag run proves nothing until `gh release view v<version>` finds the release. |
| `sign-index` or `publish`: "is not on master" | The tag was pushed on a commit outside `master` | Merge the release PR, then [re-cut the tag](#re-cutting-an-unpublished-tag) on the merged commit. |
| Publish gate: version mismatch | The four-way match failed | Tag, manifest, filename and reported version must agree exactly, suffix included. |
| Publish gate: already published | The version exists | Published bytes are immutable. Cut the next version; never delete and re-push a published tag. |
| A single E2E fails in the full lane | Possibly a flake | The **throng-testing** skill owns this. The lane retries once only on an infrastructure fault (0 unexpected, 0 flaky). |
| Verification fails locally but passes on CI | Almost always the harness colliding with your session | The launch probe needs its own `--user-data-dir`; the residue scan attributes processes by path. See [references/verification.md](references/verification.md#running-it-on-a-developer-machine). |
| Publish gate or render-body: `<combination>: no verification verdict` | That matrix leg failed before writing, or was cancelled | Read that leg's log; a partial set is a refusal. |
| `coexistence: no verification verdict` | The coexistence job exited 2: the runner had a `%APPDATA%\throng` | Never on a clean runner; locally pass `--allow-dirty-profile`. |
| `nsis-vendored-templates.test.ts` fails after a dependency bump | electron-builder moved | Re-diff `packaging/nsis/*` against the new upstream templates, then update `UPSTREAM.md`'s pins. Never just re-pin. |
| MSI packaging: "anchor not found" from `msi-project.ts` | electron-builder's MSI template changed | Re-capture `msi-template-output.wxs` and repair the transform; never drop it. |
| `setup-machine: silent-elevation-refused` fails | `/S /allusers` did not exit `740`, or installed something | The silent no-elevation branch in `packaging/nsis/multiUserUi.nsh`. |
| `*-machine: in-use-upgrade` fails | No `3010`, a process was terminated, or no pending renames | The installers' in-use path (`packaging/in-use.mjs`, `installSection.nsh`, the MSI's `MSIRESTARTMANAGERCONTROL`). |
| `*-machine: not-elevated-launch` fails | The run-after-finish app ran elevated — or another throng was already running on the runner | Setup: `ExecShellAsUser`; MSI: the `explorer.exe` launch. |
| The portable role fails verification | Three known traps | Copy the unpacked tree *before* stopping the launcher, wait for it to settle, and pass **no** `PORTABLE_EXECUTABLE_*` variables. Why: [references/verification.md](references/verification.md#the-portable-role). |

**Rehearsing without releasing** — a full `pipeline.yml` dispatch is the rehearsal: it runs every test,
packages, reconciles, verifies every artifact and renders the body, and never publishes on any trigger.
`release.yml` cannot be dispatched.

```sh
gh workflow run pipeline.yml --ref <branch>
gh workflow run pipeline.yml --ref <branch> -f stages=package,verify   # installers or the harness only
```

## Never

- **Never publish by hand.** No manual upload, rename or copy of an artifact; no `gh release create`
  outside the pipeline. The checksum is computed as the last step that reads the bytes, and a
  hand-uploaded file breaks that binding.
- **Never delete a published release or move its tag** to retry. Cut the next version. An unpublished
  tag may be re-cut ([how](#re-cutting-an-unpublished-tag)).
- **Never ask mid-release.** Not for the version, a sign-off, a merge or a re-run. Only a
  [stop condition](#when-to-stop) ends a release before it publishes.
- **Never review, verify or fix a finding in this session**, and never tell a reviewer what you think of the code.
- **Never dispatch a pre-merge full pipeline for the release branch**, and never merge on a red or stale
  `CI verdict`. The tag's run is the full pipeline; it publishes only if every job in it passes.
- **Never write release prose in the workflow or the release body.** It comes from `CHANGELOG.md` or
  it does not exist.
- **Never publish without the full pipeline having passed in the same run.** Pull requests run only the
  E2E spec files they change, on Linux; the release's own pipeline call is what makes that a reduction
  rather than a hole.
- **A fix PR for a test proves itself on the PR.** A changed E2E spec runs in PR CI's `E2E (changed specs)`
  job; dispatch a stress run (`-f stress_spec=… -f platforms=<where it flaked>`, macOS
  included) only to show a flake no longer fails on demand.
- **Never run Prettier in this repo.** There is no config, so it rewrites every string delimiter it
  touches. ESLint is the formatter.
- **Never add an attribution footer or a session link** to a commit message, PR body, release body or
  issue comment.

## Keeping this skill true

The pipeline changes, and a stale runbook is worse than none — it reads as verified. When work lands
that touches `release.yml`, `electron-builder.yml`, `release-artifacts.ts`, `artifact-set.mjs`,
`publish-gates.mjs`, `verify-installer.mjs`, `release-notes.mjs`, `CHANGELOG.md`'s format or the
version guards, update this file and the affected `references/` file in the same PR — and
`docs/releasing.md` too if the overview it gives is no longer true.

Open work that will change this: [#118](https://github.com/Bidthedog/throng/issues/118) code
signing, [#119](https://github.com/Bidthedog/throng/issues/119) automatic update (which must respect
install scope and side-by-side copies), and the package managers — winget
[#509](https://github.com/Bidthedog/throng/issues/509), Scoop
[#510](https://github.com/Bidthedog/throng/issues/510), Chocolatey
[#511](https://github.com/Bidthedog/throng/issues/511). Each adds or changes a role in the declared
set or a step in this runbook.

## Where the detail lives

- `docs/releasing.md` — the maintainer-facing overview: versions, the artifact set, notes, gates,
  publish. The home of the role table and the five refusal conditions.
- `references/` — the reasoning and measurements behind each stage, loaded when that stage is the
  question:
  - [release-reviews.md](references/release-reviews.md) — the code and security reviews: how the range is
    split, the briefs, the report formats, and what happens to a finding.
  - [versioning.md](references/versioning.md) — the single version, `BUILD_ID`, prereleases.
  - [artifact-set.md](references/artifact-set.md) — the declaration, `artifact-set.mjs`,
    `reconcile`, what ships inside an artifact, downgrade refusal.
  - [verification.md](references/verification.md) — what is proved, the four-outcome verdict,
    start-up costs, developer-machine caveats, the portable rules, `--keep-residue`.
  - [release-notes.md](references/release-notes.md) — how the body is composed and why it never
    falls back.
  - [publishing.md](references/publishing.md) — how the gates are evaluated, what publication
    does, what runs where, what only a real release proves, adding a reviewer.
  - [signing-and-reproducibility.md](references/signing-and-reproducibility.md) — why a checksum
    and not a signature; the component-set reproducibility claim.
- [constitution-ci-lanes.md](references/constitution-ci-lanes.md) — the static-analysis gate and
  what pull-request CI and the full pipeline must run (binding: constitution, Development Workflow &
  Quality Gates).
- [build-and-packaging.md](references/build-and-packaging.md) — packaging constraints (`npmRebuild: false`,
  `asar: false`, the bundled host-Node runtime) and the CI shape.
- [linux-packaging.md](references/linux-packaging.md) — the Linux version folders, launcher, sandbox and
  downgrade refusal, and why each has its shape.
- **throng-testing** for a failing or flaky suite; **git-commit** for the commit; **branch-sync**
  for the PR mechanics; **milestone-planning** for the target milestone's description.
