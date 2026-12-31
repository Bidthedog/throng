/**
 * 082 FR-014u — whether the program dialog is set to appear at startup, as main reports it for Preferences' button:
 * true until the user confirms and again after the reset button, false once they confirm; each flip is pushed.
 *
 * Layer: unit — the service over a fake detection, file check and seen record, and the handlers over a recorded push.
 */
import { describe, expect, it, vi } from 'vitest';
import { programsForPlatform, type ExternalProgram, type ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { registerExternalProgramsIpc } from '../../src/main/external-programs-ipc.js';

const IDS = programsForPlatform('linux').map((p) => p.id);
const everyValued = (): Record<string, string> => Object.fromEntries(IDS.map((id) => [id, `/x/${id}`]));

function build(initial: Record<string, string>, record: 'seen' | 'cleared' | null = null, unwritable = false) {
  let settings: ExternalProgramsSettings = { paths: initial, autoEmpty: [], denied: [] };
  let seen = record;
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => settings,
    writeSettings: async (next) => {
      settings = next;
    },
    detection: { detect: vi.fn((_p: ExternalProgram) => '/found') },
    skip: () => ({ launchDir: '', projectRoots: [] }),
    exists: (p) => p.startsWith('/x/') || p === '/real',
    existsAsync: async (p) => p.startsWith('/x/') || p === '/real',
    seen: {
      read: async () => seen,
      write: async (state) => {
        if (unwritable) throw new Error('ENOSPC: no space left on device, write');
        seen = state;
      },
    },
    onProblem: () => undefined,
  });
  return { service };
}

describe('showsAtStartup in the state (FR-014u)', () => {
  it('is true while the user has never confirmed', async () => {
    const { service } = build({});
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(true);
  });

  it('is true after "I\'ll do this later", which stores nothing', async () => {
    const { service } = build({});
    await service.prepare();
    service.later();
    expect(service.state().showsAtStartup).toBe(true);
  });

  it('is false after Confirm', async () => {
    const { service } = build({});
    await service.confirm({ paths: Object.fromEntries(IDS.map((id) => [id, '/real'])), denied: [] });
    expect(service.state().showsAtStartup).toBe(false);
  });

  it('is false for a settings file seeded with a value for every program', async () => {
    const { service } = build(everyValued());
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(false);
  });

  it('is false for such a file when the seen record cannot be written', async () => {
    const { service } = build(everyValued(), null, true);
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(false);
  });

  it('is true once the reset button has cleared the record, and false again after the next Confirm', async () => {
    const { service } = build(everyValued(), 'seen');
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(false);
    await service.showAgainNextStart();
    expect(service.state().showsAtStartup).toBe(true);
    await service.confirm({ paths: everyValued(), denied: [] });
    expect(service.state().showsAtStartup).toBe(false);
  });

  it('is true when the record was cleared before this start', async () => {
    const { service } = build(everyValued(), 'cleared');
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(true);
  });
});

describe('the push when it flips (FR-014u)', () => {
  function wire(unwritable = false) {
    const { service } = build(everyValued(), 'seen', unwritable);
    const broadcast = vi.fn();
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon: () => undefined,
      broadcastChanged: broadcast,
      requestOpen: () => undefined,
      browse: async () => null,
      homeDirectory: () => '/home',
    });
    return { handlers, broadcast, service };
  }

  it("puts the flag where the row's Reset or Revert asks, and tells every window (FR-166)", async () => {
    const { handlers, broadcast, service } = wire();
    await service.prepare();
    await handlers.get('throng:externalPrograms:setShowAtStart')?.({ sender: 1 }, true);
    expect(service.state().showsAtStartup).toBe(true);
    await handlers.get('throng:externalPrograms:setShowAtStart')?.({ sender: 1 }, false);
    expect(service.state().showsAtStartup).toBe(false);
    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it('tells every window when the reset button is used', async () => {
    const { handlers, broadcast, service } = wire();
    await service.prepare();
    await handlers.get('throng:externalPrograms:showAgain')?.({ sender: 1 });
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('tells every window when the user confirms', async () => {
    const { handlers, broadcast } = wire();
    await handlers.get('throng:externalPrograms:confirm')?.({ sender: 1 }, { paths: everyValued(), denied: [] });
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('tells every window of the stored choices when the seen record cannot be written', async () => {
    const { handlers, broadcast, service } = wire(true);
    await handlers.get('throng:externalPrograms:confirm')?.({ sender: 1 }, { paths: { ...everyValued(), git: '/real' }, denied: [] });
    expect(service.state().all.find((p) => p.id === 'git')?.stored).toBe('/real');
    expect(broadcast).toHaveBeenCalledTimes(1);
  });
});

describe("setShowAtStartup (082 FR-166: Preferences' Reset and Revert)", () => {
  it('sets the flag, and puts it back off, without touching a stored path', async () => {
    const { service } = build(everyValued());
    await service.prepare();
    expect(service.state().showsAtStartup).toBe(false);
    await service.setShowAtStartup(true);
    expect(service.state().showsAtStartup).toBe(true);
    await service.setShowAtStartup(false);
    expect(service.state().showsAtStartup).toBe(false);
    expect(service.state().all.find((p) => p.id === IDS[0])?.stored).toBe(`/x/${IDS[0]}`);
  });
});
