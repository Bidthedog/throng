/**
 * 082 FR-162 — the (?) at the top right of a modal that has a guide section: it opens the section F1 opens, leaves the
 * dialog's own controls where they were, and is not there when the modal has no section.
 *
 * Layer: component — the shared Modal mounted whole.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '../../src/renderer/common/modal.js';

// The real cog menu needs the window's context-menu provider; only its place in the bar matters here.
vi.mock('../../src/renderer/title-bar/cog-menu.js', () => ({
  CogMenu: () => createElement('button', { 'data-testid': 'title-bar-cog' }),
}));

const openHelp = vi.fn();
const URL_OF_SECTION = 'throng-help://app/guide/files/#look-at-a-files-properties-and-folder-sizes';

beforeEach(() => {
  openHelp.mockClear();
  (window as unknown as { throng: unknown }).throng = { openHelp };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const mount = (props: Record<string, unknown> = {}) =>
  render(
    createElement(
      Modal,
      { scope: 'app', title: 'Properties', onDismiss: vi.fn(), testId: 'dlg', ...props },
      createElement('input', { 'data-testid': 'field' }),
    ),
  );

describe('the (?) on a modal with a guide section', () => {
  it('sits in the header, after the title and before the close button, as a themed icon control', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' } });
    const help = screen.getByTestId('dlg-help');
    const close = screen.getByTestId('dlg-close');
    const header = help.parentElement as HTMLElement;
    expect(header.classList.contains('throng-modal__header')).toBe(true);
    expect(close.parentElement).toBe(header);
    const order = [...header.children];
    expect(order.indexOf(help)).toBeGreaterThan(order.indexOf(screen.getByRole('heading')));
    expect(order.indexOf(help)).toBeLessThan(order.indexOf(close));
    // Full size, level with the ✕ beside it (FR-162): the same control class and box, not 080 FR-055's small (?).
    expect(help.classList.contains('help-link')).toBe(false);
    expect(help.classList.contains('help-link--full')).toBe(true);
    expect(help.classList.contains('icon-button')).toBe(true);
    expect(close.classList.contains('icon-button')).toBe(true);
    expect(help.parentElement).toBe(close.parentElement);
    expect(help.querySelector('svg')).not.toBeNull();
    expect(help.getAttribute('title')).toBe('Help: Properties');
    expect(help.getAttribute('aria-label')).toBe('Help: Properties');
  });

  it('opens the section when clicked', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' } });
    fireEvent.click(screen.getByTestId('dlg-help'));
    expect(openHelp).toHaveBeenCalledWith(URL_OF_SECTION);
  });

  it('opens the very same section on F1 anywhere in the dialog, and leaves the dialog open', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' } });
    fireEvent.keyDown(screen.getByTestId('field'), { key: 'F1' });
    expect(openHelp).toHaveBeenCalledTimes(1);
    expect(openHelp).toHaveBeenCalledWith(URL_OF_SECTION);
    expect(screen.getByTestId('dlg')).toBeTruthy();
  });

  it('is a Tab stop that Enter activates, like every other icon control', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' } });
    expect(screen.getByTestId('dlg-help').tagName).toBe('BUTTON');
    expect((screen.getByTestId('dlg-help') as HTMLButtonElement).tabIndex).toBe(0);
  });

  it('is the only (?) added: the close button and the content stay put', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' } });
    expect(screen.getAllByTitle(/^Help:/)).toHaveLength(1);
    expect(screen.getByTestId('dlg-close')).toBeTruthy();
    expect(screen.getByTestId('field')).toBeTruthy();
  });

  it('shows on a dialog that cannot be dismissed, at its top right', () => {
    mount({ help: { url: URL_OF_SECTION, label: 'Properties' }, dismissable: false });
    expect(screen.queryByTestId('dlg-close')).toBeNull();
    expect(screen.getByTestId('dlg-help')).toBeTruthy();
  });
});

describe('the (?) in a window title bar (FR-162)', () => {
  it('sits in the actions, before the window controls, and opens the window section', async () => {
    const { TitleBar } = await import('../../src/renderer/title-bar/title-bar.js');
    render(createElement(TitleBar, { identity: 'Resource Monitor', help: { url: URL_OF_SECTION, label: 'the Resource Monitor' } }));
    const help = screen.getByTestId('title-bar-help');
    expect(help.getAttribute('title')).toBe('Help: the Resource Monitor');
    expect(help.parentElement?.classList.contains('title-bar__actions')).toBe(true);
    // Full size and level with the window controls: the title bar's own action box, full height, not the small (?).
    expect(help.classList.contains('title-bar__action')).toBe(true);
    expect(help.classList.contains('help-link')).toBe(false);
    expect(help.classList.contains('help-link--full')).toBe(true);
    const controls = screen.getByTestId('window-controls');
    expect(help.parentElement).toBe(controls.parentElement);
    expect(help.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(help);
    expect(openHelp).toHaveBeenCalledWith(URL_OF_SECTION);
  });

  it('sits immediately right of the cog menu in the main window, and opens the start page', async () => {
    const { TitleBar } = await import('../../src/renderer/title-bar/title-bar.js');
    const { MAIN_WINDOW_HELP } = await import('../../src/renderer/help/modal-help-sections.js');
    const { startPageUrl, HELP_APP_BASE_URL } = await import('@throng/core');
    render(createElement(TitleBar, { identity: 'throng', showCog: true, help: MAIN_WINDOW_HELP }));
    const help = screen.getByTestId('title-bar-help');
    const cog = screen.getByTestId('title-bar-cog');
    expect(help.previousElementSibling === cog || help.previousElementSibling?.contains(cog)).toBe(true);
    expect(help.classList.contains('help-link--full')).toBe(true);
    fireEvent.click(help);
    expect(openHelp).toHaveBeenCalledWith(startPageUrl(HELP_APP_BASE_URL));
  });

  it('is absent on a window with no section', async () => {
    const { TitleBar } = await import('../../src/renderer/title-bar/title-bar.js');
    render(createElement(TitleBar, { identity: 'About — throng', closeOnly: true }));
    expect(screen.queryByTestId('title-bar-help')).toBeNull();
  });
});

describe('a modal with no guide section', () => {
  it('shows no (?), and F1 does nothing there', () => {
    mount();
    expect(screen.queryByTestId('dlg-help')).toBeNull();
    expect(screen.queryAllByTitle(/^Help:/)).toHaveLength(0);
    fireEvent.keyDown(screen.getByTestId('field'), { key: 'F1' });
    expect(openHelp).not.toHaveBeenCalled();
  });
});
