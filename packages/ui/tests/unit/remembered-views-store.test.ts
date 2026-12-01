import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileRememberedViews } from '../../src/main/remembered-views-store.js';

/**
 * 082 FR-178 — the per-user file the remembered views live in: read once and validated, written whole and atomically, one
 * type at a time, never in settings.json.
 */
const dirs: string[] = [];
const fresh = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-views-'));
  dirs.push(dir);
  return join(dir, 'nested', 'preview-views.json');
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the remembered views file', () => {
  it('reads as nothing remembered when there is no file', async () => {
    expect(await fileRememberedViews(fresh()).get()).toEqual({});
  });

  it('stores one type and keeps the others, across a new store reading the file', async () => {
    const path = fresh();
    const a = fileRememberedViews(path);
    expect(await a.set('pdf', { scale: 1.5, layout: 'two' })).toBe(true);
    expect(await a.set('csv', { zoom: 2, wrapCells: true })).toBe(true);
    expect(await a.set('pdf', { fit: true })).toBe(true);
    expect(await fileRememberedViews(path).get()).toEqual({ pdf: { fit: true }, csv: { zoom: 2, wrapCells: true } });
    expect(existsSync(`${path}.tmp`), 'the temp file is gone once renamed').toBe(false);
  });

  it('ignores a damaged file, and the next write replaces it', async () => {
    const path = fresh();
    const store = fileRememberedViews(path);
    await store.set('html', { zoom: 1 });
    writeFileSync(path, '{ not json', 'utf8');
    const reread = fileRememberedViews(path);
    expect(await reread.get()).toEqual({});
    expect(await reread.set('html', { zoom: 3 })).toBe(true);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ html: { zoom: 3 } });
  });

  it('drops a bad field in a good file and keeps the rest', async () => {
    const path = fresh();
    await fileRememberedViews(path).set('pdf', { scale: 2 });
    writeFileSync(path, JSON.stringify({ pdf: { scale: 'big', layout: 'two' }, markdown: { zoom: 1 } }), 'utf8');
    expect(await fileRememberedViews(path).get()).toEqual({ pdf: { layout: 'two' } });
  });

  it('refuses an unknown type or a view with nothing valid, and writes nothing for it', async () => {
    const path = fresh();
    const store = fileRememberedViews(path);
    expect(await store.set('markdown', { zoom: 1 })).toBe(false);
    expect(await store.set(42, { zoom: 1 })).toBe(false);
    expect(await store.set('pdf', { scale: -4 })).toBe(false);
    expect(existsSync(path)).toBe(false);
  });

  it('two changes in quick succession both land', async () => {
    const store = fileRememberedViews(fresh());
    await Promise.all([store.set('svg', { scale: 2 }), store.set('image', { fit: true })]);
    expect(await store.get()).toEqual({ svg: { scale: 2 }, image: { fit: true } });
  });
});
