/**
 * 082 FR-005a — is a link's location on another machine?
 *
 * Decided from the spelling and the OS's own record of drives and mounts, and nothing is contacted. A spelled host is
 * this computer when it is `localhost`, a loopback address, one of this computer's names or interface addresses, or a
 * WSL host. Any other spelled host, a mapped network drive and a network file system mount are another machine.
 */
export interface LocalIdentity {
  /** This computer's host names, with and without their domain. */
  readonly hostNames: readonly string[];
  /** The addresses of this computer's network interfaces. */
  readonly addresses: readonly string[];
  /** The host names WSL serves its file systems under. */
  readonly wslHosts: readonly string[];
}

export interface HostLocalityFacts {
  readonly identity: LocalIdentity;
  /** Mapped network drives (`Z:`) and network mount points (`/mnt/nas`), as the OS records them. */
  readonly networkVolumes: readonly string[];
}

export type Locality =
  | { readonly kind: 'local' }
  /** `host` is what the prompt names; `key` is the same for every spelling of one machine or volume. */
  | { readonly kind: 'remote'; readonly host: string; readonly key: string };

const LOCAL: Locality = { kind: 'local' };

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

function isThisComputer(rawHost: string, identity: LocalIdentity): boolean {
  const host = stripBrackets(rawHost).toLowerCase().replace(/%.*$/, '');
  if (isLoopback(host)) return true;
  if (identity.wslHosts.some((w) => w.toLowerCase() === host)) return true;
  if (identity.addresses.some((a) => a.toLowerCase().replace(/%.*$/, '') === host)) return true;
  const names = identity.hostNames.map((n) => n.toLowerCase());
  if (names.includes(host)) return true;
  // A short name stands for this computer when it is the first label of one of its names.
  return !host.includes('.') && names.some((n) => n.split('.')[0] === host);
}

function remoteHost(host: string, identity: LocalIdentity): Locality {
  if (host.length === 0 || isThisComputer(host, identity)) return LOCAL;
  return { kind: 'remote', host, key: `host:${stripBrackets(host).toLowerCase()}` };
}

/** The host a `\\host\share`, `//host/share` or `\\?\UNC\host\share` spelling names, if it names one. */
function spelledHost(target: string): string | null {
  const unified = target.replace(/\\/g, '/');
  const device = /^\/\/[?.]\/(.*)$/.exec(unified);
  if (device !== null) {
    const unc = /^UNC\/([^/]+)/i.exec(device[1] ?? '');
    return unc?.[1] ?? null;
  }
  const fileUrl = /^file:\/\/([^/]*)/i.exec(unified);
  if (fileUrl !== null) return fileUrl[1] === '' ? null : (fileUrl[1] ?? null);
  const unc = /^\/\/([^/]+)/.exec(unified);
  return unc?.[1] ?? null;
}

function normaliseVolume(entry: string): string {
  return entry.replace(/[\\/]+$/, '');
}

export function classifyLocality(target: string, facts: HostLocalityFacts): Locality {
  const host = spelledHost(target);
  if (host !== null) return remoteHost(host, facts.identity);

  const drive = /^([A-Za-z]):[\\/]?/.exec(target)?.[1];
  const volumes = facts.networkVolumes.map(normaliseVolume);
  if (drive !== undefined && volumes.some((v) => v.toLowerCase() === `${drive.toLowerCase()}:`)) {
    return { kind: 'remote', host: `${drive.toUpperCase()}:`, key: `volume:${drive.toLowerCase()}:` };
  }
  const unified = target.replace(/\\/g, '/');
  for (const volume of volumes) {
    if (!volume.startsWith('/')) continue;
    if (unified === volume || unified.startsWith(`${volume}/`)) return { kind: 'remote', host: volume, key: `volume:${volume}` };
  }
  return LOCAL;
}
