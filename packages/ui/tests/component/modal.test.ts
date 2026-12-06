/**
 * #732 (maintainer's v1 review, 2026-11-28) — THE modal: one frame for every dialog, in two scopes.
 *
 * An app modal fades the whole window and makes every window shell (`data-modal-inert-root`) inert beneath it; a
 * panel modal is drawn over its own panel (`panel-modal.test.ts` drives it inside real panel boxes). Both close on
 * Esc, the ✕ or a press on the scrim, take focus on open and hand it back on close.
 *
 * Layer: component — the markup, the `inert` attribute, focus and the dismissals need a DOM; whether `inert` stops
 * a real pointer is the browser's (MT-27).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Modal, type ModalProps } from '../../src/renderer/common/modal.js';
import { __resetModalStoreForTests, appModalOpen } from '../../src/renderer/common/modal-store.js';

/** A window shell with a control in it, as `app.tsx` draws one. */
function shell(): { root: HTMLElement; button: HTMLButtonElement } {
  const root = document.createElement('div');
  root.setAttribute('data-modal-inert-root', '');
  const button = document.createElement('button');
  button.textContent = 'behind';
  root.append(button);
  document.body.append(root);
  return { root, button };
}

function modal(over: Partial<ModalProps> = {}) {
  const onDismiss = vi.fn();
  const props: ModalProps = {
    scope: 'app',
    title: 'Pick one',
    onDismiss,
    testId: 'm',
    children: createElement('input', { 'data-testid': 'm-field' }),
    ...over,
  };
  const view = render(createElement(Modal, props));
  return { onDismiss, view };
}

// The trap counts a control only when it is rendered (`offsetParent`), which jsdom never reports; attached is
// rendered here, as `confirm-modality.test.ts` stubs it.
const realOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
beforeAll(() => {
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
  __resetModalStoreForTests();
  document.body.replaceChildren();
});

