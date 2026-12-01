/**
 * 082 FR-014j, FR-014l, FR-014b3, T309, T310 — a denied program is its own stored value, and the dialog's "seen" record
 * lives outside the settings.
 *
 * Layer: unit — the start gate over a fake detection, file check and seen record.
 */
import { describe, expect, it, vi } from 'vitest';
import { programsForPlatform, type ExternalProgram, type ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { registerExternalProgramsIpc } from '../../src/main/external-programs-ipc.js';

const IDS = programsForPlatform('linux').map((p) => p.id);
const everyValued = (over: Record<string, string> = {}): Record<string, string> => ({
  ...Object.fromEntries(IDS.map((id) => [id, `/x/${id}`])),
  ...over,
});

function build(initial: Record<string, string>, record: 'seen' | 'cleared' | null = null, denied: string[] = []) {
  let settings: ExternalProgramsSettings = { paths: initial, autoEmpty: [], denied };
  let seen = record;
  const writes: string[] = [];
  const detect = vi.fn((_p: ExternalProgram) => '/found');
  const problems: string[] = [];
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => settings,
    writeSettings: async (next) => {
      settings = next;
    },
    detection: { detect },
    skip: () => ({ launchDir: '', projectRoots: [] }),
    exists: (p) => p.startsWith('/x/') || p === '/real',
    existsAsync: async (p) => p.startsWith('/x/') || p === '/real',
    seen: {
      read: async () => seen,
      write: async (state) => {
        seen = state;
        writes.push(state);
      },
    },
    onProblem: (p) => problems.push(`${p.id}:${p.kind}`),
  });
  return { service, detect, writes, problems, settings: () => settings, record: () => seen };
}

describe('a denied program (FR-014j)', () => {
  it('resolves as denied, raises no notice and is not detected', async () => {
    const { service, detect, problems } = build(everyValued({ fcList: '' }), null, ['git']);
    await service.prepare();
    expect(service.resolve('git')).toEqual({ kind: 'denied', id: 'git' });
    expect(problems).toEqual([]);
    expect(detect.mock.calls.map(([p]) => p.id)).not.toContain('git');
  });

  it('is listed as unavailable with the denied kind, so a feature that needs it says so', async () => {
    const { service } = build(everyValued(), null, ['git']);
    await service.prepare();
    expect(service.state().unavailable.find((p) => p.id === 'git')).toMatchObject({ kind: 'denied', name: 'git' });
  });

  it('is stored by confirm beside its path, which is kept (FR-014q), and a relative path is still refused', async () => {
    const { service, settings } = build({});
    await service.confirm({ paths: { git: '/real', fcList: '', sh: '/real' }, denied: ['git'] });
    expect(settings().paths).toEqual({ git: '/real', fcList: '', sh: '/real' });
    expect(settings().denied).toEqual(['git']);
    await expect(service.confirm({ paths: { git: 'git' }, denied: [] })).rejects.toThrow(/absolute/);
  });

  it('keeps the path while denied and starts from it again once allowed', async () => {
    const { service, settings } = build(everyValued({ git: '/real' }), null, ['git']);
    await service.prepare();
    expect(service.resolve('git')).toEqual({ kind: 'denied', id: 'git' });
    await service.confirm({ paths: { git: '/real' }, denied: [] });
    expect(settings().denied).toEqual([]);
    expect(service.resolve('git')).toMatchObject({ kind: 'ok', path: '/real' });
  });

  it('keeps a denial for a program the dialog did not show, and lets the dialog\u2019s word win for one it did', async () => {
    const { service, settings } = build(everyValued(), 'seen', ['git', 'sh']);
    await service.confirm({ paths: { sh: '/real' }, denied: [] });
    expect(settings().denied).toEqual(['git']);
  });

  it('sends a denied id to the background component as false, the path kept in settings', async () => {
    const { service } = build(everyValued({ git: '/real' }), null, ['git']);
    expect(service.paths().git).toBe(false);
    expect(service.paths().sh).toBe('/x/sh');
  });
});

