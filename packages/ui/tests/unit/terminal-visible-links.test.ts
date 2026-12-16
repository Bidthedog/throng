/**
 * The terminal body menu's Links submenu lists each link in view once (#442, the maintainer's hand test: "there should
 * be no duplicate links in the context menu - they should merge into one entry").
 *
 * Two marks are one link when choosing either would open the same place: the same address, or the same file at the
 * same line. A file written two ways (`./src/a.ts` and `src/a.ts`, or a `file:` hyperlink to a path also printed as
 * text) is still one file. The same file at two lines is two places.
 *
 * Layer: unit. `visibleLinksOf` is the whole of the submenu's list; `toLink` here is what the terminal passes it.
 */
import { describe, expect, it } from 'vitest';
import type { MarkedLink } from '../../src/renderer/terminal/link-marks.js';
import type { HoveredLink } from '../../src/renderer/terminal/hovered-link.js';
import { visibleLinksOf } from '../../src/renderer/terminal/visible-links.js';

let row = 0;
const at = (): MarkedLink['range'] => {
  row += 1;
  return { start: { x: 1, y: row }, end: { x: 10, y: row } };
};
const web = (uri: string): MarkedLink => ({ kind: 'web', text: uri, range: at() });
const osc8 = (uri: string): MarkedLink => ({ kind: 'osc8', text: uri, uri, range: at() });
const file = (text: string, line?: number): MarkedLink => ({
  kind: 'file',
  text,
  range: at(),
  ...(line === undefined ? {} : { position: { line }, positionText: `:${line}` }),
});

const toLink = (mark: MarkedLink): HoveredLink | null =>
  mark.kind === 'file'
    ? {
        kind: 'file',
        request: { text: mark.text, kind: 'detectedPath', panelId: 'p' },
        ...(mark.position === undefined ? {} : { position: mark.position }),
      }
    : mark.uri !== undefined && mark.uri.startsWith('file:')
      ? { kind: 'file', request: { text: mark.uri, kind: 'fileHyperlink', panelId: 'p' } }
      : { kind: 'web', uri: mark.uri ?? mark.text };

const labels = (marks: MarkedLink[]): string[] => visibleLinksOf(marks, toLink).map((l) => l.label);

describe('the Links submenu lists each link once', () => {
  it('one address printed twice, once as text and once as a hyperlink', () => {
    expect(labels([web('https://throng-ide.com/guide/'), osc8('https://throng-ide.com/guide/'), web('https://throng-ide.com/guide/')])).toEqual([
      'https://throng-ide.com/guide/',
    ]);
  });

  it('one file written as ./src/a.ts and as src/a.ts', () => {
    expect(labels([file('./src/a.ts'), file('src/a.ts')])).toEqual(['./src/a.ts']);
  });

  it('one absolute file printed as a path and declared as a file: hyperlink', () => {
    expect(labels([file('/data/notes/a.md'), osc8('file:///data/notes/a.md')])).toEqual(['/data/notes/a.md']);
  });

  it('keeps the same file at two lines as two rows, and the same line twice as one', () => {
    expect(labels([file('src/a.ts', 12), file('src/a.ts', 30), file('./src/a.ts', 12)])).toEqual(['src/a.ts:12', 'src/a.ts:30']);
  });
});

// 083 manual test — a joined line crossing the edge of the view marked links that were off screen.
describe('the Links submenu lists only links on screen', () => {
  const span = (text: string, from: number, to: number): MarkedLink => ({
    kind: 'web',
    text,
    range: { start: { x: 1, y: from }, end: { x: 10, y: to } },
  });
  const inView = (marks: MarkedLink[]): string[] =>
    visibleLinksOf(marks, toLink, { top: 11, bottom: 20 }).map((l) => l.label);

  it('leaves out a link wholly above or below the view', () => {
    expect(inView([span('https://above.example', 9, 10), span('https://on.example', 12, 12), span('https://below.example', 21, 22)])).toEqual([
      'https://on.example',
    ]);
  });

  it('keeps a link with any row on screen', () => {
    expect(inView([span('https://top.example', 10, 11), span('https://bottom.example', 20, 21)])).toEqual([
      'https://top.example',
      'https://bottom.example',
    ]);
  });
});
