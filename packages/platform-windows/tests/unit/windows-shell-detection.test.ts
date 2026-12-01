import path from 'node:path';
import { NO_PROGRAMS } from '@throng/core';
import { describe, it, expect } from 'vitest';
import type { ShellResolver } from '@throng/core';
import { WindowsShellDetection } from '@throng/platform-windows';

// Moved down from tests/contract: every probe here is the in-memory resolver below, so nothing reads this machine.
// The shared IShellDetection contract and the real-machine check stay in
// tests/contract/windows-shell-detection.contract.test.ts.
/** A fully in-memory ShellResolver so FR-024's ordered resolution can be exercised
 *  deterministically (independent of what is really installed on the runner). */
function fakeResolver(opts: {
  disk?: string[];
  path?: Record<string, string>;
  registry?: Record<string, string>;
}): ShellResolver {
  const disk = new Set(opts.disk ?? []);
  return {
    exists: (p) => disk.has(p),
    onPath: (exe) => opts.path?.[exe] ?? null,
    readRegistry: (key) => opts.registry?.[key] ?? null,
    join: (dir, sub) => path.join(dir, sub),
  };
}

describe('WindowsShellDetection — FR-024 non-default Git installs', () => {
  it('detects Git Bash from the Git-for-Windows registry key when not at a default path', async () => {
    const resolver = fakeResolver({
      disk: [path.join('E:\\git', 'bin\\bash.exe')], // only the registry-resolved exe exists
      registry: { 'HKLM\\SOFTWARE\\GitForWindows': 'E:\\git' },
    });
    const shells = await new WindowsShellDetection(NO_PROGRAMS, resolver).detectInstalledShells();
    const git = shells.find((s) => s.id === 'git-bash');
    expect(git?.file).toBe(path.join('E:\\git', 'bin\\bash.exe'));
    // Nothing else resolves → no false positives.
    expect(shells.map((s) => s.id)).toEqual(['git-bash']);
  });

  it('detects Git Bash present only on PATH', async () => {
    const onPathBash = 'D:\\tools\\git\\bin\\bash.exe';
    const resolver = fakeResolver({ disk: [onPathBash], path: { 'bash.exe': onPathBash } });
    const shells = await new WindowsShellDetection(NO_PROGRAMS, resolver).detectInstalledShells();
    expect(shells.find((s) => s.id === 'git-bash')?.file).toBe(onPathBash);
  });

  it('lists nothing when no probe resolves (no false positives)', async () => {
    const shells = await new WindowsShellDetection(NO_PROGRAMS, fakeResolver({})).detectInstalledShells();
    expect(shells).toEqual([]);
  });
});
