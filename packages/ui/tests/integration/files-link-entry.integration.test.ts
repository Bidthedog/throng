/**
 * #889 — a link inside the project is an entry of the project wherever it points. Delete, rename and move act on the
 * link itself, so a link to a folder outside the root, or one whose target is gone, can be deleted, renamed and moved,
 * and the folder it points at is never touched. Reading through the link (listing it) stays confined.
 *
 * Layer: integration — the links and their targets are real entries in a real temp tree, driven through the shipping
 * `NodeFileSystem`; only a real filesystem shows whether an operation followed the link. Every test mutates the tree,
 * so each gets its own.
 */
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { FilesService } from '../../src/main/files-service.js';
import { NodeFileSystem } from '../../src/main/node-file-system.js';

const shell = {
  revealInFileManager: async () => {},
  openFolder: async () => {},
  openExternal: async () => {},
} as unknown as ConstructorParameters<typeof FilesService>[1];

let base: string;
let root: string;
let outside: string;
let trashed: string[];
let svc: FilesService;

/** Is `path` still a link (not followed, not replaced by what it pointed at)? */
const isLink = async (path: string): Promise<boolean> => (await lstat(path)).isSymbolicLink();

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'throng-link-entry-')));
  root = join(base, 'project');
  outside = join(base, 'outside');
  await mkdir(join(root, 'sub'), { recursive: true });
  await mkdir(outside);
  await writeFile(join(outside, 'keep.txt'), 'outside content');
  // A junction on Windows needs no privilege; elsewhere the type is ignored and this is an ordinary symlink.
  await symlink(outside, join(root, 'outside-link'), 'junction');
  await symlink('missing-target', join(root, 'dangling-link'));
  trashed = [];
  const fs = new NodeFileSystem(async (p) => {
    trashed.push(p);
  }, undefined, undefined, undefined, NOTHING_TO_PROTECT);
  svc = new FilesService(fs, shell);
  svc.setRoot(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const outsideIsUntouched = async (): Promise<void> => {
  expect(await readdir(outside)).toEqual(['keep.txt']);
  expect(await readFile(join(outside, 'keep.txt'), 'utf8')).toBe('outside content');
};

describe('deleting a link inside the project (#889)', () => {
  it('permanently deletes a link that points outside the project, and leaves the folder it points at whole', async () => {
    expect(await svc.delete(['outside-link'], 'permanent')).toEqual({ ok: true });
    expect(await readdir(root)).not.toContain('outside-link');
    await outsideIsUntouched();
  });

  it('sends the link itself to the bin, not its target', async () => {
    expect(await svc.delete(['outside-link'], 'recycle')).toEqual({ ok: true });
    expect(trashed).toEqual([join(root, 'outside-link')]);
    await outsideIsUntouched();
  });

  it('deletes a link whose target no longer exists', async () => {
    expect(await svc.delete(['dangling-link'], 'permanent')).toEqual({ ok: true });
    expect(await readdir(root)).not.toContain('dangling-link');
  });
});

describe('renaming a link inside the project (#889)', () => {
  it('renames a link that points outside the project, which still points there', async () => {
    expect(await svc.rename('outside-link', 'renamed-link')).toEqual({ ok: true });
    expect(await isLink(join(root, 'renamed-link'))).toBe(true);
    expect(await realpath(join(root, 'renamed-link'))).toBe(outside);
    await outsideIsUntouched();
  });

  it('renames a link whose target no longer exists', async () => {
    expect(await svc.rename('dangling-link', 'still-dangling')).toEqual({ ok: true });
    expect(await isLink(join(root, 'still-dangling'))).toBe(true);
    expect(await readdir(root)).not.toContain('dangling-link');
  });
});

describe('moving a link inside the project (#889)', () => {
  it('moves a link that points outside the project into another folder, as the link', async () => {
    expect(await svc.move(['outside-link'], 'sub')).toEqual({ ok: true });
    expect(await isLink(join(root, 'sub', 'outside-link'))).toBe(true);
    expect(await realpath(join(root, 'sub', 'outside-link'))).toBe(outside);
    await outsideIsUntouched();
  });

  it('moves a link whose target no longer exists', async () => {
    expect(await svc.move(['dangling-link'], 'sub')).toEqual({ ok: true });
    expect(await isLink(join(root, 'sub', 'dangling-link'))).toBe(true);
  });
});

describe('what stays confined (#889)', () => {
  it('still refuses to list what a link outside the project points at', async () => {
    expect(await svc.list('outside-link')).toEqual({ error: 'Target is outside the project root.' });
  });

  it('still refuses to move an item into a link that points outside the project', async () => {
    await writeFile(join(root, 'f.txt'), 'f');
    expect(await svc.move(['f.txt'], 'outside-link')).toEqual({ error: 'Target is outside the project root.' });
    await outsideIsUntouched();
  });

  it('reports a link outside the project as present for undo, since the link itself is inside', async () => {
    expect(await svc.existsInProject('outside-link')).toBe(true);
    expect(await svc.existsInProject('dangling-link')).toBe(true);
  });
});
