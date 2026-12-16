import { scanLinkLine } from '@throng/core';
import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import { logicalLineAt, rangeOf } from '../../src/renderer/terminal/logical-line.js';

/**
 * #442 (maintainer's hand test, bash on Linux): a link the terminal wrapped onto a second row was drawn as two partial
 * links, `https://throng-ide…/runn` on one row and `ing-tests.md` on the next.
 *
 * xterm does not reflow the row the cursor is on when the terminal widens. The command line bash is still editing keeps
 * its wrap flag, but its first row now ends in blank cells nobody wrote, and reading them as spaces put a gap in the
 * middle of the link. The bytes below are what bash 5 sends while a 40-column terminal types the command: it fills the
 * row, writes a space so xterm wraps, then a carriage return and the rest.
 *
 * Layer: component, over a real xterm buffer: the defect is xterm's cell layout after a resize, which a hand-built
 * buffer would only restate.
 */

const TYPED = '$ echo https://throng-ide.com/guide/runn \ring-tests.md';
const URL = 'https://throng-ide.com/guide/running-tests.md';

let term: Terminal | undefined;
afterEach(() => term?.dispose());

async function written(cols: number, text: string): Promise<Terminal> {
  const t = new Terminal({ cols, rows: 10, allowProposedApi: true });
  await new Promise<void>((resolve) => t.write(text, resolve));
  return t;
}

/** The characters drawn under a range, read back off the buffer. */
function cellsUnder(t: Terminal, range: ReturnType<typeof rangeOf>): string {
  let out = '';
  for (let y = range.start.y; y <= range.end.y; y += 1) {
    const row = t.buffer.active.getLine(y - 1);
    const from = y === range.start.y ? range.start.x : 1;
    const to = y === range.end.y ? range.end.x : t.cols;
    for (let x = from; x <= to; x += 1) out += row?.getCell(x - 1)?.getChars() ?? '';
  }
  return out;
}

describe('a link bash wrapped stays one link after the terminal widens', () => {
  it('the command line being typed, widened from 40 to 60 columns', async () => {
    term = await written(40, TYPED);
    term.resize(60, 10);
    const line = logicalLineAt(term.buffer.active, 1);
    const scanned = scanLinkLine(line?.text ?? '');
    expect(scanned.web.map((w) => w.uri)).toEqual([URL]);
    expect(scanned.paths).toEqual([]);
    // The mark covers the link's own cells on both rows and nothing between them.
    expect(cellsUnder(term, rangeOf(line!, scanned.web[0]!))).toBe(URL);
  });

  it('a wrap that falls after a space the program wrote keeps the space', async () => {
    // 38 characters, a space in the last column, then the rest: two words, as printed.
    term = await written(40, `${'x'.repeat(38)}. https://throng-ide.com/a.md`);
    term.resize(60, 10);
    expect(logicalLineAt(term.buffer.active, 1)?.text).toBe(`${'x'.repeat(38)}. https://throng-ide.com/a.md`);
  });
});
