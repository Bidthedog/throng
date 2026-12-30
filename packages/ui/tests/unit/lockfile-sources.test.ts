// Layer: unit. Reads package-lock.json; nothing is fetched.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Locked {
  readonly name?: string;
  readonly resolved?: string;
  readonly integrity?: string;
  readonly link?: boolean;
  readonly inBundle?: boolean;
}

/** The one package that is not from the registry (docs/releasing.md, "A dependency no sweep updates"). */
const SHEETJS = /^https:\/\/cdn\.sheetjs\.com\/xlsx-([\d.]+)\/xlsx-\1\.tgz$/;

/** What is wrong with where the lockfile takes a package from, or null. */
function fault(path: string, entry: Locked): string | null {
  const folder = path.split('node_modules/').at(-1) ?? '';
  // The repository's own packages, the links to them, and what a package carries inside its own archive.
  if (!path.includes('node_modules/') || entry.link === true || entry.inBundle === true) return null;
  const name = entry.name ?? folder;
  const from = entry.resolved ?? 'nowhere';
  const expected = name === 'xlsx' ? SHEETJS.test(from) : from.startsWith(`https://registry.npmjs.org/${name}/-/`);
  if (!expected) return `${path} comes from ${from}`;
  return entry.integrity?.startsWith('sha512-') === true ? null : `${path} has no sha512 integrity`;
}

describe('where the lockfile takes packages from', () => {
  const { packages } = JSON.parse(readFileSync(join(process.cwd(), 'package-lock.json'), 'utf8')) as { packages: Record<string, Locked> };

  it('is each package\'s own address on the npm registry, or SheetJS\'s for its one', () => {
    expect(Object.entries(packages).map(([path, entry]) => fault(path, entry)).filter((f) => f !== null)).toEqual([]);
    expect(Object.keys(packages).length).toBeGreaterThan(500);
  });

  it.each([
    ['another host', { resolved: 'https://example.com/a/-/a-1.0.0.tgz', integrity: 'sha512-x' }],
    ['another package', { resolved: 'https://registry.npmjs.org/b/-/b-1.0.0.tgz', integrity: 'sha512-x' }],
    ['no address', { integrity: 'sha512-x' }],
    ['no integrity', { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' }],
  ])('refuses %s', (_name, entry) => {
    expect(fault('node_modules/a', entry)).not.toBeNull();
  });
});
