/**
 * The user's default file manager on Linux (#932). Three services answer for it, and none asks the others:
 *
 * - The default itself is the program registered for `inode/directory`. Opening a folder already follows it.
 * - Reveal goes to whichever program holds the D-Bus name `org.freedesktop.FileManager1`. Two installed file managers
 *   both offer it, and the first to start keeps it.
 * - File dialogs come from the desktop portal, which picks its dialog by desktop, not by file manager.
 *
 * So this steps in only where one of the last two would use another program than the first, and otherwise leaves the
 * request to the OS.
 */
import { existsSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path/posix';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logCaught, logExpected, NO_PROGRAMS, type DetectionSkips, type IOsFileManager, type OsPickAnswer, type OsPickRequest } from '@throng/core';
import { LinuxGio, type FolderApp, type Gio } from './linux-gio.js';
import { LinuxProgramDetection } from './linux-program-detection.js';

const BUS = { bus: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus' } as const;
const FILE_MANAGER_NAME = 'org.freedesktop.FileManager1';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';
const CHOOSER = 'org.freedesktop.impl.portal.FileChooser';
/** For the questions a bus answers at once. */
const ASK_MS = 2000;
/** The portal's `response` for a dialog that was accepted, and for one the user closed. */
const ACCEPTED = 0;
const CANCELLED = 1;

/** The portal dialog that belongs to each file manager, by its program's name. Nemo, Caja and Thunar use GTK's. */
const DIALOG_OF: Readonly<Record<string, string>> = {
  dolphin: 'kde',
  nautilus: 'gnome',
  nemo: 'gtk',
  caja: 'gtk',
  thunar: 'gtk',
  'pcmanfm-qt': 'lxqt',
};
/** How each program is told to select a file rather than open it. */
const SELECT_FLAG: Readonly<Record<string, string>> = { dolphin: '--select', nautilus: '--select' };

const programName = (executable: string): string => basename(executable).toLowerCase();
/** Linux path rules whichever OS runs this, as with `node:path/posix` above: the unit tests run on Windows too. */
const fileUrl = (path: string): string => pathToFileURL(path, { windows: false }).href;

export interface LinuxOsFileManagerDeps {
  readonly gio?: Gio;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly home?: string;
  /** A file's text, or null when it is not there. */
  readonly readText?: (path: string) => string | null;
  /** Where a link under `/proc` points, or null. */
  readonly readLink?: (path: string) => string | null;
  /** The folders no program is looked for in: the one throng was launched from, and every open project's. None is looked for until those are known. */
  readonly skip?: () => DetectionSkips;
  /** Where the program of this name is installed, or null. `folders` replaces the search path. */
  readonly find?: (name: string, skip: DetectionSkips, folders?: readonly string[]) => Promise<string | null> | string | null;
}

function textOf(path: string): string | null {
  if (!existsSync(path)) return null;
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    logCaught('linux-os-file-manager: read a portal file', error);
    return null;
  }
}

function linkOf(path: string): string | null {
  try {
    return readlinkSync(path);
  } catch (error) {
    logExpected('linux-os-file-manager: read a process link', 'the process can end first, and another user\'s is not readable', error);
    return null;
  }
}

export class LinuxOsFileManager implements IOsFileManager {
  private readonly gio: Gio;
  private readonly env: Readonly<Record<string, string | undefined>>;
  private readonly home: string;
  private readonly readText: (path: string) => string | null;
  private readonly readLink: (path: string) => string | null;
  private readonly find: (name: string, folders?: readonly string[]) => Promise<string | null> | string | null;
  private requests = 0;

  constructor(deps: LinuxOsFileManagerDeps = {}) {
    this.gio = deps.gio ?? new LinuxGio();
    this.env = deps.env ?? process.env;
    this.home = deps.home ?? homedir();
    this.readText = deps.readText ?? textOf;
    this.readLink = deps.readLink ?? linkOf;
    const skip = deps.skip ?? (() => NO_PROGRAMS.searchSkips());
    const find = deps.find ?? ((searchName, skipped, searchPath) => new LinuxProgramDetection({ env: this.env, searchPath }).detectAsync({ searchName, candidates: [] }, skipped));
    this.find = (name, folders) => {
      const skipped = skip();
      return skipped.projectsKnown === false ? null : find(name, skipped, folders);
    };
  }

  async reveal(path: string): Promise<boolean> {
    try {
      const app = this.defaultFileManager();
      if (app === null) return false;
      const program = await this.programOf(app);
      if (program === null) return false;
      const name = programName(program);
      const flag = SELECT_FLAG[name];
      // Which terminal to open it in is a question the desktop has no one answer to, and `env` would look the file manager
      // up in every folder of the search path itself.
      if (flag === undefined && (app.terminal || name === 'env')) return false;
      let holder = await this.holder();
      if (holder === null && flag === undefined) {
        // Reveal would start one of the installed programs; see which, rather than guess.
        await this.gio.call({ ...BUS, method: 'StartServiceByName', args: `(${text(FILE_MANAGER_NAME)}, uint32 0)`, timeoutMs: ASK_MS });
        holder = await this.holder();
      }
      if (holder === name) return false;
      if (flag !== undefined) return this.gio.launch(program, flag, fileUrl(path));
      // No known way to ask this program for a selection, so its folder is shown by the program the user chose, started with
      // the entry's own arguments: the program can be one that starts the file manager, as `flatpak run` does.
      return holder !== null && this.gio.launch(program, app.args, fileUrl(dirname(path)));
    } catch (error) {
      logCaught('linux-os-file-manager: reveal in the default file manager', error);
      return false;
    }
  }

  async pick(request: OsPickRequest): Promise<OsPickAnswer> {
    try {
      const app = this.defaultFileManager();
      const wanted = app === null ? undefined : DIALOG_OF[programName(app.executable)];
      if (wanted === undefined) return null;
      const bus = this.dialogBus(wanted);
      if (bus === null || this.desktopShows(wanted)) return null;
      return await this.ask(bus, wanted, request);
    } catch (error) {
      logCaught('linux-os-file-manager: show the default file manager\'s dialog', error);
      return null;
    }
  }

  /**
   * The registered default, if it is a file manager: an editor can register itself for folders too. Nemo's and Caja's own
   * entries do not say they are one, so a program throng knows is taken by its name.
   */
  private defaultFileManager(): FolderApp | null {
    const app = this.gio.defaultFolderApp();
    if (app === null) return null;
    return app.categories.includes('FileManager') || Object.hasOwn(DIALOG_OF, programName(app.executable)) ? app : null;
  }

  /**
   * The absolute path of the program to start. Its desktop entry usually has only a name, which GIO would look up in
   * every folder of the search path, an opened project's included. An entry that gives a path is held to the same folders.
   */
  private async programOf(app: FolderApp): Promise<string | null> {
    if (isAbsolute(app.executable)) return this.find(basename(app.executable), [dirname(app.executable)]);
    return app.executable.includes('/') ? null : this.find(app.executable);
  }

  /** The program that would answer a reveal now, or null when none is running. */
  private async holder(): Promise<string | null> {
    const pid = await this.pidOf(FILE_MANAGER_NAME);
    const executable = pid === null ? null : this.readLink(`/proc/${pid}/exe`);
    // An updated program's link reads "… (deleted)" until it restarts.
    return executable === null ? null : programName(executable.replace(/ \(deleted\)$/, ''));
  }

  private async pidOf(name: string): Promise<number | null> {
    const reply = await this.gio.call({ ...BUS, method: 'GetConnectionUnixProcessID', args: `(${text(name)},)`, timeoutMs: ASK_MS });
    return typeof reply?.[0] === 'number' ? reply[0] : null;
  }

  private dataDirs(): string[] {
    const own = this.env.XDG_DATA_HOME || join(this.home, '.local/share');
    return [own, ...(this.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')].filter((d) => d.startsWith('/'));
  }

  /** The D-Bus name of an installed dialog, from the file its package registers it with. */
  private dialogBus(dialog: string): string | null {
    for (const dir of this.dataDirs()) {
      const file = this.readText(join(dir, 'xdg-desktop-portal/portals', `${dialog}.portal`));
      if (file === null) continue;
      if (!(valueOf(file, 'Interfaces') ?? '').split(';').includes(CHOOSER)) return null;
      return valueOf(file, 'DBusName');
    }
    return null;
  }

  private desktops(): string[] {
    return (this.env.XDG_CURRENT_DESKTOP ?? '').toLowerCase().split(':').filter((d) => /^[\w-]+$/.test(d));
  }

  /**
   * Whether the portal would show this dialog anyway, read the way it reads its own settings: the first file found,
   * the user's before the system's and the desktop's before the general one.
   */
  private desktopShows(dialog: string): boolean {
    // Outside Plasma, KDE's service hands a folder request to the desktop's toolkit; see `ask`.
    if (dialog === 'kde' && !this.desktops().includes('kde')) return false;
    const dirs = [
      this.env.XDG_CONFIG_HOME || join(this.home, '.config'),
      ...(this.env.XDG_CONFIG_DIRS || '/etc/xdg').split(':'),
      '/etc',
      ...this.dataDirs(),
    ];
    const names = [...this.desktops().map((d) => `${d}-portals.conf`), 'portals.conf'];
    for (const dir of dirs) {
      for (const name of names) {
        const file = this.readText(join(dir, 'xdg-desktop-portal', name));
        if (file === null) continue;
        const listed = (valueOf(file, CHOOSER) ?? valueOf(file, 'default') ?? '').split(';').map((d) => d.trim());
        return listed.find((d) => d !== '' && this.dialogBus(d) !== null) === dialog;
      }
    }
    return false;
  }

  private async ask(bus: string, dialog: string, request: OsPickRequest): Promise<OsPickAnswer> {
    if (request.signal?.aborted) return { path: null };
    this.requests += 1;
    const handle = `${PORTAL_PATH}/request/throng/${process.pid}_${this.requests}`;
    const options = ["'modal': <true>"];
    if (request.mode === 'folder') options.push("'directory': <true>");
    // An empty list of extra controls. It is what makes KDE's service draw its own folder dialog: without it the
    // request goes to the toolkit's, which on GNOME is GTK's.
    if (request.mode === 'folder' && dialog === 'kde') options.push("'choices': <@a(ssa(ss)s) []>");
    if (request.folder !== undefined) options.push(`'current_folder': <${bytes(request.folder)}>`);
    if (request.name !== undefined) options.push(`'current_name': <${text(request.name)}>`);
    if (request.filters !== undefined && request.filters.length > 0) {
      const filters = request.filters.map((f) => `(${text(f.name)}, [${f.extensions.map((e) => `(uint32 0, ${text(`*.${e}`)})`).join(', ')}])`);
      options.push(`'filters': <@a(sa(us)) [${filters.join(', ')}]>`);
    }
    const close = (): void => {
      void this.gio
        .call({ bus, path: handle, iface: 'org.freedesktop.impl.portal.Request', method: 'Close', timeoutMs: ASK_MS })
        .catch((error: unknown) => logCaught('linux-os-file-manager: close a dialog', error));
    };
    request.signal?.addEventListener('abort', close, { once: true });
    try {
      const reply = await this.gio.call({
        bus,
        path: PORTAL_PATH,
        iface: CHOOSER,
        method: request.mode === 'save' ? 'SaveFile' : 'OpenFile',
        args: `(objectpath ${text(handle)}, 'throng', ${text(request.parentWindow)}, ${text(request.title)}, {${options.join(', ')}})`,
      });
      if (request.signal?.aborted) return { path: null };
      const [response, results] = (reply ?? []) as [number?, { uris?: unknown[] }?];
      if (response === CANCELLED) return { path: null };
      const uri = results?.uris?.[0];
      if (response !== ACCEPTED || typeof uri !== 'string') return null;
      if (!uri.startsWith('file:')) return { path: null };
      const path = fileURLToPath(uri, { windows: false });
      return { path: await this.confirmed(path, bus, dialog, request) };
    } finally {
      request.signal?.removeEventListener('abort', close);
    }
  }

  /**
   * KDE's folder dialog, accepted with Enter before anything is selected, answers with the folder its own service runs
   * in: the user's home, whatever folder it is showing. That is a folder nobody chose, so it counts as no choice. It
   * is the right answer only where the dialog opened there.
   */
  private async confirmed(path: string, bus: string, dialog: string, request: OsPickRequest): Promise<string | null> {
    if (dialog !== 'kde' || request.mode !== 'folder' || path === request.folder) return path;
    const pid = await this.pidOf(bus);
    return pid !== null && this.readLink(`/proc/${pid}/cwd`) === path ? null : path;
  }
}

/** One key's value in a desktop-style settings file. Every file read here has its keys in a single group. */
function valueOf(file: string, key: string): string | null {
  for (const line of file.split('\n')) {
    const at = line.indexOf('=');
    if (at > 0 && line.slice(0, at).trim() === key) return line.slice(at + 1).trim();
  }
  return null;
}

/** A GVariant string. */
function text(value: string): string {
  let out = '';
  for (const c of value) {
    const code = c.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += c === '\\' || c === "'" ? `\\${c}` : c;
  }
  return `'${out}'`;
}

/** A path as a GVariant byte string, every byte outside plain ASCII as its octal escape. */
function bytes(value: string): string {
  let out = '';
  for (const byte of Buffer.from(value, 'utf8')) {
    const plain = byte >= 0x20 && byte < 0x7f && byte !== 0x27 && byte !== 0x5c;
    out += plain ? String.fromCharCode(byte) : `\\${byte.toString(8).padStart(3, '0')}`;
  }
  return `b'${out}'`;
}
