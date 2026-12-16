import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  logicalLinesBetween,
  trackRedrawnWraps,
  trackWrittenWidths,
} from '../../src/renderer/terminal/logical-line.js';
import { createFileLinkProvider } from '../../src/renderer/terminal/file-link-provider.js';
import { createLinkViewMarks, terminalViewScan } from '../../src/renderer/terminal/link-view-marks.js';
import type { MarkedLink } from '../../src/renderer/terminal/link-marks.js';
import { visibleLinksOf } from '../../src/renderer/terminal/visible-links.js';
import { DEFAULT_PROTOCOL_ALLOWLIST, KNOWN_FILE_EXTENSIONS } from '@throng/core';

/**
 * #442 (maintainer's hand test, bash on Linux, a terminal about 61 columns wide): the command below, run several
 * times, listed a stray `/bbc.co.uk` in the terminal's Links list when `http:/` ended one row and `/bbc.co.uk` began the
 * next.
 *
 * bash redraws a long command line in place, row by row with a carriage return and a line feed, so xterm drops the
 * rows' wrap flags; `trackRedrawnWraps` marks them, and a marked row continues the one above when that row ran to the
 * edge. xterm never reflows a row it did not wrap itself, so once the panel is resized the redrawn row no longer ends
 * at the edge: a narrower terminal cuts it into a full row and a short one, a wider one leaves it short. The row below
 * was read as a line of its own, and its `/bbc.co.uk` as a path.
 *
 * Layer: component, over a real xterm buffer: the defect is how xterm reflows rows on a resize, which a hand-built
 * buffer would only restate. The list is read as the terminal reads it, from the view pass's marks.
 */

const DRAWING = '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/drawing.svg';
const PNG = '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/2.png';
const COMMAND = `echo https://throng-ide.com "${DRAWING}" "${PNG}" http://bbc.co.uk https://www.bbc.co.uk`;
const OUTPUT = COMMAND.slice('echo '.length).replaceAll('"', '');
const ROWS = 12;

/** What the Links list shows for this output, once each. */
const LISTED = ['https://throng-ide.com', DRAWING, PNG, 'http://bbc.co.uk', 'https://www.bbc.co.uk'];

/** A prompt of `length` columns. */
const promptOf = (length: number): string => `${'u'.repeat(length - 2)}$ `;

/** `text` cut at `cols`, as the terminal draws it. */
function rowsOf(text: string, cols: number): string[] {
  const rows: string[] = [];
  for (let at = 0; at < text.length; at += cols) rows.push(text.slice(at, at + cols));
  return rows;
}

/**
 * One run as bash 5 sends it: the command typed (each row filled, a space so the terminal wraps, a carriage return and
 * the rest), redrawn in place after an edit with each row reached by `\r\n`, then Enter and the output.
 */
function run(prompt: string, cols: number): string {
  const rows = rowsOf(prompt + COMMAND, cols);
  const typed = rows.join(' \r');
  const redrawn = `\x1b[${rows.length - 1}A\r` + rows.join('\r\n');
  return `${typed}${redrawn}\r\n${OUTPUT}\r\n`;
}

let term: Terminal | undefined;
let tracked: { dispose(): void }[] = [];
afterEach(() => {
  for (const t of tracked) t.dispose();
  tracked = [];
  term?.dispose();
  term = undefined;
});

/** A terminal `cols` wide that ran the command `runs` times behind a prompt of `promptLength`, tracked as the panel tracks one. */
async function ran(cols: number, promptLength: number, runs: number) {
  const t = new Terminal({ cols, rows: ROWS, allowProposedApi: true });
  term = t;
  const widths = trackWrittenWidths(t);
  const redrawn = trackRedrawnWraps(t);
  tracked = [widths, redrawn];
  const prompt = promptOf(promptLength);
  await new Promise<void>((resolve) => t.write(run(prompt, cols).repeat(runs) + prompt, resolve));
  return { t, widthsAt: widths.widthsAt, rejoinedAt: redrawn.rejoinedAt };
}

type Ran = Awaited<ReturnType<typeof ran>>;

const settings = () => ({
  protocolAllowlist: [...DEFAULT_PROTOCOL_ALLOWLIST],
  knownFileExtensions: [...KNOWN_FILE_EXTENSIONS],
});

