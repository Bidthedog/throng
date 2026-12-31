import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, type IProtectionCopy } from '@throng/core';
import { writeInPlace } from '../../src/main/atomic-file-replace.js';
import { FileConfigStore } from '../../src/main/config-store.js';
import { EditorCoordinator, type DocMeta, type EditorSyncMsg } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { EditorService } from '../../src/main/editor-service.js';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { editDocument } from './helpers/edit-document.js';

/**
 * Layer: integration, on a real file. Only the room on the disk is stood in for: a write takes part of what it is given and
 * says so without failing, and the one after the last of the room is refused, as the system does it.
 *
 * `largest` is a full disk: a file keeps the room it has and cannot grow past it. `room` is all that can be written, as on
 * a share that drops: once it is used up, nothing can be put back either.
 */
const disk = vi.hoisted(() => ({ atOnce: Infinity, room: Infinity, largest: Infinity }));

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args);
      const write = handle.write.bind(handle) as (data: Uint8Array, offset: number, length: number, position: number) => Promise<{ bytesWritten: number }>;
      const limited = async (data: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesWritten: number }> => {
        const free = Math.min(disk.room, disk.largest - position);
        if (free <= 0) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
        const taken = await write(data, offset, Math.min(length, disk.atOnce, free), position);
        disk.room -= taken.bytesWritten;
        return taken;
      };
      return Object.assign(handle, { write: limited });
    },
  };
});

const text = Buffer.from(Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'));
let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'throng-in-place-'));
  file = join(dir, 'file');
  await writeFile(file, 'old text');
});
afterEach(async () => {
  Object.assign(disk, { atOnce: Infinity, room: Infinity, largest: Infinity });
  await rm(dir, { recursive: true, force: true });
});

it('writes the whole text when the system takes it in parts', async () => {
  disk.atOnce = 1_000;
  await writeInPlace(file, text);
  expect((await readFile(file)).equals(text)).toBe(true);
});

it('fails when the disk has no room for all of the text', async () => {
  disk.room = 1_000;
  await expect(writeInPlace(file, text)).rejects.toMatchObject({ code: 'ENOSPC' });
});

it('leaves the file as it was when the disk has no room for the new text', async () => {
  disk.largest = 1_000;
  await expect(writeInPlace(file, text)).rejects.toMatchObject({ code: 'ENOSPC' });
  expect(await readFile(file, 'utf8')).toBe('old text');
});

/** A protection no copy can carry, so every save of a file that exists is written in place. */
const IN_PLACE_ONLY: IProtectionCopy = { capture: () => Promise.resolve({} as never), applyTo: () => Promise.resolve(false) };

it('puts every file of a settings write back when one of them does not fit', async () => {
  const store = new FileConfigStore(dir, IN_PLACE_ONLY);
  const other = join(dir, 'other');
  await writeFile(other, 'other text');
  disk.largest = 1_000;
  const result = await store.writeFilesAtomic([
    { path: other, content: 'new' },
    { path: file, content: text.toString() },
  ]);
  expect(result).toMatchObject({ ok: false, failedPath: file });
  expect(await readFile(other, 'utf8')).toBe('other text');
  expect(await readFile(file, 'utf8')).toBe('old text');
});

it('says which settings file it could not put back', async () => {
  const store = new FileConfigStore(dir, IN_PLACE_ONLY);
  const settings = store.pathOf({ kind: 'settings' });
  await writeFile(settings, 'old text');
  const value = { text: text.toString() };
  disk.largest = 1_000;
  expect(await store.write({ kind: 'settings' }, value)).not.toHaveProperty('partWritten');
  disk.room = 1_000;
  expect(await store.write({ kind: 'settings' }, value)).toMatchObject({ ok: false, partWritten: true });

  disk.room = 1_000;
  const result = await store.writeFilesAtomic([{ path: settings, content: FileConfigStore.serialize(value) }]);
  expect(result).toMatchObject({ ok: false, partWritten: settings });
});

it('says which file of a settings write it could not put back when a later one failed', async () => {
  const other = join(dir, 'other');
  await writeFile(other, 'other text');
  // The second file goes once both are ready to be written, so its write fails without touching anything.
  const goes: IProtectionCopy = { ...IN_PLACE_ONLY, applyTo: (tmp) => (tmp.includes('other') ? Promise.resolve() : rm(file)).then(() => false) };
  const store = new FileConfigStore(dir, goes);
  // Room for the first file's new text, and then for only part of its old one.
  disk.room = 5;
  const result = await store.writeFilesAtomic([
    { path: other, content: 'new' },
    { path: file, content: text.toString() },
  ]);
  expect(await readFile(other, 'utf8')).not.toBe('other text');
  expect(result).toMatchObject({ ok: false, failedPath: file, partWritten: other });
});

