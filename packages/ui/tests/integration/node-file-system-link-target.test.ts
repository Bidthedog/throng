/**
 * #803 — listing a folder gives each symbolic link (or junction) the path it points to, for the File Explorer's
 * popover: the fully resolved target, or the link's stored text when the target is missing. Layer: integration — a real
 * temp folder holding real links, read through the shipping `NodeFileSystem`.
 */
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileSystem } from '../../src/main/node-file-system.js';

let root: string;
let outside: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'throng-link-target-')));
  outside = await realpath(await mkdtemp(join(tmpdir(), 'throng-link-outside-')));
  await writeFile(join(outside, 'real.txt'), 'x\n');
  await mkdir(join(outside, 'real-dir'));
  await writeFile(join(root, 'plain.txt'), 'y\n');
  await symlink(join(outside, 'real.txt'), join(root, 'file-link'));
  // A junction on Windows: the folder link a user without the symlink privilege makes, and the one throng meets most.
  await symlink(join(outside, 'real-dir'), join(root, 'dir-link'), process.platform === 'win32' ? 'junction' : 'dir');
  await symlink(join(outside, 'gone.txt'), join(root, 'broken-link'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe('a listed link names its target (#803)', () => {
  it('gives a link to a file and a link to a folder their resolved paths, and a plain file none', async () => {
    const entries = await new NodeFileSystem().list(root);
    const by = Object.fromEntries(entries.map((e) => [e.name, e]));
    expect(by['file-link'].linkTarget).toBe(join(outside, 'real.txt'));
    expect(by['dir-link'].linkTarget).toBe(join(outside, 'real-dir'));
    expect(by['plain.txt'].linkTarget).toBeUndefined();
    // Read, never followed: the linked folder still offers no children to expand into (FR-037).
    expect(by['dir-link'].hasChildren).toBe(false);
  });

  it('gives a broken link the target text it stores', async () => {
    const entries = await new NodeFileSystem().list(root);
    expect(entries.find((e) => e.name === 'broken-link')?.linkTarget).toBe(join(outside, 'gone.txt'));
  });
});
