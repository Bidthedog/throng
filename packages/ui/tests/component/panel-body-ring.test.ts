/**
 * Panel Body Mode draws one ring, the panel's own body box, for every panel type (the maintainer, 2026-12-07): a grid,
 * a PDF, an HTML page, a picture, an editor and a terminal alike. It is drawn only when the keyboard put focus in the
 * content; reached with the pointer, only the panel's outer frame shows which panel is active.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { createElement as h, useRef } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useAppSections } from '../../src/renderer/common/app-sections.js';
import { panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';
import { listenToFrameInput } from '../../src/renderer/preview/providers/html/frame-input.js';

function Window(): ReturnType<typeof h> {
  const ref = useRef<HTMLDivElement | null>(null);
  useAppSections(ref);
  return h(
    'div',
    { ref, 'data-testid': 'root' },
    h(
      'div',
      { 'data-section': 'workspace', 'data-testid': 'workspace' },
      h(
        'div',
        { 'data-panel-host': 'p1', 'data-section-content': '', tabIndex: -1, 'data-testid': 'frame' },
        h('div', { ...panelChrome('head', 'p1') }, h('button', { 'data-testid': 'title-button' }, 'Close')),
        h(
          'div',
          { ...panelBody('p1'), 'data-testid': 'body' },
          h('div', { tabIndex: 0, 'data-testid': 'surface' }, 'grid'),
          h('div', { ...panelChrome('status', 'p1') }, h('button', { 'data-testid': 'status-button' }, 'Wrap')),
        ),
      ),
    ),
  );
}

const byId = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const ringed = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-section-focus="true"]')).map((el) => el.dataset.testid ?? '?');

// jsdom has no layout; a panel's parts are found only while shown, so every element reports a box.
const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});
afterEach(() => document.body.replaceChildren());

describe('Panel Body Mode draws the panel’s body box', () => {
  it('rings the body when the keyboard puts focus in the content', () => {
    render(h(Window));
    fireEvent.keyDown(window, { key: 'Enter' });
    act(() => byId('surface').focus());
    expect(ringed()).toEqual(['body']);
    // Marked as Panel Body Mode, which theme.css draws a pixel thicker than Panel Mode's box.
    expect(byId('body')).toHaveAttribute('data-panel-body-mode');
  });

  it('marks the body as Panel Mode, not Panel Body Mode, while the body is a Panel Mode stop', () => {
    render(h(Window));
    fireEvent.keyDown(window, { key: 'Enter' });
    // The body takes a tabindex only while it holds focus as a Panel Mode stop.
    byId('body').tabIndex = -1;
    act(() => byId('body').focus());
    expect(ringed()).toEqual(['body']);
    expect(byId('body')).not.toHaveAttribute('data-panel-body-mode');
  });

  it('keeps the body ringed while the keyboard moves inside the content', () => {
    render(h(Window));
    const other = Object.assign(document.createElement('button'), { textContent: 'Zoom' });
    byId('body').prepend(other);
    fireEvent.keyDown(window, { key: 'Enter' });
    act(() => byId('surface').focus());
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => other.focus());
    expect(ringed()).toEqual(['body']);
  });

  it('draws nothing inside the panel when the pointer put focus in the content', () => {
    render(h(Window));
    fireEvent.pointerDown(byId('surface'));
    act(() => byId('surface').focus());
    expect(ringed()).toEqual([]);
  });

  // #846: a click put focus in the content, then a key switched to the keyboard. Focus never moved, so no focusin.
  it('rings the body when a key is pressed in content the pointer put focus in', () => {
    render(h(Window));
    fireEvent.pointerDown(byId('surface'));
    act(() => byId('surface').focus());
    expect(ringed()).toEqual([]);
    fireEvent.keyDown(byId('surface'), { key: 'Enter' });
    expect(ringed()).toEqual(['body']);
    expect(byId('body')).toHaveAttribute('data-panel-body-mode');
  });

  it('keeps the body unringed while the pointer is the last input in the content', () => {
    render(h(Window));
    fireEvent.pointerDown(byId('surface'));
    act(() => byId('surface').focus());
    fireEvent.keyDown(byId('surface'), { key: 'Enter' });
    fireEvent.pointerDown(byId('surface'));
    expect(ringed()).toEqual([]);
  });

  // #846: an HTML Preview's page is the frame's own document. The page keeps its arrows and paging (they scroll it), so
  // the window never hears them as keydowns, and the key that switches to the keyboard must still draw the box.
  it('rings the body when a key the page keeps is pressed in a same-origin page the pointer focused', async () => {
    render(h(Window));
    const frame = document.createElement('iframe');
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    byId('surface').replaceWith(frame);
    await loaded;
    const page = frame.contentDocument!;
    const stop = listenToFrameInput(frame, page);
    const W = page.defaultView as Window & typeof globalThis;
    page.body.dispatchEvent(new W.MouseEvent('pointerdown', { bubbles: true }));
    act(() => frame.focus());
    expect(ringed()).toEqual([]);
    page.body.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(ringed()).toEqual(['body']);
    expect(byId('body')).toHaveAttribute('data-panel-body-mode');
    stop();
  });

  it('draws nothing for focus the app moved on its own, before any key was pressed', () => {
    render(h(Window));
    act(() => byId('surface').focus());
    expect(ringed()).toEqual([]);
  });

  it('clears when the pointer is pressed in the content after the keyboard', () => {
    render(h(Window));
    fireEvent.keyDown(window, { key: 'Enter' });
    act(() => byId('surface').focus());
    fireEvent.pointerDown(byId('surface'));
    expect(ringed()).toEqual([]);
  });

  it('a status bar drawn inside the body is a Panel Mode stop of its own, not the body', () => {
    render(h(Window));
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => byId('status-button').focus());
    expect(ringed()).not.toContain('body');
  });
});
