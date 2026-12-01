import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * 082 FR-073 to FR-075: the job that can read the repository signing key runs nothing but built-ins and the system signing
 * tool, takes the names of the files to index from a job that holds no secret, and refuses a name that is not a plain
 * package file name. Judged over the whole job, never the order of its steps.
 *
 * Layer: unit — the properties are of the workflow's text and of the scripts it runs; only a real release would otherwise
 * exercise them.
 */

const ROOT = process.cwd();

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string | string[];
  environment?: string;
  steps?: Step[];
  outputs?: Record<string, string>;
}

const release = parse(readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8')) as { jobs: Record<string, Job> };
const signing = release.jobs['sign-index'] as Job;
const steps = signing.steps ?? [];
const needsOf = (job: Job): string[] => [job.needs ?? []].flat();

/** The scripts a `run:` block starts with node, as repo-relative paths. */
function nodeScripts(run: string): string[] {
  return [...run.matchAll(/\bnode\s+(scripts\/[\w./-]+\.mjs)/g)].map((match) => match[1] as string);
}

/** Every module a script imports, followed through relative imports; returns the specifiers that are not `node:` built-ins. */
function foreignImports(script: string, seen = new Set<string>()): string[] {
  const path = resolve(ROOT, script);
  if (seen.has(path) || !existsSync(path)) return [];
  seen.add(path);
  const source = readFileSync(path, 'utf8');
  const specifiers = [...source.matchAll(/(?:^|\n)\s*(?:import\b[^'"]*?from\s*|import\s*|export\b[^'"]*?from\s*)['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
  const requires = [...source.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] as string);
  const foreign: string[] = [];
  for (const specifier of [...specifiers, ...requires]) {
    if (specifier.startsWith('node:')) continue;
    if (specifier.startsWith('.')) {
      const next = join(dirname(script), specifier);
      foreign.push(...foreignImports(next, seen));
      continue;
    }
    foreign.push(`${script} imports ${specifier}`);
  }
  return foreign;
}

describe('the signing job runs no third-party code (FR-073, FR-075)', () => {
  it('installs no package at any step', () => {
    const installers = /\b(npm|npx|pnpm|yarn|corepack|pip3?|gem|cargo|brew|dotnet|curl|wget)\b|\bapt(-get)?\s+(install|update|upgrade)\b|\bsudo\b/;
    const offenders = steps.filter((step) => installers.test(step.run ?? '')).map((step) => step.name ?? step.run);
    expect(offenders).toEqual([]);
  });

  it('uses only the actions that move files', () => {
    const allowed = new Set(['actions/checkout', 'actions/download-artifact', 'actions/upload-artifact']);
    const used = steps.filter((step) => step.uses).map((step) => (step.uses as string).split('@')[0] as string);
    expect(used.filter((name) => !allowed.has(name))).toEqual([]);
  });

  it('starts only scripts that load Node built-ins, followed through every import', () => {
    const scripts = steps.flatMap((step) => nodeScripts(step.run ?? ''));
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.flatMap((script) => foreignImports(script))).toEqual([]);
  });

  it('starts no script by loading a built module of this repository', () => {
    const runs = steps.map((step) => step.run ?? '').join('\n');
    expect(runs).not.toMatch(/artifact-set\.mjs|packages\/[\w-]+\/dist/);
  });
});

describe('the names to index arrive as data from a job with no secret (FR-074)', () => {
  const producerId = needsOf(signing).find((id) => id !== 'on-master' && id !== 'pipeline');

  it('a job it needs, other than the gates, supplies them', () => {
    expect(producerId).toBeDefined();
    const producer = release.jobs[producerId as string] as Job;
    expect(Object.keys(producer.outputs ?? {}).sort()).toEqual(['deb', 'rpm']);
  });

  it('that job holds no secret and no Environment', () => {
    const producer = release.jobs[producerId as string] as Job;
    expect(JSON.stringify(producer)).not.toContain('secrets.');
    expect(producer.environment).toBeUndefined();
  });

  it('the signing job reads each name through env and checks it before anything is signed', () => {
    const check = steps.findIndex((step) => step.run?.includes('index-names.mjs'));
    const sign = steps.findIndex((step) => step.run?.includes('package-repo.mjs sign'));
    expect(check).toBeGreaterThanOrEqual(0);
    expect(check).toBeLessThan(sign);
    const env = steps[check]?.env ?? {};
    expect(Object.values(env).join(' ')).toContain(`needs.${producerId}.outputs.deb`);
    expect(Object.values(env).join(' ')).toContain(`needs.${producerId}.outputs.rpm`);
  });
});

describe('a name must be a plain package file name (FR-074)', () => {
  const load = async (): Promise<{ isIndexedPackageName: (name: string, kind: 'deb' | 'rpm') => boolean }> =>
    (await import(pathToUrl(join(ROOT, 'scripts', 'index-names.mjs')))) as never;

  it('accepts the names the artifact set declares', async () => {
    const { isIndexedPackageName } = await load();
    expect(isIndexedPackageName('throng-1.0.0-beta2-amd64.deb', 'deb')).toBe(true);
    expect(isIndexedPackageName('throng-1.0.0-1.x86_64.rpm', 'rpm')).toBe(true);
  });

  it('refuses a path, a wrong extension, a missing prefix, whitespace and shell syntax', async () => {
    const { isIndexedPackageName } = await load();
    for (const name of ['../throng-1.0.0-amd64.deb', 'dist/throng-1.0.0-amd64.deb', 'throng-1.0.0-amd64.rpm', 'other-1.0.0-amd64.deb', 'throng-1.0.0 -amd64.deb', 'throng-$(x).deb', 'throng-1.0.0-amd64.deb\n', '']) {
      expect(isIndexedPackageName(name, 'deb'), JSON.stringify(name)).toBe(false);
    }
  });
});

function pathToUrl(path: string): string {
  return new URL(`file://${path.startsWith('/') ? '' : '/'}${path.replace(/\\/g, '/')}`).href;
}
