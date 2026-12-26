/**
 * 083 slice 1 MT-11 feedback — a terminal's Select Text, its form of Caret Selection Mode: both copy keys copy, a copy
 * says so, a left or middle press leaves the mode, and a right-click keeps it.
 *
 * Layer: component — the real `useTerminal` over a real xterm in jsdom, its keys sent to xterm's own textarea, as the
 * hand-off test does; the bridge's `writeClipboard` is the observable copy.
 */
import { withHostTraits } from '@throng/core/testing';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { Terminal } from '@xterm/xterm';
import { createElement, useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARET_SELECTION_ATTR } from '../../src/renderer/common/caret-selection.js';
import { useTerminal, type TerminalApi } from '../../src/renderer/terminal/use-terminal.js';
import { ContextMenu } from '../../src/renderer/workspace/context-menu.js';

/** The body menu as the provider draws it: open until it closes itself, focus handed back to `opener`. */
function MenuHarness({ opener, chosen }: { opener: HTMLElement; chosen: () => void }): ReactElement | null {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return createElement(ContextMenu, {
    x: 10,
    y: 10,
    opener,
    onClose: () => setOpen(false),
    items: [
      { label: 'Copy', section: 'content', onClick: chosen },
      { label: 'Paste', section: 'content', onClick: chosen },
    ],
  });
}

const recorded = vi.hoisted(() => ({ instances: [] as unknown[] }));
vi.mock('@xterm/xterm', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@xterm/xterm')>();
  class RecordingTerminal extends mod.Terminal {
    constructor(...args: ConstructorParameters<typeof mod.Terminal>) {
      super(...args);
      recorded.instances.push(this);
    }
  }
  return { ...mod, Terminal: RecordingTerminal };
});

const PANEL = 'p-term-select';
const noop = (): void => undefined;
const xterm = (): Terminal => recorded.instances.at(-1) as Terminal;

let writeClipboard: ReturnType<typeof vi.fn>;
let container: HTMLElement;

function installBridge(): void {
  writeClipboard = vi.fn(() => Promise.resolve());
  (window as unknown as { throng?: unknown }).throng = {
    terminal: {
      attach: vi.fn(() => Promise.resolve({ ok: true as const, status: 'running', scrollback: 'first line\r\nsecond line', grid: { cols: 80, rows: 24 } })),
      detach: vi.fn(() => Promise.resolve()),
      write: vi.fn(() => Promise.resolve()),
      writeClipboard,
      resize: vi.fn(() => Promise.resolve()),
      onOutput: vi.fn(() => noop),
      onGrid: vi.fn(() => noop),
      onExit: vi.fn(() => noop),
    },
    panelState: { stash: vi.fn(async () => undefined), claim: vi.fn() },
  };
}

function shims(): void {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: noop,
        removeListener: noop,
        addEventListener: noop,
        removeEventListener: noop,
        dispatchEvent: () => false,
      }),
    });
  }
  if (typeof (globalThis as { ResizeObserver?: unknown }).ResizeObserver !== 'function') {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      observe = noop;
      unobserve = noop;
      disconnect = noop;
    };
  }
}

async function selectingText(): Promise<{ handle: TerminalApi; textarea: HTMLTextAreaElement }> {
  const apiRef: { current: TerminalApi | null } = { current: null };
  renderHook(() =>
    useTerminal({
      panelId: PANEL,
      projectId: 'proj-1',
      projectRoot: 'C:/tmp/proj',
      flavourId: 'git-bash',
      shellArguments: '',
      startupCommand: '',
      container,
      theme: {},
      fontFamily: 'monospace',
      fontSize: 12,
      onExit: noop,
      onError: noop,
      onStillStarting: noop,
      onAttached: noop,
      apiRef,
    }),
  );
  await waitFor(() => expect(xterm().buffer.active.getLine(1)?.translateToString(true)).toBe('second line'), { timeout: 5000 });
  const handle = apiRef.current!;
  handle.startSelectionMode();
  const textarea = xterm().textarea!;
  // From the cursor, at the end of "second line", back to its start.
  press(textarea, { key: 'Home', shiftKey: true });
  await waitFor(() => expect(xterm().getSelection()).toBe('second line'));
  return { handle, textarea };
}

function press(target: HTMLElement, init: KeyboardEventInit): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

beforeEach(() => {
  shims();
  recorded.instances.length = 0;
  installBridge();
  // The panel frame round the terminal, where the mode hears presses before the terminal's own listeners.
  const host = document.body.appendChild(document.createElement('div'));
  host.setAttribute('data-panel-host', PANEL);
  container = host.appendChild(document.createElement('div'));
});

afterEach(() => {
  container.remove();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'throng');
});

