/**
 * 082 T363 — dragging the in-window Preferences panel is cheap: the panel moves with a transform written to its element,
 * at most once a frame, and React renders the host once per drag (on release), never once per pointer move. The
 * Preferences content under it is not rendered again by any of it.
 *
 * Layer: component — the host with the Preferences content swapped for a counting stand-in (the content's own behaviour
 * is `preferences-panel-host.test.ts`'s). What a real drag costs on screen is the in-window E2E's.
 *
 * ANTI-VACUITY: the final-position and clamp cases fail if the release commits nothing or the clamp is dropped, and the
 * render counter fails if the content is handed new props on a host render.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type HTMLAttributes, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesPanelHost } from '../../src/renderer/preferences/preferences-panel-host.js';

let contentRenders = 0;
let push: ((request: { tab: 'settings' }) => void) | null = null;

vi.mock('../../src/renderer/preferences/preferences-app.js', () => ({
  PreferencesPanelContent: ({ panel }: { panel: { dragProps: HTMLAttributes<HTMLDivElement> } }): ReactElement => {
    contentRenders += 1;
    return createElement('div', { 'data-testid': 'prefs-panel-drag', ...panel.dragProps }, 'drag me');
  },
}));

const frames: Array<() => void> = [];

beforeEach(() => {
  contentRenders = 0;
  frames.length = 0;
  // One queued callback per requestAnimationFrame, run when the test says a frame has come.
  vi.stubGlobal('requestAnimationFrame', (cb: () => void): number => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    frames[id - 1] = () => undefined;
  });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  Reflect.set(window, 'throng', {
    onPreferencesPanel: (cb: (request: { tab: 'settings' }) => void) => {
      push = cb;
      return () => undefined;
    },
    takePreferencesPanelRequest: () => Promise.resolve(null),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'throng');
});

const open = async (): Promise<HTMLElement> => {
  render(createElement(PreferencesPanelHost));
  await act(async () => push?.({ tab: 'settings' }));
  return screen.findByTestId('prefs-panel');
};

const runFrames = (): void => {
  const queued = frames.splice(0);
  act(() => queued.forEach((f) => f()));
};

const at = (el: HTMLElement) => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) });

describe('dragging the in-window Preferences panel (T363)', () => {
  it('moves the panel by transform while the pointer moves, and renders neither the host nor the content again', async () => {
    const panel = await open();
    const start = at(panel);
    const rendersBefore = contentRenders;
    const handle = screen.getByTestId('prefs-panel-drag');
    fireEvent.pointerDown(handle, { button: 0, clientX: start.left + 20, clientY: start.top + 10, pointerId: 1 });
    expect(panel.style.willChange, 'will-change only while dragging').toBe('transform');
    for (let i = 1; i <= 25; i += 1) {
      fireEvent.pointerMove(handle, { clientX: start.left + 20 + i * 4, clientY: start.top + 10 + i * 2, pointerId: 1 });
    }
    expect(frames.length, 'many moves, one frame callback').toBe(1);
    runFrames();
    expect(panel.style.transform).toBe('translate(100px, 50px)');
    expect(at(panel), 'left and top are untouched mid-drag, so no layout').toEqual(start);
    expect(contentRenders, 'the Preferences content did not render for any move').toBe(rendersBefore);
  });

  it('commits the final position on release, once, and drops the transform and will-change', async () => {
    const panel = await open();
    const start = at(panel);
    const handle = screen.getByTestId('prefs-panel-drag');
    fireEvent.pointerDown(handle, { button: 0, clientX: start.left + 20, clientY: start.top + 10, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: start.left + 20 + 60, clientY: start.top + 10 + 30, pointerId: 1 });
    const rendersBefore = contentRenders;
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(at(screen.getByTestId('prefs-panel'))).toEqual({ left: start.left + 60, top: start.top + 30 });
    expect(panel.style.transform).toBe('');
    expect(panel.style.willChange).toBe('');
    expect(contentRenders, 'even the commit does not render the content again').toBe(rendersBefore);
  });

  it('keeps the panel inside the window', async () => {
    const panel = await open();
    const start = at(panel);
    const handle = screen.getByTestId('prefs-panel-drag');
    fireEvent.pointerDown(handle, { button: 0, clientX: start.left + 20, clientY: start.top + 10, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: -9000, clientY: -9000, pointerId: 1 });
    runFrames();
    expect(panel.style.transform).toBe(`translate(${-start.left}px, ${-start.top}px)`);
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(at(screen.getByTestId('prefs-panel'))).toEqual({ left: 0, top: 0 });
  });

  it('a release with no frame run yet still lands on the last position', async () => {
    const panel = await open();
    const start = at(panel);
    const handle = screen.getByTestId('prefs-panel-drag');
    fireEvent.pointerDown(handle, { button: 0, clientX: start.left, clientY: start.top, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: start.left + 10, clientY: start.top + 10, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    runFrames();
    expect(at(screen.getByTestId('prefs-panel'))).toEqual({ left: start.left + 10, top: start.top + 10 });
    expect(panel.style.transform, 'a late frame does not re-apply the transform').toBe('');
  });
});

describe('opening the in-window Preferences panel (082 FR-176)', () => {
  it('expands from the cog, and not at all without one', async () => {
    const cog = document.createElement('button');
    cog.setAttribute('data-testid', 'title-bar-cog');
    document.body.append(cog);
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
      const r = this === cog ? { left: 900, top: 4, width: 30, height: 30 } : { left: 100, top: 48, width: 800, height: 600 };
      return { ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => ({}) } as DOMRect;
    };
    try {
      const panel = await open();
      expect(panel.classList.contains('throng-expand-in')).toBe(true);
      // The cog's centre (915, 19), measured from the panel's top left (100, 48).
      expect(panel.style.transformOrigin).toBe('815px -29px');
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
      cog.remove();
    }
  });

  it('opens as it did when there is no cog to expand from', async () => {
    const panel = await open();
    expect(panel.classList.contains('throng-expand-in')).toBe(false);
  });
});
