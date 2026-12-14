import { describe, expect, it, vi } from 'vitest';
import { ElectronShellIntegration, type ElectronShellLike } from '../../src/main/electron-shell-integration.js';

/**
 * 082 FR-004 — File Explorer's Open in OS Explorer on an application bundle reveals it selected in its parent. Opening
 * the folder would launch the program.
 *
 * Layer: unit — the shell seam over a fake Electron shell; every route that shows a folder ends in `openFolder`.
 */
function fakeShell() {
  const calls: string[] = [];
  const shell: ElectronShellLike = {
    showItemInFolder: (p) => void calls.push(`reveal:${p}`),
    openPath: vi.fn(async (p: string) => {
      calls.push(`open:${p}`);
      return '';
    }),
    openExternal: async () => undefined,
  };
  return { shell, calls };
}

describe('Open in OS Explorer on an application bundle (FR-004)', () => {
  it('reveals a bundle selected, and opens nothing', async () => {
    const { shell, calls } = fakeShell();
    await new ElectronShellIntegration(shell, async () => 'folder', {}, { platform: 'macos' }).openFolder('/Apps/Tool.app');
    expect(calls).toEqual(['reveal:/Apps/Tool.app']);
  });

  it('opens an ordinary folder as itself', async () => {
    const { shell, calls } = fakeShell();
    await new ElectronShellIntegration(shell, async () => 'folder', {}, { platform: 'macos' }).openFolder('/Apps/Tools');
    expect(calls).toEqual(['open:/Apps/Tools']);
  });

  it('opens a folder with the bundle suffix where the OS has no bundles', async () => {
    const { shell, calls } = fakeShell();
    await new ElectronShellIntegration(shell, async () => 'folder', {}, { platform: 'linux' }).openFolder('/Apps/Tool.app');
    expect(calls).toEqual(['open:/Apps/Tool.app']);
  });
});

describe('Opening a folder that is really a file', () => {
  it('refuses, and opens nothing, so the file is never run', async () => {
    const { shell, calls } = fakeShell();
    const seam = new ElectronShellIntegration(shell, async () => 'file', {}, { platform: 'linux' });
    await expect(seam.openFolder('/repo/tools/setup.bat')).rejects.toThrow('/repo/tools/setup.bat is a file, not a folder');
    expect(calls).toEqual([]);
  });
});
