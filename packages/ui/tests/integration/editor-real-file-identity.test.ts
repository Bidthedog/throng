import { mkdtemp, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NodeFileWatcher } from '../../src/main/node-file-watcher.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { watchStarted } from './helpers/watch-started.js';
import { editDocument } from './helpers/edit-document.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

// 082 FR-099 to FR-101: one real file is one document, whatever spelling reaches it.
// Layer: integration — real links on a real disk and a real folder watch decide the answer; no fake resolves them.

const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
type Sync = { panelId: string; reset?: { text?: string; dirty?: boolean }; externalChange?: boolean };

let root: string;
let recoveryDir: string;
let coord: EditorCoordinator;
let synced: Sync[];

function meta(panelId: string, absPath: string): DocMeta {
  return {
    panelId, windowId: 'w1', ownerKind: 'project', ownerProjectId: 'A', ownerRoot: root,
    allProjectRoots: [root], tabId: 't1', absPath, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

async function until<T>(get: () => T | undefined, ms = 4000): Promise<T | undefined> {
  for (let i = 0; i < ms / 25; i++) {
    const v = get();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  return get();
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-real-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-real-rec-'));
  synced = [];
  const service = new EditorService(fs, () => DEFAULT_APP_SETTINGS);
  coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10,
    relaySync: (_from, msg) => synced.push(msg),
    persistUndoHistory: () => true,
    fileWatcher: new NodeFileWatcher(20),
  });
});
afterEach(async () => {
  for (const id of ['p1', 'p2']) coord.destroy(id);
  await rm(root, { recursive: true, force: true });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('document identity follows the real file', () => {
  it('opens one document and focuses its editor from a linked spelling', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    const link = join(root, 'alias.txt');
    await writeFile(file, 'v1\n');
    await symlink(file, link);
    await coord.load(meta('p1', file));

    expect(coord.isOpen(link)).toBe(true);
    expect(coord.documentFor(link)).toEqual({ panelId: 'p1', windowId: 'w1' });
    expect(await coord.openInto(link)).toMatchObject({ action: 'focus', panelId: 'p1' });
  });

  it('answers the same from the real spelling when the link was opened first', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    const link = join(root, 'alias.txt');
    await writeFile(file, 'v1\n');
    await symlink(file, link);
    await coord.load(meta('p1', link));

    expect(coord.isOpen(file)).toBe(true);
    expect(await coord.openInto(file)).toMatchObject({ action: 'focus', panelId: 'p1' });
  });

  it('follows a link that is retargeted after it was asked about (082 FR-099, FR-100)', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    const other = join(root, 'real', 'other.txt');
    const link = join(root, 'alias.txt');
    await writeFile(file, 'v1\n');
    await writeFile(other, 'v1\n');
    await symlink(file, link);
    await coord.load(meta('p1', file));
    expect(coord.isOpen(link)).toBe(true);

    await rm(link);
    await symlink(other, link);

    expect(coord.isOpen(link)).toBe(false);
  });

  it('answers the same through a linked folder', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    await writeFile(file, 'v1\n');
    await symlink(join(root, 'real'), join(root, 'dir-alias'));
    await coord.load(meta('p1', file));

    expect(coord.isOpen(join(root, 'dir-alias', 'doc.txt'))).toBe(true);
  });

  it('keeps a dirty editor opened through a link and says the file changed when the real file is written', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    const link = join(root, 'alias.txt');
    await writeFile(file, 'v1\n');
    await symlink(file, link);
    await coord.load(meta('p1', link));
    editDocument(coord, meta('p1', link), 'typed by the user\n');
    await watchStarted();

    await writeFile(file, 'v2-external\n');
    const relay = await until(() => synced.find((m) => m.panelId === 'p1' && m.externalChange === true));

    expect(relay, 'the external change was not reported').toBeTruthy();
    expect(coord.getContent('p1')).toMatchObject({ text: 'typed by the user\n', dirty: true });
  });

  it('reaches a clean editor opened through a link when the real file is written', async () => {
    await mkdir(join(root, 'real'));
    const file = join(root, 'real', 'doc.txt');
    const link = join(root, 'alias.txt');
    await writeFile(file, 'v1\n');
    await symlink(file, link);
    await coord.load(meta('p1', link));
    await watchStarted();

    await writeFile(file, 'v2-external\n');
    const relay = await until(() => synced.find((m) => m.panelId === 'p1' && m.reset?.text === 'v2-external\n'));
    expect(relay).toBeTruthy();
    expect(coord.getContent('p1')).toMatchObject({ text: 'v2-external\n', dirty: false });
  });
});
