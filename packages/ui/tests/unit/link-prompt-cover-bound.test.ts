/**
 * 080 FR-063, FR-070 — the Help window covers its guide with a still before the link prompt shows, and the still
 * comes from `capturePage`, which need not settle: Windows can leave it pending for a window it has not painted. The
 * prompt waits for the cover only so long, then asks without it, and a cover that lands after that stays until the
 * prompt is answered.
 *
 * Layer: unit — `askToOpenLink` over a mocked Electron and fake timers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null },
}));

import { LINK_PROMPT_COVER_MS, askToOpenLink, registerLinkPromptIpc } from '../../src/main/link-prompt.js';

function fakeWindow() {
  const sent: unknown[] = [];
  const contents = {
    isDestroyed: () => false,
    send: (channel: string, request: unknown) => sent.push([channel, request]),
    once: () => undefined,
    removeListener: () => undefined,
  };
  return { sent, webContents: contents, isDestroyed: () => false, once: () => undefined, removeListener: () => undefined };
}

describe('a cover that does not settle never holds the link prompt back (FR-063)', () => {
  let win: ReturnType<typeof fakeWindow>;
  beforeEach(() => {
    vi.useFakeTimers();
    win = fakeWindow();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks once the bound passes, though the cover is still pending', async () => {
    const deps = { getMainWindow: () => win as never, openPreferences: () => undefined, cover: () => new Promise<() => void>(() => undefined) };
    void askToOpenLink(deps, 'https://example.test/');
    await vi.advanceTimersByTimeAsync(LINK_PROMPT_COVER_MS - 1);
    expect(win.sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(win.sent).toEqual([['throng:linkPrompt:ask', { id: expect.any(Number), kind: expect.objectContaining({ id: 'externalLink' }), item: 'https://example.test/' }]]);
  });

  it('asks as soon as the cover lands, without waiting out the bound', async () => {
    const deps = { getMainWindow: () => win as never, openPreferences: () => undefined, cover: () => Promise.resolve(() => undefined) };
    void askToOpenLink(deps, 'https://example.test/');
    await vi.advanceTimersByTimeAsync(0);
    expect(win.sent).toHaveLength(1);
  });

  /*
   * A cover that lands after the prompt went ahead covers the guide while the prompt is up, and goes when it is
   * answered. It used to be undone the moment it landed, so on a loaded machine (main's loop late by more than the
   * bound) the prompt asked over a page whose cover had come and gone: `help-window.e2e.ts:165` found no cover on
   * Linux four attempts in four (run 46184773008) and on Windows once (run 46199512097).
   */
  it('keeps a cover that lands after the prompt went ahead, until the prompt is answered', async () => {
    let land: (undo: () => void) => void = () => undefined;
    const undo = vi.fn();
    const answer = { listener: (() => undefined) as (event: { sender: unknown }, id: unknown, reply: unknown) => void };
    registerLinkPromptIpc({ on: (_channel, listener) => void (answer.listener = listener) }, { openPreferences: () => undefined });
    const deps = { getMainWindow: () => win as never, openPreferences: () => undefined, cover: () => new Promise<() => void>((r) => (land = r)) };
    const asked = askToOpenLink(deps, 'https://example.test/');
    await vi.advanceTimersByTimeAsync(LINK_PROMPT_COVER_MS);
    expect(win.sent).toHaveLength(1);
    land(undo);
    await vi.advanceTimersByTimeAsync(0);
    expect(undo, 'the late cover was undone while the prompt was still asking').not.toHaveBeenCalled();
    const [, request] = win.sent[0] as [string, { id: number }];
    answer.listener({ sender: win.webContents }, request.id, 'cancel');
    await expect(asked).resolves.toBe('cancel');
    expect(undo).toHaveBeenCalledTimes(1);
  });
});
