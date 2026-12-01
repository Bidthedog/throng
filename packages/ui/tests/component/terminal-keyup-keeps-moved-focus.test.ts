/**
 * A key's release never pulls focus back into a terminal that lost it while the release was on its way (046 FR-017,
 * FR-117; T049's macOS flake).
 *
 * Layer: component — the real `useTerminal` over a real xterm in jsdom with a fake bridge. What is under test is the
 * ORDER inside one keyup's dispatch, which jsdom runs the way Chromium does; no window is needed.
 *
 * ══ WHAT HAPPENED ══
 *
 * xterm's own keyup listener sits on its textarea and calls `focus()` for every release that is not Shift, Ctrl or
 * Alt. A keyup's target is fixed when its dispatch starts, so a release that began with the terminal focused still
 * reaches that listener after a capture-phase listener has moved focus away. On macOS the primary modifier is Cmd
 * (`Meta`, keyCode 91, outside xterm's list), and the title layer's capture-phase listener answers its release with a
 * store update. React flushes that synchronously, running the File Explorer's pending registration first, which is
 * what moves focus into the tree after `focus.explorer` revealed the pane. The textarea then took focus straight
 * back: pipeline 46753882892, macOS xcode-27, `focusin DIV` at 79 ms and `focusin TEXTAREA.xterm-helper-textarea`
 * at 80 ms, the M keydown prevented at 39 ms.
 *
 * The capture listener below stands in for that flush: it moves focus during the release's capture phase, which is
 * the whole of what the terminal can see of it.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTerminalViewState } from '../../src/renderer/terminal/terminal-view-state.js';
import { useTerminal } from '../../src/renderer/terminal/use-terminal.js';

const PANEL = 'p-keyup-focus';
const noop = (): void => undefined;
let container: HTMLElement;
let other: HTMLElement;

function installBridge(): void {
  (window as unknown as { throng?: unknown }).throng = {
    terminal: {
      attach: vi.fn(() => Promise.resolve({ ok: true as const, status: 'running', scrollback: '', grid: { cols: 80, rows: 24 } })),
      detach: vi.fn(() => Promise.resolve()),
      write: vi.fn(() => Promise.resolve()),
      writeClipboard: vi.fn(() => Promise.resolve()),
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

async function mountFocusedTerminal(): Promise<HTMLTextAreaElement> {
  renderHook(() =>
    useTerminal({
      panelId: PANEL,
      projectId: 'proj-1',
      projectRoot: '/tmp/proj',
      flavourId: 'zsh',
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
    }),
  );
  await waitFor(() => expect(container.querySelector('.xterm-helper-textarea')).not.toBeNull());
  const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')!;
  textarea.focus();
  expect(document.activeElement).toBe(textarea);
  return textarea;
}

/** A release as Chromium builds it: jsdom's init dictionary has no `keyCode`, and xterm decides by it. */
function release(key: string, code: string, keyCode: number): KeyboardEvent {
  const e = new KeyboardEvent('keyup', { key, code, bubbles: true, cancelable: true });
  Object.defineProperty(e, 'keyCode', { value: keyCode });
  return e;
}

/** Moves focus to `other` while `keyup` is in its capture phase on the window, once. */
function moveFocusDuringRelease(): () => void {
  const onKeyUp = (): void => {
    window.removeEventListener('keyup', onKeyUp, true);
    other.focus();
  };
  window.addEventListener('keyup', onKeyUp, true);
  return () => window.removeEventListener('keyup', onKeyUp, true);
}

beforeEach(() => {
  shims();
  installBridge();
  container = document.createElement('div');
  other = document.createElement('div');
  other.tabIndex = 0;
  other.setAttribute('role', 'tree');
  document.body.append(container, other);
});

afterEach(() => {
  vi.restoreAllMocks();
  clearTerminalViewState(PANEL);
  container.remove();
  other.remove();
  Reflect.deleteProperty(window, 'throng');
});

describe('a release never takes focus back from where the chord sent it (046 FR-017, FR-117)', () => {
  it.each([
    ['Cmd, the macOS primary modifier', 'Meta', 'MetaLeft', 91],
    ['the chord’s letter', 'm', 'KeyM', 77],
  ])('%s, released after focus left the terminal', async (_label, key, code, keyCode) => {
    const textarea = await mountFocusedTerminal();
    const stop = moveFocusDuringRelease();
    textarea.dispatchEvent(release(key, code, keyCode));
    stop();
    expect(document.activeElement, 'the terminal took focus back on the release').toBe(other);
  });

  it('a release while the terminal still holds focus leaves it there', async () => {
    const textarea = await mountFocusedTerminal();
    textarea.dispatchEvent(release('m', 'KeyM', 77));
    expect(document.activeElement).toBe(textarea);
  });
});
