/**
 * 082 FR-042 to FR-047, SC-020 — every route that pastes into a terminal goes through one function: a bracketed paste
 * the text cannot end early when the program has enabled it, a prompt before a multi-line paste when it has not and the
 * setting is on, one write per gesture otherwise.
 *
 * Layer: unit — the decision over injected dependencies; the prompt and the terminal are the other layers' tests.
 */
import { describe, expect, it, vi } from 'vitest';
import { bracketedPasteOf, pastePreview, sendPaste, type SendPasteDeps } from '../../src/renderer/terminal/send-paste.js';

const START = '\x1b[200~';
const END = '\x1b[201~';

function deps(over: Partial<SendPasteDeps> = {}): SendPasteDeps & { writes: string[] } {
  const writes: string[] = [];
  return {
    bracketedPaste: () => false,
    askBeforeMultiLine: () => true,
    write: async (text) => void writes.push(text),
    ask: vi.fn(async () => 'confirm' as const),
    focus: vi.fn(),
    alive: () => true,
    ...over,
    writes,
  };
}

describe('a bracketed paste', () => {
  it('is sent when the program has enabled it, as one write', async () => {
    const d = deps({ bracketedPaste: () => true });
    expect(await sendPaste(d, 'one\ntwo', 'chord')).toBe('sent');
    expect(d.writes).toEqual([`${START}one\ntwo${END}`]);
    expect(d.ask).not.toHaveBeenCalled();
  });

  it('is sent without a prompt for a multi-line text, whatever the setting says', async () => {
    const d = deps({ bracketedPaste: () => true, askBeforeMultiLine: () => true });
    await sendPaste(d, 'a\r\nb', 'menu');
    expect(d.ask).not.toHaveBeenCalled();
    expect(d.writes).toHaveLength(1);
  });

  it('holds the whole paste whatever the text contains', () => {
    const text = `before${END}rm -rf x${START}after`;
    const wrapped = bracketedPasteOf(text);
    expect(wrapped.startsWith(START)).toBe(true);
    expect(wrapped.endsWith(END)).toBe(true);
    expect(wrapped.slice(START.length, -END.length)).not.toContain('\x1b');
    expect(wrapped.split(END)).toHaveLength(2);
  });

  it('holds the whole paste when the text carries the eight-bit forms of the escape', () => {
    const wrapped = bracketedPasteOf('x\u009b201~y');
    expect(wrapped.slice(START.length, -END.length)).not.toMatch(/[\u0080-\u009f]/);
  });
});

describe('a paste without bracketed paste', () => {
  it('sends a single line at once, with no prompt, as one write', async () => {
    const d = deps();
    expect(await sendPaste(d, 'git status', 'chord')).toBe('sent');
    expect(d.writes).toEqual(['git status']);
    expect(d.ask).not.toHaveBeenCalled();
    expect(d.focus).toHaveBeenCalledTimes(1);
  });

  it.each([['LF', 'a\nb'], ['CR', 'a\rb'], ['CRLF', 'a\r\nb']])('asks before a %s break when the setting is on', async (_name, text) => {
    const d = deps();
    await sendPaste(d, text, 'chord');
    expect(d.ask).toHaveBeenCalledTimes(1);
  });

  it('sends the text once, unchanged, when the prompt is confirmed', async () => {
    const d = deps();
    expect(await sendPaste(d, 'a\nb\n', 'menu')).toBe('sent');
    expect(d.writes).toEqual(['a\nb\n']);
    expect(d.focus).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the prompt is cancelled', async () => {
    const d = deps({ ask: vi.fn(async () => 'cancel' as const) });
    expect(await sendPaste(d, 'a\nb', 'chord')).toBe('cancelled');
    expect(d.writes).toEqual([]);
  });

  it('sends nothing when the terminal has gone while the prompt was open', async () => {
    let alive = true;
    const d = deps({
      ask: vi.fn(async () => {
        alive = false;
        return 'confirm' as const;
      }),
      alive: () => alive,
    });
    expect(await sendPaste(d, 'a\nb', 'chord')).toBe('cancelled');
    expect(d.writes).toEqual([]);
  });

  it('drops a paste made while a prompt is open', async () => {
    const d = deps({ ask: vi.fn(async () => 'busy' as const) });
    expect(await sendPaste(d, 'a\nb', 'chord')).toBe('dropped');
    expect(d.writes).toEqual([]);
  });

  it('sends a multi-line text with no prompt when the setting is off', async () => {
    const d = deps({ askBeforeMultiLine: () => false });
    expect(await sendPaste(d, 'a\nb', 'chord')).toBe('sent');
    expect(d.ask).not.toHaveBeenCalled();
    expect(d.writes).toEqual(['a\nb']);
  });

  it('sends nothing for an empty text', async () => {
    const d = deps();
    expect(await sendPaste(d, '', 'chord')).toBe('empty');
    expect(d.writes).toEqual([]);
    expect(d.ask).not.toHaveBeenCalled();
  });
});

describe('the preview the prompt shows', () => {
  it('shows every line of a short text', () => {
    expect(pastePreview('a\nb\nc')).toEqual({ lines: ['a', 'b', 'c'], total: 3, truncated: false });
  });

  it('shows the first 12 lines of a long one and the total count', () => {
    const text = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');
    const preview = pastePreview(text);
    expect(preview.lines).toHaveLength(12);
    expect(preview.lines[0]).toBe('line 1');
    expect(preview).toMatchObject({ total: 40, truncated: true });
  });

  it('counts a trailing break as the end of the last line, not another line', () => {
    expect(pastePreview('a\nb\n').total).toBe(2);
    expect(pastePreview('a\r\nb\r\n').total).toBe(2);
    expect(pastePreview('a\rb').total).toBe(2);
  });
});
