/**
 * 082 FR-066 — a stored column width stays with its column through insert, delete, and undo or redo of either.
 *
 * Layer: unit — a pure re-index of a width map, and the record that restores it when the file's text returns.
 */
import { describe, expect, it } from 'vitest';
import { WidthSteps, reindexWidths } from '../../../src/renderer/preview/providers/csv/width-steps.js';

describe('reindexWidths', () => {
  const widths = { 0: 100, 1: 200, 2: 300 };

  it('moves every width at or right of an insert, and leaves the new column on the default', () => {
    expect(reindexWidths(widths, { kind: 'insert', at: 1, count: 2 })).toEqual({ 0: 100, 3: 200, 4: 300 });
  });

  it('drops the deleted columns widths and shifts those to their right left', () => {
    expect(reindexWidths(widths, { kind: 'delete', from: 1, count: 1 })).toEqual({ 0: 100, 1: 300 });
  });

  it('leaves widths left of the edit alone', () => {
    expect(reindexWidths(widths, { kind: 'insert', at: 3, count: 1 })).toEqual(widths);
  });
});

describe('WidthSteps', () => {
  const w0 = { 0: 100, 1: 200 };

  it('restores the earlier widths when undo brings the earlier text back, and the later ones on redo', () => {
    const steps = new WidthSteps();
    const w1 = steps.record('a,b\n', { kind: 'insert', at: 0, count: 1 }, w0);
    expect(w1).toEqual({ 1: 100, 2: 200 });
    expect(steps.observe('x,a,b\n', w1)).toBeNull();
    expect(steps.observe('a,b\n', w1)).toEqual(w0);
    expect(steps.observe('x,a,b\n', w0)).toEqual(w1);
  });

  it('changes nothing for a text no step holds', () => {
    const steps = new WidthSteps();
    steps.record('a,b\n', { kind: 'delete', from: 0, count: 1 }, w0);
    steps.observe('b\n', { 0: 200 });
    expect(steps.observe('something else\n', { 0: 200 })).toBeNull();
  });

  it('leaves no record for an edit that was refused', () => {
    const steps = new WidthSteps();
    steps.record('a,b\n', { kind: 'delete', from: 0, count: 1 }, w0);
    steps.discard('a,b\n');
    expect(steps.observe('a,b\n', { 0: 1 })).toBeNull();
  });
});
