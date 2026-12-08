/**
 * The window status bar names the keyboard mode focus is in, in a pill: outlined in App Mode, filled in the others.
 *
 * Layer: component — the pill over a stand-in workspace in jsdom, focus moved by hand. Its colours are the stylesheet's
 * (`status-bar.css`), read from source in the last test, as jsdom applies no stylesheet.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { KeyboardModePill } from '../../src/renderer/statusbar/keyboard-mode-pill.js';
import { panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';

function mount(): Record<'outside' | 'frame' | 'head' | 'content' | 'menuItem', HTMLElement> {
  render(
    h(
      'div',
      null,
      h('button', { 'data-testid': 'outside' }, 'outside'),
      h(
        'div',
        { 'data-panel-host': 'p1', tabIndex: -1, 'data-testid': 'frame' },
        h('div', panelChrome('head', 'p1'), h('button', { 'data-testid': 'head' }, 'title')),
        h('div', panelBody('p1'), h('input', { 'data-testid': 'content' })),
      ),
      h('div', { role: 'menu' }, h('button', { role: 'menuitem', 'data-testid': 'menu-item' }, 'item')),
      h(KeyboardModePill),
    ),
  );
  return {
    outside: screen.getByTestId('outside'),
    frame: screen.getByTestId('frame'),
    head: screen.getByTestId('head'),
    content: screen.getByTestId('content'),
    menuItem: screen.getByTestId('menu-item'),
  };
}

afterEach(() => document.body.replaceChildren());

const pill = (): HTMLElement => screen.getByTestId('status-keyboard-mode');
const focus = (el: HTMLElement): void => act(() => el.focus());

describe('the keyboard mode pill', () => {
  it('names the mode focus is in, and is filled outside App Mode', () => {
    const el = mount();
    expect([pill().textContent, pill().dataset.mode]).toEqual(['App Mode (Mouse)', 'app']);
    focus(el.frame);
    expect([pill().textContent, pill().dataset.mode]).toEqual(['Workspace Mode (Mouse)', 'workspace']);
    focus(el.head);
    expect([pill().textContent, pill().dataset.mode]).toEqual(['Panel Mode (Mouse)', 'panel']);
    focus(el.content);
    expect([pill().textContent, pill().dataset.mode]).toEqual(['Panel Body Mode (Mouse)', 'panelBody']);
    focus(el.outside);
    expect(pill().textContent).toBe('App Mode (Mouse)');
  });

  it('keeps the mode a menu or dialog was opened from', () => {
    const el = mount();
    focus(el.content);
    focus(el.menuItem);
    expect(pill().textContent).toBe('Panel Body Mode (Mouse)');
  });

  it('names the input in use beside the mode: the keyboard after a key, the mouse after a press', () => {
    const el = mount();
    focus(el.frame);
    expect(pill().textContent).toBe('Workspace Mode (Mouse)');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect([pill().textContent, pill().dataset.input]).toEqual(['Workspace Mode (Keyboard)', 'keyboard']);
    fireEvent.pointerDown(el.content);
    expect([pill().textContent, pill().dataset.input]).toEqual(['Workspace Mode (Mouse)', 'mouse']);
  });

  it('is no Tab stop', () => {
    mount();
    expect(pill().tabIndex).toBe(-1);
    expect(pill().hasAttribute('tabindex')).toBe(false);
    expect(pill().querySelector('button, [tabindex]')).toBeNull();
  });

  it('is centred in the bar, outlined in App Mode and filled in the theme accent otherwise', () => {
    const css = readFileSync(join(process.cwd(), 'packages/ui/src/renderer/statusbar/status-bar.css'), 'utf8');
    const rule = (sel: string): string => css.match(new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm'))?.[1] ?? '';
    expect(rule('.throng-status-bar__mode')).toMatch(/left:\s*50%/);
    expect(rule('.throng-status-bar__mode')).toMatch(/translateX\(-50%\)/);
    expect(rule('.throng-status-bar__mode')).toMatch(/border-radius:\s*999px/);
    expect(rule(".throng-status-bar__mode[data-mode='app']")).toMatch(/background:\s*transparent/);
    expect(rule(".throng-status-bar__mode:not([data-mode='app'])")).toMatch(/background:\s*var\(--throng-colour-accent\)/);
    expect(rule(".throng-status-bar__mode:not([data-mode='app'])")).toMatch(/color:\s*var\(--throng-colour-accentText\)/);
  });
});
