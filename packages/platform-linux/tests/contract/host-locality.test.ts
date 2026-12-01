import { NodeHostLocality, networkMountPoints } from '@throng/platform-node';
import { describe, expect, it } from 'vitest';
import { HOST_LOCALITY_CASES } from '../../../platform/tests/unit/host-locality-contract.js';

// Layer: contract — the shared seam against the machine it runs on (see the contract's own line).
describe('Linux HostLocality', () => {
  for (const { name, run } of HOST_LOCALITY_CASES) {
    it(name, () => run(new NodeHostLocality()));
  }

  it('keeps only the network file systems from the mount table', () => {
    const table = [
      'sysfs /sys sysfs rw 0 0',
      'server:/export /mnt/nas nfs4 rw 0 0',
      '//host/share /mnt/my\\040share cifs rw 0 0',
      'C:\\134 /mnt/c 9p rw 0 0',
      '/dev/sda1 / ext4 rw 0 0',
    ].join('\n');
    expect(networkMountPoints(table)).toEqual(['/mnt/nas', '/mnt/my share']);
  });
});
