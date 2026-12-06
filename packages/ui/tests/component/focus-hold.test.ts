/**
 * 083 FR-037 — a tab opened with Enter keeps focus on its chip, held until focus leaves it, so a panel remounting on the
 * switch (an editor restoring its caret, a terminal attaching) does not take focus. A one-shot flag was consumed by the
 * panel-focus sync, and the editor, mounting a moment later, took focus anyway. Layer: component — the hold's state
 * against real DOM focus.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdFocus, focusHeld, refocusAndHold, reserveFocus } from '../../src/renderer/workspace/focus-hold.js';

const chip = (): HTMLElement => {
  const el = document.createElement('div');
  el.tabIndex = -1;
  document.body.append(el);
  return el;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('the Enter hold on a tab chip (083 FR-037)', () => {
  it('holds while focus stays on the chip, however long the switch takes', () => {
    const c = chip();
    c.focus();
    holdFocus(c);
    expect(focusHeld()).toBe(true);
    // Asked again later, as a remounting editor asks after the panel-focus sync has run: still held.
    expect(focusHeld()).toBe(true);
  });

  it('lets go once focus leaves the chip, and does not come back with it', () => {
    const c = chip();
    const other = chip();
    c.focus();
    holdFocus(c);
    other.focus();
    expect(focusHeld()).toBe(false);
    c.focus();
    expect(focusHeld()).toBe(false);
  });

  it('holds nothing for a chip that is not focused, or no longer in the window', () => {
    const c = chip();
    holdFocus(c);
    expect(focusHeld()).toBe(false);
    c.focus();
    expect(focusHeld()).toBe(true);
    c.remove();
    expect(focusHeld()).toBe(false);
  });
});

// A panel's Focus Mode button pressed from the keyboard is drawn again in or out of Focus Mode, and the panel pulls focus
// into its content as it mounts: focus goes back to the new button and is held there.
describe('refocusAndHold', () => {
  afterEach(() => vi.useRealTimers());

  it('focuses the control redrawn under the same test id over the next frames, and holds it', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const old = chip();
    old.dataset.testid = 'panel-maximise-p1';
    old.focus();
    refocusAndHold('panel-maximise-p1');
    // The action redraws the button elsewhere, and the panel's content takes focus as it mounts.
    old.remove();
    const content = chip();
    const redrawn = chip();
    redrawn.dataset.testid = 'panel-maximise-p1';
    content.focus();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(redrawn);
    expect(focusHeld()).toBe(true);
    // A later pull in the same few frames is undone too.
    content.focus();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(redrawn);
  });
});

// A tab chosen from the tab list opened with Show all tabs: the modal still makes the window inert when the switch lands,
// so the button cannot take focus yet, and the new tab's panel must not take it meanwhile.
describe('a hold reserved for a control that cannot take focus yet', () => {
  it('holds before the control has focus, then holds as an ordinary hold once it takes it', () => {
    const button = chip();
    reserveFocus(button);
    expect(focusHeld()).toBe(true);
    button.focus();
    expect(focusHeld()).toBe(true);
    chip().focus(); // focus leaves: the hold ends
    expect(focusHeld()).toBe(false);
  });

  it('ends on its own when the control never takes focus, or leaves the window', () => {
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(0);
    reserveFocus(chip(), 1000);
    now.mockReturnValue(1001);
    expect(focusHeld()).toBe(false);
    now.mockReturnValue(0);
    const gone = chip();
    reserveFocus(gone, 1000);
    gone.remove();
    expect(focusHeld()).toBe(false);
    now.mockRestore();
  });
});
