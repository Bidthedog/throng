/**
 * 073 FR-011, FR-012 — the grid's pure fit arithmetic: a column's fitted width and a row's wrapped line count.
 * Layer: unit — both are arithmetic over an injected `measure`, so no canvas or DOM is needed; the component
 * test proves only that the grid wires the result to the pointer and to `onColumnWidthChange`.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CELL_PADDING_X,
  FIT_SLACK_PX,
  measureCellText,
  fitColumnWidth,
  wrappedLineCount,
} from '../../src/renderer/grid/fit.js';

/** One CSS pixel per character: every expectation below is countable by hand. */
const measure = (text: string): number => text.length;

describe('fitColumnWidth (FR-011)', () => {
  it('is the widest value over every row plus the cell padding', () => {
    const values = ['a', 'x'.repeat(60), 'abc'];
    const width = fitColumnWidth({ count: values.length, textAt: (i) => values[i] ?? '', header: 'x', measure });
    expect(width).toBe(60 + CELL_PADDING_X + FIT_SLACK_PX);
  });

  it('counts the header label when it is the widest', () => {
    const header = 'a rather long header label that is wider than forty';
    const width = fitColumnWidth({ count: 1, textAt: () => 'ab', header, measure });
    expect(width).toBe(header.length + CELL_PADDING_X + FIT_SLACK_PX);
  });

  it('clamps to 40 at the narrow end and 2000 at the wide end', () => {
    expect(fitColumnWidth({ count: 1, textAt: () => '', header: 'A', measure })).toBe(40);
    expect(fitColumnWidth({ count: 1, textAt: () => 'x'.repeat(5000), header: 'A', measure })).toBe(2000);
  });

  /*
   * #770 — a column is drawn `width × zoom` wide, but its padding and border are CSS pixels that do not scale: the text
   * has `width × zoom − padding` to sit in. Each case checks the drawn column holds the measured text.
   */
  it.each([0.5, 0.8, 1, 1.25, 2])('at zoom %s, the drawn column holds the text measured at that zoom', (zoom) => {
    const atZoom = (text: string): number => text.length * 7.3 * zoom;
    const text = 'x'.repeat(50);
    const width = fitColumnWidth({ count: 1, textAt: () => text, header: 'A', measure: atZoom, zoom });
    expect(width * zoom - CELL_PADDING_X).toBeGreaterThanOrEqual(atZoom(text));
  });

  it('rounds up: a fraction of a pixel short of the text would draw an ellipsis (#770)', () => {
    const width = fitColumnWidth({ count: 1, textAt: () => 'w', header: '', measure: () => 100.2 });
    expect(width).toBe(Math.ceil(100.2 + CELL_PADDING_X + FIT_SLACK_PX));
  });

  it('measures the header with its own measure when given one (the bold active letter, #770)', () => {
    const width = fitColumnWidth({ count: 1, textAt: () => 'ab', header: 'x'.repeat(50), measure, measureHeader: (t) => t.length * 2 });
    expect(width).toBe(100 + CELL_PADDING_X + FIT_SLACK_PX);
  });

  it('skips empty values, so 100,000 rows stay cheap', () => {
    const spy = vi.fn(measure);
    fitColumnWidth({ count: 100_000, textAt: (i) => (i % 2 === 0 ? '' : 'abc'), header: 'A', measure: spy });
    expect(spy.mock.calls.length).toBeLessThanOrEqual(50_001);
  });
});

describe('measureCellText (#770)', () => {
  it('is the plain measure for text with no tab', () => {
    expect(measureCellText('abc', measure)).toBe(3);
  });

  it('advances a tab to the next stop eight spaces apart, as a `white-space: pre` cell draws it', () => {
    expect(measureCellText('a\tb', measure)).toBe(9);
    expect(measureCellText('abcdefgh\tb', measure)).toBe(17);
    expect(measureCellText('\t\tx', measure)).toBe(17);
  });

  it('makes a value with a tab fit wider than a canvas, which measures the tab as one space, would', () => {
    // Ten pixels a character: the tab runs to 80, so 'a\tb' is 90 wide, where a canvas would say 30.
    const width = fitColumnWidth({ count: 1, textAt: () => 'a\tb', header: '', measure: (t) => t.length * 10 });
    expect(width).toBe(90 + CELL_PADDING_X + FIT_SLACK_PX);
  });
});

describe('wrappedLineCount (FR-012)', () => {
  it('is 1 for text that fits and for the empty value', () => {
    expect(wrappedLineCount('hello', 10, measure)).toBe(1);
    expect(wrappedLineCount('', 10, measure)).toBe(1);
  });

  it('honours line breaks of every kind', () => {
    expect(wrappedLineCount('a\nb\r\nc\rd', 10, measure)).toBe(4);
    expect(wrappedLineCount('a\n\nb', 10, measure)).toBe(3);
  });

  it('wraps at spaces to the width', () => {
    expect(wrappedLineCount('aaaa bbbb cccc', 9, measure)).toBe(2);
    expect(wrappedLineCount('aaaa bbbb cccc', 5, measure)).toBe(3);
  });

  it('breaks a word wider than the column across lines', () => {
    expect(wrappedLineCount('abcdefghij', 4, measure)).toBe(3);
  });

  it('counts every line by default, and stops at an explicit cap', () => {
    const many = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
    expect(wrappedLineCount(many, 50, measure)).toBe(100);
    expect(wrappedLineCount(many, 50, measure, 20)).toBe(20);
  });
});
