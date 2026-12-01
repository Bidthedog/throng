import type { LocalIdentity } from '../links/host-locality.js';

/**
 * 082 FR-005a — the OS's own record of what this computer is called and which drives and mounts are on a network.
 *
 * It contacts no host: it reads the machine's names, its interface addresses, and the drive and mount tables the OS
 * already holds. `classifyLocality` turns these into an answer for one link.
 */
export interface IHostLocality {
  localIdentity(): LocalIdentity;
  /** Mapped network drives (`Z:`) and network mount points (`/mnt/nas`). */
  networkVolumes(): readonly string[];
  /**
   * Resolves once the first reading of those tables has landed, where it is read off the loop. A caller awaits it before its
   * first answer, so a network mount is never taken for this computer; a failed read resolves too, with no volumes.
   */
  ready?(): Promise<void>;
}
