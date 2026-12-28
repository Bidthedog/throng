// Whether a release may start (065 FR-005, FR-013; 072 FR-027): the `throng-release` skill runs this first.
//
// Each finding is printed with what to act on, and the exit code is 1 when there is one. Exit 2 means
// the facts could not be read at all, which says nothing about master.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { affectsCi } from './ci-changes.mjs';
import { ISSUE_TITLE as NIGHTLY_ISSUE_TITLE } from './pipeline-report.mjs';

/**
 * A full pipeline run (072 FR-018): the nightly, or a dispatch of every stage on every platform, which pipeline.yml's
 * `run-name` calls `pipeline (full)`. A release's own call to the pipeline is not master's verdict.
 */
export function isFullPipeline(run) {
  return run.event === 'schedule' || (run.event === 'workflow_dispatch' && run.display_title === 'pipeline (full)');
}

/**
 * A dispatch fails fast by cancelling its own run (072 FR-019), so a red one concludes `cancelled` with a failed job.
 * A run cancelled with no failed job was merely superseded by a newer one and says nothing.
 */
const failedFast = (run) => run.conclusion === 'cancelled' && (run.failed_jobs ?? 0) > 0;
const finished = (run) =>
  run.status === 'completed' && ((run.conclusion !== 'cancelled' && run.conclusion !== 'skipped') || failedFast(run));

/** What is wrong with the newest finished run in `runs`, or nothing. */
function judge(what, runs) {
  const latest = runs.find(finished);
  if (!latest) return { kind: 'master', message: `${what}: no finished run on master to judge` };
  if (failedFast(latest)) return { kind: 'master', message: `${what} failed (${latest.failed_jobs} job(s); fail-fast cancelled the rest): ${latest.html_url}` };
  if (latest.conclusion !== 'success') return { kind: 'master', message: `${what} is ${latest.conclusion}: ${latest.html_url}` };
  if (latest.run_attempt > 1) return { kind: 'master', message: `${what} went green only on attempt ${latest.run_attempt}, which is a flake: ${latest.html_url}` };
  return undefined;
}

/**
 * Whether the newest finished full run proves master as it stands: it ran on master's head, or nothing merged since is a
 * file any CI job reads. A pull request runs only the E2E specs it changes, on Linux, so what an older green run says
 * about today's master is what it said before those merges. `changedSince` is null when it could not be read.
 */
function judgeAge(latest, masterHead, changedSince) {
  if (latest.head_sha === masterHead) return undefined;
  const relevant = changedSince?.filter(affectsCi);
  if (relevant && relevant.length === 0) return undefined;
  const since = relevant ? `${relevant.length} file(s) CI reads have changed since` : 'what changed since could not be read';
  return {
    kind: 'master',
    message:
      `the latest full pipeline proved ${latest.head_sha.slice(0, 9)}, not master's head ${masterHead.slice(0, 9)}, and ${since}: ` +
      `gh workflow run pipeline.yml --ref master -f run_to_completion=true (${latest.html_url})`,
  };
}

/** GitHub's role id for a repository admin: the only actor the release-tag rule lets bypass it (082 FR-071). */
const ADMIN_ROLE_ID = 5;
const RULE_TYPES = ['creation', 'update', 'deletion'];
const COVERS_RELEASE_TAGS = ['~ALL', 'refs/tags/*', 'refs/tags/**', 'refs/tags/v*', 'refs/tags/v**'];

/** Whether `ruleset` is an active tag rule that covers every `v*` tag, locks all three acts and lets only the admin role bypass. */
export function isReleaseTagRule(ruleset) {
  if (ruleset.target !== 'tag' || ruleset.enforcement !== 'active') return false;
  const ref = ruleset.conditions?.ref_name ?? {};
  if (!(ref.include ?? []).some((pattern) => COVERS_RELEASE_TAGS.includes(pattern))) return false;
  if ((ref.exclude ?? []).length > 0) return false;
  const types = (ruleset.rules ?? []).map((rule) => rule.type);
  if (!RULE_TYPES.every((type) => types.includes(type))) return false;
  return (ruleset.bypass_actors ?? []).every((actor) => actor.actor_type === 'RepositoryRole' && actor.actor_id === ADMIN_ROLE_ID);
}

const COVERS_MASTER = ['~ALL', '~DEFAULT_BRANCH', 'refs/heads/master', 'refs/heads/*', 'refs/heads/**'];
const ruleOf = (ruleset, type) => (ruleset.rules ?? []).find((rule) => rule.type === type);

/**
 * Whether `ruleset` is an active branch rule over master that admits a commit only through a pull request whose
 * `CI verdict` passed (072 US1 AC3), merged without a merge commit, and that the admin role may skip only on a pull
 * request of its own choosing.
 */
export function isMasterBranchRule(ruleset) {
  if (ruleset.target !== 'branch' || ruleset.enforcement !== 'active') return false;
  const ref = ruleset.conditions?.ref_name ?? {};
  if (!(ref.include ?? []).some((pattern) => COVERS_MASTER.includes(pattern))) return false;
  if ((ref.exclude ?? []).length > 0) return false;
  const checks = ruleOf(ruleset, 'required_status_checks')?.parameters?.required_status_checks ?? [];
  if (!checks.some((check) => check.context === 'CI verdict')) return false;
  const pullRequest = ruleOf(ruleset, 'pull_request');
  if (!pullRequest || (pullRequest.parameters?.allowed_merge_methods ?? ['merge']).includes('merge')) return false;
  return (ruleset.bypass_actors ?? []).every(
    (actor) => actor.actor_type === 'RepositoryRole' && actor.actor_id === ADMIN_ROLE_ID && actor.bypass_mode === 'pull_request',
  );
}

