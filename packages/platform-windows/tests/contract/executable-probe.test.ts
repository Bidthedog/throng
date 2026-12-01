import { NodeExecutableProbe } from '@throng/platform-node';
import { describe, it } from 'vitest';
import { EXECUTABLE_PROBE_CASES } from '../../../platform/tests/unit/executable-probe-contract.js';

// Layer: contract — the shared probe against a real temp directory (see the contract's own line).
describe('Windows ExecutableProbe', () => {
  for (const { name, run } of EXECUTABLE_PROBE_CASES) {
    it(name, () => run(new NodeExecutableProbe()));
  }
});
