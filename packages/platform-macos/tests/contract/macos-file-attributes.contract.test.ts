import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { detectedPrograms, runFileAttributesContract, skipUnlessMacos } from '@throng/core/testing';
import { MacosFileAttributes, createRunTool } from '../../src/macos-file-info.js';
import { MacosProgramDetection } from '../../src/macos-program-detection.js';

/** `id`, `dscacheutil` and `stat` as this Mac has them, confirmed as a user's settings confirm them (082 FR-014). */
const run = createRunTool(detectedPrograms(new MacosProgramDetection()));
import { scratchFiles } from '../../../platform-node/tests/support/posix-files.js';

/** Layer: contract. The write bit and `UF_HIDDEN` are APFS's answer, read through the real `stat` (070 R11). */
describe.skipIf(skipUnlessMacos('reads st_flags through /usr/bin/stat on macOS'))('MacosFileAttributes meets the shared contract', () => {
  const files = scratchFiles();
  afterAll(() => files.cleanUp());

  it('reads read-only from the write bit and hidden from a dot or Finder’s flag', async () => {
    await runFileAttributesContract({
      make: () => new MacosFileAttributes(run),
      plainFile: files.plainFile,
      readOnlyFile: files.readOnlyFile,
      hiddenFile: async () => {
        const path = await files.plainFile();
        execFileSync('chflags', ['hidden', path]);
        return path;
      },
      missingPath: files.missingPath,
    });
    expect((await new MacosFileAttributes(run).read(await files.dotFile())).hidden).toBe(true);
  });
});
