/**
 * 082 FR-018, SC-006 — no product code or installer script starts a program from a place the user did not confirm.
 *
 * A start is `spawn`, `execFile`, `execFileSync`, `spawnSync`, `execSync`, `fork` or the repo's `execFileOffLoop`, and in
 * the installer `nsExec` and `ExecWait`. The program a start names must be the throng binary (`process.execPath`, the
 * bundled runtime), a result of the resolver (`resolved.path`), or a program the caller was handed. A bare name or a
 * literal path is a fault: it is looked up in the folder throng was launched from, or fixed where the user cannot say.
 *
 * Layer: unit — a scan of source text; nothing runs.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { transformMsiProject } from '@throng/core';

const ROOT = join(process.cwd());
const START_NAMES = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'fork', 'execFileOffLoop'];
/** `const run = promisify(execFile)` makes `run(...)` a start too. */
const PROMISIFIED = /const\s+(\w+)\s*=\s*promisify\(\s*(?:execFile|spawn)\s*\)/g;
const startCall = (aliases: readonly string[]): RegExp =>
  new RegExp(`((?:^|[^.\\w$])(?:${[...START_NAMES, ...aliases].join('|')})|this\\.exec|this\\.gio\\.launch)\\(\\s*([^,)\\n]+)`, 'g');
const PROGRAM_OK = /^(process\.execPath|execPath|nodeExe|resolved\.path|this\.resolved\.path)$/;

/**
 * The starts that name something other than a resolver result, each with the reason it is allowed.
 * - `entry`: main.ts forks throng's own resource collector script on the throng runtime.
 * - `file` in main.ts: the restart's `spawnDetached`, which only ever receives the confirmed `sh` path that
 *   restart-installed-copy.ts resolves (its own test pins that a missing or unset `sh` starts nothing).
 * - `program` in linux-os-file-manager.ts: the user's default file manager, by the absolute path its `programOf` finds
 *   outside the launch folder and every opened project (linux-reveal.contract.test.ts pins that).
 */
const NAMED_EXCEPTIONS: readonly { file: string; program: string }[] = [
  { file: 'packages/ui/src/main/main.ts', program: 'entry' },
  { file: 'packages/ui/src/main/main.ts', program: 'file' },
  { file: 'packages/platform-linux/src/linux-os-file-manager.ts', program: 'program' },
];

/**
 * Files whose start takes the program from their caller. Each is a thin wrapper, and the callers are scanned.
 * A pty host starts the shell the launch spec names; the spec's file comes from a confirmed `shell:<id>` path.
 */
const CALLER_SUPPLIED = new Set([
  'packages/platform-node/src/off-loop-exec.ts',
  'packages/ui/src/main/resource-monitor-host.ts',
]);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'tests') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|cts|mts)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function uncommented(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/.*$/gm, '$1');
}

export function productStarts(): { file: string; line: number; program: string }[] {
  const found: { file: string; line: number; program: string }[] = [];
  for (const pkg of readdirSync(join(ROOT, 'packages'))) {
    const src = join(ROOT, 'packages', pkg, 'src');
    try {
      statSync(src);
    } catch {
      continue;
    }
    for (const file of sourceFiles(src)) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      if (CALLER_SUPPLIED.has(rel)) continue;
      const text = uncommented(readFileSync(file, 'utf8'));
      const aliases = [...text.matchAll(PROMISIFIED)].map((a) => a[1] ?? '');
      for (const m of text.matchAll(startCall(aliases))) {
        const program = (m[2] ?? '').trim();
        // `child_process`'s own names only: a method such as `this.spawn()` or a declaration is not a start.
        const before = text.slice(0, m.index + (/^[^.\w$]/.test(m[1] ?? '') ? 1 : 0));
        // A typed parameter (`spawn(file: string, …)` in a host's interface) declares a start rather than making one.
        const declared = /(function|private|public|protected|async)\s+$/.test(before) || /^\w+\??:/.test(program);
        if (declared) continue;
        found.push({ file: rel, line: before.split('\n').length, program });
      }
    }
  }
  return found;
}

