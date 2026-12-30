/**
 * #922 — a long Markdown document is prepared and laid out in pieces, and what is drawn is the same as when it was not.
 *
 * Layer: component — the real sanitiser over a DOM, and the order the body's own draw puts nodes on the page.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarkdownRenderer } from '../../src/renderer/preview/providers/markdown/markdown-renderer.js';
import { MarkdownBody } from '../../src/renderer/preview/providers/markdown/markdown-body.js';
import * as turns from '../../src/renderer/common/next-turn.js';

vi.mock('@lezer/highlight', async (original) => {
  const actual = await original<typeof import('@lezer/highlight')>();
  return { ...actual, highlightCode: vi.fn(actual.highlightCode) };
});
// Pieces small enough that a document jsdom draws quickly has several.
vi.mock('../../src/renderer/preview/providers/markdown/insert-in-pieces.js', async (original) => ({ ...(await original<object>()), BLOCKS_AT_ONCE: 60 }));

const ENV = { panelId: 'p', docPath: '/r/a.md', projectRoot: '/r', remoteImages: false, imageRevision: 0, frontMatter: true, linkWording: {}, typesetMath: false } as never;

const long = (word: string, blocks: number): string =>
  Array.from({ length: blocks }, (_, i) => `## ${word} ${i}\n\nSome **bold** [link](./x${i}.md) and \`code\`.\n\n- [ ] one\n- two\n`).join('\n');

/** A few long sections. Pieces are cut by length and jsdom's time goes on elements, so this is several pieces for little. */
const wide = (word: string, sections = 10): string =>
  long(word, sections).replaceAll('Some ', 'Some words that fill the piece. '.repeat(50));

/** Enough top-level blocks to be laid out in pieces, few enough that jsdom draws three of them quickly. */
const SECTIONS = 40;
const DRAWN = { timeout: 10_000 };

const html = (fragment: DocumentFragment): string => {
  const host = document.createElement('div');
  host.append(fragment);
  return host.innerHTML;
};

describe('a document sanitised in pieces', () => {
  const renderer = createMarkdownRenderer(window as never);

  it.each([
    ['a long document', wide('Heading', 20)],
    ['raw HTML open across blocks', `${wide('A')}\n\n<details><summary>S</summary>\n\n${wide('B')}\n\n</details>\n\n${wide('C')}`],
    ['a tag never closed', `${wide('A')}\n\n<b>\n\n${wide('B')}`],
    ['hostile markup', `${wide('A')}\n\n<img src=x onerror=alert(1)><script>alert(1)</script>\n\n<a href="javascript:alert(1)">x</a>\n\n${wide('B')}`],
  ])('is the document sanitised whole: %s', async (_name, text) => {
    expect(renderer.prepare(text, ENV).pieces.length, 'the test is about a document of several pieces').toBeGreaterThan(2);
    const pieces = await renderer.renderInPieces(text, ENV, () => false);
    expect(html(pieces!.fragment)).toBe(html(renderer.render(text, ENV).fragment));
  });

  it('is nothing for an empty document', async () => {
    expect(html((await renderer.renderInPieces('', ENV, () => false))!.fragment)).toBe(html(renderer.render('', ENV).fragment));
  });

  it('is abandoned part-way when asked', async () => {
    let asked = 0;
    expect(await renderer.renderInPieces(wide('A', 20), ENV, () => (asked += 1) > 3)).toBeNull();
  });
});

