/**
 * The colour swatch, its hex field, and the picker they open (018 FR-020/FR-024/FR-026).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/colour-picker.e2e.ts` (034 FR-045).
 *
 * Those tests launched Electron, opened the preferences window as a SECOND window, navigated to the
 * Themes tab and found a token row — in order to click a swatch and read what appeared. `ColourField`
 * and `ColourPicker` are both exported and take props only: `value`, `onCommit`, `testId` and a
 * `clearable` flag. Their sole dependencies are `Icon` (which resolves through `ConfigContext`'s real
 * defaults, so no provider) and `clampToViewport` (a pure function).
 *
 * ══ WHY THIS COMPONENT IS WORTH THE MIGRATION ══
 *
 * It exists because `<input type="color">` opens an OPERATING-SYSTEM dialog, which cannot be themed
 * and cannot be driven. FR-020 is the requirement that it is drawn from theme tokens instead — and
 * that claim is about markup, which is why it belongs here.
 *
 * WHAT STAYS END-TO-END, and none of it is a near miss:
 *   - the two viewport tests. They read `boundingBox()` and require the picker to land fully on
 *     screen near the right and bottom edges. `clamp-to-viewport.test.ts` proves the FUNCTION
 *     clamps; only a real window proves the RENDERED picker, at its real measured size against a
 *     real viewport, actually fits. That is the constitution's v5.1.0 real-layout reserve, and this
 *     migration was nearly over-claimed on exactly that point.
 *   - the live-apply-and-persist test, including that rapid edits compound into ONE write.
 *   - the visible focus INDICATOR, which is an inherited style and so belongs where the cascade is
 *     real (034 FR-049).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColourField } from '../../src/renderer/common/colour-picker.js';

const ID = 'control-colours.accent';

/**
 * A stateful host, because `ColourField` is CONTROLLED — it takes `value` and reports `onCommit`.
 * Rendering it bare would leave the field unable to show a committed value, which is the same trap
 * `preferences-number-control.test.ts` records for `SettingControl`.
 */
/** A field inside a parent whose React keydown handler is `onParentKeyDown`. */
function mountInside(onParentKeyDown: (e: { stopPropagation: () => void }) => void) {
  const user = userEvent.setup({ delay: null });
  render(
    createElement(
      'div',
      { onKeyDown: onParentKeyDown },
      createElement(ColourField, { value: '#3b82f6', testId: ID, onCommit: () => {} }),
    ),
  );
  return { user };
}

function mount(initial = '#3b82f6', clearable = false, alpha = false) {
  const onCommit = vi.fn();
  function Host() {
    const [value, setValue] = useState(initial);
    return createElement(ColourField, {
      value,
      testId: ID,
      clearable,
      alpha,
      onCommit: (hex: string) => {
        onCommit(hex);
        setValue(hex);
      },
    });
  }
  render(createElement(Host));
  return { onCommit, user: userEvent.setup({ delay: null }) };
}

/** The hex box, inside the picker: opened first when it is not open yet. */
const hex = (): HTMLInputElement => {
  if (screen.queryByTestId(`${ID}-picker`) === null) fireEvent.click(screen.getByTestId(ID));
  return screen.getByTestId(`${ID}-hex`) as HTMLInputElement;
};

describe('the swatch is drawn, never delegated to the OS (FR-020)', () => {
  it('renders no native colour input — closed OR open', async () => {
    /*
     * THE REASON THIS COMPONENT EXISTS. `<input type="color">` opens an operating-system dialog: it
     * cannot take a theme token, and it cannot be driven by a test. A regression here would look
     * perfectly fine in a screenshot and be unthemeable.
     *
     * BOTH STATES, and that is not belt-and-braces. The first version of this test checked only the
     * closed field, and a mutation putting `type="color"` on the picker's own first input left it
     * GREEN — the picker is unmounted until it opens, so the assertion never saw the thing it exists
     * to forbid. The mutation found the hole, which is what mutations are for.
     */
    const { user } = mount();
    expect(document.querySelector('input[type="color"]')).toBeNull();

    await user.click(screen.getByTestId(ID));
    expect(screen.getByTestId(`${ID}-picker`)).toBeVisible();
    expect(document.querySelector('input[type="color"]')).toBeNull();
  });

  it('opens a drawn picker on click, with a saturation-value area and a hue strip', async () => {
    const { user } = mount();
    expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();

    await user.click(screen.getByTestId(ID));

    expect(screen.getByTestId(`${ID}-picker`)).toBeVisible();
    expect(screen.getByTestId(`${ID}-sv`)).toBeVisible();
    expect(screen.getByTestId(`${ID}-hue`)).toBeVisible();
  });

  it('stays shut when its host refuses the open (#860: a sub-workspace swatch while the daemon is down)', async () => {
    const user = userEvent.setup({ delay: null });
    let allow = false;
    render(createElement(ColourField, { value: '#3fb950', onCommit: vi.fn(), testId: ID, beforeOpen: () => allow }));

    await user.click(screen.getByTestId(ID));
    expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();

    allow = true;
    await user.click(screen.getByTestId(ID));
    expect(screen.getByTestId(`${ID}-picker`)).toBeVisible();
  });

  it('shows the current value in the hex field', () => {
    mount('#ff8800');
    expect(hex().value.toLowerCase()).toBe('#ff8800');
  });
});

