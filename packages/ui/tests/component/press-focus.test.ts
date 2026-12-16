/**
 * MT-08 (the maintainer, 2026-12-16) — a press on a panel lands focus where the press was: on the focusable element
 * under the pointer (a diagram's viewport), at once when the press cannot move focus itself, and again once the
 * browser's own focus has run when that sent focus to the page. Focus the press put in a menu stays there.
 *
 * Layer: component — `focusPanelOnPress` over a jsdom panel frame; jsdom moves no focus for a press, which stands in
 * for a press Chromium moves none for.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { focusPanelOnPress } from '../../src/renderer/workspace/press-focus.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function build(): { before: HTMLButtonElement; host: HTMLElement; viewport: HTMLElement; drawn: Element; menu: HTMLElement } {
  document.body.innerHTML = '';
  const before = document.createElement('button');
  const host = document.createElement('div');
  host.tabIndex = -1;
  const viewport = document.createElement('div');
  viewport.tabIndex = 0;
  const svg = document.createElementNS(SVG_NS, 'svg');
  const drawn = document.createElementNS(SVG_NS, 'rect');
  svg.appendChild(drawn);
  viewport.appendChild(svg);
  host.appendChild(viewport);
  const menu = document.createElement('div');
  menu.tabIndex = -1;
  document.body.append(before, host, menu);
  before.focus();
  return { before, host, viewport, drawn, menu };
}

const afterDefault = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a press on a panel gives it focus (MT-08)', () => {
  it('a prevented middle press on a diagram focuses its viewport at once', () => {
    const { host, viewport, drawn } = build();
    focusPanelOnPress(host, drawn, 'p-unregistered', 1, true);
    expect(document.activeElement).toBe(viewport);
  });

  it('a left press that sent focus to the page moves it into the panel once the browser is done', async () => {
    const { before, host, viewport, drawn } = build();
    focusPanelOnPress(host, drawn, 'p-unregistered', 0, false);
    expect(document.activeElement, 'a left press waits for the browser').toBe(before);
    before.blur();
    await afterDefault();
    expect(document.activeElement).toBe(viewport);
  });

  it('a press on content that takes no focus focuses the panel frame', async () => {
    const { host } = build();
    focusPanelOnPress(host, host, 'p-unregistered', 2, false);
    expect(document.activeElement).toBe(host);
    await afterDefault();
    expect(document.activeElement).toBe(host);
  });

  it('leaves focus a press put outside the panel, on a menu, where it is', async () => {
    const { host, drawn, menu } = build();
    focusPanelOnPress(host, drawn, 'p-unregistered', 2, false);
    menu.focus();
    await afterDefault();
    expect(document.activeElement).toBe(menu);
  });
});
