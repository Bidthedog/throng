/**
 * Where a feature is off because a program is not set, missing or denied, the reason is one card with a cog button
 * that opens the program dialog and a dismiss button; dismissed, it stays hidden until the reason changes
 * (082 FR-014t, US3 scenario 21).
 *
 * Layer: component — the card, its two buttons and the bridge they call.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgramReason } from '../../src/renderer/external-programs/use-program-availability.js';
import { resetProgramReasonDismissalsForTests } from '../../src/renderer/external-programs/program-reason-dismissals.js';

const REASON = 'git is not set, so ignored files are not dimmed.';
const card = (reason: string | null = REASON) => createElement(ProgramReason, { reason, testId: 'explorer-git-reason' });

beforeEach(() => {
  resetProgramReasonDismissalsForTests();
});
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

describe('the program reason card', () => {
  it('draws nothing when the feature works', () => {
    render(card(null));
    expect(screen.queryByTestId('explorer-git-reason')).toBeNull();
  });

  it('is one card with the reason, a cog button and a dismiss button', () => {
    render(card());
    const el = screen.getByTestId('explorer-git-reason');
    expect(el).toHaveTextContent(REASON);
    expect(el.classList.contains('program-reason-card')).toBe(true);
    expect(screen.getByRole('button', { name: 'Open the program settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    // No text link beside the cog: one control opens the dialog.
    expect(screen.queryByText('Show setting')).toBeNull();
  });

  it('opens the program dialog through the bridge when it has one', () => {
    const open = vi.fn();
    const openPreferences = vi.fn();
    Reflect.set(window, 'throng', { externalPrograms: { open }, openPreferences });
    render(card());
    fireEvent.click(screen.getByRole('button', { name: 'Open the program settings' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(openPreferences).not.toHaveBeenCalled();
  });

  it('opens the dialog at the entry of the program it is about (FR-014y)', () => {
    const open = vi.fn();
    Reflect.set(window, 'throng', { externalPrograms: { open } });
    render(createElement(ProgramReason, { reason: REASON, testId: 'explorer-git-reason', programId: 'git' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open the program settings' }));
    expect(open).toHaveBeenCalledWith('git');
  });

  it('falls back to the setting link while the bridge has no open', () => {
    const openPreferences = vi.fn();
    Reflect.set(window, 'throng', { externalPrograms: {}, openPreferences });
    render(card());
    fireEvent.click(screen.getByRole('button', { name: 'Open the program settings' }));
    expect(openPreferences).toHaveBeenCalledWith('settings', 'externalPrograms.paths');
  });

  it('stays hidden once dismissed, however many times it is drawn, until the reason changes', () => {
    const first = render(card());
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('explorer-git-reason')).toBeNull();
    first.unmount();

    render(card());
    expect(screen.queryByTestId('explorer-git-reason')).toBeNull();
  });

  it('comes back when the program changes state', () => {
    const view = render(card());
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    view.rerender(card('git is missing at /usr/bin/git, so ignored files are not dimmed.'));
    expect(screen.getByTestId('explorer-git-reason')).toBeInTheDocument();
  });

  it('wears the warning notice look, in the theme warning colour (FR-014t)', () => {
    const read = (rel: string): string => readFileSync(join(process.cwd(), 'packages/ui/src/renderer', rel), 'utf8');
    const edge = (css: string, selector: string): string | undefined =>
      new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*?border-left:\\s*([^;]+);`).exec(css)?.[1]?.trim();
    const warningNotice = edge(read('theme.css'), '.notice--warning');
    expect(warningNotice).toContain('--throng-colour-warning');
    expect(edge(read('external-programs/program-reason-card.css'), '.program-reason-card')).toBe(warningNotice);
  });

  it('is dismissed for its own surface only', () => {
    render(
      createElement('div', null, createElement(ProgramReason, { reason: REASON, testId: 'a' }), createElement(ProgramReason, { reason: REASON, testId: 'b' })),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]!);
    expect(screen.queryByTestId('a')).toBeNull();
    expect(screen.getByTestId('b')).toBeInTheDocument();
  });
});
