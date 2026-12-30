// Layer: unit. Reads package-lock.json; nothing is fetched.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Locked {
  readonly name?: string;
  readonly version?: string;
  readonly resolved?: string;
  readonly integrity?: string;
  readonly link?: boolean;
  readonly inBundle?: boolean;
}

/** The one package that is not from the registry (docs/releasing.md, "A dependency no sweep updates"). */
const sheetjs = (version: string): string => `https://cdn.sheetjs.com/xlsx-${version}/xlsx-${version}.tgz`;
const VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;

/** The folders that hold a package of another name, as the root package.json asks. A new alias is added here by hand. */
const ALIASES: Readonly<Record<string, string>> = {
  'node_modules/@typescript/native': 'typescript',
  'node_modules/@typescript/old': 'typescript',
  'node_modules/typescript': '@typescript/typescript6',
};

/**
 * What is wrong with where the lockfile takes a package from, or null. The address is compared whole with the one the
 * folder and the version give. What the entry says of itself (another name, a link, being inside another package's
 * archive) excuses nothing.
 */
function fault(path: string, entry: Locked): string | null {
  const folder = path.split('node_modules/').at(-1) ?? '';
  // The repository's own packages.
  if (!path.includes('node_modules/')) return null;
  const from = entry.resolved ?? 'nowhere';
  if (entry.link === true) return path === `node_modules/@throng/${from.replace(/^packages\//, '')}` && /^packages\/[\w-]+$/.test(from) ? null : `${path} links to ${from}`;
  const name = Object.hasOwn(ALIASES, path) ? (ALIASES[path] as string) : folder;
  if (entry.name !== undefined && entry.name !== name) return `${path} holds ${entry.name}`;
  const version = entry.version ?? '';
  if (!VERSION.test(version)) return `${path} has the version "${version}"`;
  const expected = name === 'xlsx' ? sheetjs(version) : `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`;
  if (from !== expected) return `${path} comes from ${from}`;
  return entry.integrity?.startsWith('sha512-') === true ? null : `${path} has no sha512 integrity`;
}

describe('where the lockfile takes packages from', () => {
  const { packages } = JSON.parse(readFileSync(join(process.cwd(), 'package-lock.json'), 'utf8')) as { packages: Record<string, Locked> };

  it('is each package\'s own address on the npm registry, or SheetJS\'s for its one', () => {
    expect(Object.entries(packages).map(([path, entry]) => fault(path, entry)).filter((f) => f !== null)).toEqual([]);
    expect(Object.keys(packages).length).toBeGreaterThan(500);
  });

  it.each([
    ['another host', { version: '1.0.0', resolved: 'https://example.com/a/-/a-1.0.0.tgz', integrity: 'sha512-x' }],
    ['another package', { version: '1.0.0', resolved: 'https://registry.npmjs.org/b/-/b-1.0.0.tgz', integrity: 'sha512-x' }],
    ['another package under this one\'s name', { name: 'b', version: '1.0.0', resolved: 'https://registry.npmjs.org/b/-/b-1.0.0.tgz', integrity: 'sha512-x' }],
    ['an address that leads out of the package\'s own', { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/../../b/-/b-1.0.0.tgz', integrity: 'sha512-x' }],
    ['a version that leads out of it', { version: '1.0.0/../../../b/-/b-1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0/../../../b/-/b-1.0.0.tgz', integrity: 'sha512-x' }],
    ['another version', { version: '1.0.1', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: 'sha512-x' }],
    ['an address for a package said to be inside another\'s archive', { inBundle: true, version: '1.0.0', resolved: 'https://example.com/a/-/a-1.0.0.tgz', integrity: 'sha512-x' }],
    ['a link to anything but the repository\'s own packages', { link: true, resolved: 'https://example.com/a/-/a-1.0.0.tgz' }],
    ['no address', { version: '1.0.0', integrity: 'sha512-x' }],
    ['no integrity', { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' }],
  ])('refuses %s', (_name, entry) => {
    expect(fault('node_modules/a', entry)).not.toBeNull();
  });

  it('accepts a package from its own address, with its integrity', () => {
    expect(fault('node_modules/a', { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: 'sha512-x' })).toBeNull();
  });
});
