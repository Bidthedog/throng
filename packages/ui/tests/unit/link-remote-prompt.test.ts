import { describe, expect, it, vi } from 'vitest';
import type { LinkFollowOutcome, LinkResolutionRequest } from '@throng/core';
import { registerLinkIpc, type LinkIpcService } from '../../src/main/link-ipc.js';

/**
 * 082 FR-005 — a follow to another machine asks the external-link prompt from main, naming the full target with its
 * host, governed by `confirmations.openExternalLink`. Cancel, Esc and closing the window contact nothing; Open follows
 * by the link's own class rule. The renderer cannot confirm for itself.
 *
 * Layer: unit — `registerLinkIpc`'s `throng:links:follow` handler over a fake service and a fake prompt.
 */
type Handler = (event: unknown, payload: unknown) => unknown;
const NEEDS: LinkFollowOutcome = { kind: 'needs-confirm', host: 'fileserver', target: '\\\\fileserver\\share\\a.txt' };

function setup(options: { enabled?: boolean; answer?: 'open' | 'cancel'; withPrompt?: boolean } = {}) {
  const handlers = new Map<string, Handler>();
  const follows: LinkResolutionRequest[] = [];
  const service: LinkIpcService = {
    resolve: async () => ({ ok: false }),
    revealInFileManager: async () => ({ ok: true }),
    openWithDefaultProgram: async () => ({ ok: true }),
    follow: async (r) => {
      follows.push(r);
      return r.confirmed === true ? { kind: 'revealed' } : NEEDS;
    },
  };
  const ask = vi.fn(async (_item: string) => options.answer ?? 'open');
  registerLinkIpc(
    { handle: (c, l) => void handlers.set(c, l), on: () => undefined },
    service,
    options.withPrompt === false ? {} : { remote: { enabled: () => options.enabled ?? true, ask } },
  );
  const follow = (extra: Record<string, unknown> = {}) =>
    handlers.get('throng:links:follow')!({}, { text: '\\\\fileserver\\share\\a.txt', kind: 'detectedPath', panelId: 'p1', ...extra }) as Promise<LinkFollowOutcome>;
  return { follow, follows, ask };
}

describe('following a link to another machine (FR-005)', () => {
  it('asks naming the full target and its host, then follows when confirmed', async () => {
    const { follow, follows, ask } = setup({ answer: 'open' });
    await expect(follow()).resolves.toEqual({ kind: 'revealed' });
    expect(ask).toHaveBeenCalledExactlyOnceWith('\\\\fileserver\\share\\a.txt (host: fileserver)');
    expect(follows.map((r) => r.confirmed)).toEqual([undefined, true]);
  });

  it('contacts nothing when the prompt is cancelled, and raises no failure', async () => {
    const { follow, follows } = setup({ answer: 'cancel' });
    await expect(follow()).resolves.toEqual({ kind: 'declined' });
    expect(follows).toHaveLength(1);
  });

  it('does not ask when the external-link setting is off, and follows at once', async () => {
    const { follow, ask } = setup({ enabled: false });
    await expect(follow()).resolves.toEqual({ kind: 'revealed' });
    expect(ask).not.toHaveBeenCalled();
  });

  it('declines when there is no way to ask', async () => {
    const { follow, follows } = setup({ withPrompt: false });
    await expect(follow()).resolves.toEqual({ kind: 'declined' });
    expect(follows).toHaveLength(1);
  });

  it('ignores a confirmation the renderer sends', async () => {
    const { follow, follows, ask } = setup({ answer: 'cancel' });
    await expect(follow({ confirmed: true })).resolves.toEqual({ kind: 'declined' });
    expect(ask).toHaveBeenCalledOnce();
    expect(follows[0]?.confirmed).toBeUndefined();
  });
});
