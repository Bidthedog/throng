import { scanLinkLine } from '@throng/core';
import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import { logicalLinesBetween, trackRedrawnWraps, type RejoinedAt } from '../../src/renderer/terminal/logical-line.js';

/**
 * #442 (maintainer's hand test, bash on Linux, a terminal 75 columns wide): a quoted path with a space in it, on a
 * command line bash had wrapped, was listed as two links, `/data/storage/git/throng_tests/UPP` and
 * `TEST/.claude/worktrees/test/2.png`, with the `ER` between them in neither.
 *
 * bash draws a long command line by letting the terminal wrap it, so its rows are soft-wrapped. When the line is
 * edited (a character inserted and deleted at its start here) readline redraws it in place, stepping from row to row
 * with a carriage return and a line feed. xterm clears a row's wrap flag on every line feed into it, so the redrawn
 * rows look the same and are no longer one line.
 *
 * Layer: component, over a real xterm buffer: the defect is the wrap flag xterm keeps after a line feed, which a
 * hand-built buffer would only restate.
 */

const COLS = 75;
const PROMPT = 'pppppp$ ';
const DRAWING = '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/drawing.svg';
const PNG = '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/2.png';
const COMMAND = `echo https://throng-ide.com "${DRAWING}" "${PNG}" http://bbc.co.uk https://www.bbc.co.uk`;

/** The prompt and command cut at the terminal's width, as they are drawn. */
function rowsOf(text: string): string[] {
  const rows: string[] = [];
  for (let at = 0; at < text.length; at += COLS) rows.push(text.slice(at, at + COLS));
  return rows;
}

/**
 * What bash 5 sends: the command typed (it fills each row, writes a space so the terminal wraps, then a carriage
 * return and the rest), then the same line redrawn in place after an edit, each row reached with `\r\n`, then Enter
 * and the output.
 */
function typedThenRedrawn(): string {
  const rows = rowsOf(PROMPT + COMMAND);
  const typed = rows.join(' \r');
  const redrawn = `\x1b[${rows.length - 1}A\r` + rows.join('\r\n');
  const output = COMMAND.slice('echo '.length).replaceAll('"', '');
  return `${typed}${redrawn}\r\n${output}\r\n${PROMPT}`;
}

let term: Terminal | undefined;
let redrawn: ReturnType<typeof trackRedrawnWraps> | undefined;
afterEach(() => {
  redrawn?.dispose();
  term?.dispose();
});

/** A terminal that has been sent `text`, tracked as the terminal panel tracks one from its start. */
async function written(text: string): Promise<Terminal> {
  const t = new Terminal({ cols: COLS, rows: 20, allowProposedApi: true });
  redrawn = trackRedrawnWraps(t);
  await new Promise<void>((resolve) => t.write(text, resolve));
  return t;
}

/** Every path link the view reads, top to bottom. */
function pathsInView(t: Terminal, rejoinedAt: RejoinedAt | undefined = redrawn?.rejoinedAt): string[] {
  return logicalLinesBetween(t.buffer.active, 1, t.rows, undefined, undefined, rejoinedAt).flatMap((line) =>
    scanLinkLine(line.text).paths.map((p) => p.text),
  );
}

describe('a path on a command line bash redrew stays one link', () => {
  it('splits the rows where the screenshot did', async () => {
    term = await written(typedThenRedrawn());
    const row = (y: number): string => term!.buffer.active.getLine(y)?.translateToString(true) ?? '';
    expect(row(1).endsWith('/throng_tests/UPP')).toBe(true);
    expect(row(2).startsWith('ER TEST/.claude/worktrees/test/2.png"')).toBe(true);
  });

  it('reads each quoted path whole, on the command line and in the output', async () => {
    term = await written(typedThenRedrawn());
    expect(pathsInView(term)).toEqual([DRAWING, PNG, DRAWING, PNG]);
  });

  it('keeps two printed lines apart when the first exactly fills its row', async () => {
    // A program's own newline after a full row opens a new, empty row: nothing was redrawn.
    const full = `/srv/a/${'x'.repeat(COLS - 7)}`;
    term = await written(`${full}\r\n/srv/b/c.txt\r\n`);
    expect(pathsInView(term)).toEqual([full, '/srv/b/c.txt']);
  });

  it('keeps a frame redrawn to the edge apart from the row below it', async () => {
    const rule = '─'.repeat(COLS);
    term = await written(`${rule}\r\nsrc/a.ts\r\x1b[A\r${rule}\r\nsrc/a.ts`);
    expect(pathsInView(term)).toEqual(['src/a.ts']);
  });
});