describe('an app modal', () => {
  it('fades the window and makes every window shell beneath it inert until it closes', () => {
    const { root } = shell();
    const { view } = modal();
    expect(screen.getByTestId('m-overlay')).toHaveClass('throng-modal-overlay', 'throng-modal-overlay--app');
    expect(root).toHaveAttribute('inert');
    expect(appModalOpen()).toBe(true);
    expect(screen.getByTestId('m').closest('[inert]')).toBeNull();
    view.unmount();
    expect(root).not.toHaveAttribute('inert');
    expect(appModalOpen()).toBe(false);
  });

  it('is a titled, labelled dialog with a ✕ in its header', () => {
    modal();
    const box = screen.getByRole('dialog');
    expect(box).toHaveAttribute('aria-modal', 'true');
    expect(box).toHaveAttribute('data-modal-scope', 'app');
    expect(box).toHaveAccessibleName('Pick one');
    expect(screen.getByTestId('m-close')).toHaveAttribute('title', 'Close');
  });

  it('takes focus on open — its first field, never the ✕ — and hands it back on close', () => {
    const { button } = shell();
    button.focus();
    const { view } = modal();
    expect(screen.getByTestId('m-field')).toHaveFocus();
    view.unmount();
    expect(button).toHaveFocus();
  });

  it('closes on Esc, on its ✕ and on a press on the scrim, but not on a press inside it', () => {
    const { onDismiss } = modal();
    fireEvent.mouseDown(screen.getByTestId('m-field'));
    fireEvent.mouseDown(screen.getByTestId('m'));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId('m-field'), { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('m-close'));
    expect(onDismiss).toHaveBeenCalledTimes(2);
    fireEvent.mouseDown(screen.getByTestId('m-overlay'));
    expect(onDismiss).toHaveBeenCalledTimes(3);
  });

  it('leaves an Esc its content already used alone', () => {
    const { onDismiss } = modal({
      onKeyDown: (e) => {
        if (e.key === 'Escape') e.preventDefault();
      },
    });
    fireEvent.keyDown(screen.getByTestId('m-field'), { key: 'Escape' });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('keeps Tab inside, through the ✕ and back', async () => {
    shell();
    modal();
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByTestId('m-close')).toHaveFocus();
    await user.tab();
    expect(screen.getByTestId('m-field')).toHaveFocus();
  });

  it('a transient one leaves its scrim to the window’s shared transient scrim', () => {
    modal({ transient: true });
    expect(screen.getByTestId('m-overlay')).toHaveClass('throng-modal-overlay--transient');
  });

  it('swallows a right-click, so nothing beneath opens its menu', () => {
    const heard = vi.fn();
    const view = render(
      createElement(
        'div',
        { onContextMenu: heard },
        createElement(Modal, { scope: 'app', onDismiss: vi.fn(), testId: 'm', children: createElement('input', { 'data-testid': 'm-field' }) }),
      ),
    );
    fireEvent.contextMenu(screen.getByTestId('m-field'));
    fireEvent.contextMenu(screen.getByTestId('m-overlay'));
    expect(heard).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('a panel modal', () => {
  it('opens at the top centre when it drops a list of options', () => {
    modal({ scope: 'panel', panelId: 'p1', placement: 'top' });
    expect(screen.getByTestId('m-overlay')).toHaveClass('throng-modal-overlay--panel', 'throng-modal-overlay--top');
  });

  it('makes no window shell inert, and arms no window-wide focus guard', () => {
    const { root, button } = shell();
    modal({ scope: 'panel', panelId: 'p1' });
    expect(root).not.toHaveAttribute('inert');
    act(() => button.focus());
    expect(button).toHaveFocus();
  });

  it('does not pull the user back when it closes after they went elsewhere', () => {
    const { button } = shell();
    const returnFocus = vi.fn();
    const { view } = modal({ scope: 'panel', panelId: 'p1', returnFocus });
    act(() => button.focus());
    view.unmount();
    expect(returnFocus).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
  });

  it('hands focus back through returnFocus when it closes from inside', () => {
    const returnFocus = vi.fn();
    const { view } = modal({ scope: 'panel', panelId: 'p1', returnFocus });
    expect(screen.getByTestId('m-field')).toHaveFocus();
    view.unmount();
    expect(returnFocus).toHaveBeenCalledOnce();
  });

  // Left and Right move along a dialog's buttons, wrapping at the ends; a field keeps its arrows for its caret.
  it('moves between the buttons of a row with Left and Right, wrapping, and leaves a field’s arrows alone', () => {
    const row = createElement(
      'div',
      null,
      createElement('input', { 'data-testid': 'm-field' }),
      createElement(
        'div',
        { 'data-testid': 'm-row' },
        createElement('button', { 'data-testid': 'b1' }, 'One'),
        createElement('button', { 'data-testid': 'b2', disabled: true }, 'Two'),
        createElement('button', { 'data-testid': 'b3' }, 'Three'),
      ),
    );
    modal({ children: row });
    const b1 = screen.getByTestId('b1');
    const b3 = screen.getByTestId('b3');
    b1.focus();
    fireEvent.keyDown(b1, { key: 'ArrowRight' });
    expect(document.activeElement, 'skips the disabled one').toBe(b3);
    fireEvent.keyDown(b3, { key: 'ArrowRight' });
    expect(document.activeElement, 'wraps to the first').toBe(b1);
    fireEvent.keyDown(b1, { key: 'ArrowLeft' });
    expect(document.activeElement, 'wraps to the last').toBe(b3);
    const field = screen.getByTestId('m-field');
    field.focus();
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(field);
  });
});

// A dialog opened from a menu item opens over an element that is gone by the time it closes: Esc returns focus to the
// control the keyboard was on before the menu.
describe('a modal opened from a menu', () => {
  it('returns focus to the control the menu was opened from', () => {
    const { button } = shell();
    act(() => button.focus());
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(menu);
    act(() => item.focus());
    const { view } = modal({ scope: 'app' });
    menu.remove();
    view.unmount();
    expect(button).toHaveFocus();
  });
});
