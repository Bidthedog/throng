/**
 * 083 slice 2 hand-test feedback (the maintainer, 2026-12-07): in PowerShell on Linux, Ctrl+Left and Ctrl+Right did
 * not move by word and Ctrl+Backspace did not delete one. PSReadLine runs in its Emacs edit mode off Windows, which
 * leaves those chords unbound (Ctrl+Backspace deletes one character). throng gives every PowerShell the Windows edit
 * mode's word keys at startup, where the user has bound nothing else. Not Ctrl+Home / Ctrl+End: the Windows edit mode
 * deletes input on them, which the maintainer did not want carried to Linux and macOS.
 *
 * Proven against a real pwsh 7 on a pty while writing this: before, Ctrl+Backspace after `alpha beta` left `alpha bet`;
 * after, it left `alpha `. Ctrl+Left put the next character before `beta`.
 */
import { describe, expect, it } from 'vitest';
import { POWERSHELL_KEYS, resolveLaunchSpec, resolveShellKeys } from '@throng/core';

describe('the PowerShell key statement', () => {
  it('binds the Windows edit mode’s word keys', () => {
    for (const [chord, fn] of [
      ['Ctrl+LeftArrow', 'BackwardWord'],
      ['Ctrl+RightArrow', 'NextWord'],
      ['Ctrl+Backspace', 'BackwardKillWord'],
      ['Ctrl+Delete', 'KillWord'],
    ]) {
      expect(POWERSHELL_KEYS).toContain(`@('${chord}','${fn}')`);
    }
  });

  it('leaves Ctrl+Home and Ctrl+End alone: no input is deleted on them where PowerShell does not already', () => {
    expect(POWERSHELL_KEYS).not.toContain('Ctrl+Home');
    expect(POWERSHELL_KEYS).not.toContain('Ctrl+End');
  });

  it('leaves a chord the user bound alone: it binds only an unbound chord, or the stock one-character delete', () => {
    expect(POWERSHELL_KEYS).toContain("if (-not $__h -or $__h.Function -eq 'BackwardDeleteChar')");
  });

  it('does nothing where PSReadLine is not loaded', () => {
    expect(POWERSHELL_KEYS.startsWith('if (Get-Command Set-PSReadLineKeyHandler -ErrorAction SilentlyContinue)')).toBe(true);
  });

  it('survives argv: no double quote and no control character', () => {
    expect(POWERSHELL_KEYS).not.toContain('"');
    expect([...POWERSHELL_KEYS].some((c) => c.charCodeAt(0) < 0x20)).toBe(false);
  });

  it('goes to both PowerShells and to no other shell', () => {
    expect(resolveShellKeys('pwsh')).toBe(POWERSHELL_KEYS);
    expect(resolveShellKeys('windows-powershell')).toBe(POWERSHELL_KEYS);
    for (const id of ['bash', 'zsh', 'fish', 'cmd', 'git-bash']) expect(resolveShellKeys(id)).toBeUndefined();
  });
});

describe('composed into the launch', () => {
  const PWSH = { id: 'pwsh', file: '/usr/bin/pwsh', args: ['-NoLogo'], commandRecipe: ['-NoExit', '-Command', '{command}'] as readonly string[] };

  it('runs after shell integration and before the Startup Command', () => {
    const spec = resolveLaunchSpec({ ...PWSH, shellIntegration: 'INTEGRATION', shellKeys: POWERSHELL_KEYS }, '', '/proj', 'npm run dev');
    const command = spec.args[spec.args.length - 1]!;
    expect(command.indexOf('INTEGRATION')).toBeLessThan(command.indexOf(POWERSHELL_KEYS));
    expect(command.indexOf(POWERSHELL_KEYS)).toBeLessThan(command.indexOf('npm run dev'));
  });

  it('runs with shell integration off, so the keys do not depend on that setting', () => {
    const spec = resolveLaunchSpec({ ...PWSH, shellKeys: POWERSHELL_KEYS }, '', '/proj');
    expect(spec.args).toEqual(['-NoLogo', '-NoExit', '-Command', POWERSHELL_KEYS]);
  });
});
