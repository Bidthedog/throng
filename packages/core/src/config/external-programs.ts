/**
 * The external programs throng starts, and the pure rules around their stored paths (082 FR-014 to FR-016,
 * Principle X "external programs are the user's to confirm"). Zero OS and DOM access: detection and existence checks
 * are injected.
 *
 * A path is stored in `externalPrograms.paths` by program id. A key holding an absolute path is confirmed and set; a
 * key holding `""` is confirmed and not set; a key holding `false` is denied (FR-014j); an absent key is unconfirmed.
 */

/** What is stored for a program: a path, `""` for not set, `false` for denied. */
export type StoredProgramPath = string | false;

/** The dialog's groups, in the order they are shown (FR-014g). */
export const PROGRAM_GROUPS = ['terminals', 'vcs', 'files', 'fonts', 'system'] as const;
export type ProgramGroup = (typeof PROGRAM_GROUPS)[number];

/** The header each group shows. */
export const PROGRAM_GROUP_NAMES: Readonly<Record<ProgramGroup, string>> = {
  terminals: 'Terminals',
  vcs: 'Version control',
  files: 'Files and folders',
  fonts: 'Fonts',
  system: 'System',
};

export type ProgramPlatform = 'win32' | 'linux' | 'darwin';

export interface ExternalProgram {
  /** `git`, `reg`, … for a helper, or `shell:<flavourId>` for a built-in terminal flavour. */
  readonly id: string;
  /** The entry appears in the dialog and the editor only on these platforms. */
  readonly platforms: readonly ProgramPlatform[];
  /** What throng uses it for, in words for the user. */
  readonly purpose: string;
  /** What does not work while it is not set or missing. */
  readonly withoutIt: string;
  /**
   * Absolute system locations tried first, in order. `%Name%` is replaced from the environment by the detector, so
   * `%SystemRoot%\System32\reg.exe` names the system folder wherever Windows is installed.
   */
  readonly candidates: readonly string[];
  /** The file name looked up in absolute search-path entries (a Windows detector adds the executable extensions). */
  readonly searchName: string;
  /** A shell's name as the Flavour dropdown shows it. */
  readonly label?: string;
  /** The group the dialog lists it under (FR-014g). */
  readonly group: ProgramGroup;
  /** The terminal flavour this program starts, when it is one (a shell, or a helper merged with its terminal, FR-014v). */
  readonly flavourId?: string;
}

export type ProgramResolution =
  | { readonly kind: 'ok'; readonly path: string }
  | { readonly kind: 'notSet'; readonly id: string }
  | { readonly kind: 'missing'; readonly id: string; readonly path: string }
  /** The user denied it (FR-014j): nothing starts it, nothing detects it, and no notice is raised for it. */
  | { readonly kind: 'denied'; readonly id: string };

/** Looks for a program without running it. The folders to skip are the launch folder and every opened project. */
export interface ProgramDetection {
  detect(entry: ExternalProgram, skip: { readonly launchDir: string; readonly projectRoots: readonly string[] }): string | null;
  /** The same search without blocking the thread that asks (082 FR-014a, Constitution XII): UI main uses this one. */
  detectAsync?(entry: ExternalProgram, skip: { readonly launchDir: string; readonly projectRoots: readonly string[] }): Promise<string | null>;
  /** Whether a skipped folder has yet to answer. The thread that asked it is held until then, and holds the process's end. */
  hasUnansweredFolder?(): boolean;
}

const WIN = ['win32'] as const;
const MAC = ['darwin'] as const;
const LINUX = ['linux'] as const;
const SYS32 = '%SystemRoot%\\System32\\';
const POSIX_PLATFORMS: readonly ProgramPlatform[] = ['linux', 'darwin'];

/** A helper entry that is also a terminal's program: one file, one entry, one path and one denial (FR-014v). */
function merged(entry: ExternalProgram, flavourId: string, label: string): ExternalProgram {
  return { ...entry, flavourId, label };
}

const HELPER_GROUPS: Readonly<Record<string, ProgramGroup>> = {
  git: 'vcs',
  xcodeSelect: 'vcs',
  explorer: 'files',
  rundll32: 'files',
  stat: 'files',
  id: 'files',
  dscacheutil: 'files',
  getfacl: 'files',
  setfacl: 'files',
  ls: 'files',
  mount: 'files',
  fcList: 'fonts',
  reg: 'system',
  powershell: 'terminals', // merged with the terminal of the same file (FR-014v)
  taskkill: 'system',
  osascript: 'system',
  sh: 'terminals',
};

function helper(
  id: string,
  platforms: readonly ProgramPlatform[],
  purpose: string,
  withoutIt: string,
  candidates: readonly string[],
  searchName: string,
): ExternalProgram {
  return { id, platforms, purpose, withoutIt, candidates, searchName, group: HELPER_GROUPS[id] ?? 'system' };
}

