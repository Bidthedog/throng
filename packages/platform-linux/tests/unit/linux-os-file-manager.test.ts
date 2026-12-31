/**
 * #932 — reveal and the file dialogs follow the file manager the user chose, whichever program holds the D-Bus name
 * and whatever dialog the desktop prefers. A machine is described as its files, its running programs and its default;
 * what GIO itself answers is `linux-gio.contract.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import type { OsPickRequest } from '@throng/core';
import { LinuxOsFileManager } from '../../src/linux-os-file-manager.js';
import type { DbusCall, FolderApp, Gio } from '../../src/linux-gio.js';

const DOLPHIN: FolderApp = { id: 'org.kde.dolphin.desktop', executable: 'dolphin', args: '%u', terminal: false, categories: ['Qt', 'KDE', 'FileManager'] };
const NAUTILUS: FolderApp = { id: 'org.gnome.Nautilus.desktop', executable: '/usr/bin/nautilus', args: '--new-window %U', terminal: false, categories: ['GNOME', 'FileManager'] };
const THUNAR: FolderApp = { id: 'thunar.desktop', executable: 'thunar', args: '%U', terminal: false, categories: ['GTK', 'FileManager'] };
const NEMO: FolderApp = { id: 'nemo.desktop', executable: 'nemo', args: '%U', terminal: false, categories: ['GNOME', 'GTK', 'Utility', 'Core'] };
const CODE: FolderApp = { id: 'code.desktop', executable: '/usr/share/code/code', args: '%F', terminal: false, categories: ['Development', 'IDE'] };

const portalFile = (name: string, interfaces = 'org.freedesktop.impl.portal.FileChooser;org.freedesktop.impl.portal.Print'): string =>
  `[portal]\nDBusName=org.freedesktop.impl.portal.desktop.${name}\nInterfaces=${interfaces}\n`;
const PORTALS = '/usr/share/xdg-desktop-portal';
const GNOME_DESKTOP: Record<string, string> = {
  [`${PORTALS}/gnome-portals.conf`]: '[preferred]\ndefault=gnome;gtk;\norg.freedesktop.impl.portal.Secret=gnome-keyring;\n',
  [`${PORTALS}/portals/gnome.portal`]: portalFile('gnome'),
  [`${PORTALS}/portals/gtk.portal`]: portalFile('gtk'),
};
const WITH_KDE = { ...GNOME_DESKTOP, [`${PORTALS}/portals/kde.portal`]: portalFile('kde') };
const KDE_BUS = 'org.freedesktop.impl.portal.desktop.kde';

interface Machine {
  app: FolderApp | null;
  /** The program holding `org.freedesktop.FileManager1`. */
  holder?: string;
  /** The program the bus starts for that name when none is running. */
  starts?: string;
  files?: Record<string, string>;
  desktop?: string;
  answer?: readonly unknown[] | null;
  dialogCwd?: string;
  projectsKnown?: boolean;
}

function machine(m: Machine) {
  const calls: DbusCall[] = [];
  const launches: string[][] = [];
  let holder = m.holder;
  const gio: Gio = {
    defaultFolderApp: () => m.app,
    launch: (...args) => {
      launches.push(args);
      return true;
    },
    call: async (request) => {
      calls.push(request);
      if (request.method === 'StartServiceByName') {
        holder = m.starts;
        return [1];
      }
      if (request.method === 'GetConnectionUnixProcessID') {
        if (request.args?.includes('FileManager1')) return holder === undefined ? null : [100];
        return [200];
      }
      return m.answer === undefined ? [0, { uris: ['file:///work/chosen'] }] : m.answer;
    },
  };
  const manager = new LinuxOsFileManager({
    gio,
    skip: () => ({ launchDir: '', projectRoots: [], projectsKnown: m.projectsKnown ?? true }),
    find: (name) => `/usr/bin/${name}`,
    home: '/home/dev',
    env: { XDG_CURRENT_DESKTOP: m.desktop ?? 'ubuntu:GNOME' },
    readText: (path) => m.files?.[path] ?? null,
    readLink: (path) => (path === '/proc/100/exe' ? (holder ?? null) : path === '/proc/200/cwd' ? (m.dialogCwd ?? '/home/dev') : null),
  });
  return { manager, launches, calls, dialogs: () => calls.filter((c) => c.iface === 'org.freedesktop.impl.portal.FileChooser') };
}

