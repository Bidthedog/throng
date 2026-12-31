import { dirname, isAbsolute } from 'node:path';
import type { ExternalProgramsConfirmInput } from '@throng/ipc-contract';
import type { ExternalProgramsService } from './external-programs-service.js';

/** The slice of Electron the handlers use, passed in so the registration is testable without it. */
export interface ExternalProgramsIpcDeps {
  readonly handle: (channel: string, handler: (event: { sender: unknown }, ...args: unknown[]) => unknown) => void;
  readonly service: ExternalProgramsService;
  /** Sends the confirmed map to the background component. */
  readonly sendToDaemon: () => void;
  /**
   * Opens or focuses Preferences at External programs and pushes `throng:externalPrograms:openRequested` with `{ programId }` to
   * that window alone (`routeProgramDialogToPreferences`, FR-014ac); the old broadcast to the main window's host is gone. Formerly: the main window's host shows the dialog
   * and, when `programId` is a catalogue id on this platform, scrolls to and focuses that entry (FR-014y). Otherwise `null`.
   */
  readonly requestOpen: (programId: string | null) => void;
  /** Tells every window the programs changed. */
  readonly broadcastChanged: () => void;
  /** Asks the user for a file, starting in `startDirectory`, over the window that asked. */
  readonly browse: (sender: unknown, startDirectory: string) => Promise<string | null>;
  readonly homeDirectory: () => string;
}

/**
 * Registers `throng:externalPrograms:state` / `:confirm` / `:browse` (082 FR-014b, contracts/ipc.md). One place, bound from the
 * composition root, so the service and its channels are not assembled by hand in `main.ts` (Constitution IX).
 */
export function registerExternalProgramsIpc(deps: ExternalProgramsIpcDeps): void {
  deps.handle('throng:externalPrograms:state', async () => {
    await deps.service.prepareForDialog(); // the searches run off this thread; state() then only reads them
    return deps.service.state();
  });
  deps.handle('throng:externalPrograms:confirm', async (_event, input) => {
    await deps.service.confirm(input as ExternalProgramsConfirmInput);
    deps.sendToDaemon();
    deps.broadcastChanged();
  });
  // FR-014h: whether a typed or browsed path names a program the way FR-014d will check it; async, nothing read on this thread.
  deps.handle('throng:externalPrograms:names', async (_event, path) => (typeof path === 'string' ? deps.service.names(path) : false));
  // FR-014l: Preferences' "show the dialog again at the next start". Clears the seen record and changes no setting.
  deps.handle('throng:externalPrograms:showAgain', async () => {
    await deps.service.showAgainNextStart();
    deps.broadcastChanged(); // the button's own state follows (FR-014u)
  });
  // FR-166: the row's Reset and Revert put the flag to a stated value; no setting changes.
  deps.handle('throng:externalPrograms:setShowAtStart', async (_event, show) => {
    await deps.service.setShowAtStartup(show === true);
    deps.broadcastChanged();
  });
  // FR-014m: "I'll do this later". Stores nothing, writes no seen record, releases anything waiting on the dialog.
  deps.handle('throng:externalPrograms:later', () => {
    deps.service.later();
    deps.broadcastChanged();
  });
  // FR-014r, FR-014t, FR-014ac: any window asks for the dialog; it is shown in the Preferences window, with every program
  // listed. The request waits there until that window takes it, so a window that is still loading does not lose it.
  deps.handle('throng:externalPrograms:open', async (_event, programId) => {
    await deps.service.prepare();
    await deps.service.prepareAll();
    const id = typeof programId === 'string' && deps.service.knows(programId) ? programId : null;
    deps.service.requestDialog(id);
    deps.requestOpen(id);
  });
  deps.handle('throng:externalPrograms:takeOpen', () => deps.service.takeDialogRequest());
  deps.handle('throng:externalPrograms:browse', async (event, current) => {
    const start = typeof current === 'string' && isAbsolute(current) ? dirname(current) : deps.homeDirectory();
    return deps.browse(event.sender, start);
  });
}
