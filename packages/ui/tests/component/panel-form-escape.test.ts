/**
 * Esc in a panel's form closes what is open first. A history list (the Blank Panel's Shell Arguments and Startup
 * Command) or a drop-down list's picker (its type and flavour) takes the first Esc, leaving the keyboard mode as it
 * is; the next Esc steps out one mode.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SECTIONS_ROOT, useAppSections } from '../../src/renderer/common/app-sections.js';
import { panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';
import { HistoryInput } from '../../src/renderer/panel-type/history-input.js';

const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

function Sections({ children }: { children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useAppSections(ref);
  return h('div', { ref, [SECTIONS_ROOT]: '' }, children);
}

function Args(): ReactElement {
  const [value, setValue] = useState('');
  return h(HistoryInput, {
    testId: 'args',
    value,
    onChange: setValue,
    history: ['--login', '-NoLogo'],
    clearTitle: 'Clear',
    onClear: () => {},
  });
}

function mount(): void {
  render(
    h(Sections, null,
      h('div', { 'data-section': 'workspace-body', 'data-section-stop': 'true', 'data-workspace-stop': '', tabIndex: -1 },
        h('div', { 'data-section-content': '', 'data-active-frame': 'true', 'data-panel-host': 'pn1', tabIndex: -1 },
          h('div', panelChrome('head', 'pn1'), h('button', { type: 'button' }, 'Split')),
          h('div', { ...panelBody('pn1'), 'data-testid': 'body' },
            h('select', { 'data-testid': 'flavour' }, h('option', null, 'bash'), h('option', null, 'pwsh')),
            h(Args))))),
  );
}

describe('Esc in a panel form', () => {
  it('closes an open history list and stays in the field; the next Esc steps out', () => {
    mount();
    const args = screen.getByTestId('args');
    act(() => args.focus());
    expect(screen.queryByRole('listbox'), 'precondition: focus opens the list').not.toBeNull();

    fireEvent.keyDown(args, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(args);

    fireEvent.keyDown(args, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByTestId('body'));
  });

  it('leaves the Esc that closes a drop-down list’s picker alone; the next Esc steps out', () => {
    mount();
    const flavour = screen.getByTestId('flavour') as HTMLSelectElement;
    act(() => flavour.focus());
    const open = vi.spyOn(flavour, 'matches').mockImplementation((s: string) => s === ':open');

    fireEvent.keyDown(flavour, { key: 'Escape' });
    expect(document.activeElement).toBe(flavour);

    open.mockRestore();
    fireEvent.keyDown(flavour, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByTestId('body'));
  });

  it('leaves the Esc aimed at an option in the open picker alone (focus is on the option, not the drop-down)', () => {
    mount();
    const flavour = screen.getByTestId('flavour') as HTMLSelectElement;
    const option = flavour.querySelector('option')!;
    option.tabIndex = -1;
    act(() => option.focus());
    vi.spyOn(flavour, 'matches').mockImplementation((s: string) => s === ':open');

    expect(fireEvent.keyDown(option, { key: 'Escape' }), 'the picker’s own close is not cancelled').toBe(true);
    expect(document.activeElement).toBe(option);
  });
});
