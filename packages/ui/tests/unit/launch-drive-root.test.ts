/**
 * 082 FR-024, FR-025, SC-010 — a launch argument naming a drive root resolves to that root whatever quoting the file
 * manager or shell applied to its trailing separator, and the registered command passes the folder on intact.
 *
 * Layer: unit — argument parsing and the registered command strings; the OS's own command-line splitting is modelled by the
 * `splitLikeWindows` helper below, which implements the documented rule for a backslash before a quote.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseLaunchFolder, transformMsiProject } from '@throng/core';
import { WindowsFileManagerRegistration, type RegistryPort } from '@throng/platform-windows';

const WIN_CWD = 'C:\\Users\\u\\work';
const launch = (arg: string): string | null => parseLaunchFolder(['C:\\throng.exe', arg], WIN_CWD, true);

describe('a drive root as the launch argument', () => {
  it.each([
    ['D:\\', 'the plain root'],
    ['D:/', 'with a forward slash'],
    ['D:', 'with no separator'],
    ['d:\\', 'a lower-case drive'],
    ['D:"', 'the quote left where the separator escaped it'],
    ['D:\\"', 'a separator and a stray quote'],
    ['D:\\\\', 'a doubled separator'],
    ['D:\\.', 'a dot after the separator'],
    ['D:\\\\.', 'the separator doubled before a dot'],
    ['D:" --no-sandbox', 'the quote that swallowed the rest of the line'],
  ])('resolves %j (%s) to the root', (arg) => {
    expect(launch(arg)).toBe(`${arg[0]!}:\\`);
  });

  it('leaves an ordinary folder as it was given, and a UNC share', () => {
    expect(launch('D:\\work\\app')).toBe('D:\\work\\app');
    expect(launch('\\\\server\\share')).toBe('\\\\server\\share');
  });

  it('drops a trailing separator-dot from a folder, which names the same folder', () => {
    expect(launch('D:\\work\\app\\.')).toBe('D:\\work\\app');
  });

  it('still resolves a single dot against the launching shell', () => {
    expect(launch('.')).toBe(WIN_CWD);
  });
});

/** The argument splitting the C runtime and CommandLineToArgvW apply: backslashes before a quote escape it. */
function splitLikeWindows(commandLine: string): string[] {
  const args: string[] = [];
  let current = '';
  let inQuotes = false;
  let started = false;
  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i]!;
    if (ch === '\\') {
      let n = 0;
      while (commandLine[i] === '\\') {
        n += 1;
        i += 1;
      }
      if (commandLine[i] === '"') {
        current += '\\'.repeat(Math.floor(n / 2));
        if (n % 2 === 1) {
          current += '"';
          i += 0;
        } else {
          inQuotes = !inQuotes;
        }
        started = true;
        continue;
      }
      current += '\\'.repeat(n);
      i -= 1;
      started = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      started = true;
      continue;
    }
    if (/\s/.test(ch) && !inQuotes) {
      if (started) args.push(current);
      current = '';
      started = false;
      continue;
    }
    current += ch;
    started = true;
  }
  if (started) args.push(current);
  return args;
}

const substitute = (command: string, folder: string): string => command.replace(/%V/g, folder);

describe('the registered command', () => {
  const registered = async (): Promise<string[]> => {
    const keys = new Map<string, string>();
    const registry: RegistryPort = {
      exists: async (key) => keys.has(key),
      setDefault: async (key, value) => void keys.set(key, value),
      deleteTree: async () => undefined,
    };
    await new WindowsFileManagerRegistration(registry, 'C:\\Program Files\\throng\\throng.exe', true).setEnabled(true);
    return [...keys].filter(([key]) => key.endsWith('\\command')).map(([, value]) => value);
  };

  it('hands a drive root to throng as that root', async () => {
    for (const command of await registered()) {
      const argv = splitLikeWindows(substitute(command, 'D:\\'));
      expect(launch(argv[1]!)).toBe('D:\\');
    }
  });

  it('hands an ordinary folder, with spaces, to throng unchanged', async () => {
    for (const command of await registered()) {
      const argv = splitLikeWindows(substitute(command, 'D:\\My Work\\app'));
      expect(launch(argv[1]!)).toBe('D:\\My Work\\app');
    }
  });

  it('is the same form in the installer script and the MSI project', () => {
    const nsis = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../../packaging/installer.nsh'), 'utf8');
    const fixture = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../core/tests/unit/fixtures/msi-template-output.wxs'), 'utf8');
    const msi = transformMsiProject(fixture);
    expect(nsis).toContain('"%V\\."');
    expect(msi).toContain('&quot;%V\\.&quot;');
  });
});
