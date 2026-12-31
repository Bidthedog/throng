/**
 * 082 FR-014b, FR-014b1, FR-014f to FR-014k, FR-014m to FR-014q — the first-start dialog for the external programs.
 *
 * Layer: component — the dialog mounted whole; what only a rendered tree shows is which control leaves it, which entry
 * carries which state, what each icon button does, and that F1 reaches the guide without closing it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP_APP_BASE_URL, helpUrl } from '@throng/core';
import type { ProgramView } from '@throng/ipc-contract';
import { ExternalProgramsDialog } from '../../src/renderer/external-programs/external-programs-dialog.js';

const programs: ProgramView[] = [
  { id: 'git', group: 'vcs', purpose: 'Asks which files a project ignores.', withoutIt: 'The explorer cannot dim ignored files.', detected: '/usr/bin/git', stored: null, denied: false },
  { id: 'fcList', group: 'fonts', purpose: 'Lists installed fonts.', withoutIt: 'No installed fonts are listed.', detected: null, stored: null, denied: false },
  { id: 'shell:bash', group: 'terminals', purpose: 'Runs the bash terminals.', withoutIt: 'Bash terminals cannot start.', detected: '/bin/bash', stored: null, denied: false },
  { id: 'shell:zsh', group: 'terminals', purpose: 'Runs the zsh terminals.', withoutIt: 'Zsh terminals cannot start.', detected: '/usr/bin/zsh', stored: '/bin/zsh', denied: true },
];

/** What Confirm says the rows were shown as found. */
const detected = Object.fromEntries(programs.map((p) => [p.id, p.detected]));

/** What main would answer: only a path under /ok, or one of the detected ones, names a program. */
const names = (path: string): Promise<boolean> =>
  Promise.resolve(path.startsWith('/ok') || ['/usr/bin/git', '/bin/bash', '/bin/zsh', '/usr/bin/zsh'].includes(path));

const openHelp = vi.fn();

beforeEach(() => {
  openHelp.mockClear();
  (window as unknown as { throng: unknown }).throng = { openHelp };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const mount = (onConfirm = vi.fn(), browse = vi.fn(), onLater = vi.fn(), namesProgram = names) => {
  render(createElement(ExternalProgramsDialog, { programs, onConfirm, onLater, browse, namesProgram }));
  return { onConfirm, onLater, browse };
};

const stateOf = (id: string): string | null => screen.getByTestId(`external-program-mark-${id}`).getAttribute('data-state');
const pathOf = (id: string): string => (screen.getByTestId(`external-program-path-${id}`) as HTMLInputElement).value;
const disabled = (testId: string): boolean => (screen.getByTestId(testId) as HTMLButtonElement).disabled;

describe('the external programs dialog', () => {
  it('lists each program with what throng uses it for, the path it detected or none', () => {
    mount();
    expect(screen.getByText('Asks which files a project ignores.')).toBeTruthy();
    expect(pathOf('git')).toBe('/usr/bin/git');
    expect(pathOf('fcList')).toBe('');
    expect(screen.getByTestId('external-program-without-fcList').textContent).toBe('Without it, No installed fonts are listed.');
  });

  it('stores every row as shown when Confirm is pressed: the paths, and which programs are denied', async () => {
    const { onConfirm } = mount();
    fireEvent.change(await screen.findByTestId('external-program-path-fcList'), { target: { value: '/opt/fc-list' } });
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        paths: { git: '/usr/bin/git', fcList: '/opt/fc-list', 'shell:bash': '/bin/bash', 'shell:zsh': '/bin/zsh' },
        denied: ['shell:zsh'],
        detected,
      }),
    );
  });

  it('stores an empty path for a row that was cleared', async () => {
    const { onConfirm } = mount();
    fireEvent.click(await screen.findByTestId('external-program-clear-git'));
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ paths: expect.objectContaining({ git: '', fcList: '' }) })));
  });

  it('refuses to confirm while a path is relative or a bare name, and says why', async () => {
    const { onConfirm } = mount();
    fireEvent.change(await screen.findByTestId('external-program-path-git'), { target: { value: 'git' } });
    expect(screen.getByTestId('external-program-error-git').textContent).toMatch(/absolute/i);
    await waitFor(() => expect(disabled('external-programs-confirm')).toBe(true));
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('puts the file chosen with Browse into the row', async () => {
    const browse = vi.fn(async () => '/chosen/fc-list');
    mount(vi.fn(), browse);
    fireEvent.click(screen.getByTestId('external-program-browse-fcList'));
    await waitFor(() => expect(pathOf('fcList')).toBe('/chosen/fc-list'));
  });
});