/** Every reason this release may not start; empty when it may. */
export function evaluatePreflight({ tagRulesets = [], branchRulesets = [], requiredReviewers, tagPolicies, pipelineRuns, masterHead, changedSinceFullRun, nightlyIssues }) {
  const findings = [];
  if (!tagRulesets.some(isReleaseTagRule)) {
    findings.push({
      kind: 'ruleset',
      message:
        'no active tag ruleset restricts creating, updating and deleting every v* tag to the admin role (082 FR-071, FR-072); apply .github/rulesets/release-tags.json as the throng-release skill says',
    });
  }
  if (!branchRulesets.some(isMasterBranchRule)) {
    findings.push({
      kind: 'ruleset',
      message:
        'no active branch ruleset makes master take only pull requests whose CI verdict passed, merged without a merge commit, with no bypass but the admin role on a pull request (072 US1 AC3); apply .github/rulesets/master.json as the throng-release skill says',
    });
  }
  if (requiredReviewers !== 0) {
    findings.push({ kind: 'environment', message: `the release Environment has ${requiredReviewers} required reviewer rule(s); 065 FR-005 requires none` });
  }
  if (tagPolicies.join(',') !== 'tag:v*') {
    findings.push({ kind: 'environment', message: `the release Environment accepts [${tagPolicies.join(', ')}]; 065 FR-005 requires exactly tag:v*` });
  }
  const fullRuns = pipelineRuns.filter(isFullPipeline);
  const pipeline = judge('the latest full pipeline on master', fullRuns) ?? judgeAge(fullRuns.find(finished), masterHead, changedSinceFullRun);
  if (pipeline) findings.push(pipeline);
  for (const issue of nightlyIssues) {
    findings.push({ kind: 'master', message: `#${issue.number} is open (${issue.title}): a nightly failure stays a defect until its fix closes it` });
  }
  return findings;
}

function ghJson(path) {
  return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }));
}

function failedJobCount(runId) {
  const jobs = ghJson(`repos/{owner}/{repo}/actions/runs/${runId}/jobs?per_page=100`).jobs;
  return jobs.filter((j) => j.conclusion === 'failure' || j.conclusion === 'timed_out').length;
}

/** GitHub lists at most this many files in a comparison; a list that long may be cut short. */
const COMPARE_FILE_LIMIT = 300;

/** The paths changed between `sha` and `head`, or null when GitHub cannot say or may have cut the list short. */
function changedBetween(sha, head) {
  if (sha === head) return [];
  try {
    const { status, files } = ghJson(`repos/{owner}/{repo}/compare/${sha}...${head}`);
    if (status !== 'ahead' || files.length >= COMPARE_FILE_LIMIT) return null;
    return files.flatMap((file) => [file.filename, file.previous_filename ?? file.filename]);
  } catch {
    return null; // a commit GitHub no longer has: the preflight then asks for a new full run, which is the safe answer
  }
}

function readFacts() {
  const environment = ghJson('repos/{owner}/{repo}/environments/release');
  let policies = [];
  try {
    policies = ghJson('repos/{owner}/{repo}/environments/release/deployment-branch-policies').branch_policies;
  } catch {
    // GitHub answers 404 when the Environment has no custom policy: an empty list is the fact.
  }
  const runs = (workflow) => ghJson(`repos/{owner}/{repo}/actions/workflows/${workflow}/runs?branch=master&per_page=30`).workflow_runs;
  const issues = ghJson('repos/{owner}/{repo}/issues?state=open&per_page=100');
  const rulesets = ghJson('repos/{owner}/{repo}/rulesets?includes_parents=true&per_page=100');
  const masterHead = ghJson('repos/{owner}/{repo}/commits/master').sha;
  const full = (target) => rulesets.filter((rs) => rs.target === target).map((rs) => ghJson(`repos/{owner}/{repo}/rulesets/${rs.id}`));
  const pipelineRuns = runs('pipeline.yml').map((run) =>
    run.conclusion === 'cancelled' && isFullPipeline(run)
      ? { ...run, failed_jobs: failedJobCount(run.id) }
      : run,
  );
  const latest = pipelineRuns.filter(isFullPipeline).find(finished);
  return {
    tagRulesets: full('tag'),
    branchRulesets: full('branch'),
    requiredReviewers: environment.protection_rules.filter((r) => r.type === 'required_reviewers').length,
    tagPolicies: policies.map((p) => `${p.type}:${p.name}`),
    pipelineRuns,
    masterHead,
    changedSinceFullRun: latest ? changedBetween(latest.head_sha, masterHead) : null,
    nightlyIssues: issues.filter((i) => i.title === NIGHTLY_ISSUE_TITLE && !i.pull_request),
  };
}

function main() {
  let facts;
  try {
    facts = readFacts();
  } catch (err) {
    console.error(`[release-preflight] could not read the facts: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  const findings = evaluatePreflight(facts);
  for (const finding of findings) console.log(`[${finding.kind}] ${finding.message}`);
  if (findings.length === 0) console.log('release-preflight: the head of master is proved green and the release Environment is correct');
  process.exit(findings.length === 0 ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
