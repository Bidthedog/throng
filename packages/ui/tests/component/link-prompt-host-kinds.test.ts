/**
 * 082 FR-001b — the consent prompt draws each kind: its title, the item, its confirm label, Cancel focused, Esc as
 * Cancel; a prompt the renderer raises itself (`useAskConsent`) shows the same dialog, answers in the renderer, and
 * allows one at a time.
 *
 * Layer: component — what the host and the local ask render and answer. Main's side is `link-prompt-kinds.test.ts`.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { useAskConsent, type ConsentKindView } from '../../src/renderer/link-prompt/consent-prompt.js';
import { LinkPromptHost } from '../../src/renderer/link-prompt/link-prompt-host.js';

const OPEN_IN_OS: ConsentKindView = {
  id: 'openInOs',
  title: 'Open this file in the OS?',
  confirmLabel: 'Open in the OS',
  settingKey: 'confirmations.openFileInOs',
};

let answer: ReturnType<typeof vi.fn>;
let openPreferences: ReturnType<typeof vi.fn>;
let ask: ((request: { id: number; kind: ConsentKindView; item: string }) => void) | undefined;

beforeEach(() => {
  answer = vi.fn();
  openPreferences = vi.fn();
  ask = undefined;
  Reflect.set(window, 'throng', {
    openPreferences,
    linkPrompt: {
      onAsk: (cb: typeof ask) => {
        ask = cb;
        return () => (ask = undefined);
      },
      answer,
    },
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'throng');
});

describe('a kind main asks (082 FR-001b)', () => {
  it('draws the kind’s title, item and confirm label with Cancel focused, and answers the request', async () => {
    render(createElement(LinkPromptHost));
    await waitFor(() => expect(ask).toBeDefined());
    act(() => ask!({ id: 4, kind: OPEN_IN_OS, item: '/p/report.pdf' }));
    await waitFor(() => expect(screen.getByTestId('link-prompt-url')).toHaveTextContent('/p/report.pdf'));
    expect(screen.getByText('Open this file in the OS?')).toBeInTheDocument();
    expect(screen.getByTestId('link-prompt-open')).toHaveTextContent('Open in the OS');
    await waitFor(() => expect(screen.getByTestId('link-prompt-cancel')).toHaveFocus());
    fireEvent.click(screen.getByTestId('link-prompt-open'));
    await waitFor(() => expect(answer).toHaveBeenCalledExactlyOnceWith(4, 'open'));
  });

  it('answers cancel on Esc', async () => {
    render(createElement(LinkPromptHost));
    await waitFor(() => expect(ask).toBeDefined());
    act(() => ask!({ id: 5, kind: OPEN_IN_OS, item: '/p/report.pdf' }));
    await waitFor(() => screen.getByTestId('link-prompt'));
    fireEvent.keyDown(screen.getByTestId('link-prompt'), { key: 'Escape' });
    await waitFor(() => expect(answer).toHaveBeenCalledExactlyOnceWith(5, 'cancel'));
  });
});

describe('a prompt the renderer raises itself (082 FR-001b)', () => {
  let result: Promise<string> | undefined;
  function Caller({ item }: { item: string }) {
    const askConsent = useAskConsent();
    return createElement(
      'button',
      { 'data-testid': 'go', onClick: () => void (result = askConsent(OPEN_IN_OS, item)) },
      'go',
    );
  }
  const mount = () =>
    render(createElement(ConfirmProvider, null, createElement(Caller, { item: 'a.pdf' })));

  it('confirms, cancels, and reveals the kind’s setting', async () => {
    mount();
    fireEvent.click(screen.getByTestId('go'));
    await waitFor(() => screen.getByTestId('link-prompt-open'));
    fireEvent.click(screen.getByTestId('link-prompt-open'));
    await expect(result).resolves.toBe('confirm');

    fireEvent.click(screen.getByTestId('go'));
    await waitFor(() => screen.getByTestId('link-prompt-preferences'));
    fireEvent.click(screen.getByTestId('link-prompt-preferences'));
    await expect(result).resolves.toBe('cancel');
    expect(openPreferences).toHaveBeenCalledExactlyOnceWith('settings', 'confirmations.openFileInOs');
  });

  it('answers a second ask while one is open as busy', async () => {
    mount();
    fireEvent.click(screen.getByTestId('go'));
    await waitFor(() => screen.getByTestId('link-prompt-cancel'));
    const first = result;
    fireEvent.click(screen.getByTestId('go'));
    await expect(result).resolves.toBe('busy');
    fireEvent.click(screen.getByTestId('link-prompt-cancel'));
    await expect(first).resolves.toBe('cancel');
  });
});
