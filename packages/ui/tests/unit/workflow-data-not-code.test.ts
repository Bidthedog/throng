import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * 082 FR-078: a value derived from a tag, a release name, a branch name or an earlier step's output reaches a step as
 * data, through `env:`, and is never part of the command text. A `${{ }}` inside `run:` is pasted into the script before
 * the shell reads it, so a value with shell syntax in it would run.
 *
 * Layer: unit — the property is of the workflow files' text.
 */

const ROOT = process.cwd();
const FORBIDDEN =
  /^(github\.(ref|ref_name|head_ref|base_ref|sha|event\b.*|head_commit.*)|(steps|needs)\.[\w-]+\.outputs\..+|matrix\..+|inputs\..+|env\..+|secrets\..+)$/;

interface Step {
  name?: string;
  run?: string;
}
interface Doc {
  jobs?: Record<string, { steps?: Step[] }>;
  runs?: { steps?: Step[] };
}

function documents(): { file: string; doc: Doc }[] {
  const out: { file: string; doc: Doc }[] = [];
  const workflows = join(ROOT, '.github', 'workflows');
  for (const name of readdirSync(workflows).filter((n) => /\.ya?ml$/.test(n))) {
    out.push({ file: `.github/workflows/${name}`, doc: parse(readFileSync(join(workflows, name), 'utf8')) as Doc });
  }
  const actions = join(ROOT, '.github', 'actions');
  if (existsSync(actions)) {
    for (const dir of readdirSync(actions)) {
      const file = join(actions, dir, 'action.yml');
      if (existsSync(file)) out.push({ file: `.github/actions/${dir}/action.yml`, doc: parse(readFileSync(file, 'utf8')) as Doc });
    }
  }
  return out;
}

function allSteps(doc: Doc): Step[] {
  return [...Object.values(doc.jobs ?? {}).flatMap((job) => job.steps ?? []), ...(doc.runs?.steps ?? [])];
}

describe('no workflow builds command text from a value it was handed (FR-078)', () => {
  it('has no tag, ref, release, step output or input inside a run script', () => {
    const offenders: string[] = [];
    for (const { file, doc } of documents()) {
      for (const step of allSteps(doc)) {
        for (const match of (step.run ?? '').matchAll(/\$\{\{([^}]*)\}\}/g)) {
          const expression = (match[1] ?? '').trim();
          if (FORBIDDEN.test(expression)) offenders.push(`${file}: ${step.name ?? '(unnamed step)'} interpolates ${expression}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('reads the files it is judging', () => {
    expect(documents().length).toBeGreaterThanOrEqual(5);
  });
});
