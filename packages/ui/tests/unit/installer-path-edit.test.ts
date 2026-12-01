/**
 * 082 FR-017, FR-020, SC-008 — the installer's PATH edit starts only an absolute operating-system tool, changes only
 * throng's own entry, keeps every other entry's exact text, and keeps the value's kind.
 *
 * Layer: unit — assertions over the installer script's text; nothing runs (PowerShell is not available here, and the
 * installer is compiled by a Windows-only tool).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const nsh = readFileSync(join(process.cwd(), 'packaging', 'installer.nsh'), 'utf8');
const macro = /!macro throngEditPath action[\s\S]*?!macroend/.exec(nsh)?.[0] ?? '';

describe('the PATH edit in the installer', () => {
  it('is found', () => {
    expect(macro).not.toBe('');
  });

  it('starts PowerShell from the system folder, not by name', () => {
    expect(macro).toContain('"$SYSDIR\\WindowsPowerShell\\v1.0\\powershell.exe"');
    expect(macro).not.toMatch(/Exec\s+`powershell/);
  });

  it('reads the stored text without expanding variables, so an entry naming a variable keeps following it', () => {
    expect(macro).toContain('DoNotExpandEnvironmentNames');
    expect(macro).not.toContain("GetEnvironmentVariable('Path'");
  });

  it('writes the value back as the kind it had', () => {
    expect(macro).toContain('GetValueKind');
    expect(macro).toMatch(/SetValue\('Path', .*\$\$kind\)/);
    expect(macro).not.toContain('[Environment]::SetEnvironmentVariable(');
  });

  it('keeps every entry but throng\u2019s as it was, including empty ones', () => {
    expect(macro).not.toMatch(/Where-Object \{ \$\$_ -and/);
    expect(macro).toContain("-split ';'");
    expect(macro).toContain("-join ';'");
  });

  it('adds throng\u2019s entry only when it is absent, and removes only that entry', () => {
    expect(macro).toContain("'${action}' -eq 'add'");
    expect(macro).toMatch(/-not \(\$\$_\.TrimEnd\('\\'\) -ieq/);
  });

  it('tells running programs the environment changed', () => {
    expect(macro).toContain('SendMessageTimeoutW');
  });
});