describe('I will do this later (FR-014m)', () => {
  it('has a button beside Confirm that closes the dialog and stores nothing', async () => {
    const { onConfirm, onLater } = mount();
    const later = screen.getByTestId('external-programs-later');
    expect(later.textContent).toBe("I'll do this later");
    expect(screen.getByTestId('external-programs-confirm').textContent).toBe('Confirm');
    fireEvent.click(later);
    await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is what Esc does, from a field and from the dialog', async () => {
    const { onConfirm, onLater } = mount();
    fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'Escape' });
    await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is not what a press outside does (the close button is FR-174)', () => {
    const { onLater } = mount();
    fireEvent.mouseDown(screen.getByTestId('external-programs-dialog-overlay'));
    expect(screen.getByTestId('external-programs-dialog')).toBeTruthy();
    expect(onLater).not.toHaveBeenCalled();
  });

  it('is available while a path is invalid', async () => {
    const { onLater } = mount();
    fireEvent.change(await screen.findByTestId('external-program-path-git'), { target: { value: 'git' } });
    await waitFor(() => expect(disabled('external-programs-confirm')).toBe(true));
    expect(disabled('external-programs-later')).toBe(false);
    // 082 FR-174: an edit, even an invalid one, is a change not stored, so the close asks first.
    fireEvent.click(screen.getByTestId('external-programs-later'));
    fireEvent.click(await screen.findByTestId('external-programs-unsaved-discard'));
    await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
  });
});

describe('the dialog text and look (FR-014f, FR-014g, FR-014i)', () => {
  it('opens with the exact thank-you and the exact explanation', () => {
    mount();
    expect(screen.getByTestId('external-programs-thanks').textContent).toBe('Thank you for choosing throng!');
    expect(screen.getByTestId('external-programs-intro').textContent).toBe(
      'throng runs other programs in the background, and has auto-detected the following paths. Please confirm, change, or deny each program.',
    );
  });

  it('puts the programs under headers in the catalogue order, the terminals together', () => {
    mount();
    const headers = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headers).toEqual(['Terminals', 'Version control', 'Fonts']);
    const terminals = screen.getByTestId('external-programs-group-terminals');
    expect(within(terminals).getByTestId('external-program-shell:bash')).toBeTruthy();
    expect(within(terminals).getByTestId('external-program-shell:zsh')).toBeTruthy();
    expect(within(terminals).queryByTestId('external-program-git')).toBeNull();
  });

  it('shows no header for a group with no program', () => {
    mount();
    expect(screen.queryByTestId('external-programs-group-system')).toBeNull();
  });

  it('draws its fields and headers with the shared themed classes', () => {
    mount();
    expect(screen.getByTestId('external-program-path-git').classList.contains('field')).toBe(true);
    expect(screen.getAllByRole('heading', { level: 4 })[0]?.classList.contains('section-heading')).toBe(true);
  });

  it('puts the groups in the one container that fills the dialog and flows them into columns', () => {
    mount();
    const groups = screen.getByTestId('external-programs-group-vcs').parentElement as HTMLElement;
    expect(groups.classList.contains('external-programs__groups')).toBe(true);
    expect(groups.parentElement?.classList.contains('external-programs__dialog')).toBe(true);
  });
});

describe('each entry states what stops working (FR-014p)', () => {
  it('reads "Without it, " and then the sentence the catalogue gives', () => {
    mount();
    for (const p of programs) {
      expect(screen.getByTestId(`external-program-without-${p.id}`).textContent).toBe(`Without it, ${p.withoutIt}`);
    }
  });
});

