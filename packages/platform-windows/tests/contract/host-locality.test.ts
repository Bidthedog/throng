import { describe, expect, it } from 'vitest';
import { WindowsHostLocality } from '../../src/windows-host-locality.js';
import { HOST_LOCALITY_CASES } from '../../../platform/tests/unit/host-locality-contract.js';

// Layer: contract — the shared seam against the machine it runs on (see the contract's own line).
describe('Windows HostLocality', () => {
  for (const { name, run } of HOST_LOCALITY_CASES) {
    it(name, () => run(new WindowsHostLocality(() => [])));
  }

  it('lists the drives Windows records as network drives, and no others', () => {
    const subject = new WindowsHostLocality(() => [
      { letter: 'C', type: 3 },
      { letter: 'Z', type: 4 },
      { letter: 'Y', type: 4 },
    ]);
    expect(subject.networkVolumes()).toEqual(['Z:', 'Y:']);
  });

  it('lists none when the drive table cannot be read', () => {
    const subject = new WindowsHostLocality(() => {
      throw new Error('no table');
    });
    expect(subject.networkVolumes()).toEqual([]);
  });
});
