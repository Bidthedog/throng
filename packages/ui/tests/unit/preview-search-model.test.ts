/**
 * 047 T021 — the preview's find text model: what a preview's find bar actually searches over.
 *
 * research.md R1 — a `TreeWalker(SHOW_TEXT)` over the rendered body, concatenated, with a parallel
 * offset → (node, offset) map, so `editorMatches` (the same matcher the editor uses) can run over
 * RENDERED text rather than markdown source (`**bold**` is found as `bold`, FR-002).
 *
 * ══ WHY FAKE NODES ══
 *
 * The unit project runs in Node — no DOM (`scroll-anchor.test.ts`'s precedent). The walk is a decision
 * over a node's type, its children and its attributes; those are the inputs, so a structural fake
 * (`nodeType`, `nodeValue`, `childNodes`, `getAttribute`) stands in for the real `Text`/`Element`, and
 * a real DOM node satisfies the same shape unchanged when this runs against the actual preview body.
 */
import { describe, expect, it } from 'vitest';
import {
  buildPreviewTextModel,
  findPreviewMatches,
  locate,
  locateEnd,
  paintableMatches,
  sourceTextAt,
  type TextModelNode,
} from '../../src/renderer/preview/preview-search-model.js';
import { registerTextSource, type TextSource } from '../../src/renderer/preview/text-source.js';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/** A fake text node — the leaves the walk collects. */
function text(value: string): TextModelNode {
  return { nodeType: TEXT_NODE, nodeValue: value, childNodes: [] };
}

/** A fake element — attrs as a plain map, so `aria-hidden` and `class` read like the real DOM. */
function el(children: TextModelNode[], attrs: Record<string, string> = {}): TextModelNode {
  return {
    nodeType: ELEMENT_NODE,
    childNodes: children,
    getAttribute: (name: string) => attrs[name] ?? null,
  };
}

describe('buildPreviewTextModel — the walk (R1)', () => {
  it('concatenates every text node in document order', () => {
    const root = el([text('Hello '), el([text('world')]), text('!')]);
    expect(buildPreviewTextModel(root).text).toBe('Hello world!');
  });

  it('finds **bold** as "bold" — the model reads RENDERED text, never markdown source', () => {
    // markdown-it turns **bold** into <strong>bold</strong> long before this walk ever runs; the walk
    // just sees an element with the plain text "bold" inside it, exactly as any other span would.
    const root = el([text('before '), el([text('bold')], { class: 'strong' }), text(' after')]);
    const model = buildPreviewTextModel(root);
    expect(model.text).toBe('before bold after');
    expect(findPreviewMatches(model, 'bold', { caseSensitive: false, wholeWord: false })).toEqual([
      { from: 7, to: 11 },
    ]);
  });

  it('excludes anything aria-hidden — hidden front matter is absent from the model', () => {
    const root = el([
      el([text('title: Example\n')], { 'aria-hidden': 'true' }),
      el([text('# Heading')]),
    ]);
    expect(buildPreviewTextModel(root).text).toBe('# Heading');
  });

  it('excludes fold toggle and gutter controls, never their glyph text', () => {
    const root = el([
      el([text('▾')], { class: 'preview-fold-toggle' }),
      el([text('Section')]),
    ]);
    expect(buildPreviewTextModel(root).text).toBe('Section');
  });

  // 054 FR-032 — a diagram's labels are drawn, not text the reader can find; a match there opens the editor.
  it('excludes a rendered diagram, its labels and its toolbar', () => {
    const root = el([
      el([text('Before ')]),
      el([el([text('A node label')]), el([text('Fit')])], { class: 'preview-diagram-host' }),
      el([text('after')]),
    ]);
    expect(buildPreviewTextModel(root).text).toBe('Before after');
  });

  it('includes collapsed sections — folding hides them visually, not from the model', () => {
    // A collapsed section carries no aria-hidden and no fold-toggle class of its own: it is ordinary
    // content the reader has chosen not to look at, and Find must still be able to land on it (edge
    // case "Find across a fold", FR-040 reveals it on the way to the current match).
    const root = el([
      text('Intro '),
      el([text('Hidden by a fold, but still findable')], { class: 'section-body section-body--collapsed' }),
    ]);
    expect(buildPreviewTextModel(root).text).toBe('Intro Hidden by a fold, but still findable');
  });

  it('skips a text node with no characters without breaking the offset run', () => {
    const root = el([text('a'), text(''), text('b')]);
    const model = buildPreviewTextModel(root);
    expect(model.text).toBe('ab');
    expect(model.entries).toHaveLength(2);
  });
});

describe('locate — offset → (node, offset), for building a Range', () => {
  it('maps an offset back to its exact node and node-local offset', () => {
    const a = text('Hello ');
    const b = text('world');
    const model = buildPreviewTextModel(el([a, b]));
    expect(locate(model, 0)).toEqual({ node: a, offset: 0 });
    expect(locate(model, 5)).toEqual({ node: a, offset: 5 });
    expect(locate(model, 6)).toEqual({ node: b, offset: 0 }); // first char of the SECOND node
    expect(locate(model, 11)).toEqual({ node: b, offset: 5 }); // one past the last char, still valid
  });

  it('answers null past the end of the model', () => {
    const model = buildPreviewTextModel(el([text('abc')]));
    expect(locate(model, 4)).toBeNull();
  });
});