describe('drawing a long document', () => {
  let waiting: (() => void)[] = [];
  let held = false;
  const onDrawn = vi.fn();
  const base = {
    panelId: 'p', projectRoot: '/r', onFollow: vi.fn(), onDrawn, onBodyFailure: vi.fn(), onViewStateCapture: vi.fn(),
    remoteImages: false, imageRevision: 0, providerSettings: {}, initialViewState: undefined,
  };
  const body = (text: string, filePath = '/r/a.md') =>
    createElement(MarkdownBody as never, { ...base, filePath, content: { kind: 'text', text } } as never);
  const el = (): HTMLElement => document.querySelector<HTMLElement>('.preview-markdown')!;
  const drain = (): Promise<void> => act(async () => {
    while (waiting.length > 0) {
      waiting.shift()!();
      await Promise.resolve();
    }
  });

  beforeEach(() => {
    waiting = [];
    held = false;
    onDrawn.mockClear();
    // Every piece is a turn of its own, taken when the test says while `held`.
    vi.spyOn(performance, 'now').mockImplementation((() => { let t = 0; return () => (t += 20); })());
    vi.spyOn(turns, 'nextTurn').mockImplementation((resume) => void (held ? waiting.push(resume) : setTimeout(resume, 0)));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('never shows part of it', async () => {
    held = true;
    const seen = new Set<string>();
    const observer = new MutationObserver(() => {
      if (el().style.opacity !== '0') seen.add(String(el().querySelectorAll('h2').length));
    });
    render(body(long('A', SECTIONS)));
    observer.observe(el(), { childList: true, attributes: true });
    await waitFor(async () => {
      await drain();
      expect(onDrawn).toHaveBeenCalled();
    }, DRAWN);
    await act(async () => undefined);
    observer.disconnect();
    expect(el().querySelectorAll('h2')).toHaveLength(SECTIONS);
    expect([...seen].filter((n) => n !== String(SECTIONS) && n !== '0')).toEqual([]);
  });

  it('keeps what is shown until newer text is ready, and draws the last of several', async () => {
    const { rerender } = render(body(long('First', SECTIONS)));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledTimes(1), DRAWN);
    held = true;
    rerender(body(long('Second', SECTIONS)));
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0), DRAWN);
    expect(el().textContent).toContain('First 0');
    rerender(body(long('Third', SECTIONS)));
    rerender(body(long('Fourth', SECTIONS)));
    await waitFor(async () => {
      await drain();
      expect(el().textContent).toContain(`Fourth ${SECTIONS - 1}`);
    }, DRAWN);
    // The draw under way was finished rather than thrown away; the one between was never started.
    expect(onDrawn).toHaveBeenCalledTimes(3);
  });

  it('answers with the place it is to be put at while it has not been drawn', async () => {
    held = true;
    let capture: () => unknown = () => undefined;
    const place = { line: 120, offsetRatio: 0.5 };
    const at = (text: string) => createElement(MarkdownBody as never, {
      ...base, filePath: '/r/a.md', content: { kind: 'text', text }, initialViewState: place,
      onViewStateCapture: (c: () => unknown) => void (capture = c),
    } as never);
    render(at(long('A', SECTIONS)));
    expect(capture(), 'before anything is on the page').toEqual(place);
    await waitFor(async () => {
      if (el().childNodes.length === 0) await act(async () => void waiting.shift()?.());
      expect(el().childNodes.length).toBeGreaterThan(0);
    }, DRAWN);
    expect(capture(), 'with part of it laid out').toEqual(place);
    await waitFor(async () => {
      await drain();
      expect(onDrawn).toHaveBeenCalled();
    }, DRAWN);
  });

  it('keeps the diagrams of the document on screen until the next one is ready', async () => {
    const drawing = (text: string, filePath: string) => createElement(MarkdownBody as never, {
      ...base, filePath, content: { kind: 'text', text }, providerSettings: { renderMermaid: true },
    } as never);
    const { rerender } = render(drawing('# A\n\n```mermaid\ngraph TD; A-->B\n```\n', '/r/a.md'));
    const host = (): Element | null => el().querySelector('[data-diagram-source], .preview-diagram-host');
    await waitFor(() => expect(host()?.childNodes.length).toBeGreaterThan(0), DRAWN);
    held = true;
    const code = ['a', 'b', 'c'].map((name) => `\n\n\`\`\`ts\nconst ${name} = 1;\n\`\`\`\n`).join('');
    rerender(drawing(long('B', SECTIONS) + code, '/r/b.md'));
    let turnsSeen = 0;
    while (el().textContent.includes('A') && el().querySelector('h1') !== null && turnsSeen < 400) {
      expect(host()?.childNodes.length, 'the diagram went blank while its document was still shown').toBeGreaterThan(0);
      await act(async () => {
        waiting.shift()?.();
        await new Promise((r) => setTimeout(r, 5));
      });
      turnsSeen += 1;
    }
    expect(turnsSeen, 'the test missed the moments it is about').toBeGreaterThan(3);
    await waitFor(async () => {
      await drain();
      expect(onDrawn).toHaveBeenCalledWith('/r/b.md');
    }, DRAWN);
  });

  it('leaves a short file that arrives while a long one is being laid out on screen', async () => {
    held = true;
    const { rerender } = render(body(long('Old', SECTIONS)));
    await waitFor(async () => {
      if (el().childNodes.length === 0) await act(async () => void waiting.shift()?.());
      expect(el().childNodes.length).toBeGreaterThan(0);
    }, DRAWN);
    expect(el().style.opacity, 'the test missed the moment it is about').toBe('0');
    vi.mocked(performance.now).mockImplementation(() => 0); // short enough to be one piece of work
    rerender(body('# Short\n', '/r/b.md'));
    // Time to draw it in, before the long one's next turn comes.
    await act(() => new Promise((r) => setTimeout(r, 100)));
    await waitFor(async () => {
      await drain();
      expect(onDrawn).toHaveBeenCalledWith('/r/b.md');
    }, DRAWN);
    await drain();
    expect(el().textContent.trim()).toBe('Short');
    expect(el().style.opacity).toBe('');
  });

  it('is drawn with one code block its grammar cannot read, and the others coloured', async () => {
    const { highlightCode } = await import('@lezer/highlight');
    const { highlightCode: real } = await vi.importActual<typeof import('@lezer/highlight')>('@lezer/highlight');
    vi.mocked(highlightCode).mockImplementation((text, ...rest) => {
      if (text.startsWith('const a')) throw new Error('this grammar cannot read this text');
      real(text, ...rest);
    });
    const code = `\n\n\`\`\`ts\nconst a = 1;\n\`\`\`\n\n\`\`\`ts\nconst b = 2;\n\`\`\`\n`;
    render(body(long('Code', SECTIONS) + code));
    await waitFor(() => expect(onDrawn).toHaveBeenCalled(), DRAWN);
    expect(base.onBodyFailure).not.toHaveBeenCalled();
    const blocks = [...el().querySelectorAll('pre > code')];
    expect(blocks.map((b) => b.textContent)).toEqual(['const a = 1;\n', 'const b = 2;\n']);
    expect(blocks.map((b) => b.querySelectorAll('span').length > 0)).toEqual([false, true]);
  });

  it('abandons it for another file, and draws that one', async () => {
    held = true;
    const { rerender } = render(body(long('Old', SECTIONS)));
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0), DRAWN);
    rerender(body('# New file\n', '/r/b.md'));
    await waitFor(async () => {
      await drain();
      expect(onDrawn).toHaveBeenCalled();
    }, DRAWN);
    await drain();
    expect(onDrawn.mock.calls).toEqual([['/r/b.md']]);
    expect(el().textContent.trim()).toBe('New file');
    expect(el().style.opacity).toBe('');
  });
});
