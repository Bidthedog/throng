/**
 * #922 — a long document's HTML is cut into pieces that can be sanitised one at a time. Each piece is parsed alone, so a
 * cut may fall only where the whole document has nothing open.
 */
import { describe, expect, it } from 'vitest';
import { createMarkdownPipeline } from '../../src/renderer/preview/providers/markdown/pipeline.js';
import { OpenHtml } from '../../src/renderer/preview/providers/markdown/open-html.js';

const pipeline = createMarkdownPipeline((html) => html);
/** The pieces of `text` when every block may end one. */
const pieces = (text: string): string[] => [...pipeline.prepare(text, undefined, 1).pieces];
const whole = (text: string): string => pipeline.render(text).fragment.replace(/[0-9a-f]{16}/g, 'N');

describe('the pieces of a document', () => {
  it('are its top-level blocks, lists, quotes and tables whole', () => {
    expect(pieces('# One\n\ntext\n\n- a\n  - b\n- c\n\n> q\n>\n> r\n\n|a|\n|-|\n|b|\n')).toHaveLength(5);
  });

  it.each([
    ['prose', '# A\n\nOne *two*\n\n1. x\n2. y\n\n```js\nlet a;\n```\n\n---\n\nend [[Wiki]] ![i](p.png)\n'],
    ['front matter', '---\ntitle: T\n---\n\n# A\n\ntext\n'],
    ['raw HTML', 'a\n\n<div>\n\n**in**\n\n</div>\n\nb <b>bold\n\nstill</b>\n\nc\n'],
    ['a task list and a table', '- [ ] a\n- [x] b\n\n|a|b|\n|:-|-:|\n|1|2|\n'],
  ])('are, end to end, the whole of it: %s', (_name, text) => {
    expect(pieces(text).join('').replace(/[0-9a-f]{16}/g, 'N')).toBe(whole(text));
  });

  it('never end inside an element raw HTML left open', () => {
    const cut = pieces('before\n\n<details>\n\n# In\n\ntext\n\n</details>\n\nafter\n');
    expect(cut).toHaveLength(3);
    expect(cut[1]).toContain('<details>');
    expect(cut[1]).toContain('</details>');
  });

  it('never end inside a tag opened in the middle of a sentence', () => {
    expect(pieces('a <b>bold\n\nmore\n\nend</b> x\n\nafter\n')).toHaveLength(2);
  });

  it('are one from an element that is never closed to the end', () => {
    expect(pieces('a\n\n<div>\n\nb\n\nc\n')).toHaveLength(2);
  });

  it.each([
    ['a comment', '<!-- <div> -->\n\na\n\nb\n', 3],
    ['an element with no content', 'a <br> b <img src="x"> c\n\nb\n', 2],
    ['a stray closing tag', 'a </i> b\n\nb\n', 2],
    ['a closing tag inside an attribute', '<div title="</div>">\n\na\n\n</div>\n\nb\n', 2],
    ['a tag never finished', 'a\n\n<div class="x\n\nb\n\nc\n', 2],
    ['a comment that closes at once', '<!--><div>-->\n\na\n\nb\n', 1],
    ['a quote that is part of an attribute name', '<hr a"b><div c"d>\n\na\n\nb\n', 1],
    ['a quote inside an unquoted value', '<div a=b"c>d</div>\n\na\n\nb\n', 3],
    ['a closing tag inside a processing instruction', '<div>\n<?x </div>\n?>\n\na\n\nb\n', 1],
  ])('read raw HTML as a browser would: %s', (_name, text, count) => {
    expect(pieces(text)).toHaveLength(count);
  });

  it.each([
    ['a tag name with no end', `<div ${'<a'.repeat(1_000)}`],
    ['code after a tag with no end', `<div ${'for (let i = 0; i <count; i++) {} '.repeat(3_000)}`],
    ['spaces before an equals sign', `<div ${'a   '.repeat(30_000)}`],
    ['comments with no end', '<!-- '.repeat(20_000)],
    ['comments that end', '<!-- a -->'.repeat(10_000)],
    ['values with no closing quote', `<div ${`a="b' `.repeat(20_000)}`],
  ])('are found in time that grows with the document only: %s', (_name, html) => {
    const open = new OpenHtml();
    const started = performance.now();
    open.read(html);
    // Milliseconds when linear; the scan this replaced took three seconds on the first.
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('gather small blocks together, up to about the size asked for', () => {
    const text = Array.from({ length: 100 }, (_, i) => `paragraph ${i}`).join('\n\n');
    const cut = pipeline.prepare(text, undefined, 1000).pieces;
    expect(cut.length).toBeGreaterThan(3);
    expect(cut.length).toBeLessThan(12);
  });

  it('carry the whole document’s headings and wikilinks', () => {
    const prepared = pipeline.prepare('# A\n\n[[x]]\n\n# A\n', undefined, 1);
    expect(prepared.headings.map((h) => h.slug)).toEqual(['a', 'a-1']);
    expect(prepared.wikiTargets).toHaveLength(1);
  });
});
