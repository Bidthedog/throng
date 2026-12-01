import { describe, expect, it, vi } from 'vitest';
import { MAX_EMBED_REF_LENGTH } from '@throng/core';
import type { StateInline } from 'markdown-it';
import { closeAfter, headBefore } from '../../../src/renderer/preview/providers/markdown/inline-close.js';
import { createMarkdownPipeline, type PipelineContext } from '../../../src/renderer/preview/providers/markdown/pipeline.js';

/**
 * 082 FR-059, SC-025 — rendering Markdown takes time in line with the document's size for any input, including
 * wikilink and embed brackets that never close. Recognising either looks no further than the inline run that holds it,
 * and searches that run for a closer once however many openers it holds.
 *
 * Layer: unit. Wall-clock ratios of a pipeline render swing with the machine's load and the engine's memory scan speed,
 * so the guarantee is pinned on the work done: how many times the run is searched and how much text is read.
 */
const render = (text: string): string => createMarkdownPipeline(vi.fn((html: string, _c: PipelineContext) => html)).render(text).fragment;

/** An inline run that counts how often, and how far, it is searched. */
function countingRun(src: string) {
  const searches: number[] = [];
  const state = {
    src: {
      indexOf: (needle: string, from: number) => {
        searches.push(from);
        return src.indexOf(needle, from);
      },
      slice: (a: number, b: number) => src.slice(a, b),
    },
    posMax: src.length,
  } as unknown as StateInline;
  return { state, searches };
}

describe('the closer is searched for once per inline run (FR-059, SC-025)', () => {
  it('answers every opener of a run with no closer from one search', () => {
    const { state, searches } = countingRun('[[a '.repeat(50_000));
    for (let from = 2; from < 200_000; from += 4) expect(closeAfter(state, from)).toBe(-1);
    expect(searches).toHaveLength(1);
  });

  it('answers every opener ahead of one closer from one search', () => {
    const src = '[[ '.repeat(10_000) + ']]';
    const { state, searches } = countingRun(src);
    for (let from = 2; from < src.length - 2; from += 3) expect(closeAfter(state, from)).toBe(src.length - 2);
    expect(searches).toHaveLength(1);
  });

  it('searches again for an opener past the closer it remembered', () => {
    const { state, searches } = countingRun('[[a]] [[b]]');
    expect(closeAfter(state, 2)).toBe(3);
    expect(closeAfter(state, 8)).toBe(9);
    expect(searches).toHaveLength(2);
  });

  it('never reads more than the limit of a reference’s head', () => {
    const src = '![[' + 'x'.repeat(1_000_000) + ']]';
    const { state } = countingRun(src);
    const head = headBefore(state, 3, src.length - 2, 2048);
    expect(head.text.length).toBeLessThanOrEqual(2048);
    expect(head.cut).toBe(true);
  });
});

describe('many openers ahead of one closer read a bounded amount each (FR-059, T246)', () => {
  it.each(['[[|', '[[ |', '[[#|'])('%s repeated 5,000 times before one closer', (unit) => {
    const src = `${unit.repeat(5000)}]]`;
    const slice = vi.spyOn(String.prototype, 'slice');
    let read = 0;
    slice.mockImplementation(function (this: string, ...args: [number?, number?]) {
      const out = String.prototype.substring.call(this, args[0] ?? 0, args[1] ?? this.length);
      read += out.length;
      return out;
    });
    try {
      render(src);
    } finally {
      slice.mockRestore();
    }
    // Each opener reads at most a reference's worth of head (twice the embed limit, and the engine reads it more than once),
    // never the rest of the run: the total is linear in the openers, where reading to the closer was quadratic.
    expect(read).toBeLessThan(5000 * (MAX_EMBED_REF_LENGTH * 4 + 256));
  });
});

describe('the rules search the run once, however many openers it holds (FR-059, SC-025)', () => {
  it.each(['[[a ', '![[a.png ', '[[|', '![[a.txt|'])('%s repeated 5,000 times', (unit) => {
    const indexOf = vi.spyOn(String.prototype, 'indexOf');
    try {
      render(unit.repeat(5000));
      const closerSearches = indexOf.mock.calls.filter(([needle]) => needle === ']]').length;
      expect(closerSearches).toBeLessThan(20);
    } finally {
      indexOf.mockRestore();
    }
  });
});

describe('brackets that never close still render, in a document the size of a real one (FR-059)', () => {
  it.each(['[[a ', '![[a.png ', '[[|', '![[a.txt|'])('renders %s repeated without closing', (unit) => {
    expect(render(unit.repeat(3000)).length).toBeGreaterThan(0);
  });
});

describe('wikilinks and embeds still resolve (FR-059)', () => {
  it('turns a closed wikilink into a link, after unclosed openers', () => {
    expect(render('[[a [[Note]] and [[b')).toContain('data-throng-wiki-href');
  });

  it('keeps a link with an alias', () => {
    expect(render('[[Note|My Alias]]')).toContain('My Alias');
  });

  it('keeps an image embed an image, and a note embed literal', () => {
    expect(render('![[pic.png]]')).toContain('<img');
    expect(render('![[note.md]]')).toContain('![[note.md]]');
  });

  it('keeps a diagram embed a diagram placeholder', () => {
    expect(render('![[flow.mmd]]')).toContain('data-throng-embed');
  });

  it('keeps an embed with a long alias an embed', () => {
    expect(render(`![[flow.mmd|${'t'.repeat(5000)}]]`)).toContain('data-throng-embed');
  });
});
