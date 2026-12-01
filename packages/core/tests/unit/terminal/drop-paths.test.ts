/**
 * 082 FR-048 to FR-051, SC-021 — a drop onto a terminal reaches the shell as one literal argument per dropped item, whatever
 * its name holds; a name no form can carry refuses the whole drop; ordinary names keep 024 FR-005's form; and a drop is a
 * bracketed paste when the program has enabled one, followed by the one-place cursor step.
 *
 * Layer: unit — pure text over each shell flavour's own quoting.
 */
import { describe, expect, it } from 'vitest';
import { dropInsertion, dropShellOf, formatDroppedPathsFor, type DropShell } from '../../../src/terminal/drop-paths.js';

const text = (paths: string[], shell: DropShell): string => {
  const result = formatDroppedPathsFor(paths, shell);
  if (!result.ok) throw new Error(`refused ${result.name}`);
  return result.text;
};

describe('which quoting a flavour takes', () => {
  it.each([
    ['windows-powershell', 'powershell'],
    ['pwsh', 'powershell'],
    ['cmd', 'cmd'],
    ['bash', 'posix'],
    ['zsh', 'posix'],
    ['git-bash', 'posix'],
    ['wsl-ubuntu', 'posix'],
    ['fish', 'posix'],
    ['', 'posix'],
  ])('%s takes %s', (flavour, shell) => {
    expect(dropShellOf(flavour)).toBe(shell);
  });
});

describe('ordinary names keep 024 FR-005\u2019s form', () => {
  it.each(['posix', 'powershell', 'cmd'] as const)('bare when there is no whitespace, on %s', (shell) => {
    expect(text(['/home/u/app.ts'], shell)).toBe('/home/u/app.ts');
    expect(text(['D:/src/\u00e9t\u00e9.ts'], shell)).toBe('D:/src/\u00e9t\u00e9.ts');
  });

  it.each(['posix', 'powershell', 'cmd'] as const)('double-quoted when it holds whitespace, on %s', (shell) => {
    expect(text(['/home/u/two words.txt'], shell)).toBe('"/home/u/two words.txt"');
  });

  it('joins several names with a space, each in its own form', () => {
    expect(text(['/a.ts', '/b c.ts', '/d.ts'], 'posix')).toBe('/a.ts "/b c.ts" /d.ts');
  });
});

describe('a name 024\u2019s form cannot carry takes the flavour\u2019s own quoting', () => {
  it.each([
    ['a;b', "'a;b'"],
    ['a&b', "'a&b'"],
    ['a|b', "'a|b'"],
    ['$(whoami)', "'$(whoami)'"],
    ['`id`', "'`id`'"],
    ['a$HOME b', "'a$HOME b'"],
    ["it's", "'it'\\''s'"],
    ['a"b', "'a\"b'"],
    ['a\\b', "'a\\b'"],
    ['a!b c', "'a!b c'"],
  ])('posix: %s', (name, expected) => {
    expect(text([name], 'posix')).toBe(expected);
  });

  it.each([
    ['a;b', "'a;b'"],
    ['a&b', "'a&b'"],
    ['$x', "'$x'"],
    ['`x`', "'`x`'"],
    ["it's", "'it''s'"],
    ['a$b c', "'a$b c'"],
    ['\u2018quoted\u2019', "'\u2018\u2018quoted\u2019\u2019'"],
    ['say \u201chi\u201d now', "'say \u201chi\u201d now'"],
    ['a,b', "'a,b'"],
  ])('powershell: %s', (name, expected) => {
    expect(text([name], 'powershell')).toBe(expected);
  });

  it.each([
    ['a&b', '"a&b"'],
    ['a|b', '"a|b"'],
    ['a^b', '"a^b"'],
    ['a(b)', '"a(b)"'],
    ['a,b', '"a,b"'],
    ['a=b', '"a=b"'],
  ])('cmd: %s', (name, expected) => {
    expect(text([name], 'cmd')).toBe(expected);
  });
});

describe('a name no form can carry refuses the whole drop', () => {
  it.each(['posix', 'powershell', 'cmd'] as const)('a line break in a name, on %s', (shell) => {
    expect(formatDroppedPathsFor(['/ok.txt', '/bad\nname.txt'], shell)).toEqual({ ok: false, name: '/bad\nname.txt' });
    expect(formatDroppedPathsFor(['/bad\rname'], shell)).toMatchObject({ ok: false });
  });

  it('an escape or other control character in a name', () => {
    expect(formatDroppedPathsFor(['/a\u001b[31mb'], 'posix')).toMatchObject({ ok: false });
    expect(formatDroppedPathsFor(['/a\u007fb'], 'powershell')).toMatchObject({ ok: false });
  });

  it('a percent sign in a cmd name, which cmd expands inside quotes too', () => {
    expect(formatDroppedPathsFor(['C:/100%.txt'], 'cmd')).toEqual({ ok: false, name: 'C:/100%.txt' });
    expect(text(['/100%.txt'], 'posix')).toBe('/100%.txt');
  });

  it('names the first name that cannot be carried', () => {
    expect(formatDroppedPathsFor(['/a', '/b\nc', '/d\ne'], 'posix')).toEqual({ ok: false, name: '/b\nc' });
  });
});

describe('the insertion', () => {
  it('is the text, a space, and one step left, when the program has not enabled bracketed paste', () => {
    expect(dropInsertion(['/a.ts'], 'posix', false)).toEqual({ ok: true, text: '/a.ts \u001b[D' });
  });

  it('is one bracketed paste followed by the step, when it has', () => {
    const result = dropInsertion(['/a b.ts'], 'posix', true);
    expect(result).toEqual({ ok: true, text: '\u001b[200~"/a b.ts"\u001b[201~ \u001b[D' });
  });

  it('refuses without producing any text', () => {
    expect(dropInsertion(['/bad\nname'], 'posix', true)).toEqual({ ok: false, name: '/bad\nname' });
  });

  it('inserts nothing for no items', () => {
    expect(dropInsertion([], 'posix', false)).toEqual({ ok: true, text: '' });
  });
});
