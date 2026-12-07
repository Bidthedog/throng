/**
 * 083 slice 2 hand-test feedback on the Key Bindings capture box (the maintainer, 2026-12-07).
 *
 *  - While the box is open, no app binding runs. Ctrl+Shift+Alt+Y, pressed to bind Set Language, opened the
 *    Resource Monitor: the window dispatcher's capture-phase listener is registered before the box's, and the box's
 *    claim on the keys switched the modal guard off instead of on.
 *  - Focus leaving the window mid-press ends the press. The Resource Monitor took focus, its window got the keyups,
 *    and the box waited for a release it would never see.
 *  - Holding the modifiers alone shows only the modifiers: `Ctrl+Shift+Alt`, never `Ctrl+Shift+Alt+ShiftLeft`.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaptureModal } from '../../src/renderer/preferences/capture-modal.js';
import { __resetModalStoreForTests, shortcutHeldByModal } from '../../src/renderer/common/modal-store.js';

const BINDINGS: Record<string, string[]> = { 'view.resourceMonitor': ['Ctrl+Shift+Alt+Y'] };

afterEach(() => __resetModalStoreForTests());

function openCapture() {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(createElement(CaptureModal, { action: 'editor.setLanguage' as never, label: 'Set Language', bindings: BINDINGS, onApply, onClose }));
  return { onApply, onClose };
}

const fire = (type: 'keydown' | 'keyup', init: KeyboardEventInit): void => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));
  });
};

/** Ctrl, then Shift, then Alt, each keydown carrying the flags held so far, as a real keyboard reports them. */
function holdCtrlShiftAlt(): void {
  fire('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true });
  fire('keydown', { key: 'Shift', code: 'ShiftLeft', ctrlKey: true, shiftKey: true });
  fire('keydown', { key: 'Alt', code: 'AltLeft', ctrlKey: true, shiftKey: true, altKey: true });
}

describe('the capture box holds every key while it is open', () => {
  it('a window command listener registered before the box opens stands aside for its keys', () => {
    // The window dispatcher's shape: a capture-phase listener on window that asks the modal guard first.
    const ran = vi.fn();
    const dispatcher = (e: KeyboardEvent): void => {
      if (shortcutHeldByModal(e)) return;
      ran(e.key);
    };
    window.addEventListener('keydown', dispatcher, true);
    try {
      openCapture();
      holdCtrlShiftAlt();
      fire('keydown', { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true, altKey: true });
      fire('keydown', { key: 'k', code: 'KeyK' });
      expect(ran).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', dispatcher, true);
    }
  });

  it('releases the keys when it closes', () => {
    const { unmount } = render(
      createElement(CaptureModal, { action: 'editor.setLanguage' as never, label: 'Set Language', bindings: BINDINGS, onApply: vi.fn(), onClose: vi.fn() }),
    );
    unmount();
    expect(shortcutHeldByModal(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK' }))).toBe(false);
  });
});

describe('focus leaving the window ends the press', () => {
  it('drops the half-made press, so the next press records', () => {
    const { onApply } = openCapture();
    holdCtrlShiftAlt();
    fire('keydown', { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true, altKey: true });
    expect(screen.getByTestId('capture-pending')).toBeInTheDocument();
    // Another window takes focus; it gets every keyup.
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(screen.queryByTestId('capture-pending')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
    // Back in the box: a fresh press records on its own release.
    fire('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true });
    fire('keydown', { key: 'u', code: 'KeyU', ctrlKey: true });
    fire('keyup', { key: 'u', code: 'KeyU', ctrlKey: true });
    fire('keyup', { key: 'Control', code: 'ControlLeft' });
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ 'editor.setLanguage': ['Ctrl+U'] }));
  });
});

describe('the forming chord names only what is held', () => {
  it('Ctrl, Shift and Alt held alone show Ctrl+Shift+Alt', () => {
    openCapture();
    holdCtrlShiftAlt();
    expect(screen.getByTestId('capture-live')).toHaveTextContent(/^Ctrl\+Shift\+Alt$/);
  });

  it('Shift held alone shows Shift', () => {
    openCapture();
    fire('keydown', { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
    expect(screen.getByTestId('capture-live')).toHaveTextContent(/^Shift$/);
  });
});
