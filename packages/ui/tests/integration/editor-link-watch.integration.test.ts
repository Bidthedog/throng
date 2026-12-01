import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NodeFileWatcher } from '../../src/main/node-file-watcher.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta, type EditorSyncMsg } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { makeRealFileKey, type RealFileKey } from '../../src/main/real-file-key.js';
import { editDocument } from './helpers/edit-document.js';
import { watchStarted } from './helpers/watch-started.js';

/**
 * What the editor remembers about a document's file follows the document: a move lets go of the path it was
 * remembered under, and a link that now leads elsewhere makes the document follow the file it leads to
 * (082 FR-099, FR-100).
 *
 * Layer: integration — real links, a real folder watch and the real coordinator.
 */
const posix = process.platform !== 'win32';
const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);

let root: string;
let recoveryDir: string;
let coord: EditorCoordinator;
let synced: EditorSyncMsg[];
let pinned: string[];
let released: string[];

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
  root = await mkdtemp(join(tmpdir(), 'throng-linkwatch-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-linkwatch-rec-'));
  synced = [];
  pinned = [];
  released = [];
  const inner = makeRealFileKey();
  const fileKey = Object.assign((p: string) => inner(p), {
    forget: (p: string) => inner.forget(p),
    pin: (p: string) => {
      pinned.push(p);
      inner.pin(p);
    },
    release: (p: string) => {
      released.push(p);
      inner.release(p);
    },
  }) as RealFileKey;
  coord = new EditorCoordinator(new EditorService(fs, () => DEFAULT_APP_SETTINGS), new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10,
    relaySync: (_from, msg) => synced.push(msg),
    persistUndoHistory: () => true,
    fileWatcher: new NodeFileWatcher(20),
    fileKey,
  });
});
afterEach(async () => {
  coord.destroy('p1');
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('a document whose file is moved', () => {
  it('lets go of the path it was remembered under and remembers the new one', async () => {
    await mkdir(join(root, 'dest'));
    const from = join(root, 'note.txt');
    const to = join(root, 'dest', 'note.txt');
    await writeFile(from, 'v1\n');
    await coord.load(meta('p1', from));
    await watchStarted();

    coord.beginMove([from]);
    await rename(from, to);
    coord.markMoved([{ from, to }]);

    expect(released).toContain(from);
    expect(released).not.toContain(to);
    expect(pinned).toContain(to);
  });
});

describe.skipIf(!posix)('a document opened through a link that is retargeted', () => {
  async function arrange(): Promise<{ link: string; first: string; second: string }> {
    await mkdir(join(root, 'real'));
    const first = join(root, 'real', 'first.txt');
    const second = join(root, 'real', 'second.txt');
    const link = join(root, 'alias.txt');
    await writeFile(first, 'first\n');
    await writeFile(second, 'second\n');
    await symlink(first, link);
    await coord.load(meta('p1', link));
    await watchStarted();
    return { link, first, second };
  }

  it('reloads a clean document from the file the link now names', async () => {
    const { link, second } = await arrange();

    await rm(link);
    await symlink(second, link);

    const reloaded = await until(() => (coord.getContent('p1')?.text === 'second\n' ? true : undefined));
    expect(reloaded, 'the document kept the old file').toBe(true);
  });

  it('warns about a dirty document and keeps its text', async () => {
    const { link, second } = await arrange();
    editDocument(coord, meta('p1', link), 'my edit\n');

    await rm(link);
    await symlink(second, link);

    const warned = await until(() => synced.find((m) => m.panelId === 'p1' && m.externalChange === true));
    expect(warned, 'no warning that the file changed').toBeTruthy();
    expect(coord.getContent('p1')).toMatchObject({ text: 'my edit\n', dirty: true });
  });
});

describe.skipIf(!posix)('a document opened through a linked folder that is retargeted', () => {
  it('reloads a clean document from the file the linked folder now leads to (082 FR-099, FR-100)', async () => {
    for (const name of ['real1', 'real2']) {
      await mkdir(join(root, name, 'sub'), { recursive: true });
      await writeFile(join(root, name, 'sub', 'doc.txt'), `${name}\n`);
    }
    const dirLink = join(root, 'linkdir');
    await symlink(join(root, 'real1'), dirLink);
    await coord.load(meta('p1', join(dirLink, 'sub', 'doc.txt')));
    await watchStarted();

    await rm(dirLink);
    await symlink(join(root, 'real2'), dirLink);

    const reloaded = await until(() => (coord.getContent('p1')?.text === 'real2\n' ? true : undefined));
    expect(reloaded, 'the document kept the old file').toBe(true);
  });
});
