/**
 * Transient UI goes when the user moves on (maintainer, 2026-11-30): opening a context menu, a press anywhere and the
 * window losing focus hide the hover popup that is up; opening a file also closes a context menu. The hub is
 * `common/hover-popup.ts`'s `dismissTransientUi`, called by the context menu provider, `common/window-popups.tsx` and
 * the two file-open routes.
 *
 * Layer: component — the window's real listeners, the real title layer and link hint, and the real menu provider.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowPopups } from '../../src/renderer/common/window-popups.js';
import { TITLE_TOOLTIP_DELAY_MS } from '../../src/renderer/common/title-tooltips.js';
import { dismissTransientUi } from '../../src/renderer/common/hover-popup.js';
import { ContextMenuProvider, useContextMenu } from '../../src/renderer/context-menu-provider.js';
import { hideLinkHint, linkHintNow, showLinkHint } from '../../src/renderer/links/link-hint-store.js';

let titled: HTMLButtonElement;

/** Opens a menu on demand, as every menu in the renderer is opened. */
function MenuHost(): ReactElement {
  const { openMenu } = useContextMenu();
  return createElement('button', {
    'data-testid': 'open-menu',
    onClick: () => openMenu(5, 5, [{ label: 'Copy', section: 'clipboard', onClick: vi.fn() }]),
  });
}

const tooltip = (): HTMLElement | null => screen.queryByRole('tooltip');
const menu = (): Element | null => document.querySelector('[data-testid="context-menu"]');
const restOnTitled = (): void => {
  fireEvent.pointerOver(titled, { clientX: 20, clientY: 20 });
  act(() => vi.advanceTimersByTime(TITLE_TOOLTIP_DELAY_MS));
};
const ANCHOR = { left: 10, top: 10, right: 40, bottom: 24 };

beforeEach(() => {
  vi.useFakeTimers();
  render(createElement('div', null, createElement(WindowPopups), createElement(ContextMenuProvider, null, createElement(MenuHost))));
  titled = document.createElement('button');
  titled.title = 'Ctrl+Click/Ctrl+Enter to follow (external)';
  document.body.append(titled);
});

afterEach(() => {
  act(() => hideLinkHint());
  titled.remove();
  vi.useRealTimers();
});

describe('transient UI goes when the user moves on', () => {
  it('opening a context menu hides the title popup', () => {
    restOnTitled();
    expect(tooltip()).not.toBeNull();
    act(() => screen.getByTestId('open-menu').click());
    expect(menu()).not.toBeNull();
    expect(tooltip()).toBeNull();
  });

  it('a press anywhere hides the link hint and the title popup', () => {
    act(() => showLinkHint({ text: 'Ctrl+Click to follow', anchor: ANCHOR }));
    fireEvent.pointerDown(document.body);
    expect(linkHintNow()).toBeNull();
    restOnTitled();
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(tooltip()).toBeNull();
  });

  it('the window losing focus hides the hover popup', () => {
    act(() => showLinkHint({ text: 'Ctrl+Click to follow', anchor: ANCHOR }));
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(linkHintNow()).toBeNull();
  });

  it('opening a file hides the hover popup and closes the context menu', () => {
    act(() => screen.getByTestId('open-menu').click());
    act(() => showLinkHint({ text: 'Ctrl+Click to follow', anchor: ANCHOR }));
    expect(menu()).not.toBeNull();
    // What `openFileInTab` and `requestPreviewOpenOutcome` call first.
    act(() => dismissTransientUi({ menus: true }));
    expect(menu()).toBeNull();
    expect(linkHintNow()).toBeNull();
  });
});
