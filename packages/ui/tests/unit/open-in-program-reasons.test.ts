/**
 * 082 FR-014b1 — an Open In row whose program cannot start is drawn disabled, says why in its hover text, and is
 * followed by a row that opens the setting.
 *
 * Layer: unit — the pure row builder.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FlavourOption } from '@throng/core';
import { openInRows, type OpenInOps } from '../../src/renderer/explorer/open-in-rows.js';
import { programIdsFor } from '../../src/renderer/external-programs/program-surfaces.js';

const target = { absPath: 'C:/p/a.txt', kind: 'file' as const, inProject: true, binary: false, pending: false };
const flavours: FlavourOption[] = [
  { value: 'cmd', label: 'Command Prompt', defaultShellArguments: '' },
  { value: 'pwsh', label: 'PowerShell', defaultShellArguments: '' },
];

function ops(over: Partial<OpenInOps>): OpenInOps {
  return { osExplorer: vi.fn(), osDefaultProgram: vi.fn(), flavours, openInTerminal: vi.fn(), ...over };
}

describe('Open In rows over programs that cannot start', () => {
  it('leaves every row live when every program works', () => {
    const rows = openInRows(target, ops({ programReason: () => null, showProgramSetting: vi.fn() }));
    expect(rows.every((r) => r.disabled !== true || r.label === 'Search')).toBe(true);
    expect(rows.some((r) => r.label?.startsWith('Show setting'))).toBe(false);
  });

  it('draws OS File Explorer and Open in OS Default Program disabled, with the reason, and a row to the setting', () => {
    const show = vi.fn();
    const rows = openInRows(
      target,
      ops({ programReason: (s) => (s.kind === 'osExplorer' ? 'Reveal does not work: the program is not set.' : s.kind === 'osDefaultProgram' ? 'Open does not work: the program is not set.' : null), showProgramSetting: show }),
    );
    const explorer = rows.find((r) => r.label === 'OS File Explorer')!;
    expect(explorer).toMatchObject({ disabled: true, title: 'Reveal does not work: the program is not set.' });
    expect(explorer.onClick).toBeUndefined();
    expect(rows.find((r) => r.label === 'Open in OS Default Program')).toMatchObject({ disabled: true });
    const link = rows.find((r) => r.label?.startsWith('Show setting'))!;
    link.onClick?.();
    expect(show).toHaveBeenCalled();
  });

  it('draws a terminal flavour disabled while its shell is unavailable, and the others live', () => {
    const rows = openInRows(
      target,
      ops({ programReason: (s) => (s.kind === 'flavour' && s.id === 'pwsh' ? 'PowerShell terminals cannot start: the program is not set.' : null), showProgramSetting: vi.fn() }),
    );
    const submenu = rows.find((r) => r.label === 'Terminal')!.submenu!;
    expect(submenu.find((r) => r.label === 'PowerShell')).toMatchObject({ disabled: true, title: expect.stringContaining('not set') });
    expect(submenu.find((r) => r.label === 'Command Prompt')?.disabled).not.toBe(true);
    expect(submenu.some((r) => r.label?.startsWith('Show setting'))).toBe(true);
  });
});

describe('which programs each surface needs', () => {
  it.each([
    [{ kind: 'osExplorer' as const }, 'windows', ['explorer']],
    [{ kind: 'osExplorer' as const }, 'linux', []],
    [{ kind: 'osDefaultProgram' as const }, 'windows', ['rundll32']],
    [{ kind: 'flavour' as const, id: 'zsh' }, 'macos', ['shell:zsh']],
    [{ kind: 'flavour' as const, id: 'sh' }, 'linux', ['sh']],
    [{ kind: 'flavour' as const, id: 'windows-powershell' }, 'windows', ['powershell']],
    [{ kind: 'fileDetails' as const }, 'macos', ['stat', 'id', 'dscacheutil']],
    [{ kind: 'installCommand' as const }, 'macos', ['osascript']],
    [{ kind: 'recycleBinRestore' as const }, 'windows', ['powershell']],
    [{ kind: 'ignoredFading' as const }, 'linux', ['git']],
  ])('%j on %s', (surface, os, ids) => {
    expect(programIdsFor(surface, os as 'windows')).toEqual(ids);
  });
});
