import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { disposeHarness, makeHarness, put, type Harness } from './helpers/transfer-harness.js';

/**
 * The undo entry of a paste stays small however many files the paste placed, and still shows a change inside them
 * (082 FR-081). The daemon refuses a request line over a million characters, so an entry that grows with the tree
 * would fail every save of the undo stack.
 *
 * Layer: integration — the entry is what a real paste of a real tree records.
 */
const FILES = 3000;

let h: Harness;
beforeEach(async () => {
  h = await makeHarness({ answer: () => ({ choice: 'replace', applyToAll: true }) });
  await mkdir(join(h.rootA, 'big'));
  for (let i = 0; i < FILES; i += 1) await writeFile(join(h.rootA, 'big', `file-${i}.txt`), `content ${i}`);
  // A clash that is replaced is what makes a copy undoable.
  await put(join(h.rootB, 'dest', 'big'), 'a file of the same name');
});
afterEach(async () => {
  await disposeHarness(h);
});

const paste = async () => {
  const r = await h.svc.paste(1, join(h.rootB, 'dest'), {
    mode: 'copy',
    items: [{ absPath: join(h.rootA, 'big'), projectId: 'A', projectRoot: h.rootA }],
  }).result;
  if (r.undo?.kind !== 'paste') throw new Error('expected a paste entry');
  return r.undo;
};

describe('the undo entry of a large paste', () => {
  it('is far smaller than the request line the daemon accepts', async () => {
    const entry = await paste();
    expect(JSON.stringify(entry).length).toBeLessThan(100_000);
  }, 60_000);

  it('is left out, and the result says why, when a merge journals too many files to record (082 FR-081)', async () => {
    // Each file of a merged folder is its own pair, so this entry grows with the tree however it is summarised.
    await put(join(h.rootB, 'dest', 'merge', 'file-0.txt'), 'old');
    await mkdir(join(h.rootA, 'merge'));
    for (let i = 0; i < FILES; i += 1) await writeFile(join(h.rootA, 'merge', `file-${i}.txt`), `content ${i}`);
    const r = await h.svc.paste(1, join(h.rootB, 'dest'), {
      mode: 'copy',
      items: [{ absPath: join(h.rootA, 'merge'), projectId: 'A', projectRoot: h.rootA }],
    }).result;
    expect(r.failures).toEqual([]);
    expect(r.undo).toMatchObject({ kind: 'notUndoable', reason: 'tooLarge' });
    expect(r.undoSkipped).toBe('tooLarge');
  }, 60_000);

  it('still refuses the undo when a file inside the tree was edited', async () => {
    const entry = await paste();
    await appendFile(join(h.rootB, 'dest', 'big', 'file-1500.txt'), ' edited');
    const result = await h.svc.applyUndo(entry, 'undo');
    expect(result).toMatchObject({ refusal: { reason: 'changed' } });
  }, 60_000);

  it('still undoes a tree nobody touched', async () => {
    const entry = await paste();
    expect(await h.svc.applyUndo(entry, 'undo')).toMatchObject({ ok: true });
  }, 60_000);
});
