/**
 * 082 FR-136 — the `throng:config:setBinding` contract (contracts/ipc.md): one action's chords applied to the
 * key-bindings document as it stands on disk.
 *
 * Layer: contract — the main-process half over a real config store on a temp folder; the tab's half (it sends
 * one action and no document) is `component/keybindings-tab-reset-race.test.ts`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileConfigStore } from '../../src/main/config-store.js';
import { writeBindingPatch } from '../../src/main/config-write-ipc.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

const tempDirs: string[] = [];

function freshStore(seed?: string): { store: FileConfigStore; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'throng-binding-contract-'));
  tempDirs.push(root);
  if (seed !== undefined) {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'keybindings.json'), seed, 'utf8');
  }
  return { store: new FileConfigStore(root, NOTHING_TO_PROTECT), root };
}

const read = (root: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(root, 'keybindings.json'), 'utf8')) as Record<string, unknown>;

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('setBinding', () => {
  it('changes the named action and leaves every other chord and the version as the file holds them', async () => {
    const { store, root } = freshStore(JSON.stringify({ version: 7, bindings: { 'a.one': ['Ctrl+1'], 'b.two': ['Ctrl+2'] } }));

    const result = await writeBindingPatch(store, 'a.one', ['Ctrl+9', 'Ctrl+8']);

    expect(result).toEqual({ ok: true });
    expect(read(root)).toEqual({ version: 7, bindings: { 'a.one': ['Ctrl+9', 'Ctrl+8'], 'b.two': ['Ctrl+2'] } });
  });

  it('writes an empty list for an unbound action', async () => {
    const { store, root } = freshStore(JSON.stringify({ version: 1, bindings: { 'a.one': ['Ctrl+1'] } }));
    await writeBindingPatch(store, 'a.one', []);
    expect((read(root).bindings as Record<string, string[]>)['a.one']).toEqual([]);
  });

  it('starts a document when none exists yet', async () => {
    const { store, root } = freshStore();
    expect(await writeBindingPatch(store, 'a.one', ['Ctrl+1'])).toEqual({ ok: true });
    expect((read(root).bindings as Record<string, string[]>)['a.one']).toEqual(['Ctrl+1']);
  });

  it('refuses a document it cannot read instead of writing one holding a single action', async () => {
    const { store, root } = freshStore('{ not json');
    const result = await writeBindingPatch(store, 'a.one', ['Ctrl+1']);
    expect(result).toEqual({ ok: false, error: 'read-failed' });
    expect(readFileSync(join(root, 'keybindings.json'), 'utf8')).toBe('{ not json');
  });

  it.each([
    ['an empty action', '', ['Ctrl+1']],
    ['a non-string action', 5, ['Ctrl+1']],
    ['chords that are not a list', 'a.one', 'Ctrl+1'],
    ['a chord that is not text', 'a.one', ['Ctrl+1', 2]],
  ])('refuses %s', async (_label, action, chords) => {
    const { store } = freshStore(JSON.stringify({ version: 1, bindings: {} }));
    const result = await writeBindingPatch(store, action, chords);
    expect(result.ok).toBe(false);
  });
});
