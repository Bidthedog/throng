// td's `tag.list` for the vitest runners: every test carrying the tag, as the JSON array of `path::name` strings td reads.
//
// Vitest's own `list --json` does not do, for three reasons:
//   - td splits its names on " > " and joins them with "::", while the JUnit report td records runs from keeps " > ", so no
//     listed test inside a describe matched its runs;
//   - it reads files without running them, so a parameterised test is listed as `${name} is within ${bound}`;
//   - td takes a test's layer from an `integration`, `contract` or `e2e` tag, and throng's tests say theirs by folder.
//
// Usage: node scripts/td-vitest-tag-list.mjs <runner id> <tag>
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { isMain } from './is-main.mjs';

/** Each runner's layer, as the tag td looks for. td has no component layer: component tests take the contract cap. */
const LAYER_TAGS = { component: 'contract', contract: 'contract', integration: 'integration', e2e: 'e2e' };

export const layerTagOf = (runner) => LAYER_TAGS[runner];

const posix = (path) => path.split('\\').join('/');

/** Vitest's listed tests as `path::name`, the path from `repoRoot` and the name as the JUnit report writes it. */
export function idsFromList(listed, repoRoot) {
  return listed.map(({ name, file }) => `${posix(relative(repoRoot, file))}::${name}`);
}

/** Every test file of `runner`, by the adapter's own globs: what a layer tag covers. */
export function layerFiles(runner) {
  const { runners } = JSON.parse(readFileSync('.test-discipline/adapters.json', 'utf8'));
  return globSync(runners.find((r) => r.id === runner).testGlobs).map(posix).sort();
}

function vitestList(runner, tag, extra) {
  const projects = runner === 'unit' ? ['unit', 'unit-isolated'] : [runner];
  const args = ['vitest', 'list', ...projects.flatMap((p) => ['--project', p]), '--json', `--tags-filter=${tag}`, ...extra];
  const res = spawnSync('npx', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
  if (res.status !== 0) {
    process.stderr.write(res.stderr || res.stdout || String(res.error));
    process.exit(res.status ?? 1);
  }
  return JSON.parse(res.stdout);
}

function main() {
  const [runner, tag] = process.argv.slice(2);
  if (!runner || !tag) {
    console.error('usage: node scripts/td-vitest-tag-list.mjs <runner id> <tag>');
    process.exit(64);
  }
  let entries;
  if (tag === layerTagOf(runner)) {
    entries = layerFiles(runner);
  } else {
    // The quick listing finds the files; only those are then loaded, which expands their parameterised names.
    const files = [...new Set(vitestList(runner, tag, []).map((t) => posix(relative(process.cwd(), t.file))))];
    entries = files.length === 0 ? [] : idsFromList(vitestList(runner, tag, ['--no-static-parse', ...files]), process.cwd());
  }
  process.stdout.write(`${JSON.stringify(entries)}\n`);
}

if (isMain(import.meta.url)) main();
