/**
 * 082 FR-110 — a quit loses no edit the recovery debounce was still waiting to write.
 *
 * Layer: unit — the coordinator's own timer and a temp folder; no window or watcher is involved.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { editDocument } from '../integration/helpers/edit-document.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

let root: string;
let recoveryDir: string;
let recovery: EditorRecovery;
let coord: EditorCoordinator;

function meta(panelId: string, absPath: string): DocMeta {
  return {
    panelId, windowId: 'w1', ownerKind: 'project', ownerProjectId: 'A', ownerRoot: root,
    allProjectRoots: [root], tabId: 't1', absPath, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-flush-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-flush-rec-'));
  recovery = new EditorRecovery(recoveryDir);
  // A debounce far longer than the test: only a flush can write the snapshot.
  coord = new EditorCoordinator(new EditorService(new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT), () => DEFAULT_APP_SETTINGS), recovery, {
    recoveryDebounceMs: 60_000,
    relaySync: () => {},
    persistUndoHistory: () => true,
  });
});
afterEach(async () => {
  coord.destroy('p1');
  coord.destroy('p2');
  await rm(root, { recursive: true, force: true });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('flushing recovery before the app exits', () => {
  it('writes the snapshot of every edited document now, and leaves none pending', async () => {
    const a = join(root, 'a.txt');
    const b = join(root, 'b.txt');
    await writeFile(a, 'a\n');
    await writeFile(b, 'b\n');
    await coord.load(meta('p1', a));
    await coord.load(meta('p2', b));
    editDocument(coord, meta('p1', a), 'edited a\n');
    editDocument(coord, meta('p2', b), 'edited b\n');
    expect(await recovery.read('p1')).toBeNull();

    await coord.flushRecovery();

    expect((await recovery.read('p1'))?.text).toBe('edited a\n');
    expect((await recovery.read('p2'))?.text).toBe('edited b\n');
  });

  it('resolves at once when nothing is waiting', async () => {
    await expect(coord.flushRecovery()).resolves.toBeUndefined();
  });
});
