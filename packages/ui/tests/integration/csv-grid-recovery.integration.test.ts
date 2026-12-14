import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_HISTORY, SHIPPED_PREVIEW_PROVIDERS } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator, type DocMeta } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { PreviewService, type PreviewHistoryHooks } from '../../src/main/preview-service.js';
import { CsvGridService, gridDocumentIdFor } from '../../src/main/csv-grid-service.js';
import { lateListener, liveSettings, manualWatcher, recordingPush, recordingWindows } from './helpers/preview-harness.js';

/**
 * #882 — a CSV Preview Editor's unsaved edits survive a crash, as an editor's do.
 *
 * With no editor open on the file, the grid's edits live in a grid document whose recovery snapshot is keyed by
 * the preview panel. Nothing read that snapshot on the next launch: the grid opened on the file as it was on disk,
 * and the snapshot stayed in the recovery folder for good.
 *
 * Layer: integration — the restore is the preview service, the grid service and the coordinator agreeing over a
 * real recovery folder, wired as `main.ts` wires them. Each "session" is a fresh stack over the same folder; the
 * first is abandoned without a close, as a crash leaves it.
 */

const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
const REQUESTER = 3;
const PREVIEW = 'v1';
const GRID_DOC = gridDocumentIdFor(PREVIEW);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const history: PreviewHistoryHooks = {
  attach: () => EMPTY_HISTORY,
  get: () => undefined,
  rewriteCurrent: () => {},
  purge: () => {},
  recordOpen: () => {},
  moveTo: () => false,
  setCurrentViewState: () => {},
  recordJump: () => {},
};

interface Session {
  coord: EditorCoordinator;
  previews: PreviewService;
  grid: CsvGridService;
}

let root: string;
let recoveryDir: string;
let file: string;
const sessions: Session[] = [];

function session(): Session {
  const settings = liveSettings();
  const relay = lateListener();
  const service = new EditorService(fs, settings.get);
  const coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10,
    relaySync: () => {},
    persistUndoHistory: () => true,
    documentLifecycle: relay,
  });
  const gridRef: { current?: CsvGridService } = {};
  const previews = new PreviewService({
    documents: coord,
    reader: service,
    fs,
    fileWatcher: manualWatcher(),
    settings: settings.get,
    registry: SHIPPED_PREVIEW_PROVIDERS,
    projectRoot: async (id) => (id === 'P' ? root : undefined),
    push: recordingPush(),
    windows: recordingWindows(1),
    history,
    runEnded: (panelId: string) => gridRef.current?.release(panelId),
    gridDocumentLeft: (panelId: string) => gridRef.current?.release(panelId),
    saveGridDocument: async (panelId: string) => (await gridRef.current?.save(panelId))?.ok === true,
    restoreGridDocument: async (panelId: string, at: Parameters<CsvGridService['restore']>[1]) => gridRef.current?.restore(panelId, at),
  } as ConstructorParameters<typeof PreviewService>[0]);
  relay.bind(previews);
  const grid = new CsvGridService(coord, previews);
  gridRef.current = grid;
  const s = { coord, previews, grid };
  sessions.push(s);
  return s;
}

async function attach(s: Session): Promise<void> {
  const res = await s.previews.attach(REQUESTER, { panelId: PREVIEW, projectId: 'P', filePath: file });
  if (!res.ok) throw new Error(`attach refused: ${res.reason}`);
}

const snapshotFile = (): string => join(recoveryDir, encodeURIComponent(GRID_DOC));

async function snapshotWritten(): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (existsSync(snapshotFile())) return;
    await wait(10);
  }
  throw new Error('the grid document snapshot was never written');
}

function editorMeta(panelId: string): DocMeta {
  return {
    panelId, windowId: 'w1', ownerKind: 'project', ownerProjectId: 'P', ownerRoot: root,
    allProjectRoots: [root], tabId: 't1', absPath: file, encoding: 'utf8', hasBom: false, lineEnding: 'lf',
  };
}

const setB2 = (value: string) => ({ kind: 'setCells', cells: [{ row: 1, col: 1, value }] });

/** Session 1: the grid edits the file with no editor open, the snapshot lands, and throng dies. */
async function crashWithUnsavedGridEdit(): Promise<void> {
  const s1 = session();
  await attach(s1);
  expect(await s1.grid.edit({ panelId: PREVIEW, filePath: file, operation: setB2('two') })).toEqual({ ok: true, dirty: true });
  await snapshotWritten();
  sessions.splice(sessions.indexOf(s1), 1); // a crash closes nothing: its documents are never destroyed
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-csv-grid-rec-root-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-csv-grid-rec-'));
  file = join(root, 'data.csv');
  await writeFile(file, 'x,y\n1,2\n');
});

afterEach(async () => {
  for (const s of sessions.splice(0)) {
    s.previews.destroyed(PREVIEW);
    s.coord.destroy(GRID_DOC);
    s.coord.destroy('ed1');
  }
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('a CSV Preview Editor restores its unsaved edits after a crash (#882)', () => {
  it('reopens with the edits restored and marked unsaved, the file untouched', async () => {
    await crashWithUnsavedGridEdit();

    const s2 = session();
    await attach(s2);

    expect(s2.coord.documentFor(file)?.panelId).toBe(GRID_DOC);
    expect(s2.coord.getContent(GRID_DOC)).toMatchObject({ text: 'x,y\n1,two\n', dirty: true });
    expect(s2.previews.gridRun(PREVIEW)?.documentPanelId).toBe(GRID_DOC);
    expect(await readFile(file, 'utf8')).toBe('x,y\n1,2\n');
  });

  it('drops a snapshot that holds what the file already holds, and opens on the file', async () => {
    await crashWithUnsavedGridEdit();
    await writeFile(file, 'x,y\n1,two\n'); // the same edit, saved by another program

    const s2 = session();
    await attach(s2);

    expect(s2.coord.documentFor(file)).toBeNull();
    expect(existsSync(snapshotFile())).toBe(false);
  });

  it('drops the snapshot when an editor already holds the file, whose own recovery governs it', async () => {
    await crashWithUnsavedGridEdit();

    const s2 = session();
    await s2.coord.load(editorMeta('ed1'));
    await attach(s2);

    expect(s2.coord.documentFor(file)?.panelId).toBe('ed1');
    expect(existsSync(snapshotFile())).toBe(false);
  });
});
