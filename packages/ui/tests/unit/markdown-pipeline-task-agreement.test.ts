import { describe, expect, it, vi } from 'vitest';
import { locateTaskToggle, taskItemText, taskOccurrence } from '@throng/core';
import { createMarkdownPipeline, type PipelineContext } from '../../src/renderer/preview/providers/markdown/pipeline.js';

/**
 * 082 FR-067, SC-030 — the preview draws as a task box only what the toggle can locate. Every box the pipeline draws
 * names a line the toggle finds, with the text and occurrence the renderer would send.
 *
 * Node, not jsdom: the sanitiser is a pass-through spy, so this is the pipeline's own HTML.
 */
function drawnLines(text: string): number[] {
  const sanitise = vi.fn((out: string, _context: PipelineContext) => out);
  const out = createMarkdownPipeline(sanitise).render(text).fragment;
  return [...out.matchAll(/<input type="checkbox" data-task-line="(\d+)"/g)].map((m) => Number(m[1]));
}

const FIXTURES: Record<string, string> = {
  'a plain item': '- [ ] x\n',
  'a no-break space after the box': '- [ ] x\n',
  'a no-break space before the box': '- [ ] x\n',
  'a marker inside a marker': '- - [ ] x\n',
  'a box with no text': '- [ ]\n',
  'the same text inside an HTML comment': '<!--\n- [ ] x\n-->\n- [ ] x\n',
  'the same text inside a fence': '```\n- [ ] x\n```\n- [ ] x\n',
  'a numbered item in a quote': '> 1. [x] done\n',
};

describe('every box the preview draws is one the toggle can locate (FR-067)', () => {
  it.each(Object.entries(FIXTURES))('%s', (_name, text) => {
    const lines = text.split('\n');
    for (const line of drawnLines(text)) {
      const source = lines[line] ?? '';
      const itemText = taskItemText(source);
      expect(itemText, `line ${line} is drawn as a task, but the toggle does not read it as one`).not.toBeNull();
      const checked = /\[[xX]\]/.test(source);
      const located = locateTaskToggle(text, line, checked, itemText as string, taskOccurrence(text, line, itemText as string));
      expect(located.ok, `line ${line}`).toBe(true);
      if (located.ok) expect(located.line).toBe(line);
    }
  });
});
