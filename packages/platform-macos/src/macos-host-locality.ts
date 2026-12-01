import { NodeHostLocality } from '@throng/platform-node';

/** Where the network mounts come from: the mount table macOS already reads for its volume roots. */
export interface NetworkMountSource {
  networkMounts(): readonly string[];
  /** Resolves once the table has been read the first time. */
  firstRead(): Promise<void>;
}

/**
 * 082 FR-005a — the macOS `HostLocality`: this computer's names and addresses from the shared one, and the network
 * volumes from the kernel's mount table (`mount`'s listing, read for the volume roots), which names a mount without
 * contacting the host that serves it. Until that table has been read there are none, as there are no volume roots yet.
 */
export class MacosHostLocality extends NodeHostLocality {
  constructor(private readonly mounts: NetworkMountSource) {
    super();
  }

  ready(): Promise<void> {
    return this.mounts.firstRead();
  }

  override networkVolumes(): readonly string[] {
    return this.mounts.networkMounts();
  }
}
