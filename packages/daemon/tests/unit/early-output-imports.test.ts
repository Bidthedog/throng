import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Nothing can load before the daemon's output guard: the two files that install it import only `node:` built-ins
 * (082 FR-154, US23-AC1). A failure while loading any other module then writes through the guard.
 *
 * Layer: unit — reads the two source files.
 */
const FILES = ['../../src/early-output.ts', '../../src/early-output-guard.ts', '../../src/main.ts'];
const GUARD_FILES = ['./early-output.js', './early-output-guard.js'];

const specifiersOf = (source: string): string[] =>
  [...source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"`;]*?from\s*['"]([^'"]+)['"]/g), ...source.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);

describe('the daemon entry', () => {
  it('loads the daemon after the guard, with a dynamic import it catches', () => {
    const source = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/runEntry\(\(\) => import\('\.\/daemon-main\.js'\), process\)/);
    expect(source).not.toMatch(/from '\.\/daemon-main\.js'/);
  });
});

describe('the files that install the output guard', () => {
  it.each(FILES)('%s imports only node built-ins and the other guard file', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const specifier of specifiersOf(source)) {
      expect(specifier.startsWith('node:') || GUARD_FILES.includes(specifier), `${file} imports ${specifier}`).toBe(true);
    }
    if (!file.endsWith('main.ts')) expect(source).not.toMatch(/\brequire\(|\bimport\(/);
  });
});
