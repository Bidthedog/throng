/**
 * The editor's gutter is the same size whatever the file (maintainer's v1 review, 2026-11-28: "when switching between
 * a plain text file and a markdown file in an editor, the gutter changes size. Keep the same gutter size for all
 * editors.").
 *
 * Layer: component — the real editor, a tree-click open of a second file into the same panel. jsdom draws no widths,
 * so the size is held two ways: the gutter has the same columns for every language (the outline column is reserved
 * where nothing folds), and that column's width is fixed by the stylesheet rather than by its markers' icons.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { __resetFoldStateStore } from '../../src/renderer/editor/fold-state-store.js';
import { mountEditor } from './helpers/mount-editor.js';

afterEach(() => {
  __resetFoldStateStore();
});

/** The gutter's columns, left to right, by the class that names each. */
function columns(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>('.cm-gutters > .cm-gutter')].map((g) =>
    [...g.classList].filter((c) => c !== 'cm-gutter').sort().join(' '),
  );
}

describe('the editor gutter keeps one size across files (v1 review)', () => {
  it('draws the same gutter columns for a Markdown file and a plain text file opened into the same panel', async () => {
    const h = mountEditor({ doc: { text: '# Title\n\nBody\n', version: 1, absPath: 'C:/proj/note.md' } });
    await waitFor(() => expect(h.settingsLoaded()).toBe(true));
    await waitFor(() => expect(document.querySelector('.cm-throng-fold-gutter')).not.toBeNull());
    const markdown = columns(document);

    await h.openFile({ text: 'plain text\n', version: 1, absPath: 'C:/proj/notes.txt' });
    await waitFor(() => expect(document.querySelector('.cm-throng-fold-gutter')).toBeNull());
    const plain = columns(document);

    expect(plain.length, 'a plain text file keeps the outline column, empty').toBe(markdown.length);
    expect(plain.every((c, i) => c.includes('cm-throng-outline-gutter') === markdown[i]!.includes('cm-throng-outline-gutter'))).toBe(true);
    expect(plain.some((c) => c.includes('cm-throng-outline-gutter'))).toBe(true);
  });

  it('gives the outline column a fixed width in the stylesheet, so its markers never size it', () => {
    const css = readFileSync(resolve(__dirname, '../../src/renderer/editor/editor.css'), 'utf8');
    const rule = /\.cm-gutter\.cm-throng-outline-gutter\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule, 'a rule for the outline column').not.toBe('');
    const width = /(?:^|;)\s*width:\s*([^;]+);/.exec(rule)?.[1]?.trim();
    const min = /min-width:\s*([^;]+);/.exec(rule)?.[1]?.trim();
    expect(width).toBeDefined();
    expect(min, 'min-width equals width, so CodeMirror cannot grow it').toBe(width);
  });

  it('holds the line-number column at four digits at least, so a short file and a long one share a width', () => {
    const css = readFileSync(resolve(__dirname, '../../src/renderer/editor/editor.css'), 'utf8');
    const rule = /\.cm-gutter\.cm-lineNumbers\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(/min-width:\s*calc\(4ch \+ 8px\);/.test(rule), rule).toBe(true);
  });
});