describe('every program throng starts comes from a confirmed path', () => {
  it('names the throng binary or a resolver result in every product start', () => {
    const faults = productStarts().filter(
      (s) => !PROGRAM_OK.test(s.program) && !NAMED_EXCEPTIONS.some((e) => e.file === s.file && e.program === s.program),
    );
    expect(faults.map((f) => `${f.file}:${f.line} starts ${f.program}`)).toEqual([]);
  });

  it('finds the starts it is guarding, so a changed pattern cannot pass it by finding none', () => {
    expect(productStarts().length).toBeGreaterThan(8);
  });

  it('looks a program up through an injected resolver, never an ambient one (constitution IX)', () => {
    const ambient: string[] = [];
    for (const pkg of readdirSync(join(ROOT, 'packages'))) {
      const src = join(ROOT, 'packages', pkg, 'src');
      try {
        statSync(src);
      } catch {
        continue;
      }
      for (const file of sourceFiles(src)) {
        const text = uncommented(readFileSync(file, 'utf8'));
        if (/\b(?:installProgramPaths|resolveExternalProgram|requireExternalProgram|installDetectionSkips|detectionSkips)\b/.test(text)) {
          ambient.push(relative(ROOT, file).replace(/\\/g, '/'));
        }
      }
    }
    expect(ambient).toEqual([]);
  });
});

describe('the installer starts only its own payload and absolute operating system tools', () => {
  const nsh = uncommented(readFileSync(join(ROOT, 'packaging', 'installer.nsh'), 'utf8').replace(/^\s*;.*$/gm, ''));
  const starts = [...nsh.matchAll(/(nsExec::\w+|ExecWait|Exec|ExecShell)\s+([`'"])([\s\S]*?)\2\s*$/gm)].map((m) => ({
    kind: m[1] ?? '',
    command: m[3] ?? '',
  }));

  it('finds the starts it is guarding', () => {
    expect(starts.length).toBeGreaterThan(0);
  });

  it.each(starts.map((s) => [s.command.slice(0, 60), s.command]))('%s begins at an absolute location', (_label, command) => {
    const first = command.replace(/^\\?"/, '').trimStart();
    expect(first).toMatch(/^\$(SYSDIR|WINDIR|INSTDIR|PLUGINSDIR)\\/);
  });
});

describe('the generated MSI starts only the system folder or the install folder (082 FR-018)', () => {
  const wxs = readFileSync(join(ROOT, 'packages', 'core', 'tests', 'unit', 'fixtures', 'msi-template-output.wxs'), 'utf8');
  const commandsOf = (text: string): string[] =>
    [...text.matchAll(/<CustomAction\b[^>]*\bExeCommand="([^"]*)"/g)].map((m) => (m[1] ?? '').replace(/&quot;/g, '"')).filter((c) => c !== '');
  const SAFE = /^\[(WindowsFolder|SystemFolder|System64Folder|APPLICATIONFOLDER|ProgramFilesFolder|ProgramFiles64Folder)\]/;
  const programOf = (command: string): string => /^"([^"]+)"/.exec(command)?.[1] ?? '';
  const commands = commandsOf(transformMsiProject(wxs));

  it('finds the commands it is guarding', () => {
    expect(commands.length).toBeGreaterThan(1);
  });

  it.each(commands.map((c) => [c.slice(0, 70), c]))('%s begins at the system or install folder', (_label, command) => {
    expect(programOf(command ?? '')).toMatch(SAFE);
    expect(programOf(command ?? '')).not.toMatch(/\.\./);
  });

  it('would catch a command that starts a bare name or a folder the user can write to', () => {
    const bad = commandsOf('<CustomAction Id="x" ExeCommand="&quot;[TempFolder]evil.exe&quot;"/><CustomAction Id="y" ExeCommand="evil.exe"/>');
    expect(bad.map((c) => SAFE.test(programOf(c)))).toEqual([false, false]);
  });
});