describe('Select Text in a terminal (MT-11 feedback)', () => {
  it('Ctrl+C copies the selection and leaves the mode, as Ctrl+Shift+C does', async () => {
    const { textarea } = await selectingText();
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(true);
    press(textarea, { key: 'c', code: 'KeyC', ctrlKey: true });
    expect(writeClipboard).toHaveBeenCalledWith('second line');
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(false);
  });

  it('a left press in the terminal leaves the mode and clears its selection', async () => {
    await selectingText();
    container.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(false);
    expect(xterm().getSelection()).toBe('');
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  // The maintainer, on MT-11: "right-click should keep the mode and selection".
  it('a right-click keeps the mode and the marked selection', async () => {
    await selectingText();
    const screenEl = container.querySelector('.xterm-screen')!;
    screenEl.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 2 }));
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 });
    screenEl.dispatchEvent(down);
    expect(down.defaultPrevented, 'the press moves no focus').toBe(true);
    screenEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(true);
    expect(xterm().getSelection()).toBe('second line');
  });

  it('Ctrl and the primary button on macOS, the menu’s press there, keeps the marked selection from xterm', async () => {
    await withHostTraits('macos', async () => {
      await selectingText();
      const screenEl = container.querySelector('.xterm-screen')!;
      const init = { bubbles: true, cancelable: true, button: 0, ctrlKey: true };
      screenEl.dispatchEvent(new MouseEvent('pointerdown', init));
      screenEl.dispatchEvent(new MouseEvent('mousedown', init));
      document.dispatchEvent(new MouseEvent('mouseup', init));
      expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(true);
      expect(xterm().getSelection()).toBe('second line');
    });
  });

  /*
   * The menu a right-click opens takes focus, and the mode would otherwise end with it (focus leaving ends it). While
   * the menu is open its keys are its own: the mode reads keys from xterm's textarea alone. Esc closes the menu and
   * hands focus back, and the mode is still on; a press away from the terminal ends it as focus leaving does.
   */
  it('stays on while its menu has focus, the menu taking the arrows and Esc, and carries on once the menu closes', async () => {
    const { textarea } = await selectingText();
    textarea.focus();
    expect(document.activeElement).toBe(textarea);
    const chosen = vi.fn();
    const { unmount } = render(createElement(MenuHarness, { opener: textarea, chosen }));
    const menu = screen.getByTestId('context-menu');
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(container.hasAttribute(CARET_SELECTION_ATTR), 'the menu leaves the mode on').toBe(true);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByTestId('menu-item-Copy'));
    expect(xterm().getSelection(), 'the arrow moved the menu, not the selection').toBe('second line');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(textarea));
    expect(container.hasAttribute(CARET_SELECTION_ATTR), 'Esc closed the menu, not the mode').toBe(true);
    expect(chosen).not.toHaveBeenCalled();

    press(textarea, { key: 'ArrowRight', shiftKey: true });
    expect(xterm().getSelection(), 'the keys mark again').toBe('econd line');
    unmount();
  });

  it('ends, keeping the selection, when its menu closes on a press away from the terminal', async () => {
    const { textarea } = await selectingText();
    textarea.focus();
    const elsewhere = document.body.appendChild(document.createElement('div'));
    const { unmount } = render(createElement(MenuHarness, { opener: textarea, chosen: vi.fn() }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('context-menu')));
    await act(async () => new Promise((r) => setTimeout(r, 0))); // the menu hears outside presses a macrotask after it opens
    fireEvent.pointerDown(elsewhere, { button: 0 });
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull());
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(false);
    expect(xterm().getSelection()).toBe('second line');
    unmount();
  });

  // The listener used to be added before `term.open` made the textarea, so focus leaving never ended the mode.
  it('ends, keeping the selection, when focus leaves the terminal for anything but a menu', async () => {
    const { textarea } = await selectingText();
    textarea.focus();
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(false);
    expect(xterm().getSelection()).toBe('second line');
  });

  it('is told and left through the terminal’s handle, for the body menu', async () => {
    const { handle } = await selectingText();
    expect(handle.selectionModeOn()).toBe(true);
    handle.leaveSelectionMode(true);
    expect(handle.selectionModeOn()).toBe(false);
    expect(container.hasAttribute(CARET_SELECTION_ATTR)).toBe(false);
    expect(xterm().getSelection(), 'left as Esc leaves it').toBe('');
  });

  it('draws its caret as a bar in the highlight colour at the moving end’s cell edge, gone when the mode ends', async () => {
    container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 240);
    const { textarea } = await selectingText();
    const screenEl = container.querySelector('.xterm-screen')!;
    // 80 columns by 24 rows of 10px cells.
    screenEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 240);
    textarea.focus();
    // Shift+Home put the moving end before the start: the bar is on its cell's leading edge, row 1.
    press(textarea, { key: 'ArrowRight', shiftKey: true });
    const bar = document.querySelector<HTMLElement>('.caret-bar');
    expect(bar).not.toBeNull();
    expect(bar!.hidden).toBe(false);
    expect(bar!.style.left).toBe('10px');
    expect(bar!.style.top).toBe('10px');
    expect(bar!.style.height).toBe('10px');
    press(textarea, { key: 'Escape', code: 'Escape' });
    expect(document.querySelector('.caret-bar')).toBeNull();
  });

  it('a copy from the keyboard shows Copied to clipboard', async () => {
    const { textarea } = await selectingText();
    press(textarea, { key: 'Enter', code: 'Enter' });
    expect(writeClipboard).toHaveBeenCalledWith('second line');
    expect(await screen.findByTestId('copied-flyout')).toHaveTextContent('Copied to clipboard');
  });
});