describe('the actions of an entry are icon buttons with popovers (FR-014o)', () => {
  const actions = ['browse', 'clear', 'restore', 'deny'];

  it('are buttons that carry an icon and a title naming the action, and no text', () => {
    mount();
    const names: Record<string, RegExp> = { browse: /browse/i, clear: /clear/i, restore: /detected/i, deny: /deny/i };
    for (const a of actions) {
      const button = screen.getByTestId(`external-program-${a}-git`);
      expect(button.textContent?.trim()).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button.getAttribute('title')).toMatch(names[a] as RegExp);
      expect(button.getAttribute('aria-label')).toMatch(names[a] as RegExp);
    }
  });

  it('Restore the detected path puts back what throng found after a Clear or an edit', async () => {
    mount();
    expect(disabled('external-program-restore-git')).toBe(true);
    fireEvent.click(screen.getByTestId('external-program-clear-git'));
    expect(pathOf('git')).toBe('');
    expect(disabled('external-program-restore-git')).toBe(false);
    fireEvent.click(screen.getByTestId('external-program-restore-git'));
    expect(pathOf('git')).toBe('/usr/bin/git');
    expect(disabled('external-program-restore-git')).toBe(true);
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: '/ok/other-git' } });
    expect(disabled('external-program-restore-git')).toBe(false);
    await waitFor(() => expect(stateOf('git')).toBe('found'));
  });

  it('Restore is unavailable when throng detected nothing', () => {
    mount();
    expect(disabled('external-program-restore-fcList')).toBe(true);
    fireEvent.change(screen.getByTestId('external-program-path-fcList'), { target: { value: '/ok/fc' } });
    expect(disabled('external-program-restore-fcList')).toBe(true);
  });
});

describe('the state of each entry (FR-014h)', () => {
  it('is found when the path names a program, with a tick and a name for it', async () => {
    mount();
    await waitFor(() => expect(stateOf('git')).toBe('found'));
    const mark = screen.getByTestId('external-program-mark-git');
    expect(mark.getAttribute('aria-label')).toMatch(/found/i);
    expect(mark.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('external-program-git').getAttribute('data-state')).toBe('found');
  });

  it('is a warning when nothing was found, and when the path names nothing', async () => {
    mount();
    expect(stateOf('fcList')).toBe('warning');
    expect(screen.getByTestId('external-program-mark-fcList').getAttribute('aria-label')).toMatch(/not set/i);
    fireEvent.change(screen.getByTestId('external-program-path-fcList'), { target: { value: '/nowhere/fc-list' } });
    await waitFor(() => expect(screen.getByTestId('external-program-mark-fcList').getAttribute('aria-label')).toMatch(/names no program/i));
    expect(stateOf('fcList')).toBe('warning');
  });

  it('is a warning, never green, until main has said the path names a program', () => {
    mount(vi.fn(), vi.fn(), vi.fn(), () => new Promise<boolean>(() => undefined));
    expect(stateOf('git')).toBe('warning');
    expect(screen.getByTestId('external-program-mark-git').getAttribute('aria-label')).toMatch(/not checked/i);
  });

  it('is a warning when the check is missing', async () => {
    render(createElement(ExternalProgramsDialog, { programs, onConfirm: vi.fn(), onLater: vi.fn(), browse: vi.fn() }));
    await new Promise((r) => setTimeout(r, 20));
    expect(stateOf('git')).toBe('warning');
  });

  it('follows the user as they edit, browse and clear', async () => {
    const browse = vi.fn(async () => '/ok/fc-list');
    mount(vi.fn(), browse);
    expect(stateOf('fcList')).toBe('warning');
    fireEvent.click(screen.getByTestId('external-program-browse-fcList'));
    await waitFor(() => expect(stateOf('fcList')).toBe('found'));
    fireEvent.change(screen.getByTestId('external-program-path-fcList'), { target: { value: '/gone/fc-list' } });
    await waitFor(() => expect(stateOf('fcList')).toBe('warning'));
    fireEvent.change(screen.getByTestId('external-program-path-fcList'), { target: { value: '/ok/other' } });
    await waitFor(() => expect(stateOf('fcList')).toBe('found'));
    fireEvent.click(screen.getByTestId('external-program-clear-fcList'));
    expect(stateOf('fcList')).toBe('warning');
  });

  it('is denied for a denied program, with a stop mark and a name for it', () => {
    mount();
    expect(stateOf('shell:zsh')).toBe('denied');
    const mark = screen.getByTestId('external-program-mark-shell:zsh');
    expect(mark.getAttribute('aria-label')).toMatch(/denied/i);
    expect(mark.querySelector('svg')).not.toBeNull();
  });
});

