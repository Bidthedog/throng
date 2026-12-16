/**
 * The keyboard's four modes: which one focus is in, how Enter on the tab body enters Workspace Mode, which keys move
 * the highlight there, and how Select panel steps out one mode at a time.
 *
 * Layer: component — the mode module over a stand-in workspace in jsdom: a tab body, two panel frames, a panel's
 * header, body and status bar, and content inside the body.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  WORKSPACE_STOP,
  enterWorkspaceMode,
  keyboardModeOf,
  stepOutOneMode,
  workspaceArrow,
  workspaceStop,
} from '../../src/renderer/common/keyboard-mode.js';
import { panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';

const el = (tag: string, attrs: Record<string, string> = {}, ...children: HTMLElement[]): HTMLElement => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

// jsdom lays nothing out: every element reports one box, so the stops count as shown.
const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

let parts: Record<'tabBody' | 'frame1' | 'frame2' | 'head' | 'headButton' | 'body' | 'content' | 'outside', HTMLElement>;

beforeEach(() => {
  const headButton = el('button', { type: 'button' });
  const head = el('div', panelChrome('head', 'p1'), headButton);
  const content = el('input', { 'aria-label': 'content' });
  const body = el('div', panelBody('p1'), content);
  const frame1 = el('div', { 'data-panel-host': 'p1', 'data-active-frame': 'true', tabindex: '-1' }, head, body);
  const frame2 = el('div', { 'data-panel-host': 'p2', tabindex: '-1' });
  const tabBody = el('div', { [WORKSPACE_STOP]: '', 'data-section-stop': 'true', tabindex: '-1' }, frame1, frame2);
  const outside = el('button', { type: 'button' });
  document.body.append(tabBody, outside);
  parts = { tabBody, frame1, frame2, head, headButton, body, content, outside };
});

afterEach(() => document.body.replaceChildren());

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe('keyboardModeOf', () => {
  it('names each mode by where focus is', () => {
    expect(keyboardModeOf(parts.outside)).toBe('app');
    expect(keyboardModeOf(parts.tabBody)).toBe('app');
    expect(keyboardModeOf(parts.frame1)).toBe('workspace');
    expect(keyboardModeOf(parts.headButton)).toBe('panel');
    expect(keyboardModeOf(parts.body)).toBe('panel');
    expect(keyboardModeOf(parts.content)).toBe('panelBody');
    expect(workspaceStop()).toBe(parts.tabBody);
  });
});

describe('entering Workspace Mode', () => {
  it('Enter on the tab body focuses the active panel’s frame', () => {
    expect(enterWorkspaceMode(key('Enter'), 'p1')).toBe(true);
    expect(document.activeElement).toBe(parts.frame1);
  });

  it('takes only a plain Enter, and needs a panel to land on', () => {
    expect(enterWorkspaceMode(key('Enter', { shiftKey: true }), 'p1')).toBe(false);
    expect(enterWorkspaceMode(key(' '), 'p1')).toBe(false);
    expect(enterWorkspaceMode(key('Enter'), undefined)).toBe(false);
    expect(enterWorkspaceMode(key('Enter'), 'gone')).toBe(false);
  });

  it('moves the highlight on the plain arrows only', () => {
    expect(workspaceArrow(key('ArrowLeft'))).toBe('left');
    expect(workspaceArrow(key('ArrowDown'))).toBe('down');
    expect(workspaceArrow(key('ArrowLeft', { ctrlKey: true, shiftKey: true, altKey: true }))).toBeUndefined();
    expect(workspaceArrow(key('Tab'))).toBeUndefined();
  });
});

describe('stepping out one mode', () => {
  it('goes Panel Body to Panel to Workspace to App, each a step', () => {
    parts.content.focus();
    expect(stepOutOneMode()).toBe(true);
    expect(document.activeElement).toBe(parts.body);
    expect(stepOutOneMode()).toBe(true);
    expect(document.activeElement).toBe(parts.frame1);
    expect(stepOutOneMode()).toBe(true);
    expect(document.activeElement).toBe(parts.tabBody);
  });

  it('from a header control, to the frame', () => {
    parts.headButton.focus();
    stepOutOneMode();
    expect(document.activeElement).toBe(parts.frame1);
  });

  it('from App Mode outside the workspace, to the active panel in Workspace Mode', () => {
    parts.outside.focus();
    stepOutOneMode();
    expect(document.activeElement).toBe(parts.frame1);
  });
});

// 083 slice 1 MT-11 — the fifth mode: a terminal's Select Text or a preview's caret, marked on its element.
describe('Caret Selection Mode', () => {
  it('is the mode inside a marked element, and stepping out leaves it through its own exit', async () => {
    const { enterCaretSelection } = await import('../../src/renderer/common/caret-selection.js');
    const host = document.createElement('div');
    host.setAttribute('data-panel-host', 'caret-p');
    const text = document.createElement('textarea');
    host.append(text);
    document.body.append(host);
    text.focus();
    expect(keyboardModeOf(text)).toBe('panelBody');
    let left = 0;
    const leave = enterCaretSelection(host, () => {
      left += 1;
      leave();
    });
    expect(keyboardModeOf(text)).toBe('caretSelection');
    expect(stepOutOneMode()).toBe(true);
    expect(left).toBe(1);
    expect(keyboardModeOf(text)).toBe('panelBody');
    expect(document.activeElement).toBe(text);
    host.remove();
  });
});
