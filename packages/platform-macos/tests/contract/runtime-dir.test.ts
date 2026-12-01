/**
 * 082 FR-031, SC-014 — on macOS too, an unusable preferred folder falls back to one only the user can reach, and the
 * message asks for nothing the user's account cannot do.
 *
 * Layer: contract — the folders are real ones in a real temp location. Runs on any POSIX host: the rule is the shared
 * helper's, and macOS's own part is its list of candidates.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runRuntimeDirContract, skipUnlessMacos } from '@throng/core/testing';
import { resolveIpcDirectory } from '@throng/platform-node';
import { MacosRuntimeDir, macosIpcDirectoryCandidates } from '../../src/macos-host.js';

describe.skipIf(skipUnlessMacos('the candidates are macOS\u2019s own list'))('the runtime folder on macOS', () => {
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'throng-rt-'));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('meets the shared RuntimeDir contract', () => {
    const blocker = join(base, 'blocked');
    writeFileSync(blocker, 'x');
    runRuntimeDirContract({
      working: () => new MacosRuntimeDir({ TMPDIR: join(base, 't') + '/' }, process.getuid?.(), join(base, 'h')),
      preferredUnusable: () => new MacosRuntimeDir({ TMPDIR: blocker + '/' }, process.getuid?.(), join(base, 'h')),
      isOwnerOnly: (dir) => (statSync(dir).mode & 0o077) === 0,
      exists: (dir) => statSync(dir, { throwIfNoEntry: false }) !== undefined,
    });
  });

  it('falls back to a user-only folder when the preferred one cannot be used', () => {
    const blocker = join(base, 'f');
    writeFileSync(blocker, 'x');
    const fallback = join(base, 'fallback');
    const dir = resolveIpcDirectory([join(blocker, 'throng'), fallback]);
    expect(dir).toBe(fallback);
    expect(statSync(dir).mode & 0o077).toBe(0);
  });

  it('lists the login temp folder first, then per-user places', () => {
    const list = macosIpcDirectoryCandidates({ TMPDIR: '/var/folders/ab/cd/T/' }, 501, '/Users/u');
    expect(list[0]).toBe('/var/folders/ab/cd/T/throng');
    expect(list).toContain('/tmp/throng-501');
    expect(list.length).toBeGreaterThan(2);
  });

  it('keeps every candidate short enough to bind a socket in', () => {
    const list = macosIpcDirectoryCandidates({ TMPDIR: '/var/folders/ab/cd/T/' }, 501, '/Users/u');
    expect(list.every((d) => Buffer.byteLength(d) + 22 <= 104)).toBe(true);
  });

  it('when no place works, asks the user for nothing they cannot do', () => {
    const blocker = join(base, 'f');
    writeFileSync(blocker, 'x');
    mkdirSync(join(base, 'unused'));
    expect(() => resolveIpcDirectory([join(blocker, 'a')])).toThrow(/^(?!.*\b(sudo|chmod|chown|remove|administrator|root)\b)/is);
  });
});