describe('locateEnd — a range END at a join stays in the node that ends there', () => {
  // Walk-through 2026-11-21 (MT-48): a match ending at the end of its paragraph ended at offset 0 of the next
  // paragraph's text, and Chromium gave that range a second client rect — a frame on the next line's first letter.
  it('ends a match that stops at a join in the node it stopped in', () => {
    const a = text('Loading text kept');
    const b = text('x squared');
    const model = buildPreviewTextModel(el([el([a]), el([b])]));
    expect(locateEnd(model, 17)).toEqual({ node: a, offset: 17 });
  });

  it('agrees with locate away from a join, and at the very start and end', () => {
    const a = text('Hello ');
    const b = text('world');
    const model = buildPreviewTextModel(el([a, b]));
    expect(locateEnd(model, 0)).toEqual({ node: a, offset: 0 });
    expect(locateEnd(model, 3)).toEqual({ node: a, offset: 3 });
    expect(locateEnd(model, 8)).toEqual({ node: b, offset: 2 });
    expect(locateEnd(model, 11)).toEqual({ node: b, offset: 5 });
    expect(locateEnd(model, 12)).toBeNull();
  });
});

describe('findPreviewMatches — the same matcher the editor uses (FR-001)', () => {
  const model = buildPreviewTextModel(el([text('Cat cat CATEGORY')]));

  it('is case-insensitive and matches substrings by default', () => {
    expect(findPreviewMatches(model, 'cat', { caseSensitive: false, wholeWord: false })).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
      { from: 8, to: 11 },
    ]);
  });

  it('honours match case', () => {
    expect(findPreviewMatches(model, 'cat', { caseSensitive: true, wholeWord: false })).toEqual([
      { from: 4, to: 7 },
    ]);
  });

  it('honours whole word', () => {
    expect(findPreviewMatches(model, 'cat', { caseSensitive: false, wholeWord: true })).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
    ]);
  });

  it('an empty term matches nothing', () => {
    expect(findPreviewMatches(model, '', { caseSensitive: false, wholeWord: false })).toEqual([]);
  });
});

describe('a registered text source (#875) — a body that draws only part of its text', () => {
  /** A source of `texts` drawing only the indices in `drawn`, recording what it is asked to reveal. */
  function sourceOver(texts: string[], drawn: Record<number, TextModelNode>) {
    const revealed: number[] = [];
    const source: TextSource = {
      texts: () => texts,
      nodeAt: (i) => drawn[i] ?? null,
      drawn: () => Object.keys(drawn).map(Number),
      reveal: (i) => void revealed.push(i),
      showMatch: () => {},
      startAt: () => 0,
      onDrawn: () => () => {},
    };
    return { source, revealed };
  }

  it('takes the root\'s text from its source, never its drawn children, one text per line', () => {
    const grid = el([text('1'), text('A'), text('drawn')]);
    const { source } = sourceOver(['', 'alpha', '', 'beta'], {});
    const off = registerTextSource(grid, source);
    try {
      const model = buildPreviewTextModel(el([text('before'), grid, text('after')]));
      expect(model.text).toBe('before\nalpha\nbeta\nafter');
      expect(findPreviewMatches(model, 'abe', { caseSensitive: false, wholeWord: false })).toEqual([]);
    } finally {
      off();
    }
  });

  it('locates a match in a drawn text in its node, and names the source text of one not drawn', () => {
    const node = text('beta');
    const grid = el([]);
    const { source } = sourceOver(['alpha', '', 'beta'], { 2: node });
    const off = registerTextSource(grid, source);
    try {
      const model = buildPreviewTextModel(el([grid]));
      const [a, b] = findPreviewMatches(model, 'a', { caseSensitive: false, wholeWord: false }).filter((_, i) => i === 0 || i === 2);
      expect(locate(model, a!.from)).toBeNull();
      expect(sourceTextAt(model, a!.from)).toEqual({ source, index: 0, offset: 0 });
      expect(locate(model, b!.from)).toEqual({ node, offset: 3 });
      expect(locateEnd(model, b!.to)).toEqual({ node, offset: 4 });
      expect(sourceTextAt(model, b!.from)).toEqual({ source, index: 2, offset: 3 });
    } finally {
      off();
    }
  });

  it('offers for painting the matches outside the source and in its drawn texts, never the rest of its block', () => {
    // 10,000 cells that each hold "x" but one, three of them drawn: a repaint on a scroll step costs the three, not the
    // 10,000 (a paint once resolved every match in the file).
    const texts = Array.from({ length: 10_000 }, (_, i) => (i === 3 ? '' : 'x'));
    const grid = el([]);
    const { source } = sourceOver(texts, { 9_998: text('x'), 5: text('x'), 6: text('x') });
    const off = registerTextSource(grid, source);
    try {
      const model = buildPreviewTextModel(el([text('x'), grid, text('x')]));
      const matches = findPreviewMatches(model, 'x', { caseSensitive: false, wholeWord: false });
      expect(matches).toHaveLength(10_001);
      // Match 0 is before the grid and 10,000 after it; cell i > 3 is match i (cell 3 is empty, so not a line).
      expect(paintableMatches(model, matches)).toEqual([0, 5, 6, 9_998, 10_000]);
    } finally {
      off();
    }
  });

  it('offers every match when the model has no source', () => {
    const model = buildPreviewTextModel(el([text('aaa')]));
    expect(paintableMatches(model, findPreviewMatches(model, 'a', { caseSensitive: false, wholeWord: false }))).toEqual([0, 1, 2]);
  });
});
