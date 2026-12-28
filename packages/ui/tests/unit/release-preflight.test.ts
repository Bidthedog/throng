/**
 * What may start a release (065 FR-005, FR-013; 072 FR-027): master proved green by its latest FULL pipeline run, with
 * nothing passing only on a re-run, no nightly failure left open, and a `release` Environment that will not stop the
 * pipeline for a person. Nothing runs release.yml on master any more (072 FR-010), so there is no master release run to
 * judge.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { evaluatePreflight, isFullPipeline } from '../../../../scripts/release-preflight.mjs';

const run = (over: Record<string, unknown> = {}) => ({
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
  event: 'schedule',
  display_title: 'pipeline (full)',
  html_url: 'https://example.test/run',
  head_sha: 'head',
  ...over,
});

/** A ruleset as the API returns it, correct unless overridden (082 FR-071, FR-072). */
const ruleset = (over: Record<string, unknown> = {}) => ({
  name: 'Release tags',
  target: 'tag',
  enforcement: 'active',
  conditions: { ref_name: { include: ['refs/tags/v*'], exclude: [] } },
  rules: [{ type: 'creation' }, { type: 'update' }, { type: 'deletion' }],
  bypass_actors: [{ actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'always' }],
  ...over,
});

/** master's branch ruleset as the API returns it, correct unless overridden (072 US1 AC3: `CI verdict` is required). */
const masterRule = (over: Record<string, unknown> = {}) => ({
  name: 'Master branch',
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['refs/heads/master'], exclude: [] } },
  rules: [
    { type: 'required_linear_history' },
    {
      type: 'required_status_checks',
      parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'CI verdict', integration_id: 15368 }] },
    },
    { type: 'pull_request', parameters: { allowed_merge_methods: ['squash', 'rebase'], required_approving_review_count: 0 } },
  ],
  bypass_actors: [{ actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'pull_request' }],
  ...over,
});

const green = () => ({
  tagRulesets: [ruleset()] as Record<string, unknown>[],
  branchRulesets: [masterRule()] as Record<string, unknown>[],
  requiredReviewers: 0,
  tagPolicies: ['tag:v*'],
  pipelineRuns: [run()],
  masterHead: 'head',
  changedSinceFullRun: [] as string[] | null,
  nightlyIssues: [] as { number: number; title: string }[],
});

const kinds = (facts: ReturnType<typeof green>) => evaluatePreflight(facts).map((f: { kind: string }) => f.kind);

