/**
 * #748 — a picture preview's backdrop settings: a button after Zoom Out drops down the hatch colour, the picture
 * background and the hatch opacity, each written to the active theme.
 *
 * Layer: component — the toolbar's order, the form it opens, how the form closes and the theme document it writes
 * are all in what the frame renders and hands the config bridge. That a change repaints every open preview is the
 * theme's CSS variables at work (`theme-size-bounds.test.ts`, `diagram-declared-css.test.ts`).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagramFrame } from '../../src/renderer/preview/diagram/diagram-frame.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function drawing(picture: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 100 100');
  if (picture) svg.setAttribute('data-throng-picture', '');
  return svg;
}

function mount(options: { picture?: boolean; hatch?: boolean } = {}): void {
  const picture = options.picture ?? true;
  render(
    createElement(DiagramFrame, {
      svg: drawing(picture),
      panelId: 'p1',
      sectionId: 'diagram-0',
      maximisable: false,
      fillsPanel: true,
      scrolls: picture,
      ...(options.hatch === undefined ? {} : { hatch: options.hatch }),
    }),
  );
}

const SETTINGS_BUTTON = 'diagram-backdrop-settings-p1-diagram-0';
const FORM = `${SETTINGS_BUTTON}-form`;

let write: ReturnType<typeof vi.fn>;

beforeEach(() => {
  write = vi.fn(async () => ({ ok: true }));
  (window as unknown as { throng: unknown }).throng = { config: { write } };
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { throng?: unknown }).throng;
});

describe('the picture backdrop button (#748)', () => {
  it('sits straight after Zoom out, named for what it opens', () => {
    mount();
    const toolbar = within(screen.getByTestId('diagram-frame-p1-diagram-0')).getByRole('toolbar');
    const titles = within(toolbar)
      .getAllByRole('button')
      .map((b) => b.getAttribute('title') ?? '');
    const zoomOut = titles.findIndex((t) => t.startsWith('Zoom out'));
    expect(zoomOut).toBeGreaterThanOrEqual(0);
    expect(titles[zoomOut + 1]).toBe('Picture Background');
  });

  it('is offered for a picture only, never for a diagram', () => {
    mount({ picture: false });
    expect(screen.queryByTestId(SETTINGS_BUTTON)).toBeNull();
  });

  it('opens a form with the hatch colour, the picture background and the hatch opacity', () => {
    mount();
    const button = screen.getByTestId(SETTINGS_BUTTON);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const form = screen.getByTestId(FORM);
    expect(within(form).getByRole('group', { name: 'Hatch Colour' })).toBeTruthy();
    expect(within(form).getByRole('group', { name: 'Picture Background' })).toBeTruthy();
    const slider = within(form).getByRole('slider', { name: 'Hatch Opacity' }) as HTMLInputElement;
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '1', '0.05', '1']);
    expect(screen.getByTestId(`${FORM}-opacity-value`).textContent).toBe('100%');
  });

  it('writes a changed opacity to the active theme, debounced into one write', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    const slider = screen.getByTestId(`${FORM}-opacity`);
    fireEvent.change(slider, { target: { value: '0.6' } });
    fireEvent.change(slider, { target: { value: '0.4' } });
    expect(write).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(write).toHaveBeenCalledTimes(1);
    const [id, json] = write.mock.calls[0] as [{ kind: string; name: string }, string];
    expect(id.kind).toBe('theme');
    expect(id.name.length).toBeGreaterThan(0);
    expect(JSON.parse(json).sizes.pictureHatchOpacity).toBe(0.4);
  });

  it('writes a picture background typed into its field', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    fireEvent.change(screen.getByTestId(`${FORM}-background-hex`), { target: { value: '#204060' } });
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    const [, json] = write.mock.calls[0] as [unknown, string];
    expect(JSON.parse(json).colours.pictureBackground).toBe('#204060');
  });

  it('closes on Escape and on a click outside it, and stays open for a click inside', () => {
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    fireEvent.mouseDown(screen.getByTestId(`${FORM}-opacity`));
    expect(screen.queryByTestId(FORM)).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId(FORM)).toBeNull();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    fireEvent.keyDown(screen.getByTestId(`${FORM}-opacity`), { key: 'Escape' });
    expect(screen.queryByTestId(FORM)).toBeNull();
  });
});

describe('the picture background (#748)', () => {
  it('lies behind the picture whether or not its transparent areas are hatched', () => {
    mount({ hatch: false });
    expect(screen.getByTestId('diagram-backdrop-p1-diagram-0')).toBeTruthy();
    expect(screen.queryByTestId('diagram-hatch-p1-diagram-0')).toBeNull();
  });

  it('is not drawn under a diagram', () => {
    mount({ picture: false });
    expect(screen.queryByTestId('diagram-backdrop-p1-diagram-0')).toBeNull();
  });
});
