import { readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { logExpected, type IHostLocality, type LocalIdentity } from '@throng/core';

/**
 * 082 FR-005a — the shared `HostLocality`: this computer's names and interface addresses from the OS, and the network
 * mounts the kernel lists. It reads local tables only and contacts no host.
 *
 * The mount table is `/proc/self/mounts` where there is one (Linux), keeping only the network file systems; a file
 * system the kernel serves from this computer (WSL's drive mounts, FUSE overlays) is not one. Windows adds its mapped
 * drives (`WindowsHostLocality`).
 */
const NETWORK_FILE_SYSTEMS = new Set(['nfs', 'nfs4', 'cifs', 'smb3', 'smbfs', 'afs', 'ceph', 'glusterfs', 'davfs', 'fuse.sshfs', 'fuse.glusterfs', 'lustre']);

const WSL_HOSTS = ['wsl$', 'wsl.localhost'];

/** `/proc/self/mounts` text to the mount points of its network file systems. Octal escapes (`\040`) are decoded. */
export function networkMountPoints(mounts: string): string[] {
  const points: string[] = [];
  for (const line of mounts.split('\n')) {
    const fields = line.split(' ');
    const [, point, type] = fields;
    if (point === undefined || type === undefined || !NETWORK_FILE_SYSTEMS.has(type)) continue;
    points.push(point.replace(/\\([0-7]{3})/g, (_m, octal: string) => String.fromCharCode(parseInt(octal, 8))));
  }
  return points;
}

export interface NodeHostLocalityOptions {
  /** The mount table's text. Absent, `/proc/self/mounts`; unreadable is no mounts. */
  readonly readMounts?: () => string;
}

export class NodeHostLocality implements IHostLocality {
  constructor(private readonly options: NodeHostLocalityOptions = {}) {}

  localIdentity(): LocalIdentity {
    const name = hostname();
    const addresses: string[] = [];
    for (const list of Object.values(networkInterfaces())) {
      for (const entry of list ?? []) addresses.push(entry.address);
    }
    return { hostNames: name.length > 0 ? [name] : [], addresses, wslHosts: WSL_HOSTS };
  }

  networkVolumes(): readonly string[] {
    try {
      return networkMountPoints((this.options.readMounts ?? (() => readFileSync('/proc/self/mounts', 'utf8')))());
    } catch (error) {
      logExpected('node-host-locality: read mounts', 'no mount table (macOS, Windows): the platform supplies its own volumes, or there are none', error);
      return [];
    }
  }
}