const FOLDER: OsPickRequest = { mode: 'folder', title: 'Choose a folder', folder: '/work', parentWindow: 'x11:1a' };

describe('reveal', () => {
  it('shows the file in the default file manager when another one holds the name', async () => {
    const m = machine({ app: NAUTILUS, holder: '/usr/bin/dolphin' });
    expect(await m.manager.reveal('/work/a b.txt')).toBe(true);
    expect(m.launches).toEqual([['/usr/bin/nautilus', '--select', 'file:///work/a%20b.txt']]);
  });

  it('leaves it to the OS when the default already holds the name, even just after an update', async () => {
    const m = machine({ app: DOLPHIN, holder: '/usr/bin/dolphin (deleted)' });
    expect(await m.manager.reveal('/work/a.txt')).toBe(false);
    expect(m.launches).toEqual([]);
  });

  it('leaves it to the OS while the opened projects are not known', async () => {
    const m = machine({ app: DOLPHIN, projectsKnown: false });
    expect(await m.manager.reveal('/work/a.txt')).toBe(false);
    expect(m.launches).toEqual([]);
  });

  it('starts the default itself when no file manager is running', async () => {
    const m = machine({ app: DOLPHIN });
    expect(await m.manager.reveal('/work/a.txt')).toBe(true);
    expect(m.launches).toEqual([['/usr/bin/dolphin', '--select', 'file:///work/a.txt']]);
  });

  it('shows the folder in a default that cannot be asked to select', async () => {
    const m = machine({ app: THUNAR, starts: '/usr/bin/nautilus' });
    expect(await m.manager.reveal('/work/a.txt')).toBe(true);
    expect(m.launches).toEqual([['/usr/bin/thunar', '%U', 'file:///work']]);
  });

  it('keeps the selection for such a default when it is the one the OS would use', async () => {
    const m = machine({ app: THUNAR, starts: '/usr/bin/Thunar' });
    expect(await m.manager.reveal('/work/a.txt')).toBe(false);
  });

  it.each([['no default', null], ['an editor registered for folders', CODE]])('leaves it to the OS with %s', async (_name, app) => {
    const m = machine({ app, holder: '/usr/bin/dolphin' });
    expect(await m.manager.reveal('/work/a.txt')).toBe(false);
    expect(m.launches).toEqual([]);
  });
});

