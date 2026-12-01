/**
 * 082 FR-014r, FR-014s — External programs in Preferences: one entry that opens the program dialog, as the other large
 * settings that moved into dialogs do, and the button that shows the dialog again at the next start.
 *
 * Layer: component — the setting's control over a stand-in for main's bridge.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalProgramsState, ProgramView } from '@throng/ipc-contract';
import { ExternalProgramsSettingControl } from '../../src/renderer/preferences/external-programs-editor.js';

const all: ProgramView[] = [
  { id: 'git', group: 'vcs', purpose: 'Asks which files a project ignores.', withoutIt: 'The explorer cannot dim ignored files.', detected: null, stored: '/usr/bin/git', denied: false },
  { id: 'fcList', group: 'fonts', purpose: 'Lists installed fonts.', withoutIt: 'No installed fonts are listed.', detected: null, stored: '', denied: false },
  { id: 'shell:zsh', group: 'terminals', purpose: 'Runs the zsh terminals.', withoutIt: 'Zsh terminals cannot start.', detected: null, stored: '/bin/zsh', denied: true },
];

let showsAtStartup = false;
const stateNow = (): ExternalProgramsState => ({ problems: [], unavailable: [], unconfirmed: [], all, showsAtStartup });

const bridge = {
  state: vi.fn(async () => stateNow()),
  confirm: vi.fn(async () => undefined),
  open: vi.fn(async () => undefined),
  showAgainNextStart: vi.fn(async () => undefined),
  onChanged: vi.fn(() => () => undefined),
};

beforeEach(() => {
  showsAtStartup = false;
  for (const fn of Object.values(bridge)) fn.mockClear();
  bridge.onChanged.mockImplementation(() => () => undefined);
  (window as unknown as { throng: unknown }).throng = { externalPrograms: bridge };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const mount = async (): Promise<void> => {
  render(createElement(ExternalProgramsSettingControl));
  await screen.findByTestId('external-programs-setting');
};

describe('the External programs setting', () => {
  it('is one row with a summary, never a control per program', async () => {
    await mount();
    expect(screen.queryByTestId('external-program-path-git')).toBeNull();
    expect(screen.queryByTestId('external-programs-editor')).toBeNull();
    expect(screen.getByTestId('external-programs-summary').textContent).toBe('3 programs, 1 not set, 1 denied');
  });

  it('opens the program dialog from an icon button, like the other large settings', async () => {
    await mount();
    const open = screen.getByTestId('list-edit-externalPrograms.paths');
    expect(open.textContent?.trim()).toBe('');
    expect(open.querySelector('svg')).not.toBeNull();
    expect(open.getAttribute('title')).toMatch(/program dialog/i);
    fireEvent.click(open);
    expect(bridge.open).toHaveBeenCalledTimes(1);
  });

  it('wears the shared list-setting classes the other dialog-backed settings wear', async () => {
    await mount();
    const row = screen.getByTestId('external-programs-setting');
    expect(row.classList.contains('list-setting')).toBe(true);
    expect(screen.getByTestId('external-programs-summary').classList.contains('list-setting__summary')).toBe(true);
  });

  it('keeps the summary current when main says the programs changed', async () => {
    const changed: Array<() => void> = [];
    bridge.onChanged.mockImplementation((cb: () => void) => {
      changed.push(cb);
      return () => undefined;
    });
    await mount();
    bridge.state.mockResolvedValueOnce({ ...stateNow(), all: all.map((p) => ({ ...p, denied: false })) });
    changed.forEach((cb) => cb());
    await waitFor(() => expect(screen.getByTestId('external-programs-summary').textContent).toBe('3 programs, 1 not set'));
  });

  // FR-166, FR-167: no button of its own; laid out as the glob exclusions row is (the same two classes, no wrapping).
  it('has no reset button of its own, and is laid out exactly as the list settings are', async () => {
    await mount();
    expect(screen.queryByTestId('external-programs-show-again')).toBeNull();
    expect(screen.queryByText(/show program dialog at startup/i)).toBeNull();
    expect([...screen.getByTestId('external-programs-setting').classList]).toEqual(['list-setting']);
  });
});

