/**
 * MOVED DOWN from `component/content-menu-encoding.test.ts` (pass 2): the three menu builders render
 * nothing — they return `MenuAction[]` (059 FR-055, FR-057, FR-061).
 */
import { describe, expect, it } from 'vitest';
import { ENCODING_CHOICES } from '@throng/core';
import {
  encodingMenuItems,
  insertLineBreakItems,
  lineEndingMenuItems,
} from '../../src/renderer/editor/content-menu.js';

const ENCODING_ROWS = [
  // FR-070: the Unicode rows, the Windows Code Pages submenu, Reopen.
  ...ENCODING_CHOICES.filter((c) => c.group === 'unicode').map((c) => `menu-item-encoding-${c.encoding}${c.hasBom ? '-bom' : ''}`),
  'menu-item-encoding-codepages',
  'menu-item-Reopen with Encoding…',
];
const LINE_ENDING_ROWS = [
  'menu-item-line-ending-lf',
  'menu-item-line-ending-cr',
  'menu-item-line-ending-crlf',
  'menu-item-line-ending-mixed',
  'menu-item-insert-line-break-lf',
  'menu-item-insert-line-break-cr',
  'menu-item-insert-line-break-crlf',
];

describe('the builders (059 FR-055, FR-057, FR-061)', () => {
  it('every encoding and line-ending row declares the viewState section', () => {
    const items = [
      ...encodingMenuItems({
        current: { encoding: 'utf8', hasBom: false },
        canReopen: true,
        change: () => {},
        openReopenPicker: () => {},
      }),
      ...lineEndingMenuItems({ lineEnding: 'lf', mixed: false, convert: () => {} }),
    ];
    expect(items.map((i) => i.testId)).toEqual([...ENCODING_ROWS, ...LINE_ENDING_ROWS.slice(0, 4)]);
    for (const item of items) expect(item.section).toBe('viewState');
  });

  // Insert Line Break acts at the caret, so it is the body menu's, in the Content section (the maintainer, 2026-12-07).
  it('Insert Line Break declares the content section', () => {
    const items = insertLineBreakItems({ insert: () => {} });
    expect(items.map((i) => i.testId)).toEqual(LINE_ENDING_ROWS.slice(4));
    expect(items[1]?.label).toBe('Line Break (CR)');
    for (const item of items) expect(item.section).toBe('content');
  });
});