const HELPERS: readonly ExternalProgram[] = [
  helper('git', ['win32', 'linux', 'darwin'], 'Asks which files a project ignores, so the explorer can dim them.', 'the explorer does not dim ignored files.',
    ['%ProgramFiles%\\Git\\cmd\\git.exe', '%ProgramFiles(x86)%\\Git\\cmd\\git.exe', '/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'], 'git'),
  helper('xcodeSelect', MAC, 'Checks that the command line developer tools are installed before git runs.', 'the explorer does not dim ignored files.', ['/usr/bin/xcode-select'], 'xcode-select'),
  helper('reg', WIN, 'Reads the registry to find installed shells such as Git Bash.', 'shells installed outside the standard folders are not found.', [`${SYS32}reg.exe`], 'reg'),
  // One file, one entry (FR-014v): Windows PowerShell terminals and the helper work both start powershell.exe.
  merged(
    helper(
      'powershell',
      WIN,
      'Runs Windows PowerShell terminals, lists installed fonts, starts de-elevated terminals and restores items from the Recycle Bin.',
      'Windows PowerShell terminals cannot start, and the font list, de-elevated terminals and Recycle Bin restore do not work.',
      [`${SYS32}WindowsPowerShell\\v1.0\\powershell.exe`],
      'powershell',
    ),
    'windows-powershell',
    'Windows PowerShell',
  ),
  helper('taskkill', WIN, 'Ends a process tree when you end a terminal or a process.', 'ending a terminal or process may leave child processes running.', [`${SYS32}taskkill.exe`], 'taskkill'),
  helper('explorer', WIN, 'Reveals items in File Explorer.', 'revealing an item in File Explorer does not work.', ['%SystemRoot%\\explorer.exe', `${SYS32}explorer.exe`], 'explorer'),
  helper('rundll32', WIN, 'Opens a file the way the operating system opens it.', 'opening a file in the operating system\'s default program does not work.', [`${SYS32}rundll32.exe`], 'rundll32'),
  helper('osascript', MAC, 'Installs the throng command and shows system prompts.', 'installing the throng command does not work.', ['/usr/bin/osascript'], 'osascript'),
  helper('fcList', LINUX, 'Lists installed fonts.', 'the font picker lists no installed fonts.', ['/usr/bin/fc-list', '/bin/fc-list'], 'fc-list'),
  helper('mount', MAC, 'Lists mounted volumes.', 'volumes are not listed.', ['/sbin/mount'], 'mount'),
  helper('stat', MAC, 'Reads file details such as owner and size.', 'file details are not shown.', ['/usr/bin/stat'], 'stat'),
  helper('id', MAC, 'Looks up your account and groups.', 'file access details are not shown.', ['/usr/bin/id'], 'id'),
  helper('dscacheutil', MAC, 'Looks up account names for file owners.', 'file owners are shown by number.', ['/usr/bin/dscacheutil'], 'dscacheutil'),
  // One file, one entry (FR-014v): POSIX sh terminals and the restart from the update prompt both start sh.
  merged(
    helper('sh', POSIX_PLATFORMS, 'Runs POSIX sh terminals and restarts throng from its update prompt.', 'POSIX sh terminals cannot start, and restarting after an update does not work.', ['/bin/sh', '/usr/bin/sh'], 'sh'),
    'sh',
    'POSIX sh',
  ),
  helper('getfacl', LINUX, 'Reads a file\'s access list so a save can keep it.', 'saves write into the existing file instead of replacing it.', ['/usr/bin/getfacl', '/bin/getfacl'], 'getfacl'),
  helper('ls', MAC, 'Reads a file\'s access entries so a save can keep them.', 'saves write into the existing file instead of replacing it.', ['/bin/ls'], 'ls'),
  helper('setfacl', LINUX, 'Puts a file\'s access list back on it after a save.', 'saves write into the existing file instead of replacing it.', ['/usr/bin/setfacl', '/bin/setfacl'], 'setfacl'),
];

/**
 * The ids two terminals share with a helper that starts the same file (FR-014v): one entry, one path and one denial cover
 * both uses.
 */
const MERGED_TERMINALS: Readonly<Record<string, string>> = { 'windows-powershell': 'powershell', sh: 'sh' };

/** The id a built-in terminal flavour's program is stored under: `shell:<flavourId>`, or the helper's id where the two merge. */
export function shellProgramId(flavourId: string): string {
  return MERGED_TERMINALS[flavourId] ?? `shell:${flavourId}`;
}

/** Keys an earlier build stored for the two merged terminals, and what they are now. Read, never written (FR-014v). */
export const LEGACY_PROGRAM_IDS: Readonly<Record<string, string>> = { 'shell:windows-powershell': 'powershell', 'shell:sh': 'sh' };

