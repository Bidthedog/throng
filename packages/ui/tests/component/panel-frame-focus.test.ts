/**
 * A file opened with Enter (the File Explorer, Quick Open) selects its panel's frame rather than focusing its content:
 * a second Enter goes in. Layer: component — the panel-focus requests against real DOM focus, frames advanced by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetPanelFocus,
  claimPanelFrameFocus,
  preferPanelFrameFocus,
  registerPanelFocus,
  requestPanelFocus,
} from '../../src/renderer/workspace/panel-focus.js';

function panel(id: string, active = true): { frame: HTMLElement; content: HTMLElement } {
  const frame = document.createElement('div');
  frame.dataset.panelHost = id;
  frame.tabIndex = -1;
  if (active) frame.dataset.sectionStop = 'true';
  const content = document.createElement('div');
  content.tabIndex = 0;
  frame.append(content);
  document.body.append(frame);
  registerPanelFocus(id, () => content.focus());
  return { frame, content };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'Date'] });
  __resetPanelFocus();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('a file opened with Enter selects its panel', () => {
  it('lands a focus request on the frame, not the content', () => {
    const { frame } = panel('p1');
    preferPanelFrameFocus();
    requestPanelFocus('p1');
    expect(document.activeElement).toBe(frame);
  });

  it('selects the active panel when the open asks for no focus of its own', () => {
    const { frame } = panel('p1');
    preferPanelFrameFocus();
    claimPanelFrameFocus();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(frame);
  });

  it('is one request only, and none at all without Enter: the next request focuses the content', () => {
    const { frame, content } = panel('p1');
    preferPanelFrameFocus();
    requestPanelFocus('p1');
    expect(document.activeElement).toBe(frame);
    requestPanelFocus('p1');
    expect(document.activeElement).toBe(content);
    claimPanelFrameFocus(); // nothing asked for it
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(content);
  });

  it('lapses when the open takes too long, or the pointer moves on first', () => {
    const { content } = panel('p1');
    preferPanelFrameFocus();
    vi.advanceTimersByTime(4000);
    requestPanelFocus('p1');
    expect(document.activeElement).toBe(content);
    content.blur();
    preferPanelFrameFocus();
    document.dispatchEvent(new Event('pointerdown'));
    requestPanelFocus('p1');
    expect(document.activeElement).toBe(content);
  });
});
