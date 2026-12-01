import { hostname } from 'node:os';
import type { IHostLocality } from '@throng/core';

/**
 * 082 FR-005a — what every platform's `HostLocality` answers: this computer's own name, interface addresses that carry
 * no brackets or scope, and volume lists of strings. It reads tables and contacts no host. Each platform's
 * `tests/contract/host-locality.test.ts` registers these cases.
 *
 * Layer: contract — the seam against the machine it runs on, because the facts are the machine's.
 */
export interface LocalityCase {
  readonly name: string;
  readonly run: (subject: IHostLocality) => void;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`IHostLocality contract violation: ${message}`);
}

export const HOST_LOCALITY_CASES: readonly LocalityCase[] = [
  {
    name: 'lists this computer by its own host name',
    run: (subject) => {
      const own = hostname().toLowerCase();
      assert(subject.localIdentity().hostNames.some((n) => n.toLowerCase() === own), `${own} is not among the host names`);
    },
  },
  {
    name: 'lists WSL’s host names, so its file systems count as this computer',
    run: (subject) => {
      const wsl = subject.localIdentity().wslHosts.map((h) => h.toLowerCase());
      assert(wsl.includes('wsl$') && wsl.includes('wsl.localhost'), 'WSL hosts missing');
    },
  },
  {
    name: 'lists interface addresses as plain strings',
    run: (subject) => {
      for (const address of subject.localIdentity().addresses) {
        assert(typeof address === 'string' && address.length > 0 && !address.startsWith('['), `bad address ${String(address)}`);
      }
    },
  },
  {
    name: 'lists network volumes as strings, and never throws',
    run: (subject) => {
      for (const volume of subject.networkVolumes()) assert(typeof volume === 'string' && volume.length > 0, 'bad volume');
    },
  },
];