describe('an invalid colour is refused (FR-026)', () => {
  // "commits a valid hex" and "marks nonsense invalid and commits NOTHING" were folded into this test
  // (pass 2): the valid commit is the last step, the nonsense step asserts nothing was committed.
  it('marks nonsense invalid and commits NOTHING, then recovers once the value is corrected', async () => {
    // The E2E's own point: the last valid colour must still stand. A control that committed the
    // rubbish would write it to the theme file and the surface reading that token would lose its
    // colour — persisted, so it survives a restart.
    const { user, onCommit } = mount('#ff8800');
    onCommit.mockClear();
    await user.clear(hex());
    await user.type(hex(), 'zzz');
    await user.tab();
    expect(hex()).toHaveAttribute('aria-invalid', 'true');
    expect(onCommit, 'nonsense commits nothing').not.toHaveBeenCalled();

    await user.clear(hex());
    await user.type(hex(), '#00ff00');
    await user.tab();

    expect(hex()).not.toHaveAttribute('aria-invalid', 'true');
    expect(onCommit).toHaveBeenLastCalledWith('#00ff00');
  });
});

describe('the keyboard reaches it (FR-024)', () => {
  it('puts the field in the tab order, and the hex box in the picker it opens', async () => {
    const { user } = mount();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTestId(ID));
    await user.keyboard('{Enter}');
    // The picker opens with focus in its saturation area; the hex box is in its tab order.
    expect(document.activeElement).toBe(screen.getByTestId(`${ID}-sv`));
    const box = screen.getByTestId(`${ID}-hex`);
    for (let i = 0; i < 4 && document.activeElement !== box; i++) await user.tab();
    expect(document.activeElement).toBe(box);
  });

  it('opens the picker from the keyboard, not only by pointer', async () => {
    const { user } = mount();
    screen.getByTestId(ID).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId(`${ID}-picker`)).toBeVisible();
  });

  // Escape closes the picker from the moment it opens. Its listeners used to arm behind a setTimeout(0), and an Escape
  // pressed before that timer ran did nothing: projects.e2e.ts hit it on a loaded macOS runner.
  it('closes on an Escape pressed the moment it opens', () => {
    vi.useFakeTimers();
    try {
      mount();
      fireEvent.click(screen.getByTestId(ID));
      expect(screen.getByTestId(`${ID}-picker`)).toBeVisible();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  // 083 FR-025 — Escape closes the picker wherever it is drawn: a row that stops the key on its way up (the
  // sub-workspace swatch's), or a handler that takes Escape for itself at the window's capture phase, never sees it.
  it('closes on Escape inside a parent that stops the key, and hands focus back to the field', async () => {
    const { user } = mountInside((e) => e.stopPropagation());
    await user.click(screen.getByTestId(ID));
    const picker = await screen.findByTestId(`${ID}-picker`);
    fireEvent.keyDown(picker.querySelector<HTMLElement>('[tabindex]') ?? picker, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId(ID));
  });

  // Enter closes the picker as Escape does: the colour applied so far stands, and focus goes back to the field.
  it('closes on Enter inside the picker, and hands focus back to the field', async () => {
    const { user } = mount();
    await user.click(screen.getByTestId(ID));
    const picker = await screen.findByTestId(`${ID}-picker`);
    fireEvent.keyDown(screen.getByTestId(`${ID}-hue`), { key: 'Enter', bubbles: true });
    expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();
    expect(picker.isConnected).toBe(false);
    expect(document.activeElement).toBe(screen.getByTestId(ID));
  });

  it('commits what the hex box holds on Enter, then closes', async () => {
    const { user, onCommit } = mount('#ff8800');
    const box = hex();
    await user.clear(box);
    await user.type(box, '#00ff00');
    onCommit.mockClear();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();
    expect(onCommit).toHaveBeenLastCalledWith('#00ff00');
    expect(document.activeElement).toBe(screen.getByTestId(ID));
  });

  it('stays open with the hex box marked on Enter when what it holds is not a colour', async () => {
    const { user, onCommit } = mount('#ff8800');
    const box = hex();
    await user.clear(box);
    await user.type(box, 'zzz');
    onCommit.mockClear();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId(`${ID}-picker`)).toBeInTheDocument();
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('leaves Enter alone outside the picker while it is open', async () => {
    const { user } = mount();
    await user.click(screen.getByTestId(ID));
    await screen.findByTestId(`${ID}-picker`);
    fireEvent.keyDown(document.body, { key: 'Enter', bubbles: true });
    expect(screen.getByTestId(`${ID}-picker`)).toBeInTheDocument();
  });

  it('closes on Escape before a window capture handler that would take Escape for itself', async () => {
    const taken = vi.fn();
    const take = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') taken();
    };
    window.addEventListener('keydown', take, true);
    try {
      const { user } = mountInside(() => {});
      await user.click(screen.getByTestId(ID));
      await screen.findByTestId(`${ID}-picker`);
      fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });
      expect(screen.queryByTestId(`${ID}-picker`)).toBeNull();
      expect(taken).not.toHaveBeenCalled();
      // With no picker open, Escape is everyone else's again.
      fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });
      expect(taken).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', take, true);
    }
  });

  // A browser will not focus a `visibility: hidden` element, and the picker is hidden until it has been placed: focus
  // taken before then is silently lost (colour-picker.e2e.ts caught it; jsdom focuses hidden elements regardless).
  it('takes focus only once it is placed and visible', () => {
    const seen: string[] = [];
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-testid') === `${ID}-sv`) {
        seen.push(this.closest<HTMLElement>('.colour-picker')?.style.visibility ?? '');
      }
    });
    try {
      mount();
      fireEvent.click(screen.getByTestId(ID));
      expect(seen).toEqual(['visible']);
    } finally {
      focus.mockRestore();
    }
  });
});

