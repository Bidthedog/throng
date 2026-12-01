import { describe, expect, it } from 'vitest';
import { clampPosition, initialPosition, panelSize } from '../../src/renderer/preferences/panel-geometry.js';

/** 082 FR-169 — where the in-window Preferences panel can be: its size, its first place, and the clamp. */
describe('the in-window Preferences panel geometry', () => {
  it('opens at the Preferences window\'s size, and shrinks to fit a smaller window', () => {
    expect(panelSize({ width: 1600, height: 1000 })).toEqual({ width: 820, height: 680 });
    expect(panelSize({ width: 700, height: 500 })).toEqual({ width: 668, height: 468 });
    expect(panelSize({ width: 200, height: 100 })).toEqual({ width: 320, height: 240 });
  });

  it('is kept wholly inside the window', () => {
    const size = { width: 400, height: 300 };
    const viewport = { width: 1000, height: 800 };
    expect(clampPosition({ left: -50, top: -9 }, size, viewport)).toEqual({ left: 0, top: 0 });
    expect(clampPosition({ left: 900, top: 790 }, size, viewport)).toEqual({ left: 600, top: 500 });
    expect(clampPosition({ left: 123, top: 45 }, size, viewport)).toEqual({ left: 123, top: 45 });
  });

  it('never goes negative when the window is smaller than the panel', () => {
    expect(clampPosition({ left: 50, top: 50 }, { width: 400, height: 300 }, { width: 300, height: 200 })).toEqual({ left: 0, top: 0 });
  });

  it('first opens centred across, near the top', () => {
    expect(initialPosition({ width: 820, height: 680 }, { width: 1600, height: 1000 })).toEqual({ left: 390, top: 48 });
  });
});
