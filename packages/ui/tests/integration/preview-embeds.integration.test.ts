/**
 * 054 — `PreviewService.readEmbeds`: the text of the Mermaid files a Markdown preview embeds
 * (`![[x.mmd]]`, `![alt](x.mmd)`), resolved from the run's OWN document and project and confined to it
 * like a local image (Principle I).
 *
 * Layer: integration — resolution against real folders, the real-path containment check (a junction out
 * of the project) and the real reader are properties of the disk; the reference test itself is core unit.
 */
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHIPPED_PREVIEW_PROVIDERS, wikiEmbedRef } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';
import { EditorCoordinator } from '../../src/main/editor-coordinator.js';
import { EditorRecovery } from '../../src/main/editor-recovery.js';
import { PreviewService } from '../../src/main/preview-service.js';
import { lateListener, liveSettings, manualWatcher, recordingPush, recordingWindows } from './helpers/preview-harness.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
const VIEWER = 7;
const FLOW = 'graph TD\n  A --> B\n';

let root: string;
let outside: string;
let recoveryDir: string;
let previews: PreviewService;
let settings: ReturnType<typeof liveSettings>;

async function file(relPath: string, text: string, under = root): Promise<string> {
  const path = join(under, relPath);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
  return path;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-embeds-'));
  outside = await mkdtemp(join(tmpdir(), 'throng-embeds-out-'));
  recoveryDir = await mkdtemp(join(tmpdir(), 'throng-embeds-rec-'));
  const relay = lateListener();
  settings = liveSettings();
  const service = new EditorService(fs, () => settings.current);
  const coord = new EditorCoordinator(service, new EditorRecovery(recoveryDir), {
    recoveryDebounceMs: 10_000,
    relaySync: () => {},
    persistUndoHistory: () => false,
    documentLifecycle: relay,
  });
  previews = new PreviewService({
    documents: coord,
    reader: service,
    fs,
    fileWatcher: manualWatcher(),
    settings: settings.get,
    registry: SHIPPED_PREVIEW_PROVIDERS,
    projectRoot: async (id) => (id === 'P' ? root : undefined),
    push: recordingPush(),
    windows: recordingWindows(),
  });
  relay.bind(previews);
  const doc = await file('docs/index.md', '# Doc\n');
  const res = await previews.attach(VIEWER, { panelId: 'v1', projectId: 'P', filePath: doc });
  if (!res.ok) throw new Error(`attach refused: ${res.reason}`);
});

afterEach(async () => {
  previews.destroyed('v1');
  for (const dir of [root, outside, recoveryDir]) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('readEmbeds', () => {
  it('reads a sibling, a nested and a project-rooted Mermaid file, in the order asked', async () => {
    await file('docs/flow.mmd', FLOW);
    await file('docs/sub/seq.mermaid', 'sequenceDiagram\n');
    await file('top.mmd', 'graph LR\n');
    const { results } = await previews.readEmbeds('v1', ['flow.mmd', 'sub/seq.mermaid', '/top.mmd']);
    expect(results).toEqual([
      { ref: 'flow.mmd', ok: true, text: FLOW },
      { ref: 'sub/seq.mermaid', ok: true, text: 'sequenceDiagram\n' },
      { ref: '/top.mmd', ok: true, text: 'graph LR\n' },
    ]);
  });

  it('068 FR-013: the ![[ ]] spelling falls back to the project root; the image spelling does not', async () => {
    await file('flow.mmd', FLOW);
    const { results } = await previews.readEmbeds('v1', [wikiEmbedRef('flow.mmd'), 'flow.mmd']);
    expect(results).toEqual([
      { ref: wikiEmbedRef('flow.mmd'), ok: true, text: FLOW },
      { ref: 'flow.mmd', ok: false, reason: 'missing' },
    ]);
  });

  it("068 FR-013: the note's own folder wins for the ![[ ]] spelling when both hold the file", async () => {
    await file('flow.mmd', 'graph LR\n');
    await file('docs/flow.mmd', FLOW);
    const { results } = await previews.readEmbeds('v1', [wikiEmbedRef('flow.mmd')]);
    expect(results[0]).toEqual({ ref: wikiEmbedRef('flow.mmd'), ok: true, text: FLOW });
  });

  it('reads a name written with an encoded space', async () => {
    await file('docs/my flow.mmd', FLOW);
    const { results } = await previews.readEmbeds('v1', ['my%20flow.mmd']);
    expect(results[0]).toEqual({ ref: 'my%20flow.mmd', ok: true, text: FLOW });
  });

  it('refuses a missing file, a non-Mermaid file and a path out of the project', async () => {
    await file('docs/notes.md', '# n\n');
    const { results } = await previews.readEmbeds('v1', ['gone.mmd', 'notes.md', '../../escape.mmd']);
    expect(results.map((r) => (r.ok ? 'ok' : r.reason))).toEqual(['missing', 'unsupported', 'outside']);
  });

  // 077 convergence T058 — Constitution X, FR-014, SC-005: an embed over Max open file size is refused with the file's
  // size and the limit, as every other too-large surface quotes them.
  it('refuses an embed over Max open file size with its size and the limit', async () => {
    settings.current = { ...settings.current, editor: { ...settings.current.editor, maxOpenFileBytes: 1024 } };
    await file('docs/big.mmd', `graph TD\n${'  A --> B\n'.repeat(400)}`);
    const { results } = await previews.readEmbeds('v1', ['big.mmd']);
    expect(results[0]).toMatchObject({ ok: false, reason: 'too-large', limit: 1024, limitKey: 'editor.maxOpenFileBytes' });
    expect((results[0] as { size?: number }).size).toBeGreaterThan(1024);
  });

  it('refuses a file reached through a junction that leads out of the project', async () => {
    await file('real.mmd', FLOW, outside);
    try {
      await symlink(outside, join(root, 'docs', 'link'), 'junction');
    } catch {
      return; // junctions unavailable: nothing to prove here
    }
    const { results } = await previews.readEmbeds('v1', ['link/real.mmd']);
    expect(results[0]).toEqual({ ref: 'link/real.mmd', ok: false, reason: 'outside' });
  });

  it('answers every reference missing for a panel with no run', async () => {
    const { results } = await previews.readEmbeds('nope', ['flow.mmd']);
    expect(results).toEqual([{ ref: 'flow.mmd', ok: false, reason: 'missing' }]);
  });
});
