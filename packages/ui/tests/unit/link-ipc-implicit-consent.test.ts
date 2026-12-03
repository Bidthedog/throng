import { describe, expect, it, vi } from 'vitest';
import type { LinkActionOutcome, LinkResolutionRequest } from '@throng/core';
import { registerLinkIpc, type LinkIpcConsent, type LinkIpcService } from '../../src/main/link-ipc.js';

/**
 * 082 FR-001b, FR-001c, as #792 (082 FR-001d) widens them — every route that hands a file to the OS default program
 * asks in the consent prompt first, the explicit menu items included; Cancel hands nothing over; the setting off skips
 * the question; and without a way to ask, an implicit hand-off is refused while the explicit route goes ahead.
 *
 * Layer: unit — `registerLinkIpc`'s `throng:links:open` handler over a fake service and a fake prompt. The prompt's
 * own drawing is `link-prompt-host-kinds.test.ts`.
 */
type Handler = (event: unknown, payload: unknown) => unknown;

function setup(consent: LinkIpcConsent | undefined) {
  const handlers = new Map<string, Handler>();
  const opened: string[] = [];
  const service: LinkIpcService = {
    resolve: async () => ({ ok: false }),
    revealInFileManager: async () => ({ ok: true }),
    openWithDefaultProgram: async (r: LinkResolutionRequest): Promise<LinkActionOutcome> => {
      opened.push(r.text);
      return { ok: true };
    },
    follow: async () => ({ kind: 'revealed' }),
  };
  registerLinkIpc({ handle: (c, l) => void handlers.set(c, l), on: () => undefined }, service, consent === undefined ? {} : { consent });
  const open = (payload: Record<string, unknown>) =>
    handlers.get('throng:links:open')!({}, { text: '/p/report.pdf', kind: 'detectedPath', panelId: 'p1', ...payload }) as Promise<LinkActionOutcome>;
  return { open, opened };
}

describe('handing a file to the OS default program (FR-001a, FR-001b, FR-001c)', () => {
  it('asks first on an implicit route, and hands the file over only when confirmed', async () => {
    const ask = vi.fn(async () => 'open' as const);
    const { open, opened } = setup({ enabled: () => true, ask });
    await expect(open({ route: 'implicit' })).resolves.toEqual({ ok: true });
    expect(ask).toHaveBeenCalledExactlyOnceWith('/p/report.pdf');
    expect(opened).toEqual(['/p/report.pdf']);
  });

  it('treats a request with no route as implicit', async () => {
    const ask = vi.fn(async () => 'cancel' as const);
    const { open, opened } = setup({ enabled: () => true, ask });
    await open({});
    expect(ask).toHaveBeenCalledOnce();
    expect(opened).toEqual([]);
  });

  it('hands nothing over when the prompt is cancelled, and raises no failure', async () => {
    const { open, opened } = setup({ enabled: () => true, ask: async () => 'cancel' });
    await expect(open({ route: 'implicit' })).resolves.toEqual({ ok: true });
    expect(opened).toEqual([]);
  });

  it('skips the prompt when Ask before opening a file in the OS is off', async () => {
    const ask = vi.fn(async () => 'cancel' as const);
    const { open, opened } = setup({ enabled: () => false, ask });
    await open({ route: 'implicit' });
    expect(ask).not.toHaveBeenCalled();
    expect(opened).toEqual(['/p/report.pdf']);
  });

  // #792 supersedes FR-001a's "without asking": the menu item asks like a double-click, through the same prompt.
  it('asks on the explicit route too, and Cancel hands nothing over', async () => {
    const ask = vi.fn(async () => 'cancel' as const);
    const { open, opened } = setup({ enabled: () => true, ask });
    await open({ route: 'explicit' });
    expect(ask).toHaveBeenCalledExactlyOnceWith('/p/report.pdf');
    expect(opened).toEqual([]);
  });

  it('skips the prompt on the explicit route when Ask before opening a file in the OS is off', async () => {
    const ask = vi.fn(async () => 'cancel' as const);
    const { open, opened } = setup({ enabled: () => false, ask });
    await open({ route: 'explicit' });
    expect(ask).not.toHaveBeenCalled();
    expect(opened).toEqual(['/p/report.pdf']);
  });

  it('refuses an implicit hand-off when there is no way to ask', async () => {
    const { open, opened } = setup(undefined);
    await expect(open({ route: 'implicit' })).resolves.toMatchObject({ ok: false, reason: 'refused' });
    expect(opened).toEqual([]);
  });

  it('still lets the explicit route through when there is no way to ask', async () => {
    const { open, opened } = setup(undefined);
    await open({ route: 'explicit' });
    expect(opened).toEqual(['/p/report.pdf']);
  });
});
