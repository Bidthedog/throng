import { describe, expect, it } from 'vitest';
import { deleteOutcome } from '../../src/renderer/explorer/delete-outcome.js';

/**
 * What the window records after a delete: the items that reached the bin (082 FR-086, FR-087).
 *
 * Layer: unit — a pure mapping from the service's answer to the items to record and to clear.
 */
describe('deleteOutcome', () => {
  const items = ['a.txt', 'b.txt', 'c.txt'];

  it('covers every item after a plain success', () => {
    expect(deleteOutcome(items, { ok: true })).toEqual({ removed: items, failed: false });
  });

  it('covers exactly the removed items after a partial failure', () => {
    expect(deleteOutcome(items, { error: 'x', removed: ['a.txt', 'c.txt'], failed: ['b.txt'] })).toEqual({
      removed: ['a.txt', 'c.txt'],
      failed: true,
    });
  });

  it('covers nothing when every item failed, or when the answer names none', () => {
    expect(deleteOutcome(items, { error: 'x', removed: [], failed: items }).removed).toEqual([]);
    expect(deleteOutcome(items, { error: 'x' })).toEqual({ removed: [], failed: true });
  });
});
