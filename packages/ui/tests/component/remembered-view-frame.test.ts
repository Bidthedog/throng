/**
 * 082 FR-178, FR-179 — an Image or SVG preview (a diagram frame that fills its panel) records its zoom for its type and a new
 * one starts from it; a frame INSIDE another preview (no `fillsPanel`) never records and never reads.
 *
 * Layer: component — `DiagramFrame` over the real remembered-view store; jsdom has no layout, so the viewport is sized by stub.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagramFrame, type DiagramFrameRemember } from '../../src/renderer/preview/diagram/diagram-frame.js';
import { zoomFocusedDiagram } from '../../src/renderer/preview/diagram/diagram-zoom.js';
import { loadRememberedViews, rememberedViewOf, resetRememberedViewsForTest, recordRememberedView } from '../../src/renderer/preview/remembered-view-store.js';
import { __resetMaximise, registerPanelTabResolver } from '../../src/renderer/workspace/maximise-store.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgOf = (w: number, h: number): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('data-throng-picture', '');
  svg.appendChild(document.createElementNS(SVG_NS, 'rect'));
  return svg;
};

let unresolve: (() => void) | null = null;
let restore: (() => void) | null = null;

beforeEach(async () => {
  resetRememberedViewsForTest();
  Reflect.set(window, 'throng', { previewViews: { get: () => Promise.resolve({}), set: vi.fn(() => Promise.resolve(true)) } });
  await loadRememberedViews();
  unresolve = registerPanelTabResolver(() => 't1');
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  const sized = (el: HTMLElement): boolean => el.classList.contains('preview-diagram-frame') || el.classList.contains('preview-diagram-frame__viewport');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) { return sized(this) ? 400 : 0; } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) { return sized(this) ? 200 : 0; } });
  restore = () => {
    if (w) Object.defineProperty(HTMLElement.prototype, 'clientWidth', w);
    if (h) Object.defineProperty(HTMLElement.prototype, 'clientHeight', h);
  };
});

afterEach(() => {
  cleanup();
  restore?.();
  unresolve?.();
  __resetMaximise();
  Reflect.deleteProperty(window, 'throng');
});

const remember = (panelId: string, over: Partial<DiagramFrameRemember> = {}): DiagramFrameRemember => ({
  provider: 'image',
  enabled: true,
  key: `${panelId}:a.png`,
  ...over,
});

const frameOf = (panelId: string, props: { fillsPanel?: boolean; remember?: DiagramFrameRemember } = {}) =>
  render(
    createElement(DiagramFrame, {
      svg: svgOf(1000, 500),
      panelId,
      sectionId: 'diagram-0',
      scrolls: true,
      initialMode: 'open',
      fillsPanel: props.fillsPanel ?? true,
      ...(props.remember ? { remember: props.remember } : {}),
    }),
  );

const scaleOf = (panelId: string): number => Number(screen.getByTestId(`diagram-frame-${panelId}-diagram-0`).getAttribute('data-scale'));
const modeOf = (panelId: string): string | null => screen.getByTestId(`diagram-frame-${panelId}-diagram-0`).getAttribute('data-mode');
const zoom = (panelId: string, action: 'in' | 'out'): void => {
  act(() => {
    zoomFocusedDiagram(action, screen.getByTestId(`diagram-frame-${panelId}-diagram-0`));
  });
};

describe('an Image or SVG preview remembers its zoom (FR-178)', () => {
  it('records a zoom in panel A; a new panel B opens at it; the open panel C does not move', () => {
    const c = frameOf('c', { remember: remember('c') });
    const c0 = scaleOf('c');
    const a = frameOf('a', { remember: remember('a') });
    zoom('a', 'in');
    zoom('a', 'in');
    const zoomed = scaleOf('a');
    expect(zoomed).toBeGreaterThan(c0);
    expect(rememberedViewOf('image')).toMatchObject({ fit: false, scale: zoomed });
    a.unmount();

    const b = frameOf('b', { remember: remember('b') });
    expect(modeOf('b')).toBe('zoom');
    expect(scaleOf('b')).toBeCloseTo(zoomed, 5);
    b.unmount();
    expect(scaleOf('c'), 'the panel that was open all along kept its own view').toBe(c0);
    c.unmount();
  });

  it('a Fit is remembered as Fit, and the last choice stands alone', () => {
    recordRememberedView('image', { fit: false, scale: 3 });
    recordRememberedView('image', { fit: true });
    expect(rememberedViewOf('image')).toEqual({ fit: true });
    frameOf('b', { remember: remember('b') });
    expect(modeOf('b')).toBe('fit');
  });

  it('the opening view is not a change: a frame that opened from the remembered view records nothing new', () => {
    recordRememberedView('image', { fit: false, scale: 2 });
    frameOf('b', { remember: remember('b') });
    expect(rememberedViewOf('image')).toEqual({ fit: false, scale: 2 });
  });

  it('with the setting off, records nothing and opens at the shipped view', () => {
    recordRememberedView('image', { fit: false, scale: 2 });
    frameOf('b', { remember: remember('b', { enabled: false }) });
    expect(modeOf('b')).toBe('open');
    zoom('b', 'in');
    expect(rememberedViewOf('image')).toEqual({ fit: false, scale: 2 });
  });

  it('a frame that remounts for the same file comes back to its own view, not to what was remembered since', () => {
    const first = frameOf('p', { remember: remember('p') });
    zoom('p', 'in');
    const own = scaleOf('p');
    recordRememberedView('image', { fit: false, scale: 6 });
    first.unmount();
    frameOf('p', { remember: remember('p') });
    expect(scaleOf('p')).toBeCloseTo(own, 5);
  });

  it('SVG and Image remember separately', () => {
    recordRememberedView('svg', { fit: false, scale: 4 });
    frameOf('i', { remember: remember('i') });
    expect(modeOf('i')).toBe('open');
  });
});

describe('an inline preview is untouched (FR-179)', () => {
  it('a frame that does not fill a panel neither records nor reads, even when given a memory', () => {
    recordRememberedView('image', { fit: false, scale: 4 });
    frameOf('md', { fillsPanel: false, remember: remember('md') });
    expect(modeOf('md')).toBe('open');
    zoom('md', 'in');
    expect(rememberedViewOf('image')).toEqual({ fit: false, scale: 4 });
  });

  it('a frame given no memory at all (the Markdown preview\'s own) is unchanged', () => {
    recordRememberedView('image', { fit: false, scale: 4 });
    frameOf('md2', { fillsPanel: false });
    expect(modeOf('md2')).toBe('open');
    fireEvent.keyDown(document.body, { key: 'x' });
  });
});
