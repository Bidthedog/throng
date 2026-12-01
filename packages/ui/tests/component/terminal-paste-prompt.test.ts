/**
 * 082 FR-044, FR-045 — the paste prompt: a preview of the first 12 lines with the grouped total, Cancel focused, Esc sends
 * nothing, Paste sends once, Change in Preferences reveals the setting, and a second paste flashes the open prompt.
 *
 * Layer: component — the dialog is drawn by the shared provider and answers through the shared consent prompt.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, useRef, type ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { useAskPaste } from '../../src/renderer/terminal/paste-prompt.js';

let realOffsetParent: PropertyDescriptor | undefined;
beforeAll(() => {
  realOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement): Element | null {
      return this.parentElement;
    },
  });
});
afterAll(() => {
  if (realOffsetParent) Object.defineProperty(HTMLElement.prototype, 'offsetParent', realOffsetParent);
  else Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const answers: string[] = [];

function Host({ text, id = 'paste' }: { text: string; id?: string }): ReactElement {
  const ask = useAskPaste();
  const count = useRef(0);
  return createElement('button', {
    type: 'button',
    'data-testid': id,
    onClick: () => void ask(text).then((a) => answers.push(`${++count.current}:${a}`)),
  });
}

const draw = (text: string) => {
  answers.length = 0;
  render(createElement(ConfirmProvider, null, createElement(Host, { text })));
};
const open = async (): Promise<void> => {
  fireEvent.click(screen.getByTestId('paste'));
  await screen.findByTestId('link-prompt');
};

describe('the paste prompt', () => {
  it('shows the first 12 lines and the grouped total of a long paste', async () => {
    const text = Array.from({ length: 1500 }, (_, i) => `line ${i + 1}`).join('\n');
    draw(text);
    await open();
    const shown = screen.getByTestId('paste-prompt-text').textContent ?? '';
    expect(shown).toContain('line 12');
    expect(shown).not.toContain('line 13');
    expect(screen.getByTestId('paste-prompt-count').textContent).toBe('1,500 lines');
  });

  it('focuses Cancel', async () => {
    draw('a\nb');
    await open();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('link-prompt-cancel')));
  });

  it('pastes only when Paste is chosen', async () => {
    draw('a\nb');
    await open();
    fireEvent.click(screen.getByTestId('link-prompt-open'));
    await waitFor(() => expect(answers).toEqual(['1:confirm']));
    expect(screen.queryByTestId('link-prompt')).toBeNull();
  });

  it('sends nothing on Cancel', async () => {
    draw('a\nb');
    await open();
    fireEvent.click(screen.getByTestId('link-prompt-cancel'));
    await waitFor(() => expect(answers).toEqual(['1:cancel']));
  });

  it('sends nothing on Esc', async () => {
    draw('a\nb');
    await open();
    act(() => {
      fireEvent.keyDown(screen.getByTestId('link-prompt'), { key: 'Escape' });
    });
    await waitFor(() => expect(answers).toEqual(['1:cancel']));
  });

  it('reveals the multi-line paste setting from Change in Preferences, and pastes nothing', async () => {
    const openPreferences = vi.fn();
    (window as unknown as { throng: unknown }).throng = { openPreferences };
    draw('a\nb');
    await open();
    fireEvent.click(screen.getByTestId('link-prompt-preferences'));
    await waitFor(() => expect(answers).toEqual(['1:cancel']));
    expect(openPreferences).toHaveBeenCalledWith('settings', 'confirmations.multiLinePaste');
  });

  it('drops a second paste made while one is open, and brings the open prompt forward', async () => {
    draw('a\nb');
    await open();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(screen.getByTestId('paste'));
    await waitFor(() => expect(answers).toEqual(['1:busy']));
    expect(document.activeElement).toBe(screen.getByTestId('link-prompt-cancel'));
    expect(screen.getAllByTestId('link-prompt')).toHaveLength(1);
  });

  it('drops a paste made in ANOTHER terminal while one prompt is open in the window, and flashes the open prompt (T259)', async () => {
    answers.length = 0;
    render(createElement(ConfirmProvider, null, createElement(Host, { text: 'a\nb' }), createElement(Host, { text: 'c\nd', id: 'paste-other' })));
    await open();
    fireEvent.click(screen.getByTestId('paste-other'));
    await waitFor(() => expect(answers).toEqual(['1:busy']));
    // The first prompt is still the one on screen and still unanswered: the later paste did not displace it.
    expect(screen.getAllByTestId('link-prompt')).toHaveLength(1);
    expect(screen.getByTestId('link-prompt').classList.contains('consent-prompt--flash')).toBe(true);
    fireEvent.click(screen.getByTestId('link-prompt-open'));
    await waitFor(() => expect(answers).toEqual(['1:busy', '1:confirm']));
  });
});
