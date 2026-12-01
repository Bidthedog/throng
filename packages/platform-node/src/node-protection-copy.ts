import { execFile, spawn } from 'node:child_process';
import { chmod, chown, stat } from 'node:fs/promises';
import { logExpected, NO_PROGRAMS, type IExternalProgramResolver, type IProtectionCopy } from '@throng/core';

/** What a POSIX file's protection is made of (082 FR-090a). */
export interface PosixProtection {
  /** Permission bits, including setuid, setgid and sticky. */
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
  /** The extended ACL in `getfacl` text form, or null when the file has only the base entries. */
  readonly acl: string | null;
  /**
   * True when `getfacl` is not set or no longer exists: the file may have an ACL that could not be read, so the
   * replacement cannot be shown to carry it and the save writes into the existing file instead (082 FR-014d, FR-090a).
   */
  readonly aclUnreadable?: true;
}

/** A named user or group entry, a mask, or a default entry: anything beyond the three base entries. */
const EXTENDED_ACL = /^(?:(?:user|group):[^:\n]+:|default:|mask::)/m;

/** An entry line of macOS's `ls -le` listing: `0: user:name allow read`. */
const MAC_ACL_ENTRY = /^\s+\d+: /m;

/** The listing of a file with its access entries from `ls`; null when it failed, 'unavailable' when `ls` is not set or missing. */
export type MacListing = (programs: IExternalProgramResolver, path: string) => Promise<string | null | 'unavailable'>;

const macListing: MacListing = (programs, path) =>
  new Promise((resolve) => {
    const resolved = programs.resolve('ls');
    if (resolved.kind !== 'ok') {
      resolve('unavailable');
      return;
    }
    // child-exempt: a short query; the callback logs a failure and answers null.
    execFile(resolved.path, ['-lde', path], { encoding: 'utf8', timeout: 5000 }, (error, stdout) => {
      if (error) {
        logExpected('protection-copy: list mac acl', 'a list that could not be read cannot be carried, so the save writes into the existing file', error);
        resolve(null);
        return;
      }
      resolve(stdout);
    });
  });

/** The output of `getfacl`, null when it failed, or 'unavailable' when it is not set or missing. */
function run(programs: IExternalProgramResolver, args: readonly string[]): Promise<string | null | 'unavailable'> {
  const resolved = programs.resolve('getfacl');
  if (resolved.kind !== 'ok') return Promise.resolve('unavailable');
  return new Promise((resolve) => {
    // child-exempt: a short query; every failure is logged by this callback and answers null, and the save then writes in place.
    execFile(resolved.path, [...args], { encoding: 'utf8', timeout: 5000 }, (error, stdout) => {
      if (error) {
        // A tool that failed or timed out has not said the file has no list: it is unreadable, never "none" (082 FR-090a, FR-091).
        logExpected('protection-copy: run acl tool', 'a list that could not be read cannot be carried, so the save writes into the existing file', error);
        resolve('unavailable');
        return;
      }
      resolve(stdout);
    });
  });
}

function setAcl(programs: IExternalProgramResolver, path: string, acl: string): Promise<boolean> {
  const resolved = programs.resolve('setfacl');
  if (resolved.kind !== 'ok') return Promise.resolve(false); // the replacement cannot carry the list: the save writes in place
  return new Promise((resolve) => {
    // child-exempt: a short command; its error event and exit code both answer, and a failure makes the save write in place.
    const child = spawn(resolved.path, ['--set-file=-', path], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', (error) => {
      logExpected('protection-copy: set acl', 'setfacl may be absent; the save then writes into the existing file', error);
      resolve(false);
    });
    child.on('close', (code) => resolve(code === 0));
    child.stdin.on('error', () => undefined);
    child.stdin.end(acl);
  });
}

/**
 * Takes a file's permission bits, owner, group and POSIX ACL, and puts them on its replacement (082 FR-090, FR-090a).
 *
 * The ACL is read and set with `getfacl` and `setfacl`; Node has no extended-attribute API. A machine without them
 * reports no ACL, and a replacement whose ACL cannot be set answers false, so the caller writes in place.
 */
export class NodeProtectionCopy implements IProtectionCopy {
  constructor(
    private readonly programs: IExternalProgramResolver = NO_PROGRAMS,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly listMac: MacListing = macListing,
  ) {}

  async capture(path: string): Promise<PosixProtection | null> {
    const info = await stat(path).catch((error: unknown) => {
      logExpected('protection-copy: read protection', 'a file written for the first time has no protection to keep', error);
      return null;
    });
    if (info === null) return null;
    if (this.platform === 'darwin') {
      // A macOS file may carry access entries that this copier cannot set: such a file, or one whose entries cannot be
      // read, is written in place so the entries stay (082 FR-090a).
      const listing = await this.listMac(this.programs, path);
      const carried = listing === null || listing === 'unavailable' || MAC_ACL_ENTRY.test(listing);
      return { mode: info.mode & 0o7777, uid: info.uid, gid: info.gid, acl: null, ...(carried ? { aclUnreadable: true as const } : {}) };
    }
    // Only Linux has the other ACL tool, and the other platforms keep the permission bits and owner.
    if (this.platform !== 'linux') return { mode: info.mode & 0o7777, uid: info.uid, gid: info.gid, acl: null };
    const listing = await run(this.programs, ['--absolute-names', '--omit-header', '--numeric', path]);
    // No tool to ask: whether the file carries an extended list cannot be told, so the replacement cannot be shown to
    // carry it and the save writes into the existing file (082 FR-014d, FR-090a).
    if (listing === 'unavailable') return { mode: info.mode & 0o7777, uid: info.uid, gid: info.gid, acl: null, aclUnreadable: true };
    return { mode: info.mode & 0o7777, uid: info.uid, gid: info.gid, acl: listing !== null && EXTENDED_ACL.test(listing) ? listing : null };
  }

  async applyTo(tmpPath: string, captured: unknown): Promise<boolean> {
    const c = captured as PosixProtection;
    if (c.aclUnreadable) return false;
    const me = process.getuid?.() ?? c.uid;
    // Only root may hand a file to another account, so a file owned by someone else cannot be replaced faithfully.
    if (c.uid !== me) {
      if (me !== 0) return false;
      await chown(tmpPath, c.uid, c.gid);
    } else {
      const set = await chown(tmpPath, -1, c.gid).then(
        () => true,
        (error: unknown) => {
          logExpected('protection-copy: set group', 'the user may only set a group they belong to; the save then writes into the existing file', error);
          return false;
        },
      );
      // A group the user cannot give the copy is a protection it cannot carry (082 FR-090a), unless the copy already has it.
      if (!set && (await stat(tmpPath)).gid !== c.gid) return false;
    }
    if (c.acl !== null && !(await setAcl(this.programs, tmpPath, c.acl))) return false;
    await chmod(tmpPath, c.mode);
    return true;
  }
}
