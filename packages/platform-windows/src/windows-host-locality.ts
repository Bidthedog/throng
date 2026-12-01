import koffi from 'koffi';
import { NodeHostLocality } from '@throng/platform-node';
import { logExpected } from '@throng/core';

/**
 * 082 FR-005a — Windows' `HostLocality`: the shared names and addresses, plus the drive letters Windows records as
 * network drives. `GetDriveTypeW` answers from the drive table the OS already holds, so it contacts no server, even for
 * a drive whose server is down.
 */
const DRIVE_REMOTE = 4;

type DriveTable = () => ReadonlyArray<{ readonly letter: string; readonly type: number }>;

function nativeDrives(): ReturnType<DriveTable> {
  const kernel32 = koffi.load('kernel32.dll');
  const getLogicalDrives = kernel32.func('uint32 __stdcall GetLogicalDrives()');
  const getDriveType = kernel32.func('uint32 __stdcall GetDriveTypeW(str16 root)');
  const mask = getLogicalDrives() as number;
  const drives: Array<{ letter: string; type: number }> = [];
  for (let i = 0; i < 26; i++) {
    if ((mask & (1 << i)) === 0) continue;
    const letter = String.fromCharCode(65 + i);
    drives.push({ letter, type: getDriveType(`${letter}:\\`) as number });
  }
  return drives;
}

export class WindowsHostLocality extends NodeHostLocality {
  constructor(private readonly drives: DriveTable = nativeDrives) {
    super();
  }

  override networkVolumes(): readonly string[] {
    try {
      return this.drives()
        .filter((d) => d.type === DRIVE_REMOTE)
        .map((d) => `${d.letter}:`);
    } catch (error) {
      logExpected('windows-host-locality: read drives', 'the drive table could not be read, so no volume is known to be remote', error);
      return [];
    }
  }
}
