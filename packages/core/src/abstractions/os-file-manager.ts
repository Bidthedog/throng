/**
 * IOsFileManager (Principle II, #932) — the user's own choice of file manager, where the OS lets them have one and
 * its reveal and its file dialogs do not follow it. On Linux those are three separate services that need not agree.
 *
 * Every answer has a "leave it to the OS" form, and that is the normal one: a caller that gets it does what it did
 * before this seam existed. An implementation takes a request over only when the OS would use the wrong program.
 */
export interface OsPickRequest {
  /** Choose a folder, choose an existing file, or choose where to save one. */
  readonly mode: 'folder' | 'file' | 'save';
  readonly title: string;
  /** The absolute folder the dialog opens at. */
  readonly folder?: string;
  /** The suggested file name, for `save`. */
  readonly name?: string;
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[];
  /** The window the dialog belongs to, in the display server's own notation; empty when there is none to name. */
  readonly parentWindow: string;
  /** Closes the dialog, when the window that asked for it goes away. */
  readonly signal?: AbortSignal;
}

/** `null` leaves the request to the OS dialog; otherwise the dialog was shown, and `path` is null if it was cancelled. */
export type OsPickAnswer = { readonly path: string | null } | null;

export interface IOsFileManager {
  /** Shows `path` selected in the user's file manager. False leaves it to the OS. Never rejects. */
  reveal(path: string): Promise<boolean>;
  /** Shows the file dialog that belongs to the user's file manager. Never rejects. */
  pick(request: OsPickRequest): Promise<OsPickAnswer>;
}

/** Windows and macOS, where reveal and the dialogs are one program's, and every test run. */
export class NoOsFileManager implements IOsFileManager {
  async reveal(): Promise<boolean> {
    return false;
  }

  async pick(): Promise<OsPickAnswer> {
    return null;
  }
}
