/**
 * 082 FR-063, SC-028 — a Mermaid embed reference is confined to the project in its fully decoded form before the file
 * system is asked about it. A reference that leaves the project reports `outside` whether or not the file exists, and no
 * path outside the project is inspected for it.
 *
 * Layer: integration — the service's attach, resolution and real-path check run against real folders, with the file
 * system recording every path it is asked about. (The task names a unit test; the service needs its attach to run.)
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHIPPED_PREVIEW_PROVIDERS, type IFileSystem } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { PreviewService } from '../../src/main/preview-service.js';
import { lateListener, liveSettings, manualWatcher, recordingPush, recordingWindows } from './helpers/preview-harness.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

const real = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
const VIEWER = 7;

let root: string;
let outside: string;
let recoveryDir: string;
let previews: PreviewService;
let asked: string[];

/** The real file system, recording the path of every call that takes one. */
function recording(): IFileSystem {
  return new Proxy(real, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (typeof args[0] === 'string') asked.push(args[0]);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

async function file(base: string, relPath: string, text: string): Promise<void> {
  const path = join(base, relPath);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
}

beforeEach(async () => {
  asked = [];
  root = await mkdtemp(join(tmpdir(), 'throng-confine-'));
  outside = await mkdtemp(join(tmpdir(), 'throng-confine-out-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-confine-rec-'));
  const relay = lateListener();
  const settings = liveSettings();
  const service = new EditorService(real, () => settings.current);
  const coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10_000,
    relaySync: () => {},
    persistUndoHistory: () => false,
    documentLifecycle: relay,
  });
  previews = new PreviewService({
    documents: coord,
    reader: service,
    fs: recording(),
    fileWatcher: manualWatcher(),
    settings: settings.get,
    registry: SHIPPED_PREVIEW_PROVIDERS,
    projectRoot: async (id) => (id === 'P' ? root : undefined),
    push: recordingPush(),
    windows: recordingWindows(),
  });
  relay.bind(previews);
  await file(root, 'docs/index.md', '# Doc\n');
  const res = await previews.attach(VIEWER, { panelId: 'v1', projectId: 'P', filePath: join(root, 'docs/index.md') });
  if (!res.ok) throw new Error(`attach refused: ${res.reason}`);
  asked.length = 0;
});

afterEach(async () => {
  previews.destroyed('v1');
  for (const dir of [root, outside, recoveryDir]) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const climb = (encoded: string): string => `${encoded}/${encoded}/${outside.split(sep).slice(-1)[0]}/secret.mmd`;

describe('a reference that leaves the project in its decoded form (FR-063)', () => {
  const spellings = [
    ['encoded spelling A', '%2e%2e'],
    ['encoded spelling B', '%252e%252e'],
    ['encoded spelling C', '..%252f..'],
    ['encoded spelling D', '..%2f..'],
    ['encoded spelling E', '..%5c..'],
    ['an ordinary spelling', '..'],
  ] as const;

  it.each(spellings)('reports outside for %s whether the file exists or not', async (_name, encoded) => {
    await file(outside, 'secret.mmd', 'graph TD\n');
    const target = climb(encoded);
    const present = await previews.readEmbeds('v1', [target]);
    await rm(join(outside, 'secret.mmd'));
    const absent = await previews.readEmbeds('v1', [target]);
    expect(present.results[0]).toMatchObject({ ok: false, reason: 'outside' });
    expect(absent.results[0]).toMatchObject({ ok: false, reason: 'outside' });
  });

  it.each(spellings)('inspects no path outside the project for %s', async (_name, encoded) => {
    await file(outside, 'secret.mmd', 'graph TD\n');
    await previews.readEmbeds('v1', [climb(encoded)]);
    const leaked = asked.filter((p) => p.startsWith(outside));
    expect(leaked).toEqual([]);
  });

  it('still reads a file inside the project that is named with an encoded character', async () => {
    await file(root, 'docs/my diagram.mmd', 'graph LR\n');
    const { results } = await previews.readEmbeds('v1', ['my%20diagram.mmd']);
    expect(results[0]).toMatchObject({ ok: true, text: 'graph LR\n' });
  });
});
