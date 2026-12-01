/**
 * 082 FR-014ac — opened from inside throng, the program dialog is a modal of the Preferences window: main opens or focuses
 * Preferences at External programs and hands it the request, whichever window asked and whether or not the window was
 * open. The request waits for the window to take it, so a window that is still loading does not lose it.
 *
 * Layer: unit — the service's pending request, the handlers and the routing over a fake window.
 */
import { describe, expect, it, vi } from 'vitest';
import { programsForPlatform, type ExternalProgram, type ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { registerExternalProgramsIpc } from '../../src/main/external-programs-ipc.js';
import { routeProgramDialogToPreferences } from '../../src/main/program-dialog-route.js';

const IDS = programsForPlatform('linux').map((p) => p.id);

function build() {
  const settings: ExternalProgramsSettings = { paths: Object.fromEntries(IDS.map((id) => [id, `/x/${id}`])), autoEmpty: [], denied: [] };
  return new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => settings,
    writeSettings: async () => undefined,
    detection: { detect: vi.fn((_p: ExternalProgram) => '/found') },
    skip: () => ({ launchDir: '', projectRoots: [] }),
    exists: () => true,
    existsAsync: async () => true,
    seen: { read: async () => 'seen', write: async () => undefined },
    onProblem: () => undefined,
  });
}

describe('the pending dialog request', () => {
  it('is taken once, with the program asked for', () => {
    const service = build();
    service.requestDialog('git');
    expect(service.takeDialogRequest()).toEqual({ programId: 'git' });
    expect(service.takeDialogRequest()).toBeNull();
  });

  it('is a request for the whole dialog when no program is named', () => {
    const service = build();
    service.requestDialog(null);
    expect(service.takeDialogRequest()).toEqual({ programId: null });
  });

  it('keeps the latest of two requests', () => {
    const service = build();
    service.requestDialog('git');
    service.requestDialog('sh');
    expect(service.takeDialogRequest()).toEqual({ programId: 'sh' });
  });
});

describe('the handlers', () => {
  function wire() {
    const service = build();
    const requestOpen = vi.fn();
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon: () => undefined,
      broadcastChanged: () => undefined,
      requestOpen,
      browse: async () => null,
      homeDirectory: () => '/home',
    });
    return { service, handlers, requestOpen };
  }

  it('registers a handler a Preferences window takes its request with', () => {
    const { handlers } = wire();
    expect(handlers.has('throng:externalPrograms:takeOpen')).toBe(true);
  });

  it('open stores the request, asks main to route it, and takeOpen hands it over once', async () => {
    const { handlers, requestOpen } = wire();
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 }, 'git');
    expect(requestOpen).toHaveBeenCalledWith('git');
    expect(await handlers.get('throng:externalPrograms:takeOpen')?.({ sender: 1 })).toEqual({ programId: 'git' });
    expect(await handlers.get('throng:externalPrograms:takeOpen')?.({ sender: 1 })).toBeNull();
  });

  it('treats a program id the catalogue does not know as no program', async () => {
    const { handlers, requestOpen } = wire();
    await handlers.get('throng:externalPrograms:open')?.({ sender: 1 }, 'nope');
    expect(requestOpen).toHaveBeenCalledWith(null);
    expect(await handlers.get('throng:externalPrograms:takeOpen')?.({ sender: 1 })).toEqual({ programId: null });
  });
});

describe('routing to Preferences', () => {
  const fakeWindow = (destroyed = false) => {
    const send = vi.fn();
    return { send, window: { isDestroyed: () => destroyed, webContents: { isDestroyed: () => destroyed, send } } };
  };

  it('opens or focuses Preferences at External programs and tells that window, not the others', () => {
    const { send, window } = fakeWindow();
    const open = vi.fn(() => window);
    routeProgramDialogToPreferences(open, 'git');
    expect(open).toHaveBeenCalledWith('externalPrograms.paths');
    expect(send).toHaveBeenCalledWith('throng:externalPrograms:openRequested', { programId: 'git' });
  });

  it('sends nothing to a window that is gone, and does not throw', () => {
    const { send, window } = fakeWindow(true);
    expect(() => routeProgramDialogToPreferences(() => window, null)).not.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});
