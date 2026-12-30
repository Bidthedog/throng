// Layer: contract. Which program a reveal starts, and with what arguments, is GIO's reading of a real desktop entry.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const onLinux = process.platform === 'linux' && spawnSync('dbus-run-session', ['--version']).status === 0;
const DIST = pathToFileURL(resolve(import.meta.dirname, '../../dist/linux-os-file-manager.js')).href;
const GIO = pathToFileURL(resolve(import.meta.dirname, '../../dist/linux-gio.js')).href;

interface Desktop {
  /** The default's desktop entry, below its type, name and `inode/directory`. */
  entry: (root: string) => string;
  /** Programs that record their name and arguments, as paths under the root. */
  programs: readonly string[];
  /** The search path, `$ROOT` standing for the root. The project folder is where throng is started. */
  path: string;
}

/** Each desktop has a process and a bus of its own, on which a program throng does not know holds the reveal name. */
describe.skipIf(!onLinux)('LinuxOsFileManager.reveal against real desktop entries', () => {
  let base: string;
  let count = 0;

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'throng-reveal-'));
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  function reveal(desktop: Desktop): { taken: boolean; ran: string[] | null; root: string } {
    const root = join(base, String((count += 1)));
    const project = join(root, 'project');
    const ran = join(root, 'ran');
    for (const dir of ['data/applications', 'config', 'project/src', 'programs']) mkdirSync(join(root, dir), { recursive: true });
    mkdirSync(join(root, 'run'), { mode: 0o700 });
    for (const program of desktop.programs) {
      const file = join(root, program);
      mkdirSync(resolve(file, '..'), { recursive: true });
      writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' '${program}' "$@" > '${ran}.part' && /bin/mv '${ran}.part' '${ran}'\n`);
      chmodSync(file, 0o755);
    }
    writeFileSync(join(root, 'data/applications/test-files.desktop'), `[Desktop Entry]\nType=Application\nName=Files\nMimeType=inode/directory;\n${desktop.entry(root)}\n`);
    writeFileSync(join(root, 'config/mimeapps.list'), '[Default Applications]\ninode/directory=test-files.desktop\n');
    const script = join(root, 'ask.mjs');
    writeFileSync(script, `
      import { existsSync } from 'node:fs';
      import { LinuxGio } from ${JSON.stringify(GIO)};
      import { LinuxOsFileManager } from ${JSON.stringify(DIST)};
      const gio = new LinuxGio();
      const alive = setInterval(() => {}, 1000);
      await gio.call({ bus: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', method: 'RequestName', args: "('org.freedesktop.FileManager1', uint32 0)", timeoutMs: 5000 });
      const skip = () => ({ launchDir: ${JSON.stringify(project)}, projectRoots: [${JSON.stringify(project)}] });
      const taken = await new LinuxOsFileManager({ gio, skip }).reveal(${JSON.stringify(join(project, 'src/a b.txt'))});
      const until = Date.now() + (taken ? 5000 : 300);
      while (Date.now() < until && !existsSync(${JSON.stringify(ran)})) await new Promise((done) => setTimeout(done, 20));
      console.log(JSON.stringify(taken));
      clearInterval(alive);
      process.exit(0);
    `);
    const env = {
      ...process.env,
      PATH: desktop.path.replaceAll('$ROOT', root),
      XDG_DATA_HOME: join(root, 'data'),
      XDG_DATA_DIRS: join(root, 'data'),
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_CURRENT_DESKTOP: '',
      XDG_RUNTIME_DIR: join(root, 'run'),
      GIO_USE_VFS: 'local',
    };
    const bus = ['--', '/usr/bin/env', '-C', project, `PATH=${env.PATH}`, process.execPath, script];
    const out = execFileSync('dbus-run-session', bus, { encoding: 'utf8', env: { ...env, PATH: process.env.PATH }, timeout: 20_000 });
    return {
      taken: JSON.parse(out) as boolean,
      ran: existsSync(ran) ? readFileSync(ran, 'utf8').trimEnd().split('\n') : null,
      root,
    };
  }

  const DOLPHIN = (): string => 'Exec=dolphin %u\nCategories=Qt;KDE;FileManager;';

  it.each([
    ['a relative folder', './bin'],
    ['the launch folder', ''],
    ['a folder of an opened project', '$ROOT/project/bin'],
  ])('starts the installed program when the search path names %s first', (_name, first) => {
    const r = reveal({ entry: DOLPHIN, programs: ['programs/dolphin', 'project/bin/dolphin', 'project/dolphin'], path: `${first}:$ROOT/programs` });
    expect(r).toMatchObject({ taken: true, ran: ['programs/dolphin', '--select', join(r.root, 'project/src/a b.txt')] });
  });

  it('starts nothing, and leaves it to the OS, when only a project folder has the program', () => {
    const r = reveal({ entry: DOLPHIN, programs: ['project/bin/dolphin'], path: './bin:$ROOT/project/bin:$ROOT/programs' });
    expect(r).toMatchObject({ taken: false, ran: null });
  });

  it('starts nothing, and leaves it to the OS, when the entry gives the path of a program in a project folder', () => {
    const r = reveal({ entry: (root) => `Exec="${root}/project/bin/dolphin" %u\nCategories=FileManager;`, programs: ['project/bin/dolphin'], path: '$ROOT/programs' });
    expect(r).toMatchObject({ taken: false, ran: null });
  });

  it.each([
    ['another program that starts it', () => 'Exec=launcher run --command=files org.example.Files @@u %u @@', 'launcher', ['run', '--command=files', 'org.example.Files', '@@u', '$FOLDER', '@@']],
    ['options of its own', () => 'Exec=files -title "My files" %U', 'files', ['-title', 'My files', '$FOLDER']],
    ['a quoted path', (root: string) => `Exec="${root}/programs/my files" %U`, 'my files', ['$FOLDER']],
  ] as const)('shows the folder with the whole command of an entry that has %s', (_name, exec, program, args) => {
    const r = reveal({ entry: (root) => `${exec(root)}\nCategories=FileManager;`, programs: [`programs/${program}`], path: '$ROOT/programs' });
    const folder = join(r.root, 'project/src');
    expect(r).toMatchObject({ taken: true, ran: [`programs/${program}`, ...args.map((a) => (a === '$FOLDER' ? folder : a))] });
  });

  it.each([
    ['needs a terminal', 'Exec=ranger\nTerminal=true\nCategories=ConsoleOnly;System;FileTools;FileManager'],
    ['is looked up by `env`', 'Exec=/usr/bin/env LANG=C ranger %U\nCategories=FileManager;'],
  ])('leaves a file manager that %s to the OS', (_name, entry) => {
    const r = reveal({ entry: () => entry, programs: ['programs/ranger'], path: '$ROOT/programs' });
    expect(r).toMatchObject({ taken: false, ran: null });
  });

  // As Nemo 6.4 and Caja 1.26 ship them: neither entry says it is a file manager.
  it.each([
    ['nemo', 'Exec=nemo %U\nCategories=GNOME;GTK;Utility;Core;', []],
    ['caja', 'Exec=caja --no-desktop %U', ['--no-desktop']],
  ])('knows %s as a file manager by its program', (program, entry, options) => {
    const r = reveal({ entry: () => entry, programs: [`programs/${program}`], path: '$ROOT/programs' });
    expect(r).toMatchObject({ taken: true, ran: [`programs/${program}`, ...options, join(r.root, 'project/src')] });
  });
});