function shell(id: string, label: string, platforms: readonly ProgramPlatform[], candidates: readonly string[], searchName: string): ExternalProgram {
  return {
    id: shellProgramId(id),
    flavourId: id,
    platforms,
    purpose: `Runs ${label} terminals.`,
    withoutIt: `${label} terminals cannot start.`,
    candidates,
    searchName,
    label,
    group: 'terminals',
  };
}

const POSIX = ['linux', 'darwin'] as const;

const SHELLS: readonly ExternalProgram[] = [
  shell('pwsh', 'PowerShell', ['win32', 'linux', 'darwin'], ['%ProgramFiles%\\PowerShell\\7\\pwsh.exe', '/usr/bin/pwsh', '/opt/homebrew/bin/pwsh', '/usr/local/bin/pwsh'], 'pwsh'),
  shell('cmd', 'Command Prompt', WIN, [`${SYS32}cmd.exe`], 'cmd'),
  shell('git-bash', 'Git Bash', WIN, ['%ProgramFiles%\\Git\\bin\\bash.exe', '%ProgramFiles(x86)%\\Git\\bin\\bash.exe'], 'bash'),
  shell('bash', 'Bash', POSIX, ['/bin/bash', '/usr/bin/bash', '/opt/homebrew/bin/bash', '/usr/local/bin/bash'], 'bash'),
  shell('zsh', 'Zsh', POSIX, ['/bin/zsh', '/usr/bin/zsh', '/opt/homebrew/bin/zsh', '/usr/local/bin/zsh'], 'zsh'),
  shell('fish', 'fish', POSIX, ['/usr/bin/fish', '/opt/homebrew/bin/fish', '/usr/local/bin/fish'], 'fish'),
  shell('dash', 'Dash', POSIX, ['/bin/dash', '/usr/bin/dash'], 'dash'),
  shell('ksh', 'KornShell', POSIX, ['/bin/ksh', '/usr/bin/ksh', '/usr/bin/ksh93', '/usr/bin/mksh'], 'ksh'),
  shell('tcsh', 'tcsh', POSIX, ['/bin/tcsh', '/usr/bin/tcsh', '/bin/csh', '/usr/bin/csh'], 'tcsh'),
  shell('nu', 'Nushell', POSIX, ['/usr/bin/nu', '/opt/homebrew/bin/nu', '/usr/local/bin/nu'], 'nu'),
];

/** Every program throng may start, helpers first, then one entry per built-in flavour. */
export const EXTERNAL_PROGRAMS: readonly ExternalProgram[] = [...HELPERS, ...SHELLS];

/** The catalogue's platform name for a host OS name (`windows`, `linux`, `macos`). */
export function programPlatformOf(osName: 'windows' | 'linux' | 'macos'): ProgramPlatform {
  return osName === 'windows' ? 'win32' : osName === 'macos' ? 'darwin' : 'linux';
}

export function programsForPlatform(os: ProgramPlatform): readonly ExternalProgram[] {
  return EXTERNAL_PROGRAMS.filter((p) => p.platforms.includes(os));
}

/**
 * The map a resolver reads: each denied id is `false` whatever path it keeps (FR-014q), so it resolves as denied and is
 * never started, detected or reported. The stored settings keep the path.
 */
export function effectiveProgramPaths(settings: {
  readonly paths: Readonly<Record<string, string>>;
  readonly denied: readonly string[];
}): Record<string, StoredProgramPath> {
  const out: Record<string, StoredProgramPath> = { ...settings.paths };
  for (const id of settings.denied) out[id] = false;
  return out;
}

export function programById(id: string): ExternalProgram | undefined {
  return EXTERNAL_PROGRAMS.find((p) => p.id === id);
}

/** A Windows drive path, a UNC path or a POSIX path. A bare name, a `.`-relative path or `C:name` is not absolute. */
export function isAbsoluteProgramPath(path: string): boolean {
  if (path.trim() !== path || path.length === 0) return false;
  return /^[A-Za-z]:[\\/]/.test(path) || /^\\\\[^\\/]+[\\/]/.test(path) || path.startsWith('/');
}

/**
 * The stored path for `id`, checked. Never looks anywhere else: a missing key or an empty path is `notSet`, and a path
 * that is relative or names nothing is `missing`.
 */
export function resolveProgram(
  id: string,
  paths: Readonly<Record<string, StoredProgramPath>>,
  exists: (absPath: string) => boolean,
): ProgramResolution {
  const stored = Object.prototype.hasOwnProperty.call(paths, id) ? paths[id] : undefined;
  if (stored === false) return { kind: 'denied', id };
  if (stored === undefined || stored === '') return { kind: 'notSet', id };
  if (!isAbsoluteProgramPath(stored) || !exists(stored)) return { kind: 'missing', id, path: stored };
  return { kind: 'ok', path: stored };
}

