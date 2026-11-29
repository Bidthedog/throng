import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * pages.yml asks `node scripts/site.mjs latest-tag` which release to build BEFORE it installs anything, because the
 * install runs in the checkout of that release. So everything site.mjs loads statically must come with Node. When the
 * guide build (080) put markdown-it behind a static import, the deploy after 1.0.0-beta3 published failed with
 * ERR_MODULE_NOT_FOUND and the package repositories stayed on beta2 (pages run 46215442212).
 *
 * Layer: unit — reads the scripts' import statements, the graph Node resolves before any code runs.
 */

const ROOT = process.cwd();
const STATIC_IMPORT = /^import\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/gm;

/** Every bare (package) specifier reached through static imports from `entry`. */
function packagesLoadedBy(entry: string): string[] {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
      if (spec.startsWith('node:')) continue;
      if (spec.startsWith('.')) walk(resolve(dirname(file), spec));
      else packages.add(spec);
    }
  };
  walk(join(ROOT, entry));
  return [...packages].sort();
}

describe('the Pages deploy can ask for the latest tag before installing', () => {
  it('scripts/site.mjs loads no package statically', () => {
    expect(packagesLoadedBy('scripts/site.mjs'), 'site.mjs latest-tag would fail before npm ci').toEqual([]);
  });
});
