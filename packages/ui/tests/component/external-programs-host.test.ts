/**
 * 082 FR-014b, FR-014m, FR-014r, FR-014ac — where and when the program dialog is on screen. The main window's host shows
 * the start dialog while a program is unconfirmed and never an in-app one; the Preferences window's host shows it, listing
 * every program, when main hands it a request, as that window's modal.
 *
 * Layer: component — the host over a stand-in for main's bridge.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalProgramsState, ProgramView } from '@throng/ipc-contract';
import { ExternalProgramsHost } from '../../src/renderer/external-programs/external-programs-dialog.js';

const git: ProgramView = { id: 'git', group: 'vcs', purpose: 'Asks which files a project ignores.', withoutIt: 'The explorer cannot dim ignored files.', detected: '/usr/bin/git', stored: null, denied: false };
const sh: ProgramView = { id: 'sh', group: 'system', purpose: 'Runs helper commands.', withoutIt: 'Helper commands cannot run.', detected: '/bin/sh', stored: '/bin/sh', denied: false };

const stateOf = (unconfirmed: ProgramView[]): ExternalProgramsState => ({
  problems: [],
  unavailable: [],
  unconfirmed,
  all: [git, sh],
  showsAtStartup: unconfirmed.length > 0,
});

type Request = { programId: string | null };
let current: ExternalProgramsState;
let pending: Request | null;
let pushed: ((request: Request) => void) | undefined;
const bridge = {
  state: vi.fn(async () => current),
  confirm: vi.fn(async () => undefined),
  later: vi.fn(async () => undefined),
  browse: vi.fn(async (): Promise<string | null> => null),
  names: vi.fn(async () => true),
  onChanged: vi.fn(() => () => undefined),
  onOpenRequested: vi.fn((cb: (request: Request) => void) => {
    pushed = cb;
    return () => undefined;
  }),
  takeOpen: vi.fn(async () => {
    const request = pending;
    pending = null;
    return request;
  }),
};

beforeEach(() => {
  current = stateOf([git]);
  pending = null;
  pushed = undefined;
  for (const fn of Object.values(bridge)) fn.mockClear();
  bridge.onChanged.mockImplementation(() => () => undefined);
  (window as unknown as { throng: unknown }).throng = { externalPrograms: bridge };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const preferencesHost = () => createElement(ExternalProgramsHost, { scope: 'preferences' });

describe('the main window host: the start dialog only', () => {
  it('shows the dialog at start while a program is unconfirmed, with the welcome and the start buttons', async () => {
    render(createElement(ExternalProgramsHost));
    expect(await screen.findByTestId('external-programs-dialog')).toBeTruthy();
    expect(screen.getByTestId('external-programs-thanks')).toBeTruthy();
    expect(screen.getByTestId('external-programs-later').textContent).toBe("I'll do this later");
    expect(screen.queryByTestId('external-program-sh')).toBeNull();
  });

  it('shows nothing when every program is confirmed', async () => {
    current = stateOf([]);
    render(createElement(ExternalProgramsHost));
    await waitFor(() => expect(bridge.state).toHaveBeenCalled());
    expect(screen.queryByTestId('external-programs-dialog')).toBeNull();
  });

  it('never shows the dialog for a request from inside throng, and does not take it (FR-014ac)', async () => {
    current = stateOf([]);
    render(createElement(ExternalProgramsHost));
    await waitFor(() => expect(bridge.state).toHaveBeenCalled());
    expect(bridge.onOpenRequested).not.toHaveBeenCalled();
    expect(bridge.takeOpen).not.toHaveBeenCalled();
    expect(screen.queryByTestId('external-programs-dialog')).toBeNull();
  });

  it('closes on "I\'ll do this later", tells main, and stores nothing', async () => {
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-programs-later'));
    await waitFor(() => expect(screen.queryByTestId('external-programs-dialog')).toBeNull());
    expect(bridge.later).toHaveBeenCalledTimes(1);
    expect(bridge.confirm).not.toHaveBeenCalled();
  });

  it('closes on Esc the same way', async () => {
    render(createElement(ExternalProgramsHost));
    fireEvent.keyDown(await screen.findByTestId('external-program-path-git'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('external-programs-dialog')).toBeNull());
    expect(bridge.later).toHaveBeenCalledTimes(1);
  });

  it('does not come back on its own after "later" when the state changes', async () => {
    const changed: Array<() => void> = [];
    bridge.onChanged.mockImplementation((cb: () => void) => {
      changed.push(cb);
      return () => undefined;
    });
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-programs-later'));
    await waitFor(() => expect(screen.queryByTestId('external-programs-dialog')).toBeNull());
    await act(async () => {
      for (const cb of changed) cb();
    });
    expect(screen.queryByTestId('external-programs-dialog')).toBeNull();
  });

  it('sends the paths and the denied ids on Confirm', async () => {
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-program-deny-git'));
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(bridge.confirm).toHaveBeenCalledWith({ paths: { git: '/usr/bin/git' }, denied: ['git'], detected: { git: '/usr/bin/git' } }));
  });
});

describe('the start dialog, when what main knows changes under it', () => {
  const notFound = { ...git, detected: null };
  let announce: () => Promise<void>;
  beforeEach(() => {
    const listeners: Array<() => void> = [];
    bridge.onChanged.mockImplementation((cb: () => void) => {
      listeners.push(cb);
      return () => undefined;
    });
    announce = () =>
      act(async () => {
        for (const cb of listeners) cb();
      });
    current = stateOf([notFound]);
  });
  const field = () => screen.getByTestId<HTMLInputElement>('external-program-path-git');

  it('shows a path that is found while its rows are as they were', async () => {
    render(createElement(ExternalProgramsHost));
    await screen.findByTestId('external-programs-dialog');
    expect(field().value).toBe('');
    current = stateOf([git]);
    await announce();
    await waitFor(() => expect(field().value).toBe('/usr/bin/git'));
  });

  it('keeps the rows the user has edited, and says on Confirm what they were shown', async () => {
    render(createElement(ExternalProgramsHost));
    await screen.findByTestId('external-programs-dialog');
    fireEvent.change(field(), { target: { value: '/my/git' } });
    current = stateOf([git]);
    await announce();
    expect(field().value).toBe('/my/git');
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(bridge.confirm).toHaveBeenCalledWith({ paths: { git: '/my/git' }, denied: [], detected: { git: null } }));
  });

  it('asks about a program that is found after Confirm', async () => {
    bridge.confirm.mockImplementationOnce(async () => {
      current = stateOf([]);
    });
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-programs-confirm'));
    await waitFor(() => expect(screen.queryByTestId('external-programs-dialog')).toBeNull());
    await act(async () => undefined);
    current = stateOf([git]);
    await announce();
    await waitFor(() => expect(field().value).toBe('/usr/bin/git'));
  });

  /** Presses Browse on git, and hands back what ends the picker. */
  async function browseGit(): Promise<(chosen: string | null) => Promise<void>> {
    let pick!: (path: string | null) => void;
    bridge.browse.mockImplementationOnce(() => new Promise((resolve) => (pick = resolve)));
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-program-browse-git'));
    return (chosen) => act(async () => pick(chosen));
  }

  it('takes the file the user picks, though a path was found while the picker was open', async () => {
    const pick = await browseGit();
    current = stateOf([git]);
    await announce();
    await pick('/my/git');
    expect(field().value).toBe('/my/git');
  });

  it('shows a path that was found while the picker was open once it is closed without a file', async () => {
    const pick = await browseGit();
    current = stateOf([git]);
    await announce();
    await pick(null);
    await waitFor(() => expect(field().value).toBe('/usr/bin/git'));
  });

  it('shows what main offers now when Confirm is refused', async () => {
    current = stateOf([git]);
    bridge.confirm.mockImplementationOnce(async () => {
      current = stateOf([notFound]);
      throw new Error('refused');
    });
    render(createElement(ExternalProgramsHost));
    fireEvent.click(await screen.findByTestId('external-programs-confirm'));
    await waitFor(() => expect(field().value).toBe(''));
  });
});

