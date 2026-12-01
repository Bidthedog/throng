/**
 * 082 FR-010, SC-004 — a remembered directory outside the project starts the terminal at the project root, without the
 * filesystem being asked about it and without a vanished-folder notice; a vanished folder inside the project still reports.
 *
 * Layer: unit — the start-directory rule over an injected existence probe.
 */
import { describe, expect, it } from 'vitest';
import { fallbackToReport, inRootSpelling, resolveStartDirectory } from '@throng/core';

const ROOT = '/work/project';

function probe(present: string[] = []) {
  const asked: string[] = [];
  return { asked, exists: (p: string) => (asked.push(p), present.includes(p)) };
}

describe('a remembered directory outside the project', () => {
  it.each(['/elsewhere/dir', '/work/project-other/x', '/work', '/work/project/../other'])('starts at the root with no stat and no notice: %s', (outside) => {
    const p = probe();
    const cwd = resolveStartDirectory(ROOT, outside, p.exists);
    expect(cwd).toBe(ROOT);
    expect(fallbackToReport(outside, cwd, p.exists, ROOT)).toBeUndefined();
    expect(p.asked).toEqual([]);
  });

  it('is the same on a Windows share', () => {
    const p = probe();
    const root = 'C:/proj';
    const remembered = '//server/share/dir';
    const cwd = resolveStartDirectory(root, remembered, p.exists);
    expect(cwd).toBe(root);
    expect(fallbackToReport(remembered, cwd, p.exists, root)).toBeUndefined();
    expect(p.asked).toEqual([]);
  });
});

describe('a remembered directory in the real spelling of the root', () => {
  const REAL = '/private/work/project';
  it.each([
    [`${REAL}/src`, `${ROOT}/src`],
    [REAL, ROOT],
    [`${REAL}/`, ROOT],
    [`${ROOT}/src`, `${ROOT}/src`],
    ['/private/work/project-other/x', '/private/work/project-other/x'],
    ['/elsewhere', '/elsewhere'],
  ])('%s is asked for as %s', (remembered, expected) => {
    expect(inRootSpelling(remembered, ROOT, REAL)).toBe(expected);
  });

  it('is left alone when the root has no other spelling, or none could be read', () => {
    expect(inRootSpelling(`${REAL}/src`, ROOT, ROOT)).toBe(`${REAL}/src`);
    expect(inRootSpelling(`${REAL}/src`, ROOT, undefined)).toBe(`${REAL}/src`);
    expect(inRootSpelling(undefined, ROOT, REAL)).toBeUndefined();
  });

  it('keeps a Windows root in its own separators', () => {
    expect(inRootSpelling('D:\\real\\proj\\src', 'C:\\link\\proj', 'D:\\real\\proj')).toBe('C:\\link\\proj\\src');
  });
});

describe('a remembered directory inside the project', () => {
  it('is used when it exists', () => {
    const inside = `${ROOT}/src`;
    expect(resolveStartDirectory(ROOT, inside, probe([inside]).exists)).toBe(inside);
  });

  it('falls back to the root and is reported when it has vanished', () => {
    const inside = `${ROOT}/gone`;
    const p = probe();
    const cwd = resolveStartDirectory(ROOT, inside, p.exists);
    expect(cwd).toBe(ROOT);
    expect(fallbackToReport(inside, cwd, p.exists, ROOT)).toBe(inside);
  });
});