const normalDir = (dir: string, caseInsensitive: boolean): string => {
  const slashed = dir.replace(/\\/g, '/').replace(/\/+$/, '');
  return caseInsensitive ? slashed.toLowerCase() : slashed;
};

/**
 * The folders of a search path that detection may look in (FR-014a): absolute entries only, never the folder throng was
 * launched from, an opened project, or anything inside one. `delimiter` is the OS's (`;` on Windows).
 */
export function absoluteSearchDirs(
  searchPath: string,
  delimiter: string,
  skip: { readonly launchDir: string; readonly projectRoots: readonly string[] },
): string[] {
  const caseInsensitive = delimiter === ';';
  const skipped = [skip.launchDir, ...skip.projectRoots].filter((d) => d !== '').map((d) => normalDir(d, caseInsensitive));
  return searchPath.split(delimiter).filter((dir) => {
    if (!isAbsoluteProgramPath(dir)) return false;
    const here = normalDir(dir, caseInsensitive);
    return !skipped.some((s) => here === s || here.startsWith(`${s}/`));
  });
}

/** What a detected shell list becomes once the user has confirmed the programs (FR-014, FR-014b1). */
export interface ConfirmableShell {
  id: string;
  label: string;
  file: string;
  defaultArgs: string[];
}

/**
 * The shells that may start: those with a confirmed, non-empty, absolute `shell:<id>` path, started from that path
 * (which the user may have changed), detected or not. A shell with no key or an empty path is not offered.
 */
export function confirmedShells<T extends ConfirmableShell>(
  detected: readonly T[],
  paths: Readonly<Record<string, StoredProgramPath>>,
  os: ProgramPlatform,
): ConfirmableShell[] {
  const byId = new Map(detected.map((d) => [d.id, d]));
  const out: ConfirmableShell[] = [];
  for (const entry of programsForPlatform(os)) {
    if (entry.flavourId === undefined) continue;
    const id = entry.flavourId;
    const stored = Object.prototype.hasOwnProperty.call(paths, entry.id) ? paths[entry.id] : undefined;
    if (stored === undefined || stored === false || stored === '' || !isAbsoluteProgramPath(stored)) continue;
    const seen = byId.get(id);
    out.push({ id, label: seen?.label ?? entry.label ?? id, file: stored, defaultArgs: seen ? [...seen.defaultArgs] : [] });
  }
  // A detected order is the user's order of preference (the login shell first): keep it where it still applies.
  const order = new Map(detected.map((d, i) => [d.id, i]));
  return out.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
}

/**
 * The ids the first-start dialog lists (FR-014b, FR-014b2): those with no key, and those stored empty only because
 * nothing was found when the user confirmed. A path the user set or cleared is never listed.
 */
export function programToConfirm(
  ids: readonly string[],
  paths: Readonly<Record<string, string>>,
  autoEmpty: readonly string[],
): string[] {
  return ids.filter((id) => {
    if (!Object.prototype.hasOwnProperty.call(paths, id)) return true;
    return paths[id] === '' && autoEmpty.includes(id);
  });
}

export interface ExternalProgramsSeed {
  readonly paths: Record<string, string>;
  readonly autoEmpty: string[];
}

/**
 * 082 FR-014b3 — what a settings file must hold for the first-start dialog never to open: a path, or an explicit empty
 * one, for every program the platform lists. The path is `detect`'s answer, `""` where it finds nothing. Shared by the
 * E2E harness and the installer verification harness, each supplying its own detection.
 */
export function externalProgramsSeed(os: ProgramPlatform, detect: (entry: ExternalProgram) => string | null): ExternalProgramsSeed {
  const paths: Record<string, string> = {};
  for (const program of programsForPlatform(os)) paths[program.id] = detect(program) ?? '';
  return { paths, autoEmpty: [] };
}

/**
 * `settings` with the seed merged in: a path already there is kept, and so are its `autoEmpty` and `denied`. Pure: the
 * caller reads and writes the file.
 */
export function mergeExternalProgramsSeed(
  settings: Readonly<Record<string, unknown>>,
  os: ProgramPlatform,
  detect: (entry: ExternalProgram) => string | null,
): Record<string, unknown> {
  const existing = (settings['externalPrograms'] ?? {}) as { paths?: Record<string, string>; autoEmpty?: string[]; denied?: string[] };
  const seed = externalProgramsSeed(os, detect);
  return {
    ...settings,
    externalPrograms: {
      paths: { ...seed.paths, ...(existing.paths ?? {}) },
      autoEmpty: existing.autoEmpty ?? seed.autoEmpty,
      denied: existing.denied ?? [],
    },
  };
}
