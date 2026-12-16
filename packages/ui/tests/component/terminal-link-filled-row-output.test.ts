import { scanLinkLine } from '@throng/core';
import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import { logicalLinesBetween, trackRedrawnWraps, trackWrittenWidths } from '../../src/renderer/terminal/logical-line.js';

/**
 * #442 (maintainer's hand test, bash on Linux): in `…/UPPER TEST`, `echo http://test.com` printed `http://test.com` on
 * the next row, and the Links list showed one link, `http://test.comhttp://test.com`.
 *
 * The prompt and the command are 79 characters, and the terminal was 79 columns wide, so the command filled its row
 * exactly. readline then writes a space, which the terminal wraps onto the next row, and a carriage return (` \r`), so
 * the cursor sits on that row. On Enter it moves back up, rewrites the last character, and sends `\r\n`: that line feed
 * enters the row holding readline's space, and the output is written over it. The redraw rule took that space for a
 * row bash was redrawing in place and joined the output to the command line.
 *
 * The bytes below are bash 5's, captured through node-pty at 79 columns with this prompt.
 *
 * Layer: component, over a real xterm buffer: the defect is what the buffer holds at the line feed, which a hand-built
 * buffer would only restate.
 */

const COLS = 79;
const PROMPT = 'spikeh@muhammad:/data/storage/git/throng_tests/UPPER TEST$ ';
const BASH_BYTES =
  `\x1b[?2004h${PROMPT}echo http://test.com \r` +
  `\x1b[A${'\x1b[C'.repeat(78)}\x1b[Km\r\n` +
  `\x1b[?2004l\rhttp://test.com\r\n` +
  `\x1b[?2004h${PROMPT}`;

let term: Terminal | undefined;
let redrawn: ReturnType<typeof trackRedrawnWraps> | undefined;
let widths: ReturnType<typeof trackWrittenWidths> | undefined;
afterEach(() => {
  redrawn?.dispose();
  widths?.dispose();
  term?.dispose();
});

async function written(text: string): Promise<Terminal> {
  const t = new Terminal({ cols: COLS, rows: 24, allowProposedApi: true });
  redrawn = trackRedrawnWraps(t);
  widths = trackWrittenWidths(t);
  await new Promise<void>((resolve) => t.write(text, resolve));
  return t;
}

describe('output after a command line that exactly fills its row', () => {
  it('fills the row where the hand test did', async () => {
    expect(`${PROMPT}echo http://test.com`).toHaveLength(COLS);
    term = await written(BASH_BYTES);
    expect(term.buffer.active.getLine(1)?.translateToString(true)).toBe('http://test.com');
  });

  it('reads the command and its output as two links', async () => {
    term = await written(BASH_BYTES);
    const lines = logicalLinesBetween(term.buffer.active, 1, term.rows, undefined, widths?.widthsAt, redrawn?.rejoinedAt);
    expect(lines.flatMap((line) => scanLinkLine(line.text).web.map((w) => w.uri))).toEqual([
      'http://test.com',
      'http://test.com',
    ]);
  });

  it('does not take the row holding only readline\'s space for a redrawn row', async () => {
    term = await written(BASH_BYTES);
    expect(redrawn?.rejoinedAt(1)).toBe(false);
  });
});
