/**
 * A project whose root is reached through a linked folder, with an editor open in it (082 FR-099 to FR-101, 027 / #161,
 * FR-096). macOS temporary folders are such a project: `/var` is a link to `/private/var`.
 *
 * Two things the editor's watches must leave as they were for any other project:
 * - the explorer still hears a file created in the project, and
 * - an editor whose folder was renamed away while nothing was mounted to hear it is not marked deleted (dirty) behind
 *   the view's back; the remount reports it unloadable and clean.
 *
 * Layer: integration — a real link, the real shared watcher and the real editor coordinator decide both answers.
 * The macOS watch is native and polls for its own folder going away, so the second case runs on that watch shape.
 */
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NodeFileWatcher, type NodeFileWatcherOptions } from '../../src/main/node-file-watcher.js';
import { SharedFileWatcher } from '../../src/main/shared-file-watcher.js';
import { ExplorerWatcher } from '../../src/main/explorer-watcher.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { EXTERNAL_DELETE_SETTLE_MS } from '../../src/main/external-delete-settle.js';

const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);

let base: string;
let recoveryDir: string;
/** The project root as the user chose it: through the link. */
let root: string;
let coord: EditorCoordinator;
let watcher: SharedFileWatcher;
let explorer: ExplorerWatcher;
let heard: string[];

function setUp(options: NodeFileWatcherOptions): void {
  watcher = new SharedFileWatcher(new NodeFileWatcher(20, options));
  coord = new EditorCoordinator(new EditorService(fs, () => DEFAULT_APP_SETTINGS), new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10,
    relaySync: () => {},
    persistUndoHistory: () => true,
    fileWatcher: watcher,
  });
  explorer = new ExplorerWatcher(watcher, (_evt, _root, relPaths) => heard.push(...(relPaths ?? ['?'])));
}

function meta(absPath: string): DocMeta {
  return {
    panelId: 'p1', windowId: 'w1', ownerKind: 'project', ownerProjectId: 'A', ownerRoot: root,
    allProjectRoots: [root], tabId: 't1', absPath, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

async function until(test: () => boolean, ms = 5000): Promise<boolean> {
  for (let waited = 0; waited < ms && !test(); waited += 25) await new Promise((r) => setTimeout(r, 25));
  return test();
}

/** The linked-ancestor walk is asynchronous; it has finished once a change of spelling would be heard. */
const walkSettles = (): Promise<void> => new Promise((r) => setTimeout(r, 200));

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'throng-linked-watch-')));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-linked-watch-rec-'));
  await mkdir(join(base, 'real', 'proj', 'src'), { recursive: true });
  await mkdir(join(base, 'real', 'proj', 'sub'));
  await writeFile(join(base, 'real', 'proj', 'src', 'code.txt'), 'ORIGINAL\n');
  await symlink(join(base, 'real'), join(base, 'link'));
  root = join(base, 'link', 'proj');
  heard = [];
});

afterEach(async () => {
  coord.destroy('p1');
  explorer.dispose();
  await rm(base, { recursive: true, force: true });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('a project reached through a linked folder, with an editor open in it', () => {
  it('the explorer still hears a file created in the project', async () => {
    setUp({});
    await coord.load(meta(join(root, 'src', 'code.txt')));
    await walkSettles();
    explorer.setRoot(root);
    await new Promise((r) => setTimeout(r, 200)); // the watch is armed before the change it must hear
    await writeFile(join(root, 'sub', 'New file.txt'), '');
    expect(await until(() => heard.includes('sub/New file.txt')), `heard: ${JSON.stringify(heard)}`).toBe(true);
  });

  it('an editor whose folder went while its project was closed stays clean (macOS watch shape)', async () => {
    setUp({ recursiveStrategy: 'native', guardRoot: true });
    explorer.setRoot(root);
    await coord.load(meta(join(root, 'src', 'code.txt')));
    await walkSettles();
    explorer.setRoot(null); // the project is closed: the editor's document stays, its view does not
    await rename(join(base, 'real', 'proj', 'src'), join(base, 'real', 'proj', 'src-moved'));
    await coord.verifyPath('p1'); // the view remounts and asks
    await new Promise((r) => setTimeout(r, EXTERNAL_DELETE_SETTLE_MS + 1000));
    const state = coord.getContent('p1');
    expect(state?.unloadable, 'the remount reports the path broken').toBe(true);
    expect(state?.dirty, 'the watch saw the folder go and marked the document deleted').toBe(false);
  });
});