// The shared control (maintainer, 2026-11-29): one button, with everything else in the picker.
describe('one field, everything else in its picker', () => {
  it('shows a colour picker icon while no colour is set, and the colour once one is', () => {
    mount('', true);
    const field = screen.getByTestId(ID);
    expect(field.querySelector('.icon')).not.toBeNull();
    expect(field.getAttribute('data-colour')).toBe('');
    cleanup();
    mount('#ff8800');
    const set = screen.getByTestId(ID);
    expect(set.querySelector('.icon')).toBeNull();
    expect(set.getAttribute('data-colour')).toBe('#ff8800');
    expect(set.getAttribute('title')).toContain('#ff8800');
  });

  it('puts the hex box below the colour, and no hex box beside the field', () => {
    mount('#ff8800');
    expect(screen.queryByTestId(`${ID}-hex`)).toBeNull();
    fireEvent.click(screen.getByTestId(ID));
    const picker = screen.getByTestId(`${ID}-picker`);
    const order = [...picker.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
    expect(order.indexOf(`${ID}-hex`)).toBeGreaterThan(order.indexOf(`${ID}-hue`));
  });

  it('reads the colour out as RGB and CMYK', () => {
    mount('#ff8000');
    fireEvent.click(screen.getByTestId(ID));
    expect(screen.getByTestId(`${ID}-rgb`).textContent).toBe('255, 128, 0');
    expect(screen.getByTestId(`${ID}-cmyk`).textContent).toBe('0%, 50%, 100%, 0%');
  });

  it('offers Clear inside the picker only for a colour that may be unset', async () => {
    const { user, onCommit } = mount('#ff8800', true);
    await user.click(screen.getByTestId(ID));
    await user.click(screen.getByTestId(`${ID}-clear`));
    expect(onCommit).toHaveBeenLastCalledWith('');
    await waitFor(() => expect(screen.getByTestId(`${ID}-clear`)).toBeDisabled());
    expect(screen.getByTestId(ID).querySelector('.icon')).not.toBeNull();
    cleanup();
    mount('#ff8800', false);
    fireEvent.click(screen.getByTestId(ID));
    expect(screen.queryByTestId(`${ID}-clear`)).toBeNull();
  });

  it('offers an opacity strip only where the colour may be translucent, and writes #rrggbbaa', () => {
    mount('#ff8800');
    fireEvent.click(screen.getByTestId(ID));
    expect(screen.queryByTestId(`${ID}-alpha`)).toBeNull();
    cleanup();
    const { onCommit } = mount('#ff880080', false, true);
    fireEvent.click(screen.getByTestId(ID));
    const strip = screen.getByTestId(`${ID}-alpha`) as HTMLInputElement;
    expect(strip.value).toBe('50');
    expect(screen.getByTestId(`${ID}-rgb`).textContent).toBe('255, 136, 0, 50%');
    fireEvent.change(strip, { target: { value: '25' } });
    expect(onCommit).toHaveBeenLastCalledWith('#ff880040');
    fireEvent.change(strip, { target: { value: '100' } });
    expect(onCommit, 'an opaque colour is written in six digits').toHaveBeenLastCalledWith('#ff8800');
  });

  it('picks a colour from the screen where the platform has an eyedropper, and says why where it has none', async () => {
    mount('#ff8800');
    fireEvent.click(screen.getByTestId(ID));
    const none = screen.getByTestId(`${ID}-eyedropper`);
    expect(none).toBeDisabled();
    expect(none.getAttribute('title')).toMatch(/not available/);
    cleanup();

    vi.stubGlobal(
      'EyeDropper',
      class {
        open(): Promise<{ sRGBHex: string }> {
          return Promise.resolve({ sRGBHex: '#123456' });
        }
      },
    );
    try {
      const { user, onCommit } = mount('#ff8800');
      await user.click(screen.getByTestId(ID));
      await user.click(screen.getByTestId(`${ID}-eyedropper`));
      await waitFor(() => expect(onCommit).toHaveBeenLastCalledWith('#123456'));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