describe('the Preferences window host: the dialog as that window\'s modal (FR-014ac)', () => {
  it('shows nothing until a request arrives, not even at the start', async () => {
    render(preferencesHost());
    await waitFor(() => expect(bridge.takeOpen).toHaveBeenCalled());
    expect(screen.queryByTestId('external-programs-dialog')).toBeNull();
  });

  it('takes a request that was waiting when the window loaded, and lists every program', async () => {
    current = stateOf([]);
    pending = { programId: null };
    render(preferencesHost());
    expect(await screen.findByTestId('external-programs-dialog')).toBeTruthy();
    expect(screen.getByTestId('external-program-git')).toBeTruthy();
    expect(screen.getByTestId('external-program-sh')).toBeTruthy();
    expect(pending).toBeNull();
  });

  it('shows it for a push to a window that is already open', async () => {
    current = stateOf([]);
    render(preferencesHost());
    await waitFor(() => expect(bridge.onOpenRequested).toHaveBeenCalled());
    expect(screen.queryByTestId('external-programs-dialog')).toBeNull();
    pending = { programId: null };
    await act(async () => {
      pushed?.({ programId: null });
    });
    expect(await screen.findByTestId('external-programs-dialog')).toBeTruthy();
  });

  it('is an in-app dialog: no welcome, Cancel and Save', async () => {
    pending = { programId: null };
    render(preferencesHost());
    expect(await screen.findByTestId('external-programs-dialog')).toBeTruthy();
    expect(screen.queryByTestId('external-programs-thanks')).toBeNull();
    expect(screen.getByTestId('external-programs-later').textContent).toBe('Cancel');
    expect(screen.getByTestId('external-programs-confirm').textContent).toBe('Save');
  });

  it('scrolls to and focuses the program the request names (FR-014y)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    pending = { programId: 'sh' };
    render(preferencesHost());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('external-program-path-sh')));
  });

  it('keeps what the user entered when Save is refused, and says so at the program that is gone', async () => {
    const fcList = { ...sh, id: 'fcList' };
    current = { ...stateOf([]), all: [{ ...git, stored: '' }, sh, fcList] };
    pending = { programId: null };
    bridge.confirm.mockImplementationOnce(async () => {
      current = { ...current, all: [{ ...git, stored: '', detected: null }, sh, fcList] };
      throw new Error('refused');
    });
    render(preferencesHost());
    fireEvent.click(await screen.findByTestId('external-program-restore-git'));
    fireEvent.change(screen.getByTestId('external-program-path-sh'), { target: { value: '/my/sh' } });
    fireEvent.click(screen.getByTestId('external-program-deny-fcList'));
    await act(async () => fireEvent.click(screen.getByTestId('external-programs-confirm')));
    const path = (id: string): string => screen.getByTestId<HTMLInputElement>(`external-program-path-${id}`).value;
    expect(path('sh')).toBe('/my/sh');
    expect(screen.getByTestId('external-program-allow-fcList')).toBeTruthy();
    expect(path('git')).toBe('');
    expect(screen.getByRole('alert').closest('li')?.getAttribute('data-testid')).toBe('external-program-git');
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: '/my/git' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not say it again about a path the user has replaced, when they keep editing', async () => {
    current = { ...stateOf([]), all: [{ ...git, stored: '' }, sh] };
    pending = { programId: null };
    bridge.confirm.mockImplementationOnce(async () => {
      current = { ...current, all: [{ ...git, stored: '', detected: null }, sh] };
      throw new Error('refused');
    });
    render(preferencesHost());
    fireEvent.click(await screen.findByTestId('external-program-restore-git'));
    await act(async () => fireEvent.click(screen.getByTestId('external-programs-confirm')));
    const keepEditing = async (): Promise<void> => {
      fireEvent.click(screen.getByTestId('external-programs-later'));
      fireEvent.click(await screen.findByTestId('external-programs-unsaved-keep'));
      await screen.findByTestId('external-programs-dialog');
    };
    fireEvent.change(screen.getByTestId('external-program-path-sh'), { target: { value: '/my/sh' } });
    await keepEditing();
    expect(screen.getByRole('alert').closest('li')?.getAttribute('data-testid')).toBe('external-program-git');
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: '/my/git' } });
    await keepEditing();
    expect(screen.getByTestId<HTMLInputElement>('external-program-path-git').value).toBe('/my/git');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that nothing was saved when Save fails and no program is to blame', async () => {
    pending = { programId: null };
    bridge.confirm.mockImplementationOnce(() => Promise.reject(new Error('refused')));
    render(preferencesHost());
    await screen.findByTestId('external-programs-dialog');
    fireEvent.change(screen.getByTestId('external-program-path-sh'), { target: { value: '/my/sh' } });
    await act(async () => fireEvent.click(screen.getByTestId('external-programs-confirm')));
    expect(screen.getByTestId<HTMLInputElement>('external-program-path-sh').value).toBe('/my/sh');
    expect(screen.getByRole('alert').textContent).toContain('Nothing was saved');
  });

  it('focuses the program of a second request pushed while it is open', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    pending = { programId: null };
    render(preferencesHost());
    await screen.findByTestId('external-programs-dialog');
    pending = { programId: 'sh' };
    await act(async () => {
      pushed?.({ programId: 'sh' });
    });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('external-program-path-sh')));
  });

  it('Cancel closes it without storing anything, and Save stores what the rows show', async () => {
    pending = { programId: null };
    render(preferencesHost());
    fireEvent.click(await screen.findByTestId('external-programs-later'));
    await waitFor(() => expect(screen.queryByTestId('external-programs-dialog')).toBeNull());
    expect(bridge.confirm).not.toHaveBeenCalled();

    pending = { programId: null };
    await act(async () => {
      pushed?.({ programId: null });
    });
    fireEvent.click(await screen.findByTestId('external-programs-confirm'));
    await waitFor(() => expect(bridge.confirm).toHaveBeenCalled());
  });

  it('keeps the (?) of the dialog', async () => {
    pending = { programId: null };
    render(preferencesHost());
    expect(await screen.findByTestId('external-programs-dialog-help')).toBeTruthy();
  });
});
