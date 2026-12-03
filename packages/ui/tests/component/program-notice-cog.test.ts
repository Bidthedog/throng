/**
 * 082 FR-014y, FR-014z, FR-163 — every notice about a program carries a cog icon control, left of the notice's other
 * controls, that opens the program dialog at that program's entry; a terminal whose shell cannot start stays
 * selectable and the start raises ONE notice: a warning, headed by what went wrong, with the place stated once.
 *
 * Layer: component — the notices over a stand-in for main's bridge.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseNotificationsDocument, type NoticeSubject } from '@throng/core';
import { NotificationProvider, noticeToText, useNotify } from '../../src/renderer/common/notification.js';
import { iconFor } from '../../src/renderer/notifications/notifications-menu.js';
import { ProgramNotices, programNoticeInput } from '../../src/renderer/external-programs/program-notices.js';
import { panelExitNoticeInput } from '../../src/renderer/terminal/panel-exit-notice.js';
import { noticeSeverityForExit } from '../../src/renderer/terminal/exit-store.js';

const open = vi.fn(async () => undefined);
const openPreferences = vi.fn();

const problem = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'notSet',
  name: id,
  purpose: 'p',
  withoutIt: 'w',
  ...extra,
});

function bridge(problems: unknown[], unavailable: unknown[] = []) {
  (window as unknown as { throng: unknown }).throng = {
    openPreferences,
    externalPrograms: {
      open,
      state: async () => ({ problems, unavailable, unconfirmed: [], all: [], showsAtStartup: false }),
      onChanged: () => () => undefined,
    },
  };
}

beforeEach(() => {
  open.mockClear();
  openPreferences.mockClear();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

describe('a program notice', () => {
  it('has a cog first in its control group, before Copy and Dismiss, that opens the dialog at the program', async () => {
    bridge([problem('git')]);
    render(createElement(NotificationProvider, null, createElement(ProgramNotices)));
    const cog = await screen.findByTestId('external-program-notice-git-settings');
    const group = screen.getByTestId('notice-controls');
    expect(group.firstElementChild).toBe(cog);
    expect(group.children.length).toBeGreaterThan(1);
    expect(cog.querySelector('svg')).not.toBeNull();
    expect(cog.getAttribute('title')).toMatch(/program dialog/i);
    fireEvent.click(cog);
    expect(open).toHaveBeenCalledWith('git');
    expect(openPreferences).not.toHaveBeenCalled();
  });

  it('opens Preferences at the flavours setting for a custom flavour, which the dialog does not hold', async () => {
    bridge([problem('flavour:mine', { settingKey: 'terminals.flavours' })]);
    render(createElement(NotificationProvider, null, createElement(ProgramNotices)));
    fireEvent.click(await screen.findByTestId('external-program-notice-flavour:mine-settings'));
    expect(openPreferences).toHaveBeenCalledWith('settings', 'terminals.flavours');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('the persistent entry of a program notice (FR-014y)', () => {
  it('carries the cog as a stored action next to Copy, and running it opens the dialog at the program', () => {
    bridge([]);
    const added: { actions: { kind: string; label: string }[] }[] = [];
    const w = window as unknown as { throng: Record<string, unknown> };
    w.throng.notifications = { list: () => Promise.resolve(null), onChanged: () => () => undefined, onRepeat: () => () => undefined, onLimitReached: () => () => undefined, add: (e: { actions: { kind: string; label: string }[] }) => (added.push(e), Promise.resolve({ id: 'n1' })) };
    function Raise() {
      const { notify } = useNotify();
      useEffect(() => {
        notify(programNoticeInput({ id: 'shell:bash' }, 'Bash is denied. Allow it in Settings.'));
      }, [notify]);
      return null;
    }
    render(createElement(NotificationProvider, null, createElement(Raise)));
    const actions = added[0]?.actions ?? [];
    expect(actions).toEqual([{ kind: 'openProgram', programId: 'shell:bash', label: 'Open the program dialog at this program' }]);
    expect(iconFor(actions[0] as never)).toBe('settings');
  });

  it('a custom flavour keeps its setting key, and survives a restart', () => {
    const action = programNoticeInput({ id: 'flavour:mine', settingKey: 'terminals.flavours' }, 'm').panelActions?.[0];
    expect(action).toEqual({ kind: 'openProgram', programId: 'flavour:mine', settingKey: 'terminals.flavours', label: 'Show setting' });
    const doc = parseNotificationsDocument({ version: 1, order: 'oldest', limitWarningDismissed: false, limitWarningShown: false, entries: [{ id: 'e', key: 'e', severity: 'warning', copyText: 'c', raisedAt: 1, repeatCount: 1, details: [], affected: [], actions: [action] }] });
    expect(doc.entries[0]?.actions).toEqual([action]);
  });
});

const subject: NoticeSubject = {
  kind: 'terminal',
  flavour: 'Bash',
  panel: 'Blank Panel',
  tab: 'Tab 1',
  project: 'encodings',
  panelId: 'p1',
  projectId: 'proj1',
};
const refused = { message: 'Bash is denied. Allow it in Settings.', code: null, unexpected: true, program: { id: 'shell:bash' } };

function Raise({ times }: { times: number }) {
  const { notify } = useNotify();
  useEffect(() => {
    for (let i = 0; i < times; i++) notify(panelExitNoticeInput('p1', refused, subject, () => undefined));
  }, [notify, times]);
  return null;
}

describe('starting a shell that is denied (FR-014z, FR-163)', () => {
  it('is a warning', () => {
    expect(noticeSeverityForExit(refused)).toBe('warning');
  });

  it('raises one notice: warning, headed by what went wrong, the place once, with the program cog', () => {
    bridge([]);
    render(createElement(NotificationProvider, null, createElement(Raise, { times: 2 })));
    const notices = screen.getAllByTestId('panel-exit-p1');
    expect(notices).toHaveLength(1);
    const card = notices[0] as HTMLElement;
    expect(card.className).toMatch(/warning/);
    expect(card.textContent).toContain('Terminal not started');
    expect(card.textContent).toContain('Bash is denied. Allow it in Settings.');
    expect(card.textContent?.split('encodings').length).toBe(2); // the project name appears once
    expect(card.textContent).not.toContain('Blank Panel — bash');
    const cog = screen.getByTestId('external-program-notice-shell:bash-settings');
    expect(screen.getByTestId('notice-controls').firstElementChild).toBe(cog);
    fireEvent.click(cog);
    expect(open).toHaveBeenCalledWith('shell:bash');
  });

  it('copies the place once, and Details never repeats the heading or the place', () => {
    const text = noticeToText({ ...panelExitNoticeInput('p1', refused, subject, () => undefined), severity: 'warning' });
    expect(text.split('encodings').length).toBe(2);
    expect(text.split('Blank Panel').length).toBe(2);
    expect(text.split('Terminal not started').length).toBe(2);
    expect(text).toContain("Component: 'encodings' > 'Tab 1' > 'Blank Panel'");
  });
});
