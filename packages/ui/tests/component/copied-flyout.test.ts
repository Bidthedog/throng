/**
 * "Copied to clipboard" over a Copy button: centred above it, below it where there is no room above, inside the
 * window, gone once it has faded; raised by a click or by Enter, and only when the write succeeded. Layer: component.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement as h, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPIED_FLYOUT_MS, showCopiedFlyout } from '../../src/renderer/common/copied-flyout.js';
import { useCopyToClipboard } from '../../src/renderer/common/use-copy.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

function anchorAt(r: DOMRect): HTMLButtonElement {
  const button = document.createElement('button');
  document.body.appendChild(button);
  button.getBoundingClientRect = () => r;
  return button;
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'throng');
});

describe('the Copied to clipboard flyout', () => {
  it('sits centred above its button and is gone once it has faded', () => {
    vi.useFakeTimers();
    showCopiedFlyout(anchorAt(rect(400, 300, 24, 24)));
    const flyout = screen.getByTestId('copied-flyout');
    expect(flyout).toHaveTextContent('Copied to clipboard');
    expect(flyout).toHaveAttribute('role', 'status');
    expect(flyout.style.left).toBe(`${412 - 60}px`);
    expect(flyout.style.top).toBe(`${300 - 20 - 6}px`);
    act(() => void vi.advanceTimersByTime(COPIED_FLYOUT_MS));
    expect(screen.queryByTestId('copied-flyout')).toBeNull();
  });

  it('goes below a button at the top of the window, and stays inside its width', () => {
    showCopiedFlyout(anchorAt(rect(window.innerWidth - 10, 2, 24, 24)));
    const flyout = screen.getByTestId('copied-flyout');
    expect(flyout).toHaveClass('copied-flyout--below');
    expect(flyout.style.top).toBe(`${26 + 6}px`);
    expect(flyout.style.left).toBe(`${window.innerWidth - 120 - 4}px`);
  });

  // MT-11 feedback — a copy from a caret has no button: the flyout stands over the place in the text the copy ended.
  it('stands over a place in the text, given as a rectangle', () => {
    showCopiedFlyout(rect(300, 200, 0, 16));
    const flyout = screen.getByTestId('copied-flyout');
    expect(flyout.style.left).toBe(`${300 - 60}px`);
    expect(flyout.style.top).toBe(`${200 - 20 - 6}px`);
  });
});

function CopyButton({ text }: { text: string }): ReactElement {
  const copy = useCopyToClipboard();
  return h('button', { type: 'button', 'data-testid': 'copy', onClick: (e: { currentTarget: Element }) => copy(text, { kind: 'none' }, e.currentTarget) }, 'Copy');
}

describe('a Copy button through the shared copy', () => {
  it('Enter shows the flyout once the clipboard took the text', async () => {
    const write = vi.fn(async () => {});
    Reflect.set(window, 'throng', { clipboard: { write } });
    render(h(NotificationProvider, null, h(CopyButton, { text: 'hello' })));
    screen.getByTestId('copy').focus();
    await userEvent.setup({ delay: null }).keyboard('{Enter}');
    expect(write).toHaveBeenCalled();
    expect(await screen.findByTestId('copied-flyout')).toBeInTheDocument();
  });

  it('shows nothing when the clipboard refused the write', async () => {
    Reflect.set(window, 'throng', { clipboard: { write: vi.fn(async () => Promise.reject(new Error('denied'))) } });
    render(h(NotificationProvider, null, h(CopyButton, { text: 'hello' })));
    await userEvent.setup({ delay: null }).click(screen.getByTestId('copy'));
    await act(async () => {});
    expect(screen.queryByTestId('copied-flyout')).toBeNull();
  });
});