describe('an editor whose save in place fails part-way', () => {
  let recoveryDir: string;
  let synced: EditorSyncMsg[];
  let coord: EditorCoordinator;
  let service: EditorService;
  let folderChanged: () => void;
  let meta: DocMeta;
  const notices = (): EditorSyncMsg[] => synced.filter((msg) => msg.externalChange === true);
  /** The folder watch fires, and the read it starts has been acted on. */
  const folderRead = async (): Promise<void> => {
    const load = vi.spyOn(service, 'load');
    folderChanged();
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await load.mock.results[0]?.value;
    await new Promise((resolve) => setImmediate(resolve));
    load.mockRestore();
  };
  /** The file cannot be reached for a while, as when a share drops. */
  const goesAwayAndComesBack = async (): Promise<void> => {
    await rename(file, `${file}.away`);
    await coord.verifyPath('p1');
    await rename(`${file}.away`, file);
    await coord.verifyPath('p1');
  };
  beforeEach(async () => {
    recoveryDir = await mkdtemp(join(tmpdir(), 'throng-in-place-rec-'));
    synced = [];
    const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, IN_PLACE_ONLY);
    service = new EditorService(fs, () => DEFAULT_APP_SETTINGS);
    coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
      recoveryDebounceMs: 10,
      relaySync: (_from, msg) => synced.push(msg),
      persistUndoHistory: () => true,
      fileWatcher: {
        watch: (_folder, onChange) => {
          folderChanged = () => onChange(file);
          return { dispose: () => undefined };
        },
      },
    });
    meta = {
      panelId: 'p1',
      windowId: 'w1',
      ownerKind: 'project',
      ownerProjectId: 'A',
      ownerRoot: dir,
      allProjectRoots: [dir],
      tabId: 't1',
      absPath: file,
      encoding: 'utf8',
      hasBom: false,
      lineEnding: 'lf',
    };
    await coord.load(meta);
    editDocument(coord, meta, text.toString());
  });
  afterEach(async () => {
    coord.destroy('p1');
    await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  it('is clean after an undo, because the file still holds that text', async () => {
    disk.largest = 1_000;
    expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: false, reason: 'io' });
    coord.undo('p1', 'view-1');
    expect(coord.getContent('p1')).toMatchObject({ text: 'old text', dirty: false });
    expect(await readFile(file, 'utf8')).toBe('old text');
  });

  it('stays unsaved after an undo when the file could not be put back', async () => {
    disk.room = 1_000;
    expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: false, reason: 'io' });
    coord.undo('p1', 'view-1');
    expect(await readFile(file, 'utf8')).not.toBe('old text');
    expect(coord.getContent('p1')).toMatchObject({ text: 'old text', dirty: true });
  });

  it('does not report the file it could not put back as changed by something else', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    const load = vi.spyOn(service, 'load');
    folderChanged();
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await load.mock.results[0]?.value;
    await new Promise((resolve) => setImmediate(resolve)); // what the read led to has run
    expect(synced.filter((msg) => msg.externalChange === true)).toEqual([]);
  });

  it('reports a later change that something else made to that file', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    const load = vi.spyOn(service, 'load');
    folderChanged();
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await load.mock.results[0]?.value;
    disk.room = Infinity;
    await writeFile(file, 'repaired by something else');
    folderChanged();
    await vi.waitFor(() => expect(synced.filter((msg) => msg.externalChange === true)).toHaveLength(1));
    expect(coord.getContent('p1')).toMatchObject({ text: text.toString(), dirty: true });
  });

  it('keeps the unsaved text and its undo when the file goes away and comes back', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    await rename(file, `${file}.away`);
    await coord.verifyPath('p1');
    await rename(`${file}.away`, file);
    await coord.verifyPath('p1');
    expect(coord.getContent('p1')).toMatchObject({ text: text.toString(), dirty: true });
    coord.undo('p1', 'view-1');
    expect(coord.getContent('p1')).toMatchObject({ text: 'old text', dirty: true });
  });

  it('stays unsaved after an undo when Save As named its own file another way', async () => {
    disk.room = 1_000;
    expect(await coord.save({ panelId: 'p1', absPath: join(dir, '.') + '/./file' })).toMatchObject({ ok: false, reason: 'io' });
    coord.undo('p1', 'view-1');
    expect(coord.getContent('p1')).toMatchObject({ text: 'old text', dirty: true });
  });

  it('reports a later change also when an earlier one had been reported before the save', async () => {
    await writeFile(file, 'changed by something else');
    await folderRead();
    expect(notices()).toHaveLength(1);
    disk.room = 1_000;
    expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: false, partWritten: true });
    await folderRead();
    disk.room = Infinity;
    await writeFile(file, 'repaired by something else');
    await folderRead();
    expect(notices()).toHaveLength(2);
  });

  it('does not report a file that comes back holding what the save left', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    await goesAwayAndComesBack();
    await goesAwayAndComesBack();
    expect(notices()).toEqual([]);
  });

  it('reports a file that comes back holding what something else wrote', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    await folderRead();
    disk.room = Infinity;
    await writeFile(file, 'repaired by something else');
    await goesAwayAndComesBack();
    expect(notices()).toHaveLength(1);
  });

  describe.each([
    ['ASCII, of a Windows-1252 text', 'windows1252', Buffer.from('caf\xe9', 'latin1'), `${'x'.repeat(40)}caf\u00e9`, 20],
    ['cut inside a character, of a UTF-8 text', 'utf8', Buffer.from('\u65e5'), '\u65e5'.repeat(20), 20],
  ])('a file left holding only %s', (_what, encoding, held, edited, room) => {
    beforeEach(async () => {
      await writeFile(file, held);
      await coord.reload('p1');
      expect(coord.getContent('p1')).toMatchObject({ encoding });
      editDocument(coord, meta, edited);
      disk.room = room;
      expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: false, partWritten: true });
      disk.room = Infinity;
    });

    it.each([
      ['it goes away and comes back', goesAwayAndComesBack],
      [
        'its delete is undone',
        async () => {
          coord.markDeleted([file]);
          await coord.markRestored([file]);
        },
      ],
    ])('is saved whole in its own encoding after %s', async (_how, returns) => {
      await returns();
      expect(coord.getContent('p1')).toMatchObject({ encoding, text: edited });
      expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: true, encoding });
      expect(await readFile(file)).toEqual(Buffer.from(edited, encoding === 'utf8' ? 'utf8' : 'latin1'));
    });
  });

  it('follows its file again when a restore brings back all of the text', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    disk.room = Infinity;
    coord.markDeleted([file]);
    await writeFile(file, text);
    await coord.markRestored([file]);
    expect(coord.getContent('p1')).toMatchObject({ dirty: false });
    await writeFile(file, 'changed by something else');
    await folderRead();
    expect(coord.getContent('p1')).toMatchObject({ text: 'changed by something else', dirty: false });
  });

  it('is named by Save All as left part-written', async () => {
    disk.room = 1_000;
    const result = await coord.saveAll('all', { activeTabId: null, activeProjectId: null });
    expect(result.failed).toEqual([{ panelId: 'p1', reason: 'io', partWritten: true }]);
  });

  it('reverts to the last saved text, and stays unsaved until a save lands', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    await coord.save({ panelId: 'p1' });
    expect(await coord.revert('p1')).toBe(true);
    expect(coord.getContent('p1')).toMatchObject({ text: 'old text', dirty: true });
    disk.room = Infinity;
    expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: true });
    expect(await readFile(file, 'utf8')).toBe('old text');
    expect(coord.getContent('p1')).toMatchObject({ dirty: false });
  });

  it('reverts to what something else wrote, once that was reported', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    await folderRead();
    disk.room = Infinity;
    await writeFile(file, 'repaired by something else');
    await folderRead();
    expect(notices()).toHaveLength(1);
    expect(await coord.revert('p1')).toBe(true);
    expect(coord.getContent('p1')).toMatchObject({ text: 'repaired by something else', dirty: false });
  });

  it('reverts to what something else wrote while the editor had unsaved edits and no save had failed', async () => {
    await writeFile(file, 'changed by something else');
    await folderRead();
    expect(await coord.revert('p1')).toBe(true);
    expect(coord.getContent('p1')).toMatchObject({ text: 'changed by something else', dirty: false });
  });

  it('is an ordinary document again once it has been saved', async () => {
    disk.room = 1_000;
    await coord.save({ panelId: 'p1' });
    disk.room = Infinity;
    expect(await coord.save({ panelId: 'p1' })).toMatchObject({ ok: true });
    expect(coord.getContent('p1')).toMatchObject({ dirty: false });
    await writeFile(file, 'changed outside');
    folderChanged();
    await vi.waitFor(() => expect(coord.getContent('p1')).toMatchObject({ text: 'changed outside', dirty: false }));
  });
});