describe('Deny keeps the path (FR-014q)', () => {
  it('turns an entry red, keeps its path in view and lists it as denied with that path', async () => {
    const { onConfirm } = mount();
    fireEvent.click(screen.getByTestId('external-program-deny-git'));
    expect(stateOf('git')).toBe('denied');
    expect(pathOf('git')).toBe('/usr/bin/git');
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        paths: expect.objectContaining({ git: '/usr/bin/git' }),
        denied: ['git', 'shell:zsh'],
        detected,
      }),
    );
  });

  it('shows the path greyed and out of reach of edits while denied', () => {
    mount();
    fireEvent.click(screen.getByTestId('external-program-deny-git'));
    expect((screen.getByTestId('external-program-path-git') as HTMLInputElement).disabled).toBe(true);
    expect(disabled('external-program-browse-git')).toBe(true);
    expect(disabled('external-program-clear-git')).toBe(true);
    expect(disabled('external-program-restore-git')).toBe(true);
  });

  it('is undone by Allow, which brings back use of the same path', async () => {
    const { onConfirm } = mount();
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: '/ok/git' } });
    fireEvent.click(screen.getByTestId('external-program-deny-git'));
    expect(screen.queryByTestId('external-program-deny-git')).toBeNull();
    expect(screen.getByTestId('external-program-allow-git').getAttribute('title')).toMatch(/allow/i);
    fireEvent.click(screen.getByTestId('external-program-allow-git'));
    expect(pathOf('git')).toBe('/ok/git');
    await waitFor(() => expect(stateOf('git')).toBe('found'));
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({ paths: expect.objectContaining({ git: '/ok/git' }), denied: ['shell:zsh'], detected }),
    );
  });

  it('lets a program that was already denied be allowed again with its stored path', async () => {
    const { onConfirm } = mount();
    expect(pathOf('shell:zsh')).toBe('/bin/zsh');
    fireEvent.click(screen.getByTestId('external-program-allow-shell:zsh'));
    expect(stateOf('shell:zsh')).not.toBe('denied');
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ denied: [] })));
  });

  it('does not stop Confirm for a relative path left in a denied entry', async () => {
    const { onConfirm } = mount();
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: 'git' } });
    fireEvent.click(screen.getByTestId('external-program-deny-git'));
    expect(disabled('external-programs-confirm')).toBe(false);
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ denied: ['git', 'shell:zsh'] })));
  });
});

describe('F1 in the dialog (FR-014k)', () => {
  const section = helpUrl({ page: 'preferences', anchor: 'confirm-the-programs-at-first-start' }, { base: HELP_APP_BASE_URL });

  it('opens the guide at the dialog section from a field, and leaves the dialog open', () => {
    mount();
    fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'F1' });
    expect(openHelp).toHaveBeenCalledTimes(1);
    expect(openHelp).toHaveBeenCalledWith(section);
    expect(screen.getByTestId('external-programs-dialog')).toBeTruthy();
  });

  it('opens it from a button and from the dialog itself', () => {
    mount();
    fireEvent.keyDown(screen.getByTestId('external-programs-confirm'), { key: 'F1' });
    fireEvent.keyDown(screen.getByTestId('external-programs-dialog'), { key: 'F1' });
    expect(openHelp).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('external-programs-dialog')).toBeTruthy();
  });

  it('has a (?) at the top right that opens the same section F1 opens (FR-162)', () => {
    mount();
    const help = screen.getByTestId('external-programs-dialog-help');
    expect(help.parentElement?.classList.contains('throng-modal__header')).toBe(true);
    fireEvent.click(help);
    fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'F1' });
    expect(openHelp).toHaveBeenNthCalledWith(1, section);
    expect(openHelp).toHaveBeenNthCalledWith(2, section);
    expect(screen.getByTestId('external-programs-dialog')).toBeTruthy();
  });

  it('ignores any other key', () => {
    mount();
    fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'F2' });
    expect(openHelp).not.toHaveBeenCalled();
  });
});

