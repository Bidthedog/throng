/**
 * 082 FR-014b1, FR-014t — a feature whose program cannot start says why where the user reaches it, in a card whose cog
 * button opens Preferences at the paths setting while the bridge has no `externalPrograms.open`. The card's own
 * contract (dismissal, the bridge route) is in `program-reason-card.test.ts`.
 *
 * Layer: component — the rendered reason and its cog.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgramReason } from '../../src/renderer/external-programs/use-program-availability.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the reason a program-dependent feature is unavailable', () => {
  it('draws nothing when the program works', () => {
    render(createElement(ProgramReason, { reason: null, testId: 'r' }));
    expect(screen.queryByTestId('r')).toBeNull();
  });

  it('says why, and the cog opens Preferences at the external programs setting', () => {
    const openPreferences = vi.fn();
    vi.stubGlobal('throng', { openPreferences });
    (window as unknown as { throng: unknown }).throng = { openPreferences };
    render(createElement(ProgramReason, { reason: 'The font list does not work: the program is not set.', testId: 'r' }));
    expect(screen.getByTestId('r').textContent).toContain('the program is not set');
    fireEvent.click(screen.getByTestId('r-settings'));
    expect(openPreferences).toHaveBeenCalledWith('settings', 'externalPrograms.paths');
  });
});
