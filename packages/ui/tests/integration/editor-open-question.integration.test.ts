/**
 * Asking main whether a file would open is not opening it.
 *
 * `throng:editor:openInto` answers the one-buffer question (`focus` / `open` / `refuse`), and on `focus`
 * it raises the window and panel that already hold the file (006 FR-011a). That is right for an open.
 * It was wrong for #719's question: the File Explorer's right-click menu and the Link menu ask the same
 * channel whether the editor refuses a file as binary, so right-clicking a file that an editor in a
 * BACKGROUND tab holds switched to that tab. Since 045's one-popup rule a tab switch also closes the
 * open menu, so the menu vanished as it appeared (editor-move-repoint.e2e.ts AC8, 019 FR-008, red on
 * every platform from the 2026-12-01 nightly).
 *
 * A request marked `ask` gets the same answer and raises nothing.
 *
 * Layer: integration — the raise is main's `focusExisting`, reached only through the real IPC handler
 * over a real `EditorCoordinator` that holds the document; `ipcMain` is mocked.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import type { DocMeta } from '../../src/main/editor-coordinator.js';

const handles = new Map<string, (event: unknown, payload: unknown) => unknown>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => void handles.set(channel, fn as never),
    on: () => {},
  },
}));

const { NodeFileSystem } = await import('../../src/main/node-file-system.js');
const { EditorService } = await import('../../src/main/editor-service.js');
const { EditorCoordinator } = await import('../../src/main/editor-coordinator.js');
const { EditorRecovery } = await import('../../src/main/editor-recovery.js');
const { registerEditorIpc } = await import('../../src/main/editor-ipc.js');

const fakeEvent = { sender: { id: 1, isDestroyed: () => false } };

let root: string;
let recoveryDir: string;
let focused: { windowId: string; panelId: string }[];
let note: string;

function meta(panelId: string, absPath: string): DocMeta {
  return {
    panelId, windowId: '1', ownerKind: 'project', ownerProjectId: 'A', ownerRoot: root,
    allProjectRoots: [root], tabId: 't1', absPath, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

const openInto = (payload: Record<string, unknown>): Promise<unknown> =>
  Promise.resolve(handles.get('throng:editor:openInto')!(fakeEvent, { ownerKind: 'project', ownerProjectId: 'A', ...payload }));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-ask-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-ask-rec-'));
  focused = [];
  const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
  const coord = new EditorCoordinator(new EditorService(fs, () => DEFAULT_APP_SETTINGS), new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10,
    relaySync: () => {},
    persistUndoHistory: () => true,
    focusEditor: (windowId, panelId) => focused.push({ windowId, panelId }),
  });
  registerEditorIpc(coord, { listProjects: async () => [{ id: 'A', rootFolder: root }] as never });
  note = join(root, 'note.txt');
  await writeFile(note, 'BODY\n');
  // An editor in a background tab holds the file.
  await coord.load(meta('e1', note));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('throng:editor:openInto — an ask answers and raises nothing', () => {
  it('an open of a file an editor holds raises that editor (FR-011a, the control)', async () => {
    expect(await openInto({ absPath: note })).toEqual({ action: 'focus', panelId: 'e1', windowId: '1' });
    expect(focused).toEqual([{ windowId: '1', panelId: 'e1' }]);
  });

  it('a menu asking about the same file gets the same answer and switches nothing', async () => {
    expect(await openInto({ absPath: note, ask: true })).toEqual({ action: 'focus', panelId: 'e1', windowId: '1' });
    expect(focused).toEqual([]);
  });
});
