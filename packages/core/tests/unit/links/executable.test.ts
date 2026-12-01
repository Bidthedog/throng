import { describe, expect, it } from 'vitest';
import {
  WINDOWS_DEFAULT_COMMAND_EXTENSIONS,
  WINDOWS_HIGH_RISK_EXTENSIONS,
  isApplicationBundle,
  isExecutableItem,
  type ExecutableFacts,
  type ExecutableRule,
} from '../../../src/links/executable.js';

/**
 * 082 FR-003, FR-003a, FR-004 — what the operating system would run when asked to open an item, from its name, its
 * stat summary and its first four bytes, over fixed tables the same on every machine.
 *
 * Layer: unit — a pure function over plain values.
 */
const NONE = new Uint8Array([0, 0, 0, 0]);
const windows: ExecutableRule = { platform: 'windows', commandExtensions: WINDOWS_DEFAULT_COMMAND_EXTENSIONS };
const linux: ExecutableRule = { platform: 'linux' };
const macos: ExecutableRule = { platform: 'macos' };

function file(name: string, mode = 0o644, header: Uint8Array = NONE): ExecutableFacts {
  return { name, isDirectory: false, mode, header };
}

describe('Windows (FR-003a)', () => {
  it.each(['run.exe', 'RUN.EXE', 'a.bat', 'a.cmd', 'a.com', 'a.vbs', 'a.js', 'a.msc'])('counts %s from the command list', (name) => {
    expect(isExecutableItem(file(name), windows)).toBe(true);
  });

  it.each([...WINDOWS_HIGH_RISK_EXTENSIONS])('counts the shipped high-risk %s even when the list was trimmed', (ext) => {
    expect(isExecutableItem(file(`a${ext}`), { platform: 'windows', commandExtensions: ['.exe'] })).toBe(true);
  });

  // 082 T283: app packages install and launch code.
  it.each(['a.appx', 'a.msix', 'a.appxbundle', 'a.msixbundle', 'a.appinstaller', 'A.MSIX'])('counts the app package %s when the list was trimmed', (name) => {
    expect(isExecutableItem(file(name), { platform: 'windows', commandExtensions: ['.exe'] })).toBe(true);
  });

  it('counts an extension the machine added to its list', () => {
    expect(isExecutableItem(file('a.zzz'), { platform: 'windows', commandExtensions: ['.zzz'] })).toBe(true);
  });

  it('falls back to the shipped list when the machine supplies none', () => {
    expect(isExecutableItem(file('a.exe'), { platform: 'windows' })).toBe(true);
  });

  it.each(['notes.txt', 'report.docm', 'sheet.xlsm', 'deck.pptm', 'readme', 'photo.png'])('does not count %s (macro documents are not executable)', (name) => {
    expect(isExecutableItem(file(name), windows)).toBe(false);
  });

  it('ignores a mode bit and a binary header: the name decides', () => {
    expect(isExecutableItem(file('data.bin', 0o755, new Uint8Array([0x7f, 0x45, 0x4c, 0x46])), windows)).toBe(false);
  });

  it('never counts a folder', () => {
    expect(isExecutableItem({ name: 'tools.exe', isDirectory: true, mode: 0o755, header: NONE }, windows)).toBe(false);
  });
});

describe.each([
  ['Linux', linux],
  ['macOS', macos],
] as const)('%s (FR-003a)', (_label, rule) => {
  it('counts a file with any execute bit, whatever it is named', () => {
    expect(isExecutableItem(file('tool', 0o744), rule)).toBe(true);
    expect(isExecutableItem(file('notes.txt', 0o010), rule)).toBe(true);
    expect(isExecutableItem(file('notes.txt', 0o001), rule)).toBe(true);
  });

  it('counts a binary header on a file with no execute bit', () => {
    for (const header of [
      [0x7f, 0x45, 0x4c, 0x46],
      [0xfe, 0xed, 0xfa, 0xce],
      [0xfe, 0xed, 0xfa, 0xcf],
      [0xce, 0xfa, 0xed, 0xfe],
      [0xcf, 0xfa, 0xed, 0xfe],
      [0xca, 0xfe, 0xba, 0xbe],
      [0x23, 0x21, 0x2f, 0x62],
    ]) {
      expect(isExecutableItem(file('blob', 0o644, new Uint8Array(header)), rule), header.join(',')).toBe(true);
    }
  });

  it.each(['go.command', 'go.terminal', 'app.desktop', 'GO.COMMAND'])('counts the launcher type %s', (name) => {
    expect(isExecutableItem(file(name), rule)).toBe(true);
  });

  it('does not count a plain document, a macro document or a script with no execute bit', () => {
    for (const name of ['notes.txt', 'report.docm', 'run.sh', 'a.py', 'run.exe']) {
      expect(isExecutableItem(file(name), rule), name).toBe(false);
    }
  });

  it('does not count a file whose header is shorter or different', () => {
    expect(isExecutableItem(file('a', 0o644, new Uint8Array([0x7f, 0x45])), rule)).toBe(false);
    expect(isExecutableItem(file('a', 0o644, new Uint8Array([0x23, 0x20, 0x2f, 0x62])), rule)).toBe(false);
  });

  it('does not count a folder, whatever its mode', () => {
    expect(isExecutableItem({ name: 'bin', isDirectory: true, mode: 0o755, header: NONE }, rule)).toBe(false);
  });
});

describe('application bundles (FR-004)', () => {
  const dir = (name: string): ExecutableFacts => ({ name, isDirectory: true, mode: 0o755, header: NONE });

  it('counts a folder with the bundle suffix on macOS, in any case', () => {
    expect(isApplicationBundle(dir('Tool.app'), macos)).toBe(true);
    expect(isApplicationBundle(dir('Tool.APP'), macos)).toBe(true);
  });

  it('does not count an ordinary folder, a file with the suffix, or a bundle suffix elsewhere', () => {
    expect(isApplicationBundle(dir('Tools'), macos)).toBe(false);
    expect(isApplicationBundle(file('Tool.app'), macos)).toBe(false);
    expect(isApplicationBundle(dir('Tool.app'), linux)).toBe(false);
    expect(isApplicationBundle(dir('Tool.app'), windows)).toBe(false);
  });
});
