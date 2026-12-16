/**
 * Where the File Explorer's keyboard lands after a delete (083 slice 1 row 7). Layer: unit — a pure choice over the
 * tree's shown rows; `explorer-delete-focus.test.ts` drives it in a rendered tree.
 */
import { describe, expect, it } from 'vitest';
import { rowAfterDelete } from '../../src/renderer/explorer/row-after-delete.js';

const SHOWN = [' root', 'a.txt', 'docs', 'docs/one.md', 'docs/two.md', 'b.txt', 'c.txt'];

describe('the row after a delete', () => {
  it('is the row after the last deleted one', () => {
    expect(rowAfterDelete(SHOWN, ['a.txt'])).toBe('docs');
    expect(rowAfterDelete(SHOWN, ['a.txt', 'b.txt'])).toBe('c.txt');
  });

  it('skips the contents of a deleted folder', () => {
    expect(rowAfterDelete(SHOWN, ['docs'])).toBe('b.txt');
  });

  it('is the row before the first deleted one when nothing follows', () => {
    expect(rowAfterDelete(SHOWN, ['c.txt'])).toBe('b.txt');
    expect(rowAfterDelete(SHOWN, ['b.txt', 'c.txt'])).toBe('docs/two.md');
  });

  it('is null when nothing deleted is shown, or nothing is left', () => {
    expect(rowAfterDelete(SHOWN, ['elsewhere.txt'])).toBeNull();
    expect(rowAfterDelete(['x'], ['x'])).toBeNull();
  });
});
