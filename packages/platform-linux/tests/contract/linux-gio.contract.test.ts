// Layer: contract. Whether the native calls are declared correctly, and answer, only shows against real GIO and a real bus.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const onLinux = process.platform === 'linux' && spawnSync('dbus-run-session', ['--version']).status === 0;
const PACKAGE = resolve(import.meta.dirname, '../..');

/** GIO reads its environment once a process, so each question is asked in a process of its own, on a bus of its own. */
describe.skipIf(!onLinux)('LinuxGio on a private bus (#932)', () => {
  let root: string;
  let answer: Record<string, unknown>;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'throng-gio-'));
    const apps = join(root, 'data/applications');
    mkdirSync(apps, { recursive: true });
    mkdirSync(join(root, 'config'));
    mkdirSync(join(root, 'run'), { mode: 0o700 });
    const program = join(root, "file's manager");
    writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' "$@" > '${join(root, 'launched')}'\n`);
    chmodSync(program, 0o755);
    writeFileSync(join(apps, 'test-files.desktop'), '[Desktop Entry]\nType=Application\nName=Files\nExec=/bin/true %U\nCategories=GTK;FileManager;\nMimeType=inode/directory;\n');
    writeFileSync(join(root, 'config/mimeapps.list'), '[Default Applications]\ninode/directory=test-files.desktop\n');
    const script = join(root, 'ask.mjs');
    writeFileSync(script, `
      import { LinuxGio } from ${JSON.stringify(pathToFileURL(join(PACKAGE, 'dist/linux-gio.js')).href)};
      const gio = new LinuxGio();
      const bus = { bus: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', timeoutMs: 5000 };
      const alive = setInterval(() => {}, 1000);
      const [owner, pid, missing, names] = await Promise.all([
        gio.call({ ...bus, method: 'GetNameOwner', args: "('org.freedesktop.DBus',)" }),
        gio.call({ ...bus, method: 'GetConnectionUnixProcessID', args: "('org.freedesktop.DBus',)" }),
        gio.call({ ...bus, method: 'GetNameOwner', args: "('no.such.name',)" }),
        gio.call({ ...bus, method: 'GetConnectionCredentials', args: "('org.freedesktop.DBus',)" }),
      ]);
      const launched = gio.launch(${JSON.stringify(program)}, '--select', 'file:///a%20b');
      console.log(JSON.stringify({ app: gio.defaultFolderApp(), owner, pid, missing, names, launched }));
      clearInterval(alive);
    `);
    const env = { ...process.env, XDG_DATA_HOME: join(root, 'data'), XDG_CONFIG_HOME: join(root, 'config'), XDG_CURRENT_DESKTOP: '', XDG_RUNTIME_DIR: join(root, 'run'), GIO_USE_VFS: 'local' };
    answer = JSON.parse(execFileSync('dbus-run-session', ['--', process.execPath, script], { encoding: 'utf8', env, timeout: 20_000 })) as Record<string, unknown>;
  }, 25_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('reads the program registered for folders', () => {
    expect(answer.app).toEqual({ id: 'test-files.desktop', executable: '/bin/true', args: '%U', terminal: false, categories: ['GTK', 'FileManager'] });
  });

  it('answers calls made side by side with their own replies, and a failed one with null', () => {
    expect(answer.owner).toEqual(['org.freedesktop.DBus']);
    expect(answer.pid).toEqual([expect.any(Number)]);
    expect(answer.missing).toBeNull();
    expect(answer.names).toEqual([expect.objectContaining({ ProcessID: expect.any(Number) })]);
  });

  it('starts a program whose path needs quoting, with the flag and the file as separate arguments (GIO passes a local file as its path)', async () => {
    expect(answer.launched).toBe(true);
    await expect.poll(() => existsSync(join(root, 'launched')) && readFileSync(join(root, 'launched'), 'utf8'), { timeout: 5000 }).toBe('--select\n/a b\n');
  });
});