const mountInApp = (extra: Record<string, unknown> = {}) => {
  const onConfirm = vi.fn();
  const onLater = vi.fn();
  render(createElement(ExternalProgramsDialog, { programs, onConfirm, onLater, browse: vi.fn(), namesProgram: names, mode: 'inApp', ...extra }));
  return { onConfirm, onLater };
};

describe('opened from inside the app (FR-014ab)', () => {
  it('has no welcome, keeps the intro, and offers Cancel and Save', () => {
    mountInApp();
    expect(screen.queryByTestId('external-programs-thanks')).toBeNull();
    expect(screen.queryByText('Thank you for choosing throng!')).toBeNull();
    expect(screen.getByTestId('external-programs-intro').textContent).toMatch(/^throng runs other programs/);
    expect(screen.getByTestId('external-programs-later').textContent).toBe('Cancel');
    expect(screen.getByTestId('external-programs-confirm').textContent).toBe('Save');
  });

  it('Cancel and Esc close it and store nothing, Save stores what the rows show', async () => {
    const first = mountInApp();
    fireEvent.click(screen.getByTestId('external-programs-later'));
    await waitFor(() => expect(first.onLater).toHaveBeenCalledTimes(1));
    expect(first.onConfirm).not.toHaveBeenCalled();
    cleanup();

    const second = mountInApp();
    fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'Escape' });
    await waitFor(() => expect(second.onLater).toHaveBeenCalledTimes(1));
    cleanup();

    const third = mountInApp();
    fireEvent.click(screen.getByTestId('external-programs-confirm'));
    await waitFor(() => expect(third.onConfirm).toHaveBeenCalledWith(expect.objectContaining({ denied: ['shell:zsh'] })));
    expect(third.onLater).not.toHaveBeenCalled();
  });

  it('still has the (?) and F1', () => {
    mountInApp();
    expect(screen.getByTestId('external-programs-dialog-help')).toBeTruthy();
  });
});

describe('opened at the start (FR-014ab)', () => {
  it('has the welcome, the intro, "I\'ll do this later" and Confirm', () => {
    mount();
    expect(screen.getByTestId('external-programs-thanks').textContent).toBe('Thank you for choosing throng!');
    expect(screen.getByTestId('external-programs-later').textContent).toBe("I'll do this later");
    expect(screen.getByTestId('external-programs-confirm').textContent).toBe('Confirm');
  });
});

