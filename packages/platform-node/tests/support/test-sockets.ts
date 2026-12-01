/**
 * Endpoints a test can listen on with a real `net` server, on every OS the suites run on.
 *
 * Windows cannot listen on a file path (`listen EACCES`): its endpoints are named pipes. macOS caps a socket path at
 * 104 bytes, and the runner's temporary folder alone can use most of that (`listen EINVAL`), so a POSIX socket lives in
 * a folder under `/tmp`.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import process from 'node:process';

/** A fresh folder for a test's sockets (and anything else it writes), with a short path on POSIX. */
export function socketDir(prefix: string): string {
  return mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp', prefix));
}

/** The endpoint `name` belongs to `dir`: a named pipe on Windows, unique to `dir`; a socket file in it elsewhere. */
export function socketIn(dir: string, name: string): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\${basename(dir)}-${name}` : join(dir, name);
}
