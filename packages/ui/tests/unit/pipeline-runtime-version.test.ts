import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { newestPatch } from '../../../../scripts/resolve-runtime.mjs';
import { runtimeVersionProblem } from '../../../../scripts/stage-runtime-lib.mjs';

/**
 * 082 FR-076, FR-077: every packaging run bundles the newest released patch of the supported Node line, resolved once per
 * run so every platform carries the same version; packaging fails when it cannot confirm that version, and the release
 * body names it.
 *
 * Layer: unit — the properties are of the workflow's text and of two pure functions the workflow runs.
 */

const ROOT = process.cwd();
interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}
interface Job {
  needs?: string | string[];
  outputs?: Record<string, string>;
  env?: Record<string, string>;
  steps?: Step[];
}
const workflowText = readFileSync(join(ROOT, '.github', 'workflows', 'pipeline.yml'), 'utf8');
const releaseText = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
const pipeline = parse(workflowText) as { jobs: Record<string, Job> };
const needsOf = (job: Job): string[] => [job.needs ?? []].flat();
const packagingJobs = Object.entries(pipeline.jobs).filter(([, job]) => (job.steps ?? []).some((step) => /npm run package/.test(step.run ?? '')));

describe('the runtime version is resolved once per run (FR-076)', () => {
  it('one job resolves it and outputs it', () => {
    const job = pipeline.jobs['runtime-version'];
    expect(job).toBeDefined();
    expect(Object.keys(job?.outputs ?? {})).toEqual(['node']);
    expect((job?.steps ?? []).some((step) => /resolve-runtime\.mjs/.test(step.run ?? ''))).toBe(true);
  });

  it('every job that packages needs it, takes exactly that version and asks for the latest', () => {
    expect(packagingJobs.map(([name]) => name).sort()).toEqual(['build-installer', 'build-linux', 'build-macos', 'hand-tests']);
    for (const [name, job] of packagingJobs) {
      expect(needsOf(job), name).toContain('runtime-version');
      const setup = (job.steps ?? []).filter((step) => step.uses?.startsWith('actions/setup-node'));
      expect(setup.length, name).toBeGreaterThan(0);
      for (const step of setup) {
        expect(String(step.with?.['node-version']), name).toBe('${{ needs.runtime-version.outputs.node }}');
        expect(step.with?.['check-latest'], name).toBe(true);
      }
      expect(JSON.stringify(job), name).toContain('THRONG_RUNTIME_VERSION');
    }
  });
});

describe('packaging fails when it cannot confirm the version (FR-076)', () => {
  it('picks the newest patch of the line, and nothing from another line or a malformed entry', () => {
    const index = [{ version: 'v24.1.0' }, { version: 'v24.11.2' }, { version: 'v24.9.0' }, { version: 'v25.0.0' }, { version: 'v24.x' }];
    expect(newestPatch(index, 24)).toBe('24.11.2');
  });

  it('returns nothing when the line has no release, so the job fails', () => {
    expect(newestPatch([{ version: 'v22.1.0' }], 24)).toBeUndefined();
    expect(newestPatch('not an index', 24)).toBeUndefined();
  });

  it('refuses a runtime that is not the resolved version', () => {
    expect(runtimeVersionProblem({ actual: 'v24.11.2', expected: '24.11.2', ci: true })).toBeUndefined();
    expect(runtimeVersionProblem({ actual: 'v24.11.1', expected: '24.11.2', ci: true })).toMatch(/24\.11\.2/);
  });

  it('refuses a run on CI that was given no version to confirm, and lets a local build be', () => {
    expect(runtimeVersionProblem({ actual: 'v24.11.2', expected: undefined, ci: true })).toBeDefined();
    expect(runtimeVersionProblem({ actual: 'v24.11.2', expected: undefined, ci: false })).toBeUndefined();
    expect(runtimeVersionProblem({ actual: 'v24.11.2', expected: 'not a version', ci: true })).toBeDefined();
  });
});

describe('the release body names the runtime (FR-077)', () => {
  it('both places that render the body pass the version they packaged with', () => {
    const renders = [...workflowText.matchAll(/release-notes\.mjs render[\s\S]*?--out/g), ...releaseText.matchAll(/release-notes\.mjs render[\s\S]*?--out/g)];
    expect(renders.length).toBe(2);
    for (const render of renders) expect(render[0]).toContain('--runtime');
  });
});
