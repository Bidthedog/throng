/**
 * 082 FR-067, SC-030 — the toggle locates only a task the preview can draw. A line inside an HTML comment or a fenced
 * code block is never drawn as a task, so the toggle does not find it, count it among identical items or change it.
 *
 * Layer: unit — the locator is pure. What the preview draws, against this locator, is
 * `packages/ui/tests/unit/markdown-pipeline-task-agreement.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { locateTaskToggle, taskOccurrence, applyTaskToggle } from '../../../src/preview/task-toggle.js';

describe('a task line the preview does not draw', () => {
  it('is not found inside an HTML comment', () => {
    const text = '<!--\n- [ ] hidden\n-->\n';
    expect(locateTaskToggle(text, 1, false, 'hidden')).toEqual({ ok: false, reason: 'not-found' });
  });

  it('is not found inside a fenced code block', () => {
    const text = '```md\n- [ ] sample\n```\n~~~\n- [ ] other\n~~~\n';
    expect(locateTaskToggle(text, 1, false, 'sample')).toEqual({ ok: false, reason: 'not-found' });
    expect(locateTaskToggle(text, 4, false, 'other')).toEqual({ ok: false, reason: 'not-found' });
  });

  it('is not counted among identical items, so the drawn one is the only occurrence', () => {
    const text = '<!--\n- [ ] same\n-->\n- [ ] same\n';
    expect(taskOccurrence(text, 3, 'same')).toEqual({ index: 0, of: 1 });
    const located = locateTaskToggle(text, 3, false, 'same', { index: 0, of: 1 });
    expect(located.ok && applyTaskToggle(text, located)).toBe('<!--\n- [ ] same\n-->\n- [x] same\n');
  });

  // 082 FR-067 (T302): the drawn count must equal main's, the single-match case included.
  it('refuses when the preview drew two identical items and the source now holds one', () => {
    const text = '- [ ] same\n';
    expect(locateTaskToggle(text, 0, false, 'same', { index: 1, of: 2 })).toEqual({ ok: false, reason: 'ambiguous' });
    expect(locateTaskToggle(text, 0, false, 'same', { index: 0, of: 1 }).ok).toBe(true);
    expect(locateTaskToggle(text, 0, false, 'same').ok).toBe(true);
  });

  it('still finds a task after a comment or fence has closed', () => {
    const text = '<!-- a -->\n- [ ] one\n```\n- [ ] no\n```\n- [ ] two\n';
    expect(locateTaskToggle(text, 1, false, 'one').ok).toBe(true);
    expect(locateTaskToggle(text, 5, false, 'two').ok).toBe(true);
  });

  it('keeps a task whose text only looks like a comment or a fence', () => {
    expect(locateTaskToggle('- [ ] <!-- keep\n', 0, false, '<!-- keep').ok).toBe(true);
  });
});
