import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'vitest';
import { runProgramDetectionContract, skipUnlessWindows } from '@throng/core/testing';
import { WindowsProgramDetection } from '@throng/platform-windows';

/** Layer: contract. The shared program-detection suite (082 FR-014a) against this machine's file system. */
describe.skipIf(skipUnlessWindows('looks at real files'))('WindowsProgramDetection meets the shared contract', () => {
  it('searches only absolute entries outside the skipped folders and runs nothing', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    return runProgramDetectionContract({
      make: (searchPath) => new WindowsProgramDetection({ searchPath: searchPath.join(delimiter).split(delimiter), env: {} }),
      fileNameOf: (name) => `${name}.exe`,
      createDir: () => mkdtempSync(join(root, 'd-')),
      createProgram: (dir, fileName) => {
        const file = join(dir, fileName);
        // Not a real executable: nothing here could run it, which is the point of the "never runs" check.
        writeFileSync(file, 'MZ');
        return file;
      },
      wasRun: () => false,
    });
  });
});
