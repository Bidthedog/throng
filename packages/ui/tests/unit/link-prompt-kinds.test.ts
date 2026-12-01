/**
 * 082 FR-001b, FR-005 — the consent prompt on the external-link prompt's channel carries a kind (title, confirm
 * label, the setting Change in Preferences reveals) and the item it names. Cancel on a window that goes away, and
 * Change in Preferences reveals the asking kind's own setting.
 *
 * Layer: unit — `askConsent` over a mocked Electron.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null },
}));

import { CONSENT_KINDS, askConsent, askToOpenLink, registerLinkPromptIpc } from '../../src/main/link-prompt.js';

type Sent = [string, { id: number; kind: { settingKey: string }; item: string }];

function fakeWindow() {
  const sent: Sent[] = [];
  const closers: Array<() => void> = [];
  const contents = {
    isDestroyed: () => false,
    send: (channel: string, request: Sent[1]) => void sent.push([channel, request]),
    once: () => undefined,
    removeListener: () => undefined,
  };
  return {
    sent,
    closers,
    webContents: contents,
    isDestroyed: () => false,
    once: (_event: string, cb: () => void) => void closers.push(cb),
    removeListener: () => undefined,
  };
}

describe('the consent prompt kinds (FR-001b, FR-005)', () => {
  let win: ReturnType<typeof fakeWindow>;
  let answer: (event: { sender: unknown }, id: unknown, reply: unknown) => void = () => undefined;
  const openPreferences = vi.fn();
  beforeEach(() => {
    win = fakeWindow();
    openPreferences.mockReset();
    registerLinkPromptIpc({ on: (_c, l) => void (answer = l) }, { openPreferences });
  });
  const deps = () => ({ getMainWindow: () => win as never, openPreferences });

  it('names the setting each kind is governed by', () => {
    expect(CONSENT_KINDS.externalLink.settingKey).toBe('confirmations.openExternalLink');
    expect(CONSENT_KINDS.openInOs.settingKey).toBe('confirmations.openFileInOs');
    expect(CONSENT_KINDS.openInOs.confirmLabel).toBe('Open in the OS');
  });

  it('sends the kind and the item, and resolves the confirm', async () => {
    const asked = askConsent(deps(), CONSENT_KINDS.openInOs, '/p/report.pdf');
    await Promise.resolve();
    const [channel, request] = win.sent[0]!;
    expect(channel).toBe('throng:linkPrompt:ask');
    expect(request).toMatchObject({ item: '/p/report.pdf', kind: { settingKey: 'confirmations.openFileInOs' } });
    answer({ sender: win.webContents }, request.id, 'open');
    await expect(asked).resolves.toBe('open');
  });

  it('reveals the asking kind’s setting on Change in Preferences and answers cancel', async () => {
    const asked = askConsent(deps(), CONSENT_KINDS.openInOs, '/p/report.pdf');
    await Promise.resolve();
    answer({ sender: win.webContents }, win.sent[0]![1].id, 'preferences');
    await expect(asked).resolves.toBe('cancel');
    expect(openPreferences).toHaveBeenCalledExactlyOnceWith('confirmations.openFileInOs');
  });

  it('answers cancel when the window closes', async () => {
    const asked = askConsent(deps(), CONSENT_KINDS.externalLink, 'https://example.test/');
    await Promise.resolve();
    win.closers[0]!();
    await expect(asked).resolves.toBe('cancel');
  });

  it('keeps askToOpenLink as the externalLink kind', async () => {
    const asked = askToOpenLink(deps(), 'https://example.test/');
    await Promise.resolve();
    expect(win.sent[0]![1]).toMatchObject({ item: 'https://example.test/', kind: { settingKey: 'confirmations.openExternalLink' } });
    answer({ sender: win.webContents }, win.sent[0]![1].id, 'cancel');
    await expect(asked).resolves.toBe('cancel');
  });
});
