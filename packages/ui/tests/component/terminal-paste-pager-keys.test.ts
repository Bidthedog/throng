/**
 * The terminal's paste and pager keys are registered commands, and the keys they gave up reach the program (083
 * re-plan rows 14, 15, 16 and D3).
 *
 * Layer: component — the real `useTerminal` over a real xterm in jsdom with a fake bridge, wired as `terminal-panel.tsx`
 * wires it. The decision is unit-tested in `unit/search-actions.test.ts`; what only this layer shows is the key
 * handler acting on it: the paste reading the clipboard once, the viewport scrolling, and the bytes xterm writes to the
 * pty for a key throng leaves alone.
 */
import { renderHook, waitFor } from '@testing-library/react';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEYBINDINGS } from '@throng/core';
import { terminalKeyCommand, terminalReservesKeydown } from '../../src/renderer/search/search-actions.js';
import { clearTerminalViewState } from '../../src/renderer/terminal/terminal-view-state.js';
import { useTerminal } from '../../src/renderer/terminal/use-terminal.js';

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

const PANEL = 'p-paste-pager';
const CLIPBOARD = 'clipToken42';
const noop = (): void => undefined;
const xterm = (): Terminal => recorded.instances.at(-1) as Terminal;
let container: HTMLElement;
let write: ReturnType<typeof vi.fn>;
let clipboardPaste: ReturnType<typeof vi.fn>;

function installBridge(): void {
  write = vi.fn(() => Promise.resolve());
  clipboardPaste = vi.fn(() => Promise.resolve({ text: CLIPBOARD }));
  (window as unknown as { throng?: unknown }).throng = {
    terminal: {
      attach: vi.fn(() => Promise.resolve({ ok: true as const, status: 'running', scrollback: '', grid: { cols: 80, rows: 24 } })),
      detach: vi.fn(() => Promise.resolve()),
      write,
      writeClipboard: vi.fn(() => Promise.resolve()),
      resize: vi.fn(() => Promise.resolve()),
      onOutput: vi.fn(() => noop),
      onGrid: vi.fn(() => noop),
      onExit: vi.fn(() => noop),
    },
    clipboard: { paste: clipboardPaste },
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

/** Mounts the terminal with the shipped bindings, as `terminal-panel.tsx` passes them, and focuses its textarea. */
async function mountTerminal(): Promise<HTMLTextAreaElement> {
  renderHook(() =>
    useTerminal({
      panelId: PANEL,
      projectId: 'proj-1',
      projectRoot: '/tmp/proj',
      flavourId: 'bash',
      shellArguments: '',
      startupCommand: '',
      container,
      theme: {},
      fontFamily: 'monospace',
      fontSize: 12,
      askBeforeMultiLinePaste: () => false,
      reserveKey: (e, owns, kitty) => terminalReservesKeydown(DEFAULT_KEYBINDINGS, e, false, owns, kitty),
      keyCommand: (e, owns, selected) => terminalKeyCommand(DEFAULT_KEYBINDINGS, e, owns, selected),
      onExit: noop,
      onError: noop,
      onStillStarting: noop,
      onAttached: noop,
    }),
  );
  await waitFor(() => expect(container.querySelector('.xterm-helper-textarea')).not.toBeNull());
  const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')!;
  textarea.focus();
  return textarea;
}

/** A keydown as Chromium builds it: jsdom's init dictionary has no `keyCode`, and xterm encodes by it. */
function press(textarea: HTMLTextAreaElement, init: KeyboardEventInit & { keyCode: number }): KeyboardEvent {
  const { keyCode, ...rest } = init;
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...rest });
  Object.defineProperty(e, 'keyCode', { value: keyCode });
  textarea.dispatchEvent(e);
  return e;
}

/** Every string written to the pty so far. */
const written = (): string[] => write.mock.calls.map((c: unknown[]) => c[1] as string);

beforeEach(() => {
  shims();
  recorded.instances.length = 0;
  installBridge();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  vi.restoreAllMocks();
  clearTerminalViewState(PANEL);
  container.remove();
  Reflect.deleteProperty(window, 'throng');
});

describe('terminal.paste (083 re-plan row 15, D3)', () => {
  it('Ctrl+Shift+V pastes the clipboard once and sends no Ctrl+V to the pty', async () => {
    const textarea = await mountTerminal();
    const e = press(textarea, { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, keyCode: 86 });
    await waitFor(() => expect(written()).toContain(CLIPBOARD));
    expect(clipboardPaste).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
    expect(written()).not.toContain('\x16');
  });

  it('Ctrl+V reaches the program as its control byte, and reads no clipboard', async () => {
    const textarea = await mountTerminal();
    press(textarea, { key: 'v', code: 'KeyV', ctrlKey: true, keyCode: 86 });
    await waitFor(() => expect(written()).toContain('\x16'));
    expect(clipboardPaste).not.toHaveBeenCalled();
  });

  it('Shift+Insert is not taken for a paste', async () => {
    const textarea = await mountTerminal();
    const e = press(textarea, { key: 'Insert', code: 'Insert', shiftKey: true, keyCode: 45 });
    // xterm itself encodes nothing for Shift+Insert, so there is no byte to wait for: the handler runs synchronously.
    expect(clipboardPaste).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });
});

