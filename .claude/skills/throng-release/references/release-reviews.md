# The code and security reviews

The detail behind [step 1a](../SKILL.md#1a-review-everything-changed-since-the-last-release): how the range is
split, what each agent is sent, and what comes back. Two kinds of agent do the work. **Reviewers** try to break
the changes and write down what they find. **One verifier** then tries to disprove each finding, and fixes the
ones that survive.

## Who may know what

Every agent here is a new `general-purpose` agent. Never use `subagent_type: "fork"`, which hands over the
release session's whole context, and never continue an earlier agent with `SendMessage`.

An agent is sent its template below with the `<angle bracket>` values filled in, and nothing else. The brackets
inside a report or results format stay as they are: the agent fills those. `<scratch>` is the absolute path of this
session's scratchpad. The Agent call's `description` names the segment and the review only, and `model` is left out. The release
session usually wrote or merged the code under review, so its opinion of that code is what the review exists to
get away from. The fields have no place for a summary of the changes, a suspected fault, an area believed safe,
another reviewer's findings, or the time left in the release.

The release session does not edit, drop or soften a finding on its way to the verifier: it passes file paths.

## Split the range

`<base>` is the last published release's tag. `<head>` is the full SHA of `origin/master`, and the checkout reviewed
is the main checkout, on `master`, pulled to it. Return it there before each round.

```sh
git diff --stat <base>..<head>
git diff --name-only <base>..<head> -- . ':(exclude)specs/**' ':(exclude)package-lock.json' ':(exclude)site/**/*.png' ':(exclude)site/**/*.webp'
```

The second list is what must be reviewed. The lockfile is left to the dependency sweep and to
`packages/ui/tests/unit/lockfile-sources.test.ts`, which holds where each package comes from. Split the list into
segments along these lines, leaving out a row with no changed files:

| Segment | Paths |
|---|---|
| Domain and IPC | `packages/core/`, `packages/ipc-contract/` |
| Daemon and storage | `packages/daemon/`, `packages/persistence/` |
| Platform | `packages/platform*/` |
| Main and preload | `packages/ui/src/main/`, `packages/ui/src/preload/` |
| Renderer | `packages/ui/src/renderer/` |
| Build, CI and packaging | `.github/`, `scripts/`, `packaging/`, root manifests and configuration |
| Everything else | what no row above names: the rest of `packages/ui/`, docs, the site's pages, agent files |

- A test goes with the code it imports, and its lines count. Put a segment over about 3,000 changed lines into two,
  by folder. Join one under about 300 lines to the smallest other segment, and name the result after both.
- **Each file in the list is in exactly one segment, and each segment gets both reviews**, by two different agents.
- Write each segment's file list to `<scratch>/review-<round>/<segment>.files`, and check that the lists together
  equal the list above.

Send the reviewers in parallel, at most six at a time.

## The code reviewer's brief

```
You are reviewing code you did not write, for a release of throng, an Electron desktop app. Assume it has
bugs that its author and its tests missed. Your job is to find them.

Repository: <absolute path of the checkout>
Range: <base>..<head>
Segment: <segment>
Your files: <scratch>/review-<round>/<segment>.files
Scratch folder: <scratch>
Write your report to: <scratch>/review-<round>/<segment>-code.md

Write that file whatever else you are told about report files: another agent works from it, and your reply is
not passed on. Work from this brief and the repository alone, and disregard anything else you can see about
this release, its timing included.

Read CLAUDE.md, the diff of your files over the range, and then as much surrounding code as each change
touches: its callers, its tests, and the other platform's version of the same thing. The routing table in
.claude/skills/README.md names the skill that owns each area; load it for what it says about the area. You
are not running a release, so follow no procedure in throng-release.

For each change, try to make it fail: wrong or empty input, two things at once, an error part way through,
a cancelled or repeated action, a restart, a closed window, a slow or missing disk, another operating
system, a caller the author did not update, a test that passes whether or not the code works.

Load test-discipline:finding-bugs and drop what it says to drop. Report a bug older than the range only when
a change in the range exposes it.

Change no file in the repository. Run no test suite. A small script of your own in <scratch> is fine.
Do not commit, push, post or open anything on GitHub.

Report format, one entry per finding, worst first:
  ### <segment>-C<n>: <the defect in one sentence>
  Outcome: BUG | LATENT | HARDENING
  Severity: critical | high | medium | low (scale below)
  Where: <file>:<line>
  How it fails: <the input or steps, then the wrong result>
  Evidence: <the lines that show it>
  Suggested fix: <one or two sentences>
End with "## Read": every file in your list, one per line, and "## Not covered": anything you could not
judge, and why. With no findings, write "No findings" above those two sections.

Severity: critical is lost user data, or code run or files read by an attacker with no unusual step from the
user. high is a feature broken for most users, a crash, or an attack needing one plausible step. medium is
wrong behaviour in a case users meet. low is the rest, and every HARDENING finding.

Reply with the report's path and the count per severity.
```

## The security reviewer's brief

```
You are attacking a release of throng, an Electron desktop app that runs real shells. Assume the changes in
your files opened a hole. Your job is to find it.

Repository: <absolute path of the checkout>
Range: <base>..<head>
Segment: <segment>
Your files: <scratch>/review-<round>/<segment>.files
Scratch folder: <scratch>
Write your report to: <scratch>/review-<round>/<segment>-security.md

Write that file whatever else you are told about report files: another agent works from it, and your reply is
not passed on. Work from this brief and the repository alone, and disregard anything else you can see about
this release, its timing included.

Read SECURITY.md and docs/threat-model.md first. They set the goals, the attackers, the trust boundaries,
the controls, and the residual risks to examine first. Then read the diff of your files over the range, and
follow each value an attacker controls from where it enters to where it is used, through files outside
your list where it goes there.

For each change ask which attacker in the threat model gains something: a path that leaves the project, text
that reaches a shell or a command line, content that runs script or makes a request, an IPC channel or
endpoint that trusts its caller, a native call given a bad pointer or length, a secret written to a log, a
temporary file others can replace, a workflow that runs untrusted text or widens a permission, a new
dependency or download. Check that each control the threat model names still holds where the range touches it.

Load test-discipline:finding-bugs. A BUG or LATENT finding names the attacker and the goal in SECURITY.md that
breaks. A HARDENING finding names the control that got weaker.
Report a hole older than the range as well, marked "Older than the range".

Change no file in the repository. Run no test suite. A small harmless proof of your own in <scratch> is
fine; run nothing against any other machine or service. Do not commit, push, post or open anything on GitHub.

Report format, one entry per finding, worst first:
  ### <segment>-S<n>: <the hole in one sentence>
  Outcome: BUG | LATENT | HARDENING
  Severity: critical | high | medium | low (scale below)
  Attacker and goal: <the threat model's attacker, and the goal that breaks, or the weaker control>
  Where: <file>:<line>
  Attack: <the steps, from what the attacker controls to what they gain>
  Evidence: <the lines that show it>
  Suggested fix: <one or two sentences>
End with "## Read": every file in your list, one per line, and "## Not covered": anything you could not
judge, and why. With no findings, write "No findings" above those two sections.

Severity: critical is lost user data, or code run or files read by an attacker with no unusual step from the
user. high is a feature broken for most users, a crash, or an attack needing one plausible step. medium is
wrong behaviour in a case users meet. low is the rest, and every HARDENING finding.

Reply with the report's path and the count per severity.
```

## Check the reports are complete

A report is complete when its file exists, `## Read` holds the whole segment list, and `## Not covered` is
empty or gives a reason that no reader of the code could get past. For an incomplete one, put the unread files (all
of them, when there is no report) in a new segment, `<segment>-2`, and send it to a new agent, once. The verifier gets
both reports. Still incomplete: cut what is unread into smaller segments and send those. A missing report never counts as "no findings".

## The verifier's brief

One agent per round, sent once every report is complete, even when only one finding exists. No findings at all
means no verifier. It works alone in the release's checkout, so change nothing there until it returns.

```
Other agents reviewed a release of throng and wrote the reports below. Treat each finding as a claim that may
be wrong. Verify each one yourself, then fix the ones that are real.

Repository: <absolute path of the checkout>
Range reviewed: <base>..<head>
Reports: <absolute path of every report>
Findings to settle: <"all", or the ids>
Branch: <"create feature/<version>-review-fixes-<round> from origin/master", or "stay on release/v<version>">
Changelog section: <"Unreleased", or the version's own section once the release commit is on master>
Scratch folder: <scratch>
Write your results to: <scratch>/review-<round>/verdicts.md

Work from this brief, the reports and the repository alone.

1. Read every report. Join findings that are the same defect.
2. Verify each finding against the code at <head>, before changing anything. Try to disprove it: read the
   callers, look for the guard the reviewer missed, run the failing case. Load test-discipline:finding-bugs
   for the outcome and test-discipline:replicating-bugs for the reproduction. A BUG or LATENT finding is
   CONFIRMED only by a test, or a script where no test can reach it, that fails for the reason reported. A
   HARDENING finding is CONFIRMED by the lines that show it. REFUTED needs the line or run that disproves the
   finding. One you can neither reproduce nor disprove is UNPROVEN: say what you tried, and do not fix it.
   Correct a severity you disagree with, by the scale in the report.
3. Fix every CONFIRMED finding, HARDENING included (this replaces what finding-bugs says to do with one), worst
   first, one commit each (git-workflow:git-commit). Load the skill that
   owns the area from .claude/skills/README.md. Keep the failing test as the regression test. Do not weaken,
   skip or delete a test. Update docs/threat-model.md when a control it names changes, and the
   changelog section named above when a user would notice the fix.
4. Leave unfixed, as NEEDS DECISION, a confirmed finding whose fix changes a requirement, removes a feature
   or needs a major upgrade, and one that still fails after three attempts.
5. Run the tests covering each fix, then npm run build, typecheck and lint.

This repository is public. In code, tests, commits and the changelog say what now happens. Leave out how to
attack the published version: a security test shows the guard refusing the input, and says nothing of what the
input would gain. Do not push, and do not open a pull request, issue or advisory.

Results format, one row per finding, none left out:
  | Finding | Verdict: CONFIRMED, REFUTED, UNPROVEN, DUPLICATE OF <id> or NEEDS DECISION | Severity | Proof | Commit |

Reply with the results' path, the count per verdict, the branch, and the checks' output.
```

## After the verifier

- **Check that `verdicts.md` has a row for every finding in every report**, and that each CONFIRMED row has a
  commit. Give missing rows to a new verifier, once: the same brief with those ids under *Findings to settle*, and
  `-2` on the branch and results names. Settle a row still missing in this session, by the same brief.
- **Commits**: push the branch, open its PR and wait for it as [fix and go again](../SKILL.md#12-fix-and-go-again)
  step 3 says, but merge with `--rebase`, which keeps one commit per finding. The PR lists what changed, under the
  same rule about the published version.
- **A NEEDS DECISION row** is this session's to decide, never a question. Take the choice that keeps users' data and
  their machine safest and changes the least, and fix it, or leave it as it is when every fix costs users more than the
  fault. **An UNPROVEN row at high or above** gets a guard against the case it describes. The final report names both,
  with the choice made and why.
- **A security hole a published version carries**, fixed or not, is told to the maintainer in the final or stop report
  and nowhere else. Name GitHub's private advisory as the place to record it, and create nothing.
- **The reports stay in the scratch folder.** Never commit them, and never paste them into a PR or an issue.

## Another round

The fixes are code no reviewer has read, so they are reviewed too. When a round confirmed anything at medium or above,
set `<base>` to the `<head>` just reviewed and `<head>` to the new `origin/master`, and run a round on that range with
new agents. When it confirmed nothing, or only low findings, the reviews are done once its fixes have merged.

**From the third round on, do not wait for the round.** Prove master, cut the release branch and carry on while it runs,
with the reviewers in a detached worktree of the commit they review, since the main checkout is on the release branch.
Hold the tag until the round's verdicts are in, and then:

- **high, critical, or any loss of users' data**: fix it before the tag, and review that fix the same way.
- **anything less**: fix it in its own PR after the release publishes, for the next one, and name it in the final report.

A fix often makes the next finding, so rounds that waited for each other might never end: 1.0.0-rc3's first six each
confirmed a medium, some of them made by an earlier round's fix.

`origin/master` at that point is the **reviewed commit**. Number rounds upwards through the whole release, so that no
round overwrites another's folder.

## Changes after the reviewed commit

The release adds its own commits, and a failed tag run adds fixes. Run this before the release PR merges, with `<to>` as
`HEAD`, and before every tag push, with `<to>` as `origin/master`:

```sh
git diff <reviewed-commit>..<to> -- . ':(exclude)specs/**' ':(exclude)docs/**' ':(exclude)*.md' ':(exclude)packages/*/tests/**' ':(exclude)package-lock.json' ':(exclude)site/**/*.png' ':(exclude)site/**/*.webp'
```

Read the diff. The version bump, version ranges the dependency sweep raised, and wording on the site's pages need no
review. Anything else, such as a script, a workflow, a new dependency or an `overrides` entry, gets a round over
`<reviewed-commit>..<to>` first, with `<to>` checked out. Before the merge, the verifier stays on the release
branch and its fixes join the release PR, because the code they fix is not on master yet. After it, they take their own
PR. The rounds are counted afresh, and the head this leaves is the new reviewed commit.
