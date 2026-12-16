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
import { colourOf, enterColour } from './helpers/colour-field.js';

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
  it('sits straight after Centre View, which follows Zoom out, named for what it opens', () => {
    mount();
    const toolbar = within(screen.getByTestId('diagram-frame-p1-diagram-0')).getByRole('toolbar');
    const titles = within(toolbar)
      .getAllByRole('button')
      .map((b) => b.getAttribute('title') ?? '');
    const zoomOut = titles.findIndex((t) => t.startsWith('Zoom out'));
    expect(zoomOut).toBeGreaterThanOrEqual(0);
    expect(titles[zoomOut + 1]).toBe('Centre View (Home)');
    expect(titles[zoomOut + 2]).toBe('Picture Background');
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

  // Maintainer, 2026-11-29: the slider lagged. It now answers each move at once and saves while it moves.
  it('moves the thumb and repaints this window at once, before any write has come back', async () => {
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    const slider = screen.getByTestId(`${FORM}-opacity`) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '0.35' } });
    expect(slider.value).toBe('0.35');
    expect(screen.getByTestId(`${FORM}-opacity-value`).textContent).toBe('35%');
    expect(document.documentElement.style.getPropertyValue('--throng-picture-hatch-opacity')).toBe('0.35');
    await act(async () => {});
  });

  it('saves a drag while it moves: one write at once, then one for where it stops', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    const slider = screen.getByTestId(`${FORM}-opacity`);
    fireEvent.change(slider, { target: { value: '0.6' } });
    fireEvent.change(slider, { target: { value: '0.5' } });
    fireEvent.change(slider, { target: { value: '0.4' } });
    await act(async () => {});
    expect(write).toHaveBeenCalledTimes(1);
    const [id, first] = write.mock.calls[0] as [{ kind: string; name: string }, string];
    expect(id.kind).toBe('theme');
    expect(id.name.length).toBeGreaterThan(0);
    expect(JSON.parse(first).sizes.pictureHatchOpacity).toBe(0.6);
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(write).toHaveBeenCalledTimes(2);
    expect(JSON.parse((write.mock.calls[1] as [unknown, string])[1]).sizes.pictureHatchOpacity).toBe(0.4);
  });

  it('resets a setting to its theme’s own value from its row, and clears a colour inside its picker', async () => {
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    const form = screen.getByTestId(FORM);
    const reset = (key: string): HTMLButtonElement => within(form).getByTestId(`theme-reset-${key}`) as HTMLButtonElement;
    const clear = (key: string): HTMLButtonElement | null => within(form).queryByTestId(`theme-clear-${key}`) as HTMLButtonElement | null;
    // At the theme's value, Reset does not apply yet. No row offers Clear: a colour clears in its own picker.
    expect(reset('sizes.pictureHatchOpacity').disabled).toBe(true);
    for (const key of ['sizes.pictureHatchOpacity', 'colours.pictureHatch', 'colours.pictureBackground']) expect(clear(key)).toBeNull();
    fireEvent.change(screen.getByTestId(`${FORM}-opacity`), { target: { value: '0.25' } });
    expect(reset('sizes.pictureHatchOpacity').disabled).toBe(false);
    fireEvent.click(reset('sizes.pictureHatchOpacity'));
    expect((screen.getByTestId(`${FORM}-opacity`) as HTMLInputElement).value).toBe('1');

    enterColour(`${FORM}-background`, '#204060');
    expect(colourOf(`${FORM}-background`)).toBe('#204060');
    const inPicker = screen.getByTestId(`${FORM}-background-clear`) as HTMLButtonElement;
    expect(inPicker.disabled).toBe(false);
    fireEvent.click(inPicker);
    expect(colourOf(`${FORM}-background`)).toBe('');
    expect(document.documentElement.style.getPropertyValue('--throng-colour-pictureBackground')).toBe('');
    expect(screen.queryByTestId(FORM), 'a click in the picker keeps the form open').not.toBeNull();
    await act(async () => {});
  });

  it('writes a picture background typed into its field', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mount();
    fireEvent.click(screen.getByTestId(SETTINGS_BUTTON));
    enterColour(`${FORM}-background`, '#204060');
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