describe('the release preflight', () => {
  it('passes a green master and a correct Environment', () => {
    expect(evaluatePreflight(green())).toEqual([]);
  });

  it('refuses a required reviewer, and a tag policy that is not exactly v*', () => {
    expect(kinds({ ...green(), requiredReviewers: 1 })).toEqual(['environment']);
    expect(kinds({ ...green(), tagPolicies: [] })).toEqual(['environment']);
    expect(kinds({ ...green(), tagPolicies: ['tag:v*', 'branch:master'] })).toEqual(['environment']);
  });

  it('refuses a missing release-tag rule', () => {
    expect(kinds({ ...green(), tagRulesets: [] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), tagRulesets: [ruleset({ target: 'branch' })] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), tagRulesets: [ruleset({ enforcement: 'disabled' })] })).toEqual(['ruleset']);
  });

  it('refuses a rule that does not cover every release-version tag, or leaves one of the three acts open', () => {
    const narrow = ruleset({ conditions: { ref_name: { include: ['refs/tags/v1.*'], exclude: [] } } });
    expect(kinds({ ...green(), tagRulesets: [narrow] })).toEqual(['ruleset']);
    const excluded = ruleset({ conditions: { ref_name: { include: ['refs/tags/v*'], exclude: ['refs/tags/v2*'] } } });
    expect(kinds({ ...green(), tagRulesets: [excluded] })).toEqual(['ruleset']);
    for (const missing of ['creation', 'update', 'deletion']) {
      const open = ruleset({ rules: [{ type: 'creation' }, { type: 'update' }, { type: 'deletion' }].filter((r) => r.type !== missing) });
      expect(kinds({ ...green(), tagRulesets: [open] }), missing).toEqual(['ruleset']);
    }
  });

  it('accepts a rule over every tag, and refuses a bypass beyond the admin role', () => {
    expect(kinds({ ...green(), tagRulesets: [ruleset({ conditions: { ref_name: { include: ['~ALL'], exclude: [] } } })] })).toEqual([]);
    const write = ruleset({ bypass_actors: [{ actor_type: 'RepositoryRole', actor_id: 4, bypass_mode: 'always' }] });
    expect(kinds({ ...green(), tagRulesets: [write] })).toEqual(['ruleset']);
    const team = ruleset({ bypass_actors: [{ actor_type: 'Team', actor_id: 9, bypass_mode: 'always' }] });
    expect(kinds({ ...green(), tagRulesets: [team] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), tagRulesets: [ruleset({ bypass_actors: [] })] })).toEqual([]);
  });

  it('accepts the ruleset the runbook applies', () => {
    const recorded = JSON.parse(readFileSync(join(process.cwd(), '.github', 'rulesets', 'release-tags.json'), 'utf8')) as Record<string, unknown>;
    expect(kinds({ ...green(), tagRulesets: [recorded] })).toEqual([]);
  });

  it('refuses master with no active branch rule over it', () => {
    expect(kinds({ ...green(), branchRulesets: [] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [masterRule({ enforcement: 'evaluate' })] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [masterRule({ conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } } })] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [masterRule({ conditions: { ref_name: { include: ['~ALL'], exclude: ['refs/heads/master'] } } })] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [masterRule({ conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } } })] })).toEqual([]);
  });

  it('refuses a master rule that does not require CI verdict through a pull request merged without a merge commit', () => {
    const rules = masterRule().rules;
    const without = (type: string) => masterRule({ rules: rules.filter((r) => r.type !== type) });
    expect(kinds({ ...green(), branchRulesets: [without('required_status_checks')] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [without('pull_request')] })).toEqual(['ruleset']);
    const otherCheck = masterRule({
      rules: rules.map((r) => (r.type === 'required_status_checks' ? { ...r, parameters: { required_status_checks: [{ context: 'Unit' }] } } : r)),
    });
    expect(kinds({ ...green(), branchRulesets: [otherCheck] })).toEqual(['ruleset']);
    const mergeCommits = masterRule({
      rules: rules.map((r) => (r.type === 'pull_request' ? { ...r, parameters: { allowed_merge_methods: ['merge', 'squash', 'rebase'] } } : r)),
    });
    expect(kinds({ ...green(), branchRulesets: [mergeCommits] })).toEqual(['ruleset']);
  });

  it('refuses a master rule the admin role skips without a pull request, or anyone else may skip', () => {
    const always = masterRule({ bypass_actors: [{ actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'always' }] });
    expect(kinds({ ...green(), branchRulesets: [always] })).toEqual(['ruleset']);
    const team = masterRule({ bypass_actors: [{ actor_type: 'Team', actor_id: 9, bypass_mode: 'pull_request' }] });
    expect(kinds({ ...green(), branchRulesets: [team] })).toEqual(['ruleset']);
    expect(kinds({ ...green(), branchRulesets: [masterRule({ bypass_actors: [] })] })).toEqual([]);
  });

  it('accepts the master ruleset the runbook applies', () => {
    const recorded = JSON.parse(readFileSync(join(process.cwd(), '.github', 'rulesets', 'master.json'), 'utf8')) as Record<string, unknown>;
    expect(kinds({ ...green(), branchRulesets: [recorded] })).toEqual([]);
  });

  it('refuses a red latest full pipeline', () => {
    expect(kinds({ ...green(), pipelineRuns: [run({ conclusion: 'failure' })] })).toEqual(['master']);
  });

  it('refuses a run that went green only on a re-run', () => {
    expect(kinds({ ...green(), pipelineRuns: [run({ run_attempt: 2 })] })).toEqual(['master']);
  });

  it('reads past cancelled and unfinished runs to the latest verdict', () => {
    const pipelineRuns = [
      run({ status: 'in_progress', conclusion: null }),
      run({ conclusion: 'cancelled' }),
      run({ conclusion: 'failure' }),
    ];
    expect(kinds({ ...green(), pipelineRuns })).toEqual(['master']);
  });

  it('reads a dispatch that fail-fast cancelled after a job failed as red, and a merely superseded one as nothing', () => {
    // A failing dispatch cancels its own run (072 FR-019), so it concludes `cancelled`, not `failure`.
    const failedFast = run({ event: 'workflow_dispatch', conclusion: 'cancelled', failed_jobs: 1 });
    expect(kinds({ ...green(), pipelineRuns: [failedFast, run()] })).toEqual(['master']);
    const superseded = run({ event: 'workflow_dispatch', conclusion: 'cancelled', failed_jobs: 0 });
    expect(kinds({ ...green(), pipelineRuns: [superseded, run()] })).toEqual([]);
  });

  it('judges only full runs: a partial dispatch cannot hide a red nightly', () => {
    const pipelineRuns = [
      run({ event: 'workflow_dispatch', display_title: 'pipeline (partial: unit on windows)' }),
      run({ conclusion: 'failure' }),
    ];
    expect(kinds({ ...green(), pipelineRuns })).toEqual(['master']);
  });

  it('accepts a newer full dispatch over an older red nightly', () => {
    const pipelineRuns = [run({ event: 'workflow_dispatch' }), run({ conclusion: 'failure' })];
    expect(kinds({ ...green(), pipelineRuns })).toEqual([]);
  });

  // 1.0.0-rc1 started on a green full run of a commit 54 behind master. What those commits had broken on macOS and in
  // specs no pull request had run was then found by the tag's own runs, one failure a run.
  it('refuses a green full pipeline of an older master, and says how to prove this one', () => {
    const stale = { ...green(), pipelineRuns: [run({ head_sha: 'older' })], changedSinceFullRun: ['specs/001/spec.md', 'packages/ui/src/a.ts'] };
    const [finding, ...rest] = evaluatePreflight(stale) as { kind: string; message: string }[];
    expect(rest).toEqual([]);
    expect(finding!.kind).toBe('master');
    expect(finding!.message).toContain('older');
    expect(finding!.message).toContain('gh workflow run pipeline.yml --ref master -f run_to_completion=true');
  });

  it('accepts a full pipeline of an older master when nothing merged since is a file CI reads', () => {
    const facts = { ...green(), pipelineRuns: [run({ head_sha: 'older' })], changedSinceFullRun: ['specs/001/spec.md'] };
    expect(kinds(facts)).toEqual([]);
  });

  it('refuses an older full pipeline when what merged since could not be read', () => {
    expect(kinds({ ...green(), pipelineRuns: [run({ head_sha: 'older' })], changedSinceFullRun: null })).toEqual(['master']);
  });

  it('reports a red full pipeline once, whatever commit it ran on', () => {
    const facts = { ...green(), pipelineRuns: [run({ head_sha: 'older', conclusion: 'failure' })], changedSinceFullRun: ['packages/ui/src/a.ts'] };
    expect(kinds(facts)).toEqual(['master']);
  });

  it('refuses when no full pipeline has run on master', () => {
    expect(kinds({ ...green(), pipelineRuns: [] })).toEqual(['master']);
  });

  it('refuses while a nightly failure is still open: a flake is not fixed by the next green run', () => {
    expect(kinds({ ...green(), nightlyIssues: [{ number: 599, title: 'Nightly pipeline failed on master' }] })).toEqual([
      'master',
    ]);
  });

  it('counts a nightly and a full dispatch as full; a partial, a stress run or a release call as not', () => {
    expect(isFullPipeline(run({ display_title: 'anything' }))).toBe(true);
    expect(isFullPipeline(run({ event: 'workflow_dispatch' }))).toBe(true);
    expect(isFullPipeline(run({ event: 'workflow_dispatch', display_title: 'pipeline (partial: e2e on linux)' }))).toBe(
      false,
    );
    expect(isFullPipeline(run({ event: 'push' }))).toBe(false);
    expect(isFullPipeline(run({ event: 'pull_request' }))).toBe(false);
  });
});