describe('the seen record (FR-014l, FR-014b3)', () => {
  it('is written for a settings file seeded with a value for every program, and no dialog follows', async () => {
    const { service, writes, record } = build(everyValued());
    await service.prepare();
    expect(writes).toEqual(['seen']);
    expect(record()).toBe('seen');
    expect(service.state().unconfirmed).toEqual([]);
    expect(service.isConfirmed()).toBe(true);
  });

  it('is not written when a program has no stored value: the dialog is still to be shown', async () => {
    const paths = everyValued();
    delete paths.git;
    const { service, writes } = build(paths);
    await service.prepare();
    expect(writes).toEqual([]);
  });

  it('is written on Confirm, outside the settings', async () => {
    const { service, writes, settings } = build({});
    await service.confirm({ paths: Object.fromEntries(IDS.map((id) => [id, ''])), denied: [] });
    expect(writes).toContain('seen');
    expect(Object.keys(settings())).not.toContain('seen');
  });

  it('lists every program with its stored value after a reset, and detects none that has a value', async () => {
    const { service, detect } = build(everyValued({ fcList: '' }), 'cleared', ['git']);
    await service.prepare();
    const listed = service.state().unconfirmed;
    expect(listed.map((p) => p.id)).toEqual(IDS);
    expect(listed.find((p) => p.id === 'git')).toMatchObject({ stored: '/x/git', denied: true });
    expect(listed.find((p) => p.id === 'fcList')?.stored).toBe('');
    expect(listed.find((p) => p.id === 'sh')?.stored).toBe('/x/sh');
    expect(listed.every((p) => typeof p.group === 'string')).toBe(true);
    expect(detect).not.toHaveBeenCalled();
    expect(service.isConfirmed()).toBe(false);
  });

  it('is done with after Confirm following a reset, and keeps a cleared path cleared rather than auto-empty', async () => {
    const { service, settings, record } = build(everyValued({ fcList: '' }), 'cleared');
    await service.prepare();
    await service.confirm({ paths: Object.fromEntries(service.state().unconfirmed.map((p) => [p.id, p.stored ?? ''])), denied: [] });
    expect(record()).toBe('seen');
    expect(service.isConfirmed()).toBe(true);
    expect(settings().autoEmpty).not.toContain('fcList');
  });

  it('showAgainNextStart writes the cleared record, changes no setting and does not raise the dialog in this session', async () => {
    const { service, writes, settings } = build(everyValued(), null, ['git']);
    await service.prepare();
    const before = JSON.stringify(settings());
    await service.showAgainNextStart();
    expect(writes).toEqual(['seen', 'cleared']);
    expect(JSON.stringify(settings())).toBe(before);
    expect(service.state().unconfirmed).toEqual([]);
  });
});

describe('names() and the handlers (FR-014h)', () => {
  it('is true for an absolute path that names a program and false for the rest', async () => {
    const { service } = build({});
    expect(await service.names('/real')).toBe(true);
    expect(await service.names('/nothing/here')).toBe(false);
    expect(await service.names('relative')).toBe(false);
  });

  it('registers names and showAgain beside state, confirm and browse', async () => {
    const { service, writes } = build(everyValued());
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon: () => undefined,
      broadcastChanged: () => undefined,
      requestOpen: () => undefined,
      browse: async () => null,
      homeDirectory: () => '/home',
    });
    expect([...handlers.keys()].sort()).toEqual([
      'throng:externalPrograms:browse',
      'throng:externalPrograms:confirm',
      'throng:externalPrograms:later',
      'throng:externalPrograms:names',
      'throng:externalPrograms:open',
      'throng:externalPrograms:setShowAtStart',
      'throng:externalPrograms:showAgain',
      'throng:externalPrograms:state',
      'throng:externalPrograms:takeOpen',
    ]);
    expect(await handlers.get('throng:externalPrograms:names')?.({ sender: 1 }, '/real')).toBe(true);
    expect(await handlers.get('throng:externalPrograms:names')?.({ sender: 1 }, 42)).toBe(false);
    await handlers.get('throng:externalPrograms:showAgain')?.({ sender: 1 });
    expect(writes).toContain('cleared');
  });
});

describe('"I\u2019ll do this later" (FR-014m)', () => {
  it('stores nothing, writes no seen record, and releases anything waiting, with unstored programs reading as not set', async () => {
    const problems: string[] = [];
    const { service, writes, settings } = build({});
    const before = JSON.stringify(settings());
    let released = false;
    void service.whenConfirmed().then(() => (released = true));
    await Promise.resolve();
    service.later();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(released).toBe(true);
    expect(JSON.stringify(settings())).toBe(before);
    expect(writes).toEqual([]);
    expect(service.isConfirmed()).toBe(false); // the next start shows the dialog again
    void problems;
    expect(service.resolve('git').kind).toBe('notSet');
    expect(service.state().unavailable.map((p) => p.id)).toContain('git');
  });

  it('is only a close when the app is already confirmed (opened from Preferences)', async () => {
    const { service } = build(everyValued(), 'seen');
    await service.prepare();
    service.later();
    expect(service.isConfirmed()).toBe(true);
  });

  it('is followed by Confirm, which then writes the seen record', async () => {
    const { service, writes } = build({});
    service.later();
    await service.confirm({ paths: { git: '/real' }, denied: [] });
    expect(writes).toEqual(['seen']);
  });
});

