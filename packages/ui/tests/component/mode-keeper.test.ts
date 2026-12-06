/**
 * Only Esc, Select panel or a click elsewhere takes the keyboard out of its mode. A re-render that removes the focused
 * element (a Markdown task box toggled with Space, a header button redrawn) must not drop focus to the page, which is
 * App Mode: focus goes to the element's replacement, or else stays in the same mode in the same panel.
 *
 * Layer: component — the keeper over a stand-in panel in jsdom, re-renders done by hand. jsdom moves focus to the
 * page when the focused element is removed, as Chromium does.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installModeKeeper } from '../../src/renderer/common/mode-keeper.js';
import { panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';
import { __resetPanelFocus, registerPanelFocus } from '../../src/renderer/workspace/panel-focus.js';

const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

const el = (tag: string, attrs: Record<string, string> = {}, ...children: Node[]): HTMLElement => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

let stop: () => void = () => {};
afterEach(() => {
  stop();
  __resetPanelFocus();
  document.body.replaceChildren();
});

function mount(): { root: HTMLElement; frame: HTMLElement; head: HTMLElement; body: HTMLElement; doc: HTMLElement } {
  const doc = el('div', { tabindex: '-1', 'data-testid': 'doc' }, el('input', { type: 'checkbox', 'data-task-line': '3' }));
  const body = el('div', panelBody('p1'), doc);
  const head = el('div', panelChrome('head', 'p1'), el('button', { 'data-testid': 'zoom' }, 'zoom'));
  const frame = el('div', { 'data-panel-host': 'p1', tabindex: '-1' }, head, body);
  const root = el('div', {}, frame, el('button', { 'data-testid': 'elsewhere' }, 'elsewhere'));
  document.body.append(root);
  stop = installModeKeeper(root);
  // The panel's registered input surface, as a preview registers its body host.
  registerPanelFocus('p1', () => doc.focus());
  return { root, frame, head, body, doc };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('a re-render never takes the keyboard out of its mode', () => {
  it('focus on a removed task box goes to the box that replaced it', async () => {
    const { doc } = mount();
    (doc.querySelector('input') as HTMLElement).focus();
    const next = el('input', { type: 'checkbox', 'data-task-line': '3', checked: '' });
    doc.replaceChildren(el('input', { type: 'checkbox', 'data-task-line': '1' }), next);
    await settle();
    expect(document.activeElement).toBe(next);
  });

  it('with no replacement, focus stays in the panel’s content (Panel Body Mode)', async () => {
    const { body, doc } = mount();
    (doc.querySelector('input') as HTMLElement).focus();
    doc.replaceChildren(el('p', {}, document.createTextNode('no tasks now')));
    await settle();
    expect(body.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(body);
  });

  it('a replacement drawn a step after the removal still takes focus from the fallback', async () => {
    const { doc } = mount();
    (doc.querySelector('input') as HTMLElement).focus();
    doc.replaceChildren();
    await settle();
    expect(document.activeElement).toBe(doc);
    const next = el('input', { type: 'checkbox', 'data-task-line': '3' });
    doc.append(next);
    await settle();
    expect(document.activeElement).toBe(next);
  });

  it('a removed title bar button hands focus to its replacement in Panel Mode', async () => {
    const { head } = mount();
    (head.querySelector('button') as HTMLElement).focus();
    const next = el('button', { 'data-testid': 'zoom' }, 'zoom');
    head.replaceChildren(next);
    await settle();
    expect(document.activeElement).toBe(next);
  });

  it('leaves focus alone when the whole panel went, or when the user moved it', async () => {
    const { root, frame, doc } = mount();
    (doc.querySelector('input') as HTMLElement).focus();
    frame.remove();
    await settle();
    expect(document.activeElement).toBe(document.body);

    const again = mount();
    const elsewhere = again.root.querySelector<HTMLElement>('[data-testid="elsewhere"]')!;
    (again.doc.querySelector('input') as HTMLElement).focus();
    elsewhere.focus();
    again.doc.replaceChildren();
    await settle();
    expect(document.activeElement).toBe(elsewhere);
    root.remove();
  });
});