describe('the dialogs', () => {
  it('asks KDE\'s for a folder on GNOME with Dolphin as the default, and for KDE\'s own drawing of it', async () => {
    const m = machine({ app: DOLPHIN, files: WITH_KDE });
    expect(await m.manager.pick(FOLDER)).toEqual({ path: '/work/chosen' });
    const [call] = m.dialogs();
    expect(call).toMatchObject({ bus: KDE_BUS, method: 'OpenFile' });
    expect(call?.args).toContain("'directory': <true>");
    expect(call?.args).toContain("'choices': <@a(ssa(ss)s) []>");
    expect(call?.args).toContain("'current_folder': <b'/work'>");
    expect(call?.args).toContain("'x11:1a'");
    expect(call?.timeoutMs).toBeUndefined();
  });

  it('asks the same one where to save, with the name and the file types', async () => {
    const m = machine({ app: DOLPHIN, files: WITH_KDE });
    const answer = await m.manager.pick({ mode: 'save', title: 'Save as', folder: '/wörk', name: "it's.pdf", filters: [{ name: 'PDF', extensions: ['pdf'] }], parentWindow: '' });
    expect(answer).toEqual({ path: '/work/chosen' });
    const [call] = m.dialogs();
    expect(call?.method).toBe('SaveFile');
    expect(call?.args).toContain("'current_folder': <b'/w\\303\\266rk'>");
    expect(call?.args).toContain("'current_name': <'it\\'s.pdf'>");
    expect(call?.args).toContain("'filters': <@a(sa(us)) [('PDF', [(uint32 0, '*.pdf')])]>");
    expect(call?.args).not.toContain('choices');
  });

  it('asks GTK\'s for Nemo, whose entry does not say it is a file manager', async () => {
    const m = machine({ app: NEMO, files: GNOME_DESKTOP });
    expect(await m.manager.pick(FOLDER)).toEqual({ path: '/work/chosen' });
    expect(m.dialogs()[0]?.bus).toBe('org.freedesktop.impl.portal.desktop.gtk');
  });

  it('leaves it to the desktop when no matching dialog is installed', async () => {
    const m = machine({ app: DOLPHIN, files: GNOME_DESKTOP });
    expect(await m.manager.pick(FOLDER)).toBeNull();
    expect(m.dialogs()).toEqual([]);
  });

  it('leaves it to the desktop when the matching service has no file dialog', async () => {
    const files = { ...GNOME_DESKTOP, [`${PORTALS}/portals/kde.portal`]: portalFile('kde', 'org.freedesktop.impl.portal.Print') };
    expect(await machine({ app: DOLPHIN, files }).manager.pick(FOLDER)).toBeNull();
  });

  it('leaves it to the desktop when that is the dialog it shows anyway', async () => {
    const gnome = machine({ app: NAUTILUS, files: WITH_KDE });
    expect(await gnome.manager.pick(FOLDER)).toBeNull();
    expect(gnome.dialogs()).toEqual([]);
    const plasma = machine({ app: DOLPHIN, desktop: 'KDE', files: { ...WITH_KDE, [`${PORTALS}/kde-portals.conf`]: '[preferred]\ndefault=kde;\n' } });
    expect(await plasma.manager.pick(FOLDER)).toBeNull();
  });

  it('follows the default over the user\'s own portal setting, which is read before the system\'s', async () => {
    const files = { ...WITH_KDE, '/home/dev/.config/xdg-desktop-portal/gnome-portals.conf': '[preferred]\ndefault=gnome;gtk;\norg.freedesktop.impl.portal.FileChooser=kde;gnome;\n' };
    const m = machine({ app: NAUTILUS, files });
    expect(await m.manager.pick(FOLDER)).toEqual({ path: '/work/chosen' });
    expect(m.dialogs()[0]?.bus).toBe('org.freedesktop.impl.portal.desktop.gnome');
  });

  it('reports a cancelled dialog as cancelled, and does not open a second', async () => {
    expect(await machine({ app: DOLPHIN, files: WITH_KDE, answer: [1, {}] }).manager.pick(FOLDER)).toEqual({ path: null });
  });

  it.each([['did not answer', null], ['failed', [2, {}]]])('leaves it to the desktop when the dialog %s', async (_name, answer) => {
    expect(await machine({ app: DOLPHIN, files: WITH_KDE, answer }).manager.pick(FOLDER)).toBeNull();
  });

  it('takes the folder KDE\'s service runs in as no choice, unless the dialog opened there', async () => {
    const answer = [0, { uris: ['file:///home/dev'] }];
    expect(await machine({ app: DOLPHIN, files: WITH_KDE, answer }).manager.pick(FOLDER)).toEqual({ path: null });
    expect(await machine({ app: DOLPHIN, files: WITH_KDE, answer }).manager.pick({ ...FOLDER, folder: '/home/dev' })).toEqual({ path: '/home/dev' });
  });

  it('closes the dialog when the window that asked for it goes away', async () => {
    const gone = new AbortController();
    const m = machine({ app: DOLPHIN, files: WITH_KDE });
    const asked = m.manager.pick({ ...FOLDER, signal: gone.signal });
    gone.abort();
    expect(await asked).toEqual({ path: null });
    const close = m.calls.find((c) => c.method === 'Close');
    expect(close?.bus).toBe(KDE_BUS);
    expect(m.dialogs()[0]?.args).toContain(close?.path);
  });
});
