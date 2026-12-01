import { afterAll, describe, it } from 'vitest';
import { detectedPrograms, runFileAccessInfoContract, skipUnlessMacos } from '@throng/core/testing';
import { MacosFileAccessInfo, createRunTool } from '../../src/macos-file-info.js';
import { MacosProgramDetection } from '../../src/macos-program-detection.js';

/** `id`, `dscacheutil` and `stat` as this Mac has them, confirmed as a user's settings confirm them (082 FR-014). */
const run = createRunTool(detectedPrograms(new MacosProgramDetection()));
import { UNUSED_ID, scratchFiles } from '../../../platform-node/tests/support/posix-files.js';

/** Layer: contract. Names come from the runner's real Directory Services through `id` and `dscacheutil` (070 R11). */
describe.skipIf(skipUnlessMacos('asks Directory Services on macOS'))('MacosFileAccessInfo meets the shared contract', () => {
  const files = scratchFiles();
  afterAll(() => files.cleanUp());

  it('names the owner and group, and shows an unknown id as its number', { timeout: 20_000 }, async () => {
    await runFileAccessInfoContract({
      make: () => new MacosFileAccessInfo(run),
      reportsOwners: true,
      ownStats: files.ownStats,
      userName: files.userName,
      unusedId: UNUSED_ID,
    });
  });
});
