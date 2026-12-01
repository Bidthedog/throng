import MarkdownIt from 'markdown-it';
import { splitFrontMatter, taskItemText } from '@throng/core';

/**
 * 082 FR-067 — the document lines the Markdown preview draws as task boxes, from the same kind of parse the preview
 * makes: a list item whose first text is `[ ]` or `[x]`, on a line the toggle reads as a task. The toggle may change only
 * these, so indented code, an HTML block, a comment or a fence that holds text shaped like a task is never counted among
 * identical items and never changed.
 *
 * Main reads a document with the block rules the preview uses (`html: true`, the CommonMark list and code rules). The
 * preview's extra rules (callouts, maths, wikilinks) change inline content and a few block kinds, and a difference there
 * costs a refusal of the toggle, never a write at another item.
 */
const md = new MarkdownIt({ html: true, linkify: false, typographer: false, breaks: false });

const MARKER = /^\[([ xX])\](?:[ \t]|$)/;

export function drawnTaskLines(text: string): ReadonlySet<number> {
  const split = splitFrontMatter(text);
  const lines = text.split(/\r\n|\n|\r/);
  const tokens = md.parse(split.body, {});
  const drawn = new Set<number>();
  for (let i = 2; i < tokens.length; i += 1) {
    const inline = tokens[i]!;
    if (inline.type !== 'inline' || tokens[i - 1]!.type !== 'paragraph_open' || tokens[i - 2]!.type !== 'list_item_open') continue;
    if (!MARKER.test(inline.content)) continue;
    const at = tokens[i - 2]!.map?.[0];
    if (at === undefined) continue;
    const line = at + split.bodyLineOffset;
    if (taskItemText(lines[line] ?? '') !== null) drawn.add(line);
  }
  return drawn;
}
