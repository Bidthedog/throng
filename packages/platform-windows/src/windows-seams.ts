import { execFile, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join, parse } from 'node:path';
import process from 'node:process';
import { NO_PROGRAMS, type IExternalProgramResolver, type IOrphanProcesses, type ITrashRestore, type IUserDirectories, type IVolumeRoots, type OrphanCandidate } from '@throng/core';
import { logChildFailure, watchChild } from '@throng/platform-node';
import { consoleLog } from './console-log.js';
import { canRestoreFromRecycleBin, restoreFromRecycleBin, type OpenRecycleBin } from './recycle-bin-restore.js';

/** The folders Windows has always used (003 D1, 020). */
export class WindowsUserDirectories implements IUserDirectories {
  configRoot(devMode: boolean): string {
    return join(homedir(), devMode ? '.throng-dev' : '.throng');
  }

  dataDir(devMode: boolean): string {
    const base = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming');
    return join(base, devMode ? 'throng-dev' : 'throng');
  }

  prepare(_dir: string): void {
    // Windows profile folders are already private to their owner.
  }
}

/**
 * The Recycle Bin restore, which is PowerShell (024 US3). Injected because its implementation lives in UI main, beside
 * the script and its history, so this class is only the seam's shape on Windows.
 */
export class WindowsTrashRestore implements ITrashRestore {
  /** `open` starts the Recycle Bin enumeration through the confirmed PowerShell (082 FR-014d); a test hands in a fake bin. */
  constructor(private readonly open: OpenRecycleBin) {}

  canRestore(originalPath: string, deletedAt: number): Promise<boolean> {
    return canRestoreFromRecycleBin(originalPath, deletedAt, this.open);
  }

  /** `deletedAt` goes through: the script picks among several recycled copies of one path by it (#708). */
  restore(originalPath: string, deletedAt: number): Promise<void> {
    return restoreFromRecycleBin(originalPath, deletedAt, this.open);
  }
}

/** `C:\` or `\\server\share\`, case folded, and network when it is a UNC root (045 FR-121). */
export class WindowsVolumeRoots implements IVolumeRoots {
  rootOf(path: string): string {
    return parse(path).root.toLowerCase();
  }

  isNetwork(root: string): boolean {
    return /^[\\/]{2}/.test(root);
  }
}

/** Every process via CIM, and `taskkill /T` to end one (the daemon's startup sweep since 005). */
export class WindowsOrphanProcesses implements IOrphanProcesses {
  constructor(private readonly programs: IExternalProgramResolver = NO_PROGRAMS) {}

  snapshot(): Promise<OrphanCandidate[]> {
    return new Promise((resolve, reject) => {
      const resolved = this.programs.resolve('powershell');
      if (resolved.kind !== 'ok') {
        reject(new Error(resolved.kind === 'missing' ? `powershell no longer exists at ${resolved.path}` : 'powershell is not set'));
        return;
      }
      const script =
        // Pipe-delimited; the account flag, then the command line last (its own '|' stripped) so a 6-field split is safe.
        // The account is told only for the processes the sweep could end (a console host or a node process); an owner
        // that cannot be read is another account's (082 FR-019).
        "$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; " +
        "Get-CimInstance Win32_Process | ForEach-Object { " +
        "$same = '1'; if ($_.Name -in 'conhost.exe','OpenConsole.exe','node.exe') { " +
        "$o = Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid -ErrorAction SilentlyContinue; " +
        "$same = if ($o -and $o.Sid -eq $me) { '1' } else { '0' } }; " +
        "'{0}|{1}|{2}|{3}|{4}|{5}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, " +
        '([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(), $same, ' +
        "(($_.CommandLine -replace '\\|',' ') -replace '[\\r\\n]',' ') }";
      const child = spawn(resolved.path, ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        // stderr piped so a failure's log line carries PowerShell's own words (066 FR-008).
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      watchChild(child, { name: 'orphan sweep process snapshot (powershell)', longLived: false, log: consoleLog });
      let out = '';
      const timer = setTimeout(() => child.kill(), 15_000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => (out += chunk));
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(parseCimRows(out));
        else reject(new Error(`process snapshot exited ${code}`));
      });
    });
  }

  kill(pid: number): Promise<boolean> {
    return new Promise((resolve) => {
      const resolved = this.programs.resolve('taskkill');
      if (resolved.kind !== 'ok') return resolve(false); // not set or missing: nothing is ended
      execFile(resolved.path, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, (error, _stdout, stderr) => {
        if (error) logChildFailure(`windows-seams: taskkill orphan ${pid}`, error, stderr);
        resolve(!error);
      });
    });
  }
}

function parseCimRows(out: string): OrphanCandidate[] {
  const procs: OrphanCandidate[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    const createdMs = Number(parts[3]);
    if (!Number.isFinite(pid)) continue;
    procs.push({
      pid,
      ppid: Number.isFinite(ppid) ? ppid : -1,
      name: parts[2] ?? '',
      createdMs: Number.isFinite(createdMs) ? createdMs : 0,
      sameAccount: parts[4] === '1',
      commandLine: parts.slice(5).join('|'),
    });
  }
  return procs;
}
