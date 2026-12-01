import { describe, expect, it } from 'vitest';
import { MacosHostLocality, MacosVolumeRoots } from '../../src/index.js';

/**
 * 082 FR-005a, US2-AC1 (T243) — on macOS the network volumes are the mounts of network file systems in the kernel's own
 * table (`mount`'s listing), read without contacting any host. A volume the Mac serves itself is not one.
 *
 * Layer: unit — the mount listing is a string handed in; the real `mount` is the contract test's.
 */
const TABLE = [
  '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
  '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse)',
  '//me@fileserver._smb._tcp.local/share on /Volumes/share (smbfs, nodev, nosuid, mounted by me)',
  'nas.local:/export/data on /Volumes/data (nfs, nodev, nosuid)',
  '/dev/disk4s1 on /Volumes/Backup (apfs, local, journaled)',
  'http://host/dav on /Volumes/dav (webdav, nodev, nosuid, mounted by me)',
].join('\n');

describe('the macOS host locality (FR-005a)', () => {
  it('lists the network mounts from the mount table, and no local volume', async () => {
    const roots = new MacosVolumeRoots(async () => TABLE);
    await roots.refreshed();
    expect(new MacosHostLocality(roots).networkVolumes()).toEqual(['/Volumes/share', '/Volumes/data', '/Volumes/dav']);
  });

  it('lists none before the table has been read', () => {
    const roots = new MacosVolumeRoots(() => new Promise<string>(() => undefined));
    expect(new MacosHostLocality(roots).networkVolumes()).toEqual([]);
  });

  it('is ready only once the first read has landed, and answers the mounts then (T292)', async () => {
    const roots = new MacosVolumeRoots(async () => TABLE);
    const locality = new MacosHostLocality(roots);
    expect(locality.networkVolumes()).toEqual([]);
    await locality.ready();
    expect(locality.networkVolumes()).toContain('/Volumes/share');
  });

  it('is ready after a failed first read too, with no volumes and no wait on later questions', async () => {
    const roots = new MacosVolumeRoots(() => Promise.reject(new Error('mount failed')));
    const locality = new MacosHostLocality(roots);
    await locality.ready();
    expect(locality.networkVolumes()).toEqual([]);
    await locality.ready();
  });

  it('still names this computer through the shared locality', () => {
    const roots = new MacosVolumeRoots(async () => TABLE);
    expect(new MacosHostLocality(roots).localIdentity().wslHosts).toBeDefined();
  });
});
