import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runProgramDetectionContract, skipUnlessLinux } from '@throng/core/testing';
import { LinuxProgramDetection } from '@throng/platform-linux';

/** Layer: contract. The shared program-detection suite (082 FR-014a) against this machine's file system. */
describe.skipIf(skipUnlessLinux('looks at real files'))('LinuxProgramDetection meets the shared contract', () => {
  it('searches only absolute entries outside the skipped folders and runs nothing', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    const marker = (program: string): string => program + '.ran';
    return runProgramDetectionContract({
      make: (searchPath) => new LinuxProgramDetection({ searchPath: searchPath.join(delimiter).split(delimiter), env: {} }),
      fileNameOf: (name) => name,
      createDir: () => mkdtempSync(join(root, 'd-')),
      createProgram: (dir, fileName) => {
        const file = join(dir, fileName);
        writeFileSync(file, `#!/bin/sh\ntouch '${marker(file)}'\n`);
        chmodSync(file, 0o755);
        return file;
      },
      wasRun: (program) => existsSync(marker(program)),
    });
  });

  it.each([
    ['the project is opened through a link', 'real/bin', 'link'],
    ['the search path goes through a link', 'link/bin', 'real'],
  ])('skips a project folder when %s', async (_name, searched, project) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    for (const dir of ['real/bin', 'installed']) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
    }
    symlinkSync(join(root, 'real'), join(root, 'link'));
    const detection = new LinuxProgramDetection({ env: {}, searchPath: [join(root, searched), join(root, 'installed')] });
    const probe = { searchName: 'probe', candidates: [] };
    for (const skip of [{ launchDir: '', projectRoots: [join(root, project)] }, { launchDir: join(root, project), projectRoots: [] }]) {
      expect(detection.detect(probe, skip)).toBe(join(root, 'installed/probe'));
      expect(await detection.detectAsync(probe, skip)).toBe(join(root, 'installed/probe'));
    }
  });

  it('skips a link on the search path to a program in a project folder, and keeps the name of a link to one elsewhere', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    for (const dir of ['project/bin', 'elsewhere', 'links', 'installed']) mkdirSync(join(root, dir), { recursive: true });
    for (const dir of ['project/bin', 'elsewhere']) writeFileSync(join(root, dir, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
    symlinkSync(join(root, 'project/bin/probe'), join(root, 'links/probe'));
    symlinkSync(join(root, 'elsewhere/probe'), join(root, 'installed/probe'));
    const detection = new LinuxProgramDetection({ env: {}, searchPath: [join(root, 'links'), join(root, 'installed')] });
    const probe = { searchName: 'probe', candidates: [] };
    for (const skip of [{ launchDir: '', projectRoots: [join(root, 'project')] }, { launchDir: join(root, 'project'), projectRoots: [] }]) {
      expect(detection.detect(probe, skip)).toBe(join(root, 'installed/probe'));
      expect(await detection.detectAsync(probe, skip)).toBe(join(root, 'installed/probe'));
    }
  });

  it.each([
    ['program', 'project/probe', '../elsewhere/probe', 'links/probe', '../project/probe'],
    ['folder', 'project/bin', '../elsewhere', 'links', 'project/bin'],
  ])('skips a %s link that passes through a project folder on its way out of it', async (_name, inProject, leadsTo, onSearchPath, leadsIn) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    for (const dir of ['project', 'elsewhere', 'installed', ...(onSearchPath === 'links' ? [] : ['links'])]) mkdirSync(join(root, dir));
    for (const dir of ['elsewhere', 'installed']) writeFileSync(join(root, dir, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
    symlinkSync(leadsTo, join(root, inProject));
    symlinkSync(leadsIn, join(root, onSearchPath));
    const detection = new LinuxProgramDetection({ env: {}, searchPath: [join(root, 'links'), join(root, 'installed')] });
    const probe = { searchName: 'probe', candidates: [] };
    for (const skip of [{ launchDir: '', projectRoots: [join(root, 'project')] }, { launchDir: join(root, 'project'), projectRoots: [] }]) {
      expect(detection.detect(probe, skip)).toBe(join(root, 'installed/probe'));
      expect(await detection.detectAsync(probe, skip)).toBe(join(root, 'installed/probe'));
    }
    // The same links are followed when no skipped folder is on the way.
    expect(await detection.detectAsync(probe, { launchDir: '', projectRoots: [] })).toBe(join(root, 'links/probe'));
  });
});
