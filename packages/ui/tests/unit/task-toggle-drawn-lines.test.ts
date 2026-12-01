import { describe, expect, it, vi } from 'vitest';
import { applyTaskToggle, locateTaskToggle, taskItemText, taskOccurrence } from '@throng/core';
import { createMarkdownPipeline, type PipelineContext } from '../../src/renderer/preview/providers/markdown/pipeline.js';
import { drawnTaskLines } from '../../src/main/drawn-task-lines.js';

/**
 * 082 FR-067 (T272) — the lines the toggle may change are the ones the preview's own Markdown parse draws as task
 * boxes, not a guess at which lines look like one: indented code, a comment, a fence and an HTML block all hold text that
 * reads as a task and is never drawn.
 *
 * Layer: unit — main's reading of a text, set against the pipeline's own drawing of it.
 */
function pipelineLines(text: string): number[] {
  const sanitise = vi.fn((out: string, _context: PipelineContext) => out);
  const out = createMarkdownPipeline(sanitise).render(text).fragment;
  return [...out.matchAll(/<input type="checkbox" data-task-line="(\d+)"/g)].map((m) => Number(m[1]));
}

const FIXTURES: Record<string, string> = {
  'a plain list': '- [ ] a\n- [x] b\n',
  'indented code before a task': '    - [ ] same\n\n- [ ] same\n',
  'a comment': '<!--\n- [ ] same\n-->\n- [ ] same\n',
  'a fence': '```\n- [ ] same\n```\n- [ ] same\n',
  'a nested item': '- [ ] a\n  - [ ] b\n    - [x] c\n',
  'a quoted list': '> - [ ] a\n> - [x] b\n',
  'an html block': '<div>\n- [ ] same\n</div>\n\n- [ ] same\n',
  'a numbered list': '1. [ ] a\n2. [x] b\n',
  'front matter': '---\ntitle: x\n---\n- [ ] a\n',
};

describe('the toggle reads the lines the preview draws (FR-067)', () => {
  it.each(Object.entries(FIXTURES))('%s', (_name, text) => {
    expect([...drawnTaskLines(text)].sort((a, b) => a - b)).toEqual(pipelineLines(text).sort((a, b) => a - b));
  });
});

describe('locating with the drawn lines (FR-067)', () => {
  it('does not find a task line the preview did not draw, and counts only drawn ones', () => {
    const text = '    - [ ] same\n\n- [ ] same\n';
    const drawn = drawnTaskLines(text);
    // Only the drawn item counts, so a request naming the undrawn line reaches the one drawn item, never the code.
    expect(locateTaskToggle(text, 0, false, 'same', undefined, drawn)).toMatchObject({ ok: true, line: 2 });
    expect(taskOccurrence(text, 2, 'same', drawn)).toEqual({ index: 0, of: 1 });
    const located = locateTaskToggle(text, 2, false, 'same', { index: 0, of: 1 }, drawn);
    expect(located.ok && applyTaskToggle(text, located)).toBe('    - [ ] same\n\n- [x] same\n');
    // The text itself reads as a task for the old heuristic.
    expect(taskItemText('    - [ ] same')).toBe('same');
  });
});
