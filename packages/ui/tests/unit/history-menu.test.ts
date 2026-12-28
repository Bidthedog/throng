/** #847 — the rows a right-click on Back or Forward lists: which entries, in what order, and what each draws. */
import { describe, expect, it, vi } from 'vitest';
import type { NavigationHistory } from '@throng/core';
import { HISTORY_PATH_LIMIT, historyMenu } from '../../src/renderer/navigation/history-menu.js';

const history = (paths: string[], index: number): NavigationHistory => ({
  entries: paths.map((filePath) => ({ filePath })),
  index,
});
const labels = (h: NavigationHistory | undefined, dir: 'back' | 'forward'): (string | undefined)[] =>
  historyMenu(h, dir, 'linux', () => {}).map((r) => r.label);

describe('historyMenu', () => {
  const H = history(['/p/a.ts', '/p/b.md', '/p/c.json', '/p/a.ts', '/p/d.py'], 2);

  it('lists each side nearest first, without the current entry', () => {
    expect(labels(H, 'back')).toEqual(['/p/b.md', '/p/a.ts']);
    expect(labels(H, 'forward')).toEqual(['/p/a.ts', '/p/d.py']);
  });

  it('is empty at the end of the history, and with none', () => {
    expect(labels(history(['/p/a.ts'], 0), 'back')).toEqual([]);
    expect(labels(history(['/p/a.ts'], 0), 'forward')).toEqual([]);
    expect(labels(history([], -1), 'back')).toEqual([]);
    expect(labels(history([], -1), 'forward')).toEqual([]);
    expect(labels(undefined, 'back')).toEqual([]);
  });

  it('draws each file’s own icon', () => {
    expect(historyMenu(H, 'forward', 'linux', () => {}).map((r) => r.icon)).toEqual(['fileTypeScript', 'filePython']);
  });

  it('hands over the entry’s index and stored path', () => {
    const open = vi.fn();
    const rows = historyMenu(history(['C:/p/a.ts', 'C:/p/b.ts', 'C:/p/c.ts'], 2), 'back', 'windows', open);
    expect(rows[1].label).toBe('C:\\p\\a.ts');
    rows[1].onClick?.();
    expect(open).toHaveBeenCalledWith({ index: 0, filePath: 'C:/p/a.ts' });
  });

  it('gives two entries of one file rows of their own', () => {
    const rows = historyMenu(history(['/p/a.ts', '/p/b.ts', '/p/a.ts', '/p/c.ts'], 3), 'back', 'linux', () => {});
    expect(new Set(rows.map((r) => r.testId)).size).toBe(3);
  });

  it('shortens a long path from the left and keeps all of it in the hover title', () => {
    const long = `/srv/work/${'some-folder/'.repeat(8)}navigation/history-menu.ts`;
    const [row] = historyMenu(history([long, '/p/b.ts'], 1), 'back', 'linux', () => {});
    expect(row.label).toMatch(/^…\/.*some-folder\/navigation\/history-menu\.ts$/);
    expect(row.label!.length).toBeLessThanOrEqual(HISTORY_PATH_LIMIT);
    expect(row.title).toBe(long);
  });
});
