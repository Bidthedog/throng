import { mkdtemp, mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHIPPED_PREVIEW_PROVIDERS, type PreviewUpdate } from '@throng/core';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NodeFileWatcher } from '../../src/main/node-file-watcher.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { PreviewService } from '../../src/main/preview-service.js';
import { createPreviewProtocolHandler } from '../../src/main/preview-protocol.js';
import { lateListener, liveSettings, recordingPush, recordingWindows, until } from './helpers/preview-harness.js';

/**
 * #848 — a preview reloads an image it shows when the image's file changes on disk.
 *
 * Main learns which images a preview shows from the asset requests its page makes (the `throng-preview://asset`
 * route), watches their folders, and sends the preview a new `assetRevision` when one of them changes, appears or
 * goes. The bodies put that revision on their image URLs, so the browser fetches the image again. A write to the
 * document alone moves no asset revision.
 *
 * Layer: integration — the trigger is a real folder watch reporting a real write, through the protocol handler
 * that records what the page asked for; no fake watcher reports what the platform does.
 */

const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
const PNG_A = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const PNG_B = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2, 2]);

let root: string;
let recoveryDir: string;
let push: ReturnType<typeof recordingPush>;
let previews: PreviewService;
let handler: (request: Request) => Promise<Response>;

const VIEWER = 3;

const updatesFor = (panelId: string): PreviewUpdate[] =>
  push.updates.filter((u) => u.update.panelId === panelId).map((u) => u.update);

const assetRevisionOf = (panelId: string): number => updatesFor(panelId).at(-1)?.assetRevision ?? 0;

const revisionAbove = (panelId: string, before: number) => (): true | undefined =>
  assetRevisionOf(panelId) > before ? true : undefined;

async function attach(panelId: string, filePath: string): Promise<void> {
  const res = await previews.attach(VIEWER, { panelId, projectId: 'P', filePath });
  if (!res.ok) throw new Error(`attach refused: ${res.reason}`);
}

/** What a page's `<img src="throng-preview://asset/…">` asks for. */
function requestAsset(panelId: string, relPath: string): Promise<Response> {
  const path = relPath.split('/').map(encodeURIComponent).join('/');
  return handler(new Request(`throng-preview://asset/${encodeURIComponent(panelId)}/${path}`));
}

/**
 * A fixed window, on purpose: the watch must be armed and the asset's first signature read before the write under
 * test, and nothing observable says so. 150 ms is several times the watcher's 20 ms debounce. The negative cases use
 * it too, as the time in which a report would have arrived.
 */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 150));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-preview-assets-'));
  await mkdir(join(root, 'img'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-preview-assets-rec-'));
  push = recordingPush();
  const settings = liveSettings();
  const relay = lateListener();
  const service = new EditorService(fs, settings.get);
  const coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
    relaySync: () => {},
    persistUndoHistory: () => false,
    fileWatcher: new NodeFileWatcher(20),
    documentLifecycle: relay,
  });
  previews = new PreviewService({
    documents: coord,
    reader: service,
    fs,
    fileWatcher: new NodeFileWatcher(20),
    settings: settings.get,
    registry: SHIPPED_PREVIEW_PROVIDERS,
    projectRoot: async (id) => (id === 'P' ? root : undefined),
    push,
    windows: recordingWindows(),
  });
  relay.bind(previews);
  handler = createPreviewProtocolHandler({ fs, previews, settings: settings.get, registry: SHIPPED_PREVIEW_PROVIDERS });
});

afterEach(async () => {
  previews.destroyed('v1');
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  await rm(recoveryDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('a preview follows the images it shows (#848)', () => {
  it('sends a new asset revision when a shown image in a subfolder is overwritten', async () => {
    const doc = join(root, 'a.md');
    await writeFile(doc, '![](img/a.png)\n');
    await writeFile(join(root, 'img', 'a.png'), PNG_A);
    await attach('v1', doc);
    expect((await requestAsset('v1', 'img/a.png')).status).toBe(200);
    await settle();
    const before = assetRevisionOf('v1');

    await writeFile(join(root, 'img', 'a.png'), PNG_B);

    expect(await until(revisionAbove('v1', before)), 'no new asset revision after the image was overwritten').toBe(true);
  });

  it('sends one when a shown image is deleted, and again when it is restored', async () => {
    const doc = join(root, 'page.html');
    await writeFile(doc, '<img src="a.png">');
    await writeFile(join(root, 'a.png'), PNG_A);
    await attach('v1', doc);
    await requestAsset('v1', 'a.png');
    await settle();

    const before = assetRevisionOf('v1');
    await unlink(join(root, 'a.png'));
    expect(await until(revisionAbove('v1', before)), 'no new asset revision after the image was deleted').toBe(true);
    expect((await requestAsset('v1', 'a.png')).status).toBe(404);
    await settle();

    const deleted = assetRevisionOf('v1');
    await writeFile(join(root, 'a.png'), PNG_B);
    expect(await until(revisionAbove('v1', deleted)), 'no new asset revision after the image was restored').toBe(true);
  });

  it('sends one when an image the page names appears after the preview opened', async () => {
    const doc = join(root, 'a.md');
    await writeFile(doc, '![](img/late.png)\n');
    await attach('v1', doc);
    expect((await requestAsset('v1', 'img/late.png')).status).toBe(404);
    await settle();
    const before = assetRevisionOf('v1');

    await writeFile(join(root, 'img', 'late.png'), PNG_A);

    expect(await until(revisionAbove('v1', before)), 'no new asset revision after the image appeared').toBe(true);
  });

  it('moves no asset revision when only the document is edited', async () => {
    const doc = join(root, 'a.md');
    await writeFile(doc, '![](a.png)\n');
    await writeFile(join(root, 'a.png'), PNG_A);
    await attach('v1', doc);
    await requestAsset('v1', 'a.png');
    await settle();
    const before = assetRevisionOf('v1');

    await writeFile(doc, '![](a.png)\n\nmore\n');
    const shown = await until(() =>
      updatesFor('v1').find((u) => u.content?.kind === 'text' && u.content.text.includes('more')),
    );
    expect(shown).toBeDefined();
    await settle();

    expect(assetRevisionOf('v1')).toBe(before);
  });

  it('sends nothing for a change to an image the preview never asked for', async () => {
    const doc = join(root, 'a.md');
    await writeFile(doc, '# no images\n');
    await writeFile(join(root, 'other.png'), PNG_A);
    await attach('v1', doc);
    await settle();
    const count = updatesFor('v1').length;

    await writeFile(join(root, 'other.png'), PNG_B);
    await settle();

    expect(updatesFor('v1').length).toBe(count);
  });
});
