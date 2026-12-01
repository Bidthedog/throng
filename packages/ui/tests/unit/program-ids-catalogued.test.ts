/**
 * Constitution X (9.0.0), 082 FR-014, T334 — every external program throng names is a catalogue entry (group, purpose,
 * withoutIt), added in the change that first starts it. An id the catalogue lacks reads as "not set" forever: no dialog
 * row, no setting, no way for the user to fix it.
 *
 * Layer: unit — the ids every call site passes to the resolver, found by a scan of the product source for the call shapes
 * that carry a literal id, plus the ids that detection and the feature table build at run time.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_PROGRAMS, PROGRAM_GROUPS, programById, shellProgramId } from '@throng/core';
import { programIdsFor, type ProgramSurface } from '../../src/renderer/external-programs/program-surfaces.js';

const ROOT = process.cwd();

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'tests') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|cts|mts)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** The call shapes that hand a literal program id to the resolver. */
const SHAPES: readonly RegExp[] = [
  /\b(?:programs|resolver|externalPrograms)\??\.resolve\(\s*'([A-Za-z][\w:-]*)'\s*\)/g, // programs.resolve('git')
  /\brequireProgram\(\s*[^,()]+,\s*'([A-Za-z][\w:-]*)'/g, // requireProgram(programs, 'reg')
  /\bthis\.programs\(\s*'([A-Za-z][\w:-]*)'\s*\)/g, // the git oracle's lookup
  /\bthis\.run\(\s*'([A-Za-z][\w:-]*)'/g, // macOS file info's tools
  /\bdeElevate\(\s*'([A-Za-z][\w:-]*)'/g, // explorer / rundll32 through the shell integration
];

/** Every literal id the product source passes, with where, from text (so the scan itself can be tested). */
export function programIdsIn(file: string, text: string): { file: string; id: string }[] {
  const found: { file: string; id: string }[] = [];
  for (const shape of SHAPES) for (const m of text.matchAll(shape)) found.push({ file, id: m[1] ?? '' });
  return found;
}

function scanProduct(): { file: string; id: string }[] {
  const found: { file: string; id: string }[] = [];
  for (const pkg of readdirSync(join(ROOT, 'packages'))) {
    const src = join(ROOT, 'packages', pkg, 'src');
    try {
      statSync(src);
    } catch {
      continue;
    }
    for (const file of sourceFiles(src)) found.push(...programIdsIn(relative(ROOT, file).replace(/\\/g, '/'), readFileSync(file, 'utf8')));
  }
  return found;
}

describe('every program id the product passes to the resolver is in the catalogue', () => {
  const found = scanProduct();

  it('finds the call sites it is guarding, so a changed call shape cannot pass it by finding none', () => {
    expect(found.length).toBeGreaterThan(20);
    for (const id of ['git', 'xcodeSelect', 'reg', 'powershell', 'taskkill', 'explorer', 'rundll32', 'osascript', 'fcList', 'mount', 'stat', 'id', 'dscacheutil', 'getfacl', 'setfacl', 'ls']) {
      expect(found.map((f) => f.id), id).toContain(id);
    }
  });

  it('names no id the catalogue lacks', () => {
    const missing = found.filter((f) => programById(f.id) === undefined).map((f) => `${f.file}: ${f.id}`);
    expect(missing).toEqual([]);
  });

  it('would catch an id the catalogue lacks (the scan sees a made-up one)', () => {
    const fake = programIdsIn('x.ts', "const r = programs.resolve('gitt'); requireProgram(programs, 'regg'); this.run('statt', []);");
    expect(fake.map((f) => f.id)).toEqual(['gitt', 'regg', 'statt']);
    expect(fake.filter((f) => programById(f.id) === undefined)).toHaveLength(3);
  });

  it('has a built-in terminal entry (shell:<id>) for every flavour the detectors can produce', () => {
    const ids = new Set<string>();
    for (const file of ['packages/platform-windows/src/windows-shell-detection.ts', 'packages/platform-node/src/posix/posix-shell-detection.ts']) {
      for (const m of readFileSync(join(ROOT, file), 'utf8').matchAll(/\bid: '([a-z][\w-]*)'/g)) ids.add(m[1] ?? '');
    }
    expect(ids.size).toBeGreaterThan(8);
    const missing = [...ids].filter((id) => programById(shellProgramId(id)) === undefined);
    expect(missing).toEqual([]);
  });

  it('has every id the feature table (program-surfaces) names, on every platform', () => {
    const surfaces: ProgramSurface[] = [
      { kind: 'osExplorer' },
      { kind: 'osDefaultProgram' },
      { kind: 'fileDetails' },
      { kind: 'installCommand' },
      { kind: 'recycleBinRestore' },
      { kind: 'ignoredFading' },
    ];
    const ids = new Set<string>();
    for (const os of ['windows', 'linux', 'macos'] as const) for (const s of surfaces) for (const id of programIdsFor(s, os)) ids.add(id);
    expect([...ids].filter((id) => programById(id) === undefined)).toEqual([]);
  });

  it('gives every catalogue entry a group, a purpose and a consequence', () => {
    for (const p of EXTERNAL_PROGRAMS) {
      expect(PROGRAM_GROUPS, p.id).toContain(p.group);
      expect(p.purpose.trim().length, p.id).toBeGreaterThan(0);
      expect(p.withoutIt.trim().length, p.id).toBeGreaterThan(0);
    }
  });
});