describe('Ctrl+Home / Ctrl+End reach the program (083 re-plan row 14)', () => {
  it('writes Ctrl+Home and Ctrl+End to the pty', async () => {
    const textarea = await mountTerminal();
    press(textarea, { key: 'Home', code: 'Home', ctrlKey: true, keyCode: 36 });
    press(textarea, { key: 'End', code: 'End', ctrlKey: true, keyCode: 35 });
    await waitFor(() => expect(written()).toEqual(expect.arrayContaining(['\x1b[1;5H', '\x1b[1;5F'])));
  });

  it('keeps Ctrl+Shift+Home off the pty: it is terminal.scrollToTop', async () => {
    const textarea = await mountTerminal();
    const e = press(textarea, { key: 'Home', code: 'Home', ctrlKey: true, shiftKey: true, keyCode: 36 });
    expect(e.defaultPrevented).toBe(true);
    expect(written()).toEqual([]);
  });
});

describe('terminal.pageUp / terminal.pageDown (083 re-plan row 16)', () => {
  it('scroll the viewport a page while no program owns the keyboard, and send nothing', async () => {
    const textarea = await mountTerminal();
    const scrollPages = vi.spyOn(xterm(), 'scrollPages');
    press(textarea, { key: 'PageUp', code: 'PageUp', keyCode: 33 });
    press(textarea, { key: 'PageDown', code: 'PageDown', keyCode: 34 });
    expect(scrollPages.mock.calls).toEqual([[-1], [1]]);
    expect(written()).toEqual([]);
  });

  it('reach a program on the alternate screen as the pager keys', async () => {
    const textarea = await mountTerminal();
    await new Promise<void>((resolve) => xterm().write('\x1b[?1049h', resolve));
    expect(xterm().buffer.active.type).toBe('alternate');
    const scrollPages = vi.spyOn(xterm(), 'scrollPages');
    press(textarea, { key: 'PageUp', code: 'PageUp', keyCode: 33 });
    press(textarea, { key: 'PageDown', code: 'PageDown', keyCode: 34 });
    await waitFor(() => expect(written()).toEqual(expect.arrayContaining(['\x1b[5~', '\x1b[6~'])));
    expect(scrollPages).not.toHaveBeenCalled();
  });
});

// 083 slice 1 row 12 (D1, D3) — no key selected terminal text, so nothing could be copied without the pointer.
describe('the keyboard selection and terminal.copy', () => {
  const clipboardWrites = (): unknown[] =>
    (window as unknown as { throng: { terminal: { writeClipboard: ReturnType<typeof vi.fn> } } }).throng.terminal.writeClipboard.mock.calls.map(
      (c: unknown[]) => c[0],
    );

  it('Ctrl+Shift+M starts at the cursor, Shift+arrows extend, Enter copies and leaves, and nothing reaches the pty', async () => {
    const textarea = await mountTerminal();
    await new Promise<void>((resolve) => xterm().write('hello world\r\n', resolve));
    press(textarea, { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, keyCode: 77 });
    expect(container.classList.contains('terminal-selection-mode')).toBe(true);
    press(textarea, { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 });
    for (let i = 0; i < 4; i += 1) press(textarea, { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true, keyCode: 39 });
    expect(xterm().getSelection()).toBe('hello');
    press(textarea, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(clipboardWrites()).toEqual(['hello']);
    expect(container.classList.contains('terminal-selection-mode')).toBe(false);
    expect(xterm().hasSelection()).toBe(false);
    expect(written()).toEqual([]);
  });

  it('Esc leaves without copying', async () => {
    const textarea = await mountTerminal();
    press(textarea, { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, keyCode: 77 });
    press(textarea, { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(container.classList.contains('terminal-selection-mode')).toBe(false);
    expect(clipboardWrites()).toEqual([]);
    expect(written()).toEqual([]);
  });

  it('Ctrl+Shift+C copies a selection, and with none reaches the program', async () => {
    const textarea = await mountTerminal();
    await new Promise<void>((resolve) => xterm().write('hello world', resolve));
    const free = press(textarea, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true, keyCode: 67 });
    expect(free.defaultPrevented).toBe(false);
    expect(clipboardWrites()).toEqual([]);
    xterm().select(6, 0, 5);
    const taken = press(textarea, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true, keyCode: 67 });
    expect(taken.defaultPrevented).toBe(true);
    expect(clipboardWrites()).toEqual(['world']);
  });
});
