/**
 * 082 FR-055, FR-056, SC-023 — presenting a terminal's history applies no clipboard write and moves no working directory;
 * a clipboard write or directory report that arrives live, after the history, applies once.
 *
 * Layer: unit — the two OSC handlers over an injected replay flag; xterm itself is not needed to show what each does with
 * a sequence it is handed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { peekTerminalCwd, reportTerminalCwd } from '../../src/renderer/terminal/cwd-store.js';
import { clipboardOsc, directoryOsc } from '../../src/renderer/terminal/replay-osc.js';

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64');

describe('the clipboard sequence', () => {
  const setup = () => {
    let replaying = true;
    const write = vi.fn();
    return { handler: clipboardOsc({ replaying: () => replaying, write }), write, endReplay: () => (replaying = false) };
  };

  it('writes nothing while the history is presented', () => {
    const { handler, write } = setup();
    expect(handler(`c;${b64('held in history')}`)).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });

  it('writes once for a live sequence that follows the history', () => {
    const { handler, write, endReplay } = setup();
    handler(`c;${b64('held in history')}`);
    endReplay();
    handler(`c;${b64('copied now')}`);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('copied now');
  });

  it('still swallows a read request or garbage, live', () => {
    const { handler, write, endReplay } = setup();
    endReplay();
    expect(handler('c;?')).toBe(true);
    expect(handler('not a sequence')).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });
});

describe('the directory sequence', () => {
  const PANEL = 'replay-panel';
  const accept = (payload: string): string | 'not-ours' | null => (payload.startsWith('9;') ? payload.slice(2) : 'not-ours');
  let replaying: boolean;
  let handler: (payload: string) => boolean;

  beforeEach(() => {
    replaying = true;
    handler = directoryOsc({ replaying: () => replaying, accept, report: (dir) => reportTerminalCwd(PANEL, dir) });
  });

  it('leaves a newer known directory alone when the history holds older reports', () => {
    reportTerminalCwd(PANEL, '/work/newest');
    expect(handler('9;/work/old-one')).toBe(true);
    expect(handler('9;/work/older')).toBe(true);
    expect(peekTerminalCwd(PANEL)).toBe('/work/newest');
  });

  it('moves the directory for a live report that follows the history', () => {
    reportTerminalCwd(PANEL, '/work/newest');
    handler('9;/work/old-one');
    replaying = false;
    handler('9;/work/after');
    expect(peekTerminalCwd(PANEL)).toBe('/work/after');
  });

  it('leaves a notification sequence to its own handler, replayed or live', () => {
    expect(handler('build finished')).toBe(false);
    replaying = false;
    expect(handler('build finished')).toBe(false);
  });
});
