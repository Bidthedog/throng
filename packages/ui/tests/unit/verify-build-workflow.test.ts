import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * 082 FR-023: a released installer writes no diagnostic file. The setup log is compiled in only when the build sets
 * THRONG_VERIFY_BUILD, and only a build a person will drive by hand may set it. The hand tests drive the setup the
 * pipeline's own build job makes, which a release also publishes, so that job sets it only on a run that asked for the
 * hand tests, which a tag run never does.
 *
 * Layer: unit — assertions over the workflows' text.
 */

const ROOT = process.cwd();
interface Step {
  name?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Job {
  env?: Record<string, string>;
  steps?: Step[];
}
const read = (name: string): string => readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8');
const pipelineText = read('pipeline.yml');
const pipeline = parse(pipelineText) as { jobs: Record<string, Job> };

const setters = Object.entries(pipeline.jobs).flatMap(([id, job]) => [
  ...(job.env && 'THRONG_VERIFY_BUILD' in job.env ? [`${id}: (job)`] : []),
  ...(job.steps ?? []).filter((step) => step.env && 'THRONG_VERIFY_BUILD' in step.env).map((step) => `${id}: ${step.name}`),
]);

describe('where THRONG_VERIFY_BUILD is set (FR-023)', () => {
  it('no release or site workflow mentions it', () => {
    for (const name of ['release.yml', 'pages.yml', 'ci.yml']) expect(read(name), name).not.toContain('THRONG_VERIFY_BUILD');
  });

  it('only the two steps whose installers the hand tests drive set it', () => {
    expect(setters.sort()).toEqual([
      'build-installer: Package (build + stage runtime + electron-builder targets)',
      'hand-tests: Build the older setup (MT-08)',
    ]);
  });

  it('the shared build job sets it only for a run that asked for the hand tests, never a job-wide value', () => {
    const step = (pipeline.jobs['build-installer']?.steps ?? []).find((s) => s.env && 'THRONG_VERIFY_BUILD' in s.env);
    expect(step?.env?.['THRONG_VERIFY_BUILD']).toBe("${{ needs.plan.outputs.hand_tests == 'true' && '1' || '' }}");
    expect(pipeline.jobs['build-installer']?.env?.['THRONG_VERIFY_BUILD']).toBeUndefined();
  });

  it('the build step that is set runs the package command', () => {
    for (const [id, name] of [['build-installer', 'Package'], ['hand-tests', 'Build the older setup']] as const) {
      const step = (pipeline.jobs[id]?.steps ?? []).find((s) => s.name?.startsWith(name));
      expect(step?.run, `${id}: ${name}`).toMatch(/npm run package/);
    }
  });
});
