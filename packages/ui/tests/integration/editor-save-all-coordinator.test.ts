/**
 * 082 FR-107, FR-108 — the coordinator's Save All writes every dirty pathed document in its scope, whichever window
 * or tab holds it and whether or not anything is showing it (a hidden tab, Focus Mode), and names what it passed by.
 *
 * Layer: integration — real files on disk through the real coordinator; the writes are the claim.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { editDocument } from './helpers/edit-document.js';

let root: string;
let recoveryDir: string;
let coord: EditorCoordinator;
const files: Record<string, string> = {};

function meta(panelId: string, windowId: string, tabId: string, project: string, absPath: string | null): DocMeta {
  return {
    panelId, windowId, ownerKind: 'project', ownerProjectId: project, ownerRoot: root,
    allProjectRoots: [root], tabId, absPath, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

const metas: Record<string, DocMeta> = {};
let autoSaveOn = false;

async function open(panelId: string, windowId: string, tabId: string, project: string): Promise<void> {
  const path = join(root, `${panelId}.txt`);
  await writeFile(path, 'old\n');
  files[panelId] = path;
  metas[panelId] = meta(panelId, windowId, tabId, project, path);
  await coord.load(metas[panelId]);
  editDocument(coord, metas[panelId], `new ${panelId}\n`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-saveall-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-saveall-rec-'));
  coord = new EditorCoordinator(
    new EditorService(new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT), () => DEFAULT_APP_SETTINGS),
    new EditorRecovery(recoveryDir),
    { relaySync: () => {}, persistUndoHistory: () => true, autoSaveEnabled: () => autoSaveOn },
  );
  // main window tab 1 (shown), main window tab 2 (not shown), another window's tab, another project.
  await open('shown', 'w1', 't1', 'A');
  await open('hiddenTab', 'w1', 't2', 'A');
  await open('otherWindow', 'w2', 't9', 'A');
  await open('otherProject', 'w1', 't3', 'B');
});
afterEach(async () => {
  for (const id of [...Object.keys(metas), 'untitled']) coord.destroy(id);
  await rm(root, { recursive: true, force: true });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const onDisk = async (id: string): Promise<string> => readFile(files[id]!, 'utf8');

describe('a window closing with auto-save on (FR-109)', () => {
  it('writes the dirty documents that window holds, and only that window’s, without being asked by the view', async () => {
    autoSaveOn = true;

    await coord.flushAutoSaveFor('w2');

    expect(await onDisk('otherWindow')).toBe('new otherWindow\n');
    expect(await onDisk('shown')).toBe('old\n');
  });

  it('does not re-create a file deleted while its editor was open (#883)', async () => {
    autoSaveOn = true;
    const path = join(root, 'deleted.txt');
    await writeFile(path, 'kept in the editor\n');
    files.deleted = path;
    metas.deleted = meta('deleted', 'w2', 't9', 'A', path);
    await coord.load(metas.deleted);
    await rm(path);
    coord.markDeleted([path]);
    expect(coord.getContent('deleted')).toMatchObject({ fileMissing: true, dirty: true });

    await coord.flushAutoSaveFor('w2');

    expect(existsSync(path)).toBe(false);
    expect(await onDisk('otherWindow')).toBe('new otherWindow\n');
  });

  it('does not write remembered text to a path that could not be read at launch (#883)', async () => {
    autoSaveOn = true;
    const path = join(root, 'never-read.txt');
    files.neverRead = path;
    metas.neverRead = meta('neverRead', 'w2', 't9', 'A', path);
    coord.register(metas.neverRead, '', { unloadable: true });
    await coord.restoreRecovered('neverRead', 'text from the recovery snapshot\n');
    expect(coord.getContent('neverRead')).toMatchObject({ dirty: true });

    await coord.flushAutoSaveFor('w2');

    expect(existsSync(path)).toBe(false);
  });

  it('writes nothing when auto-save is off', async () => {
    autoSaveOn = false;

    await coord.flushAutoSaveFor('w2');

    expect(await onDisk('otherWindow')).toBe('old\n');
  });
});

describe('Save All by scope', () => {
  it('"all" saves every dirty document: shown, in a hidden tab, in another window, in another project', async () => {
    const result = await coord.saveAll('all', { activeTabId: 't1', activeProjectId: 'A' });

    expect(result.saved.sort()).toEqual(['hiddenTab', 'otherProject', 'otherWindow', 'shown']);
    expect(await onDisk('hiddenTab')).toBe('new hiddenTab\n');
    expect(await onDisk('otherWindow')).toBe('new otherWindow\n');
  });

  it('"project" saves the project’s documents wherever they are shown, and leaves another project’s alone', async () => {
    const result = await coord.saveAll('project', { activeTabId: 't1', activeProjectId: 'A' });

    expect(result.saved.sort()).toEqual(['hiddenTab', 'otherWindow', 'shown']);
    expect(await onDisk('otherProject')).toBe('old\n');
  });

  it('"tab" saves the active tab’s documents only', async () => {
    const result = await coord.saveAll('tab', { activeTabId: 't1', activeProjectId: 'A' });

    expect(result.saved).toEqual(['shown']);
    expect(await onDisk('hiddenTab')).toBe('old\n');
  });

  it('names a document it passed by because it has no file yet, and one it could not write', async () => {
    const untitled = meta('untitled', 'w1', 't1', 'A', null);
    coord.register(untitled, '');
    editDocument(coord, untitled, 'draft\n');
    await rm(root, { recursive: true, force: true }); // every write now fails: the folder is gone

    const result = await coord.saveAll('all', { activeTabId: 't1', activeProjectId: 'A' });

    expect(result.skippedUnpathed).toEqual(['untitled']);
    expect(result.names.untitled).toBe('Untitled');
    expect(result.failed.map((f) => f.panelId).sort()).toEqual(['hiddenTab', 'otherProject', 'otherWindow', 'shown']);
    expect(result.names.shown).toBe('shown.txt');
  });
});
