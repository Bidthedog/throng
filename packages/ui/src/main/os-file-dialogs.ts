/**
 * Every folder, file and save dialog throng opens (#932): the one that belongs to the user's file manager where the OS
 * would show another program's, and Electron's otherwise. It keeps Electron's own option and answer shapes, so a
 * caller says what it wants once.
 */
import { statSync } from 'node:fs';
import { basename, dirname, isAbsolute } from 'node:path';
import { logExpected, type IOsFileManager, type OsPickRequest } from '@throng/core';

/** What a dialog needs of the window it belongs to. */
export interface DialogOwner {
  getNativeWindowHandle(): Buffer;
  once(event: 'closed', listener: () => void): unknown;
  removeListener(event: 'closed', listener: () => void): unknown;
}

export interface FileDialogOptions {
  readonly properties?: readonly string[];
  readonly defaultPath?: string;
  readonly filters?: readonly { name: string; extensions: string[] }[];
}

type OpenAnswer = { canceled: boolean; filePaths: string[] };
type SaveAnswer = { canceled: boolean; filePath?: string };

export interface ElectronFileDialogs<Owner extends DialogOwner> {
  open(owner: Owner | undefined, options: FileDialogOptions): Promise<OpenAnswer>;
  save(owner: Owner | undefined, options: FileDialogOptions): Promise<SaveAnswer>;
}

export interface OsFileDialogsDeps<Owner extends DialogOwner> {
  readonly electron: ElectronFileDialogs<Owner>;
  readonly fileManager: IOsFileManager;
  /** Whether throng's windows are X11 ones, whose handle names them to another program. Wayland's does not. */
  readonly windowsAreX11: boolean;
  readonly isFolder?: (path: string) => boolean;
}

function isFolderOnDisk(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
  } catch (error) {
    logExpected('os-file-dialogs: stat the starting path', 'it can be in a folder the user may not search, or too long to exist; the dialog opens anyway', error);
    return false;
  }
}

export class OsFileDialogs<Owner extends DialogOwner> {
  constructor(private readonly deps: OsFileDialogsDeps<Owner>) {}

  async open(owner: Owner | undefined, options: FileDialogOptions): Promise<OpenAnswer> {
    const folder = options.properties?.includes('openDirectory') === true;
    const answer = await this.ask(owner, options, folder ? 'folder' : 'file', folder ? 'Choose a folder' : 'Choose a file');
    if (answer === null) return this.deps.electron.open(owner, options);
    return answer.path === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [answer.path] };
  }

  async save(owner: Owner | undefined, options: FileDialogOptions): Promise<SaveAnswer> {
    const answer = await this.ask(owner, options, 'save', 'Save as');
    if (answer === null) return this.deps.electron.save(owner, options);
    return answer.path === null ? { canceled: true } : { canceled: false, filePath: answer.path };
  }

  private async ask(owner: Owner | undefined, options: FileDialogOptions, mode: OsPickRequest['mode'], title: string) {
    const gone = new AbortController();
    const onClosed = (): void => gone.abort();
    owner?.once('closed', onClosed);
    try {
      return await this.deps.fileManager.pick({
        mode,
        title,
        ...this.startAt(options.defaultPath),
        ...(options.filters === undefined ? {} : { filters: options.filters }),
        parentWindow: owner !== undefined && this.deps.windowsAreX11 ? `x11:${owner.getNativeWindowHandle().readUInt32LE(0).toString(16)}` : '',
        signal: gone.signal,
      });
    } finally {
      owner?.removeListener('closed', onClosed);
    }
  }

  /** Electron takes one path for both: a folder to open at, a file to suggest there, or a bare file name. */
  private startAt(path: string | undefined): Pick<OsPickRequest, 'folder' | 'name'> {
    if (path === undefined || path === '') return {};
    if (!isAbsolute(path)) return { name: path };
    if ((this.deps.isFolder ?? isFolderOnDisk)(path)) return { folder: path };
    return { folder: dirname(path), name: basename(path) };
  }
}