/** The view pass's marks for the rows in view, as the terminal draws them at rest. */
function marksInView({ t, widthsAt, rejoinedAt }: Ran): readonly MarkedLink[] {
  let marks: readonly MarkedLink[] = [];
  const top = t.buffer.active.viewportY + 1;
  const pass = createLinkViewMarks({
    onRender: () => () => {},
    onBufferChange: () => () => {},
    logicalLinesInView: () =>
      logicalLinesBetween(t.buffer.active, top, top + t.rows - 1, KNOWN_FILE_EXTENSIONS, widthsAt, rejoinedAt),
    scan: terminalViewScan({ links: settings, detect: () => true }),
    oscLinksInView: () => [],
    draw: (links) => {
      marks = links;
    },
    clear: () => {},
  });
  pass.dispose();
  return marks;
}

/** The Links list, as the body menu shows it. */
function listed(ran: Ran): string[] {
  return visibleLinksOf(marksInView(ran), (mark) =>
    mark.kind === 'web'
      ? { kind: 'web', uri: mark.text }
      : { kind: 'file', request: { text: mark.text, kind: 'detectedPath', panelId: 'p' } },
  ).map((l) => l.label);
}

/** The links xterm is served for a 1-based buffer row: what the pointer underlines there. */
function underlinedAt({ t, widthsAt, rejoinedAt }: Ran, y: number): string[] {
  const provider = createFileLinkProvider({
    terminal: t,
    detect: () => true,
    site: () => ({ panelId: 'p' }),
    onHover: () => {},
    follow: () => {},
    widthsAt,
    rejoinedAt,
  });
  return provider.linksOnLine(y).map((l) => l.text);
}

/** 1-based buffer rows whose text starts with `prefix`. */
function rowsStartingWith(t: Terminal, prefix: string): number[] {
  const out: number[] = [];
  for (let y = 0; y < t.buffer.active.length; y += 1) {
    if (t.buffer.active.getLine(y)?.translateToString(true).startsWith(prefix) === true) out.push(y + 1);
  }
  return out;
}

const sorted = (xs: readonly string[]): string[] => [...xs].sort();

describe('a redrawn command line keeps its links whole after a resize', () => {
  it('draws the rows the hand test showed: `http:/` ends a row of the command line at 61 columns', async () => {
    const r = await ran(61, 58, 1);
    const row = (y: number): string => r.t.buffer.active.getLine(y - 1)?.translateToString(true) ?? '';
    const [next] = rowsStartingWith(r.t, '/bbc.co.uk');
    expect(next).toBeDefined();
    expect(row(next! - 1).endsWith('2.png" http:/')).toBe(true);
    expect(row(next! - 1)).toHaveLength(61);
  });

  it('lists no fragment once the terminal is narrowed, with several runs scrolling the first out of view', async () => {
    const r = await ran(61, 58, 4);
    r.t.resize(59, ROWS);
    expect(r.t.buffer.active.viewportY).toBeGreaterThan(0);
    expect(sorted(listed(r))).toEqual(sorted(LISTED));
  });

  it('lists no fragment once the terminal is widened, leaving `http:/` short of the edge', async () => {
    const r = await ran(59, 50, 4);
    r.t.resize(61, ROWS);
    const row = (y: number): string => r.t.buffer.active.getLine(y - 1)?.translateToString(true) ?? '';
    const [next] = rowsStartingWith(r.t, '/bbc.co.uk');
    expect(row(next! - 1).endsWith(' http:/')).toBe(true);
    expect(sorted(listed(r))).toEqual(sorted(LISTED));
  });

  it('lists no fragment with the row after `http:/` at the top of the view', async () => {
    const r = await ran(61, 58, 4);
    r.t.resize(59, ROWS);
    const fragmentRows = rowsStartingWith(r.t, '/bbc.co.uk');
    // The command line's row after `:/`, the narrower terminal's cut of `http:/`, in scrollback.
    const above = (y: number): string => r.t.buffer.active.getLine(y - 2)?.translateToString(true) ?? '';
    const top = fragmentRows.find((y) => above(y) === ':/' && y - 1 < r.t.buffer.active.baseY)!;
    expect(top).toBeDefined();
    r.t.scrollToLine(top - 1);
    expect(r.t.buffer.active.viewportY + 1).toBe(top);
    expect(sorted(listed(r))).toEqual(sorted(LISTED));
  });

  it('underlines the same link the list names on both of its rows', async () => {
    const r = await ran(61, 58, 4);
    r.t.resize(59, ROWS);
    for (const y of rowsStartingWith(r.t, '/bbc.co.uk')) {
      expect(underlinedAt(r, y)).toContain('http://bbc.co.uk');
      expect(underlinedAt(r, y)).not.toContain('/bbc.co.uk');
    }
  });
});
