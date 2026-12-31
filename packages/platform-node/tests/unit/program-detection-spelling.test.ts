import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { skipOnWindows } from '@throng/core/testing';
import { NodeProgramDetection } from '../../src/program-detection.js';

/**
 * Layer: unit. A link can spell a project folder in a way the project itself does not: another letter case or Unicode
 * form on macOS, a short name or a substituted drive on Windows. The second kind is stood in for by `alias`, a folder the
 * system says is really `project`, since only Windows makes one.
 */
const alias = vi.hoisted(() => ({ from: '', to: '' }));
const real = (path: string): string => (alias.from !== '' && (path === alias.from || path.startsWith(`${alias.from}/`)) ? alias.to + path.slice(alias.from.length) : path);

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, realpathSync: (path: string) => fs.realpathSync(real(path)) };
});
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, realpath: (path: string) => fs.realpath(real(path)) };
});

describe.skipIf(skipOnWindows('uses /-rooted paths'))('a project folder under another spelling', () => {
  let root: string;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-spelling-')));
  });
  afterEach(() => {
    Object.assign(alias, { from: '', to: '' });
    rmSync(root, { recursive: true, force: true });
  });

  /** A link on the search path that goes through `spelled`, where another link leads out again. */
  function linkThrough(spelled: string): void {
    for (const dir of [spelled, 'elsewhere', 'links', 'installed']) mkdirSync(join(root, dir), { recursive: true });
    for (const dir of ['elsewhere', 'installed']) writeFileSync(join(root, dir, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
    symlinkSync('../elsewhere/probe', join(root, spelled, 'probe'));
    symlinkSync(join(root, spelled, 'probe'), join(root, 'links/probe'));
  }

  async function expectSkipped(os: 'darwin' | 'linux', project: string): Promise<void> {
    const detection = new NodeProgramDetection({ os, env: {}, searchPath: [join(root, 'links'), join(root, 'installed')] });
    const probe = { searchName: 'probe', candidates: [] };
    const skip = { launchDir: '', projectRoots: [join(root, project)] };
    expect(detection.detect(probe, skip)).toBe(join(root, 'installed/probe'));
    expect(await detection.detectAsync(probe, skip)).toBe(join(root, 'installed/probe'));
  }

  it.each([
    ['letter case', 'Project', 'project'],
    ['Unicode form', 'caf\u00e9', 'cafe\u0301'],
  ])('is skipped on macOS when a link spells it in another %s', async (_name, spelled, project) => {
    linkThrough(spelled);
    await expectSkipped('darwin', project);
  });

  it('is skipped when a link names it by another name the system has for it', async () => {
    linkThrough('PROJEC~1');
    mkdirSync(join(root, 'project'));
    // The same folder under both names holds the same link.
    symlinkSync('../elsewhere/probe', join(root, 'project/probe'));
    Object.assign(alias, { from: join(root, 'PROJEC~1'), to: join(root, 'project') });
    await expectSkipped('linux', 'project');
  });
});