describe('opening the dialog from anywhere (FR-014r)', () => {
  it('lists every program with its stored value, denial and detected path, and looks nothing up for the start dialog', async () => {
    const { service, detect } = build(everyValued({ git: '/x/git' }), 'seen', ['sh']);
    await service.prepare();
    expect(detect).not.toHaveBeenCalled();
    await service.prepareAll();
    const all = service.state().all;
    expect(all.find((p) => p.id === 'git')).toMatchObject({ stored: '/x/git', denied: false, detected: '/found' });
    expect(all.find((p) => p.id === 'sh')).toMatchObject({ stored: '/x/sh', denied: true, detected: '/found' });
  });

  it('asks the windows to show it after looking, through the open handler', async () => {
    const { service } = build(everyValued(), 'seen');
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    const requestOpen = vi.fn();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon: () => undefined,
      broadcastChanged: () => undefined,
      requestOpen,
      browse: async () => null,
      homeDirectory: () => '/home',
    });
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 });
    expect(requestOpen).toHaveBeenCalledTimes(1);
    expect(requestOpen).toHaveBeenLastCalledWith(null);
    // A notice's cog opens the dialog at its program's entry (FR-014y): the id rides along, and only a known catalogue id does.
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 }, 'git');
    expect(requestOpen).toHaveBeenLastCalledWith('git');
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 }, 'not-a-program');
    expect(requestOpen).toHaveBeenLastCalledWith(null);
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 }, 42);
    expect(requestOpen).toHaveBeenLastCalledWith(null);
    expect(service.state().all.every((p) => p.detected === '/found')).toBe(true);
  });
});

describe('every opening carries a detected path for every program (FR-014o, T330)', () => {
  function stateHandler(service: ExternalProgramsService): () => Promise<{ all: { id: string; detected: string | null; stored: string | null }[]; unconfirmed: { id: string; detected: string | null; stored: string | null }[] }> {
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon: () => undefined,
      broadcastChanged: () => undefined,
      requestOpen: () => undefined,
      browse: async () => null,
      homeDirectory: () => '/home',
    });
    return async () => (await handlers.get('throng:externalPrograms:state')?.({ sender: 1 })) as never;
  }

  it('offers the detected path for a stored program in the start dialog shown after a reset, and stores nothing', async () => {
    const { service, settings } = build(everyValued({ git: '/x/git' }), 'cleared');
    const before = JSON.stringify(settings());
    const state = await stateHandler(service)();
    expect(state.unconfirmed.find((p) => p.id === 'git')).toMatchObject({ stored: '/x/git', detected: '/found' });
    expect(state.unconfirmed.every((p) => p.detected === '/found')).toBe(true);
    expect(JSON.stringify(settings())).toBe(before);
  });

  it('offers it for a denied program and for one the user cleared, in the start dialog before the first Confirm', async () => {
    const paths = everyValued({ fcList: '' });
    delete paths.sh;
    const { service } = build(paths, null, ['git']);
    const state = await stateHandler(service)();
    expect(state.all.find((p) => p.id === 'git')?.detected).toBe('/found');
    expect(state.all.find((p) => p.id === 'fcList')).toMatchObject({ stored: '', detected: '/found' });
  });

  it('offers it for every program in the dialog opened from Preferences', async () => {
    const { service } = build(everyValued(), 'seen', ['git']);
    await service.prepare();
    await service.prepareAll();
    expect(service.state().all.every((p) => p.detected === '/found')).toBe(true);
  });

  it('does not search on every state read once the app is confirmed and no dialog is due', async () => {
    const { service, detect } = build(everyValued(), 'seen');
    await stateHandler(service)();
    expect(detect).not.toHaveBeenCalled();
  });

  it('never stores a detected path the user did not choose', async () => {
    const { service, settings } = build(everyValued({ git: '' }), 'cleared');
    const before = JSON.stringify(settings());
    await stateHandler(service)();
    await service.prepareAll();
    expect(JSON.stringify(settings())).toBe(before);
    expect(settings().paths.git).toBe('');
  });
});
