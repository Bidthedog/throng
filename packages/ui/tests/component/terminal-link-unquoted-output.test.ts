import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import { createFileLinkProvider } from '../../src/renderer/terminal/file-link-provider.js';
import type { MarkedLink } from '../../src/renderer/terminal/link-marks.js';
import { createLinkViewMarks, pathsWithSpaces, terminalViewScan } from '../../src/renderer/terminal/link-view-marks.js';
import { linkScanOptions } from '../../src/renderer/links/link-scan-options.js';
import { logicalLinesBetween, trackRedrawnWraps, trackWrittenWidths } from '../../src/renderer/terminal/logical-line.js';
import { visibleLinksOf } from '../../src/renderer/terminal/visible-links.js';

/**
 * #442 (maintainer's hand test, bash on Linux, in `…/test.with.dots`): `echo '…/test.with.dots/New folder (3)'` drew
 * the quoted path on the command line whole, but its output, the same path unquoted, stopped at the space. The Links
 * list showed two entries, the whole path and `…/test.with.dots/New`, which names nothing.
 *
 * From the output line alone the space rule is right to stop: `New folder (3)` ends in neither a separator nor a known
 * extension. What the terminal has is the command line above it, which names the same text whole. A path with a space
 * that the view shows whole is read whole wherever a line spells it.
 *
 * The bytes are bash 5's, captured through node-pty at 114 columns, where the command line wraps before `/New`.
 *
 * Layer: component, over a real xterm buffer and the view pass the terminal runs, so the rows are the rows bash drew.
 */

const COLS = 114;
const CWD = '/data/storage/git/throng_tests/test.with.dots';
const PROMPT = `spikeh@muhammad:${CWD}$ `;
const PATH = `${CWD}/New folder (3)`;
const BASH_BYTES =
  `\x1b[?2004h${PROMPT}echo '${CWD} \r/New folder (3)'\r\n` +
  `\x1b[?2004l\r${PATH}\r\n` +
  `\x1b[?2004h${PROMPT}`;

let term: Terminal | undefined;
let disposers: (() => void)[] = [];
afterEach(() => {
  for (const d of disposers) d();
  disposers = [];
  term?.dispose();
});

const settings = DEFAULT_APP_SETTINGS.editor.links;

/** The terminal after bash's bytes, with the view pass run once over every row. */
async function viewed(): Promise<{ readonly t: Terminal; readonly links: readonly MarkedLink[] }> {
  const t = new Terminal({ cols: COLS, rows: 10, allowProposedApi: true });
  const redrawn = trackRedrawnWraps(t);
  const widths = trackWrittenWidths(t);
  disposers.push(() => redrawn.dispose(), () => widths.dispose());
  await new Promise<void>((resolve) => t.write(BASH_BYTES, resolve));
  let links: readonly MarkedLink[] = [];
  const view = createLinkViewMarks({
    onRender: () => () => {},
    onBufferChange: () => () => {},
    logicalLinesInView: () => logicalLinesBetween(t.buffer.active, 1, t.rows, undefined, widths.widthsAt, redrawn.rejoinedAt),
    scan: terminalViewScan({ links: () => settings, detect: () => true, cwd: () => CWD }),
    oscLinksInView: () => [],
    draw: (drawn) => {
      links = drawn;
    },
    clear: () => {},
  });
  disposers.push(() => view.dispose());
  return { t, links };
}

describe('an unquoted path with a space, printed below the command line that quoted it', () => {
  it('draws the rows where the hand test did', async () => {
    const { t } = await viewed();
    expect(t.buffer.active.getLine(1)?.translateToString(true)).toBe("/New folder (3)'");
    expect(t.buffer.active.getLine(2)?.translateToString(true)).toBe(PATH);
  });

  it('marks the output whole, as the command line is', async () => {
    const { links } = await viewed();
    const files = links.filter((l) => l.kind === 'file');
    expect(files.map((l) => l.text)).toEqual([PATH, PATH]);
    expect(files[1]?.range).toEqual({ start: { x: 1, y: 3 }, end: { x: PATH.length, y: 3 } });
  });

  it('lists the path once in the Links list, and no truncated `…/New`', async () => {
    const { links } = await viewed();
    const listed = visibleLinksOf(links, (mark) => ({
      kind: 'file',
      request: { text: mark.text, kind: 'detectedPath', panelId: 'p' },
    }));
    expect(listed.map((l) => l.label)).toEqual([PATH]);
  });

  it('hovers the output whole, as the mark at rest reads it', async () => {
    const { t, links } = await viewed();
    const provider = createFileLinkProvider({
      terminal: t,
      detect: () => true,
      site: () => ({ panelId: 'p', baseDirectory: CWD }),
      onHover: () => {},
      follow: () => {},
      scanOptions: () => linkScanOptions(settings),
      shownWhole: () => pathsWithSpaces(links),
    });
    expect(provider.linksOnLine(3).map((l) => l.text)).toEqual([PATH]);
  });

  it('still stops at the space when no line on screen names the path whole', async () => {
    term = new Terminal({ cols: COLS, rows: 10, allowProposedApi: true });
    await new Promise<void>((resolve) => term!.write(`${PATH}\r\n`, resolve));
    let files: string[] = [];
    const view = createLinkViewMarks({
      onRender: () => () => {},
      onBufferChange: () => () => {},
      logicalLinesInView: () => logicalLinesBetween(term!.buffer.active, 1, term!.rows),
      scan: terminalViewScan({ links: () => settings, detect: () => true, cwd: () => CWD }),
      oscLinksInView: () => [],
      draw: (drawn) => {
        files = drawn.filter((l) => l.kind === 'file').map((l) => l.text);
      },
      clear: () => {},
    });
    disposers.push(() => view.dispose());
    expect(files).toEqual([`${CWD}/New`]);
  });
});
