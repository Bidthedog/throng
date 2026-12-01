import { describe, expect, it } from 'vitest';
import { locateTaskToggle, taskItemText, taskOccurrence } from '../../../src/preview/task-toggle.js';

/**
 * 082 FR-060 — finding a task item's source line takes time that grows in line with the document's size, whatever the
 * line's whitespace, so a toggle never holds the process past its budget.
 *
 * Layer: unit — pure functions over text, timed against a budget far above linear work and far below quadratic work.
 */
const BUDGET_MS = 1000;
const WIDE = 200_000;

function within(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe('locating a task line stays linear in the line’s whitespace (FR-060)', () => {
  it.each([
    ['spaces only', ' '.repeat(WIDE)],
    ['tabs only', '\t'.repeat(WIDE)],
    ['spaces then a bullet with no box', `${' '.repeat(WIDE)}- text`],
    ['spaces then a half box', `${' '.repeat(WIDE)}- [`],
    ['quote markers and spaces', `${'> '.repeat(WIDE / 2)}`],
    ['quote markers with no bullet', `${'>'.repeat(WIDE)}`],
    ['a bullet and a box followed by spaces', `- [ ]${' '.repeat(WIDE)}`],
    ['a box, long whitespace, then a line separator', `- [ ]${' '.repeat(WIDE)}\u2028`],
    ['a box, long whitespace, then a paragraph separator and text', `- [ ]${' '.repeat(WIDE)}\u2029 x`],
    ['a bullet and spaces with no box', `-${' '.repeat(WIDE)}x`],
  ])('%s', (_name, line) => {
    const text = `intro\n${line}\n- [ ] real task\n`;
    expect(within(() => locateTaskToggle(text, 2, false, 'real task'))).toBeLessThan(BUDGET_MS);
    expect(within(() => taskItemText(line))).toBeLessThan(BUDGET_MS);
    expect(within(() => taskOccurrence(text, 2, 'real task'))).toBeLessThan(BUDGET_MS);
  });

  it('still finds the task item after such a line', () => {
    const text = `${' '.repeat(WIDE)}\n- [ ] real task\n`;
    expect(locateTaskToggle(text, 1, false, 'real task')).toMatchObject({ ok: true, line: 1, insert: 'x' });
  });
});

describe('the task grammar is unchanged (FR-060)', () => {
  it.each([
    ['- [ ] a', 'a'],
    ['  * [x] b', 'b'],
    ['+ [X] c', 'c'],
    ['12. [ ] d', 'd'],
    ['3) [ ] e', 'e'],
    ['> - [ ] f', 'f'],
    ['> > 1. [x] g', 'g'],
    ['>- [ ] h', 'h'],
    ['- [ ]', ''],
    ['- [ ]   ', ''],
  ])('reads %s as a task item', (line, text) => {
    expect(taskItemText(line)).toBe(text);
  });

  it.each(['- [] a', '- [y] a', '-[ ] a', '1234567890. [ ] a', '- [ ]a', 'text - [ ] a', '[ ] a', '> text [ ] a'])('does not read %s as a task item', (line) => {
    expect(taskItemText(line)).toBeNull();
  });
});