describe('opened at one program (FR-014y)', () => {
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockClear();
    Element.prototype.scrollIntoView = scroll;
  });

  it('scrolls that entry into view and focuses its path field', async () => {
    mountInApp({ focusId: 'fcList' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('external-program-path-fcList')));
    expect(scroll).toHaveBeenCalled();
    expect((scroll.mock.instances[0] as HTMLElement).getAttribute('data-testid')).toBe('external-program-fcList');
  });

  it('focuses the Allow button of a denied entry, whose field cannot take focus', async () => {
    mountInApp({ focusId: 'shell:zsh' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('external-program-allow-shell:zsh')));
  });

  it('leaves focus where it started when no entry is asked for', async () => {
    mountInApp();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).not.toBe(screen.getByTestId('external-program-path-fcList'));
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe('closing with changes not yet stored (FR-174)', () => {
  const routes: ReadonlyArray<readonly [string, () => void]> = [
    ['the X', () => fireEvent.click(screen.getByTestId('external-programs-dialog-close'))],
    ['Esc', () => fireEvent.keyDown(screen.getByTestId('external-program-path-git'), { key: 'Escape' })],
    ['the Cancel / later button', () => fireEvent.click(screen.getByTestId('external-programs-later'))],
  ];
  const edit = async (): Promise<void> => {
    const field = await screen.findByTestId('external-program-path-git');
    act(() => field.focus());
    fireEvent.change(field, { target: { value: '/ok/git' } });
  };
  const modes = [
    ['at the start', (): ReturnType<typeof mount> => mount()],
    ['in the app', (): ReturnType<typeof mountInApp> => mountInApp()],
  ] as const;

  it('has a close X in the header beside the (?), in both modes', () => {
    for (const [, open] of modes) {
      open();
      const close = screen.getByTestId('external-programs-dialog-close');
      expect(close.parentElement).toBe(screen.getByTestId('external-programs-dialog-help').parentElement);
      cleanup();
    }
  });

  for (const [mode, open] of modes) {
    for (const [route, close] of routes) {
      it(`${mode}: ${route} with no change closes at once`, async () => {
        const { onConfirm, onLater } = open();
        close();
        await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
        expect(screen.queryByTestId('external-programs-unsaved')).toBeNull();
        expect(onConfirm).not.toHaveBeenCalled();
      });

      it(`${mode}: ${route} with a change asks first, and Discard closes storing nothing`, async () => {
        const { onConfirm, onLater } = open();
        await edit();
        close();
        const prompt = await screen.findByTestId('external-programs-unsaved');
        expect(within(prompt).getByText('Unsaved changes')).toBeTruthy();
        expect(onLater).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('external-programs-unsaved-discard'));
        await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
        expect(onConfirm).not.toHaveBeenCalled();
      });
    }

    it(`${mode}: Save in the prompt stores what the rows show`, async () => {
      const { onConfirm, onLater } = open();
      await edit();
      fireEvent.click(screen.getByTestId('external-program-deny-git'));
      fireEvent.click(screen.getByTestId('external-programs-dialog-close'));
      fireEvent.click(await screen.findByTestId('external-programs-unsaved-save'));
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      expect(onConfirm.mock.calls[0]?.[0]).toMatchObject({ paths: { git: '/ok/git' } });
      expect(onConfirm.mock.calls[0]?.[0].denied).toContain('git');
      expect(onLater).not.toHaveBeenCalled();
    });

    it(`${mode}: Keep editing returns to the rows as edited, and Esc on the prompt does the same`, async () => {
      const { onConfirm, onLater } = open();
      await edit();
      fireEvent.click(screen.getByTestId('external-programs-dialog-close'));
      fireEvent.click(await screen.findByTestId('external-programs-unsaved-keep'));
      await waitFor(() => expect(screen.getByTestId('external-programs-dialog')).toBeTruthy());
      expect(screen.queryByTestId('external-programs-unsaved')).toBeNull();
      expect(pathOf('git')).toBe('/ok/git');
      // The rows come back from a promise, outside act: the commit's autoFocus lands on a button first, and the
      // entry's effect moves the keyboard to the field a task later. Wait for that, not for the commit.
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('external-program-path-git')));
      fireEvent.click(screen.getByTestId('external-programs-dialog-close'));
      fireEvent.keyDown(await screen.findByTestId('external-programs-unsaved'), { key: 'Escape' });
      await waitFor(() => expect(screen.getByTestId('external-programs-dialog')).toBeTruthy());
      expect(onConfirm).not.toHaveBeenCalled();
      expect(onLater).not.toHaveBeenCalled();
    });
  }

  it('a change undone is no change: restoring the loaded path closes at once', async () => {
    const { onLater } = mount();
    await edit();
    fireEvent.change(screen.getByTestId('external-program-path-git'), { target: { value: '/usr/bin/git' } });
    fireEvent.click(screen.getByTestId('external-programs-dialog-close'));
    await waitFor(() => expect(onLater).toHaveBeenCalledTimes(1));
  });

  it('cannot Save a relative path: Save is disabled in the prompt', async () => {
    mount();
    fireEvent.change(await screen.findByTestId('external-program-path-git'), { target: { value: 'git' } });
    fireEvent.click(screen.getByTestId('external-programs-dialog-close'));
    await screen.findByTestId('external-programs-unsaved');
    expect(disabled('external-programs-unsaved-save')).toBe(true);
  });
});
