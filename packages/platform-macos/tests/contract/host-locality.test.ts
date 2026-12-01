import { skipUnlessMacos } from '@throng/core/testing';
import { NodeHostLocality } from '@throng/platform-node';
import { describe, it } from 'vitest';
import { HOST_LOCALITY_CASES } from '../../../platform/tests/unit/host-locality-contract.js';

// Layer: contract — the shared seam against the machine it runs on (see the contract's own line).
describe.skipIf(skipUnlessMacos("the seam answers for this Mac's own names and addresses"))('macOS HostLocality', () => {
  for (const { name, run } of HOST_LOCALITY_CASES) {
    it(name, () => run(new NodeHostLocality()));
  }
});
