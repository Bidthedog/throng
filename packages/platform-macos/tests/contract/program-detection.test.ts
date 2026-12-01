import { chmodSync, existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'vitest';
import { runProgramDetectionContract, skipUnlessMacos } from '@throng/core/testing';
import { MacosProgramDetection } from '@throng/platform-macos';

/** Layer: contract. The shared program-detection suite (082 FR-014a) against this machine's file system. */
describe.skipIf(skipUnlessMacos('looks at real files'))('MacosProgramDetection meets the shared contract', () => {
  it('searches only absolute entries outside the skipped folders and runs nothing', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'throng-detect-')));
    const marker = (program: string): string => program + '.ran';
    return runProgramDetectionContract({
      make: (searchPath) => new MacosProgramDetection({ searchPath: searchPath.join(delimiter).split(delimiter), env: {} }),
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
});
