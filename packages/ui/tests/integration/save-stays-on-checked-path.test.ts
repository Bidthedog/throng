import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, type IProtectionCopy } from '@throng/core';
import { skipOnWindows } from '@throng/core/testing';
import { EditorService } from '../../src/main/editor-service.js';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { textFileRewrite } from '../../src/main/text-file-rewrite.js';

/**
 * A write lands where the confinement check looked, also when the file or its folder becomes a link after that check.
 *
 * Layer: integration — what a link does to an open and a rename is the filesystem's own answer. The change is made at a
 * fixed step of the save, so nothing here depends on timing.
 */
describe.skipIf(skipOnWindows('creating a link on Windows needs a privilege the account may not have'))('a write to a path that becomes a link after it was checked', () => {
  let base: string;
  let project: string;
  let outside: string;
  let file: string;
  /** Run at the start of the write, and when the save reads the protection of the file it replaces. */
  let atWrite: () => Promise<void>;
  let atCapture: () => Promise<void>;
  /** False: no copy can carry the file's protection, so the file is written where it is. */
  let carries: boolean;
  let fs: NodeFileSystem;

  class Swapped extends NodeFileSystem {
    override async writeBytes(...args: Parameters<NodeFileSystem['writeBytes']>): Promise<void> {
      await atWrite();
      await super.writeBytes(...args);
    }
  }

  beforeEach(async () => {
    base = realpathSync(await mkdtemp(join(tmpdir(), 'throng-checked-path-')));
    project = join(base, 'project');
    outside = join(base, 'outside');
    file = join(project, 'notes.txt');
    await mkdir(project);
    await mkdir(outside);
    await writeFile(file, 'inside');
    await writeFile(join(outside, 'notes.txt'), 'outside');
    atWrite = atCapture = () => Promise.resolve();
    carries = true;
    const protection: IProtectionCopy = {
      capture: async () => {
        await atCapture();
        return {} as never;
      },
      applyTo: () => Promise.resolve(carries),
    };
    fs = new Swapped(async () => {}, undefined, undefined, undefined, protection);
  });
  afterEach(() => rm(base, { recursive: true, force: true }));

  const linkFile = async (): Promise<void> => {
    await rm(file);
    await symlink(join(outside, 'notes.txt'), file);
  };
  const linkFolder = async (): Promise<void> => {
    await rename(project, join(base, 'moved'));
    await symlink(outside, project);
  };
  const save = () =>
    new EditorService(fs, () => DEFAULT_APP_SETTINGS).save({
      absPath: file,
      text: 'edited',
      encoding: 'utf8',
      hasBom: false,
      lineEnding: 'lf',
      ownerKind: 'project',
      ownerRoot: project,
      allProjectRoots: [project],
    });
  const outsideIsUntouched = async (): Promise<void> => {
    expect(await readFile(join(outside, 'notes.txt'), 'utf8')).toBe('outside');
    expect(await readdir(outside)).toEqual(['notes.txt']);
  };

  describe.each([
    ['staged and renamed', true],
    ['written in place', false],
  ])('%s', (_route, canCarry) => {
    beforeEach(() => {
      carries = canCarry;
    });

    it('saves to the checked file when nothing changes', async () => {
      expect(await save()).toMatchObject({ ok: true });
      expect(await readFile(file, 'utf8')).toBe('edited');
    });

    it.each([
      ['file', linkFile],
      ['folder', linkFolder],
    ])('refuses when its %s is a link by the time it writes', async (_what, swap) => {
      atWrite = swap;
      const saved = await save();
      await outsideIsUntouched();
      expect(saved).toMatchObject({ ok: false, reason: 'io' });
    });

    it.each([
      ['file', linkFile],
      ['folder', linkFolder],
    ])('writes nothing outside when its %s becomes a link during the write', async (_what, swap) => {
      atCapture = swap;
      await save();
      await outsideIsUntouched();
    });
  });

  it('rewrites a file nobody has open only at the path it checked', async () => {
    atWrite = linkFile;
    const allowed = { allowed: (path: string) => path === file, isOpen: () => false };
    const rewritten = await textFileRewrite(fs, file, allowed, () => ({ next: 'edited', value: null }));
    await outsideIsUntouched();
    expect(rewritten).toMatchObject({ kind: 'failed' });
  });
});
