/**
 * 082 FR-003, FR-003a, FR-004 — would the operating system run this item, or pass it to a program that runs its
 * content, when asked to open it?
 *
 * One pure function over three facts the platform seam supplies (`ExecutableProbe`): the item's name, whether it is a
 * folder with its mode bits, and its first four bytes. The tables below are fixed and ship with throng, so the answer
 * is the same on every machine: it never consults the file associations installed on this one.
 *
 * Windows decides by name alone, from the machine's list of command extensions (passed in, read once at start-up) and
 * a shipped high-risk list that survives a trimmed list. Linux and macOS count any execute bit, a binary or script
 * header, and the launcher types. A macro document counts nowhere.
 *
 * This file is the one place in `links/` that names extensions, as `known-extensions.ts` is; the guard
 * (`links-no-os-names.test.ts`) exempts it by name for that reason and for no other.
 */
export type ExecutablePlatform = 'windows' | 'linux' | 'macos';

export interface ExecutableRule {
  readonly platform: ExecutablePlatform;
  /** Windows only: the machine's command extensions, each with its dot. Absent, the shipped default applies. */
  readonly commandExtensions?: readonly string[];
}

/** What `ExecutableProbe.probe` reports, with the item's name. */
export interface ExecutableFacts {
  readonly name: string;
  readonly isDirectory: boolean;
  readonly mode: number;
  /** The first four bytes of a file's content; zeroes or shorter for a folder or an unreadable file. */
  readonly header: Uint8Array;
}

/** What the OS ships as its command extensions, used when the machine supplies none. */
export const WINDOWS_DEFAULT_COMMAND_EXTENSIONS: readonly string[] = ['.com', '.exe', '.bat', '.cmd', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msc'];

/** Types Windows launches, or hands to a program that runs their content, whatever the command list says. */
export const WINDOWS_HIGH_RISK_EXTENSIONS: readonly string[] = [
  '.lnk',
  '.url',
  '.msi',
  '.msp',
  '.chm',
  '.hta',
  '.jar',
  '.appref-ms',
  '.application',
  '.settingcontent-ms',
  '.scr',
  '.pif',
  '.cpl',
  '.msc',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.ps1',
  '.reg',
  '.inf',
  '.appx',
  '.msix',
  '.appxbundle',
  '.msixbundle',
  '.appinstaller',
];

/** Launcher types on Linux and macOS, run by the desktop whatever their mode. */
const LAUNCHER_EXTENSIONS: readonly string[] = ['.command', '.terminal', '.desktop'];

/** A folder the OS launches as a program (macOS). */
const BUNDLE_EXTENSION = '.app';

/** ELF, then Mach-O in both widths and both byte orders, then a universal binary. */
const BINARY_MAGICS: readonly (readonly number[])[] = [
  [0x7f, 0x45, 0x4c, 0x46],
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xca, 0xfe, 0xba, 0xbe],
];

const EXECUTE_BITS = 0o111;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 || dot === name.length - 1 ? '' : name.slice(dot).toLowerCase();
}

function startsWith(header: Uint8Array, magic: readonly number[]): boolean {
  return header.length >= magic.length && magic.every((byte, i) => header[i] === byte);
}

/** An application bundle: a folder the OS launches as a program. Only macOS has them. */
export function isApplicationBundle(facts: ExecutableFacts, rule: ExecutableRule): boolean {
  return rule.platform === 'macos' && facts.isDirectory && extensionOf(facts.name) === BUNDLE_EXTENSION;
}

/** A file the OS runs, or passes to a program that runs its content, when asked to open it. A folder never is. */
export function isExecutableItem(facts: ExecutableFacts, rule: ExecutableRule): boolean {
  if (facts.isDirectory) return false;
  const extension = extensionOf(facts.name);
  if (rule.platform === 'windows') {
    const commands = (rule.commandExtensions ?? WINDOWS_DEFAULT_COMMAND_EXTENSIONS).map((e) => e.toLowerCase());
    return commands.includes(extension) || WINDOWS_HIGH_RISK_EXTENSIONS.includes(extension);
  }
  if ((facts.mode & EXECUTE_BITS) !== 0) return true;
  if (LAUNCHER_EXTENSIONS.includes(extension)) return true;
  return startsWith(facts.header, [0x23, 0x21]) || BINARY_MAGICS.some((magic) => startsWith(facts.header, magic));
}
