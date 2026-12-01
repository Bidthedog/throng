import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnonymiser } from '@throng/core';
import { createFileLog, guardOutputStream, hmacHash, reportOwnFailure } from '@throng/platform-node';

/**
 * Everything the background component writes into the logs folder is anonymised as it is written, whether or not the
 * window that started it is still open: its error output, the log writer's own last-resort report, and output too
 * large to anonymise, which is cut with a record (082 FR-154 to FR-156, SC-059).
 *
 * Layer: integration — a real file in a real folder stands in for the component's redirected stream, and the real
 * anonymiser and log writer are the ones in use.
 */
const HOME = '/home/alice';
const PATH = `${HOME}/work/Acme merger plan.md`;

let dir: string;
let file: string;
const anon = createAnonymiser({ salt: 'salt', os: 'linux', hash: hmacHash });
anon.register('home', HOME);
anon.register('user', 'alice');

/** A stream that appends to the file the way a redirected stderr does. */
const redirected = (): { write: (chunk: string | Uint8Array, ...rest: unknown[]) => boolean } => ({
  write: (chunk) => {
    appendFileSync(file, chunk);
    return true;
  },
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'throng-stderr-'));
  file = join(dir, 'daemon-startup.log');
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('the background component writing to its error stream', () => {
  it('writes its error output with no path or account in clear', () => {
    const stream = redirected();
    guardOutputStream(stream, (t) => anon.apply(t));
    stream.write(`Error: EACCES: permission denied, open '${PATH}'\n    at open (${HOME}/throng/daemon.js:1:1)\n`);
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('Acme merger plan');
    expect(text).toContain('EACCES');
  });

  it('cuts output too large to anonymise, records the cut, and leaves none of it raw', () => {
    const stream = redirected();
    const cuts: number[] = [];
    guardOutputStream(stream, (t) => anon.apply(t), { maxChunkBytes: 1024, onCut: (bytes) => cuts.push(bytes) });
    const big = `${PATH}\n`.repeat(500);
    stream.write(big);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain(`[truncated ${Buffer.byteLength(big)} bytes]`);
    expect(text).not.toContain('alice');
    expect(cuts).toEqual([Buffer.byteLength(big)]);
  });

  it('withholds a chunk the anonymiser cannot process rather than write it raw', () => {
    const stream = redirected();
    guardOutputStream(stream, () => {
      throw new Error('anonymiser failed');
    });
    stream.write(`opened ${PATH}\n`);
    expect(readFileSync(file, 'utf8')).not.toContain('alice');
  });
});

describe('the log writer reporting that it could not render a console argument', () => {
  it('anonymises that report too (082 FR-155)', () => {
    const log = createFileLog({ dir, fileName: 'daemon.log', component: 'daemon', anonymiser: anon, mirrorToConsole: false });
    const written: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    const detach = log.attachConsole();
    try {
      console.log({ toJSON: () => { throw new Error(`cannot read ${PATH}`); } });
    } finally {
      detach();
    }
    const text = written.join('');
    expect(text).toContain('render a console argument');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('Acme merger plan');
  });
});

describe('the log writer reporting its own failure', () => {
  it('anonymises its last-resort report before it writes it', () => {
    createFileLog({ dir, fileName: 'daemon.log', component: 'daemon', anonymiser: anon, mirrorToConsole: false });
    const written: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    reportOwnFailure(`cannot roll over ${PATH}`, new Error(`EPERM: operation not permitted, rename '${PATH}' -> '${PATH}.1'`), anon);
    const text = written.join('');
    expect(text).toContain('cannot roll over');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('Acme merger plan');
  });
});
