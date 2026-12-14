import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

/**
 * A client that runs as the current account with the Administrators group made deny-only, as a normal-rights launch
 * under UAC holds it. Hosted runners are administrators with UAC off, so no normal-rights token of the same account exists
 * there to borrow: this test helper makes one from its own token (CreateRestrictedToken) and starts a Node process with
 * it (CreateProcessAsUserW, which needs no extra privilege for a restricted copy of the caller's own token).
 */

/**
 * How the restricted client's exchange ended: `answered` when it sent a line and read the server's reply, which is what a
 * request needs; `no answer` when it connected but the exchange did not complete; `refused` when the system refused the
 * connection.
 */
export type ClientOutcome = 'answered' | 'no answer' | 'refused' | 'failed' | 'timed out';

/** The line the probe sends, and the line a server answers it with. */
export const PROBE_PING = 'ping';
export const PROBE_PONG = 'pong';

const TOKEN_ASSIGN_PRIMARY = 0x0001;
const TOKEN_DUPLICATE = 0x0002;
const TOKEN_QUERY = 0x0008;
const TOKEN_USER = 1;
const TOKEN_OWNER = 4;
const DISABLE_MAX_PRIVILEGE = 0x1;
const CREATE_NO_WINDOW = 0x0800_0000;
const STILL_ACTIVE = 259;
const STARTUPINFOW_BYTES = 104;
const PROCESS_INFORMATION_BYTES = 24;
const SID_AND_ATTRIBUTES_BYTES = 16;
const ADMINISTRATORS = 'S-1-5-32-544';
const OWNER_SECURITY_INFORMATION = 0x1;
const DACL_SECURITY_INFORMATION = 0x4;
const SDDL_REVISION_1 = 1;
const GENERIC_READ = 0x8000_0000;
const READ_CONTROL = 0x0002_0000;
const FILE_SHARE_READ_WRITE = 3;
const OPEN_EXISTING = 3;
const INVALID_HANDLE_VALUE = 0xffff_ffff_ffff_ffffn;
const ERROR_ACCESS_DENIED = 5;

/** The probe exits with one of these codes. */
const PROBE = `
import { connect } from 'node:net';
let connected = false;
const socket = connect(process.argv[2]);
socket.setEncoding('utf8');
socket.on('connect', () => { connected = true; socket.write('${PROBE_PING}\\n'); });
socket.on('data', (text) => { if (text.includes('${PROBE_PONG}')) process.exit(0); });
socket.on('error', (error) => process.exit(!connected && (error.code === 'EPERM' || error.code === 'EACCES') ? 5 : connected ? 6 : 9));
socket.on('close', () => process.exit(connected ? 6 : 9));
setTimeout(() => process.exit(connected ? 6 : 8), 8000);
`;
const OUTCOMES: Record<number, ClientOutcome> = { 0: 'answered', 5: 'refused', 6: 'no answer', 9: 'failed', 8: 'timed out' };

type Pointer = bigint | null;

interface Calls {
  getCurrentProcess(): Pointer;
  closeHandle(handle: Pointer): number;
  localFree(memory: Pointer): Pointer;
  getLastError(): number;
  openProcessToken(process: Pointer, access: number, token: Pointer[]): number;
  convertStringSid(text: string, sid: Pointer[]): number;
  convertSidToString(sid: Pointer, text: Pointer[]): number;
  getTokenInformation(token: Pointer, infoClass: number, info: Buffer | null, length: number, returned: number[]): number;
  createRestrictedToken(
    token: Pointer,
    flags: number,
    disableCount: number,
    disable: Buffer,
    deleteCount: number,
    deletePrivileges: null,
    restrictCount: number,
    restrict: null,
    restricted: Pointer[],
  ): number;
  createProcessAsUser(
    token: Pointer,
    application: null,
    commandLine: Buffer,
    processAttributes: null,
    threadAttributes: null,
    inherit: number,
    flags: number,
    environment: null,
    directory: null,
    startup: Buffer,
    info: Buffer,
  ): number;
  getExitCodeProcess(handle: Pointer, code: number[]): number;
  impersonateLoggedOnUser(token: Pointer): number;
  revertToSelf(): number;
  createFile(name: string, access: number, share: number, security: null, disposition: number, flags: number, template: null): Pointer;
  getKernelObjectSecurity(handle: Pointer, info: number, descriptor: Buffer | null, length: number, needed: number[]): number;
  descriptorToString(descriptor: Buffer, revision: number, info: number, text: Pointer[], length: null): number;
  /** The NUL-terminated UTF-16 string at `pointer`. */
  wide(pointer: Pointer): string;
  /** The pointer stored in the first eight bytes of `buffer`. */
  leadingPointer(buffer: Buffer): Pointer;
}

let bound: Calls | undefined;

function calls(): Calls {
  if (bound) return bound;
  const koffi = createRequire(import.meta.url)('koffi');
  const kernel32 = koffi.load('kernel32.dll');
  const advapi32 = koffi.load('advapi32.dll');
  bound = {
    getCurrentProcess: kernel32.func('void *GetCurrentProcess()'),
    closeHandle: kernel32.func('int CloseHandle(void *handle)'),
    localFree: kernel32.func('void *LocalFree(void *memory)'),
    getLastError: kernel32.func('uint32_t GetLastError()'),
    openProcessToken: advapi32.func('int OpenProcessToken(void *process, uint32_t access, _Out_ void **token)'),
    convertStringSid: advapi32.func('int ConvertStringSidToSidW(str16 text, _Out_ void **sid)'),
    convertSidToString: advapi32.func('int ConvertSidToStringSidW(void *sid, _Out_ void **text)'),
    getTokenInformation: advapi32.func('int GetTokenInformation(void *token, int infoClass, void *info, uint32_t length, _Out_ uint32_t *returned)'),
    createRestrictedToken: advapi32.func(
      'int CreateRestrictedToken(void *token, uint32_t flags, uint32_t disableCount, void *disable, uint32_t deleteCount, void *deletePrivileges, uint32_t restrictCount, void *restrict, _Out_ void **restricted)',
    ),
    createProcessAsUser: advapi32.func(
      'int CreateProcessAsUserW(void *token, void *application, void *commandLine, void *processAttributes, void *threadAttributes, int inherit, uint32_t flags, void *environment, void *directory, void *startup, void *info)',
    ),
    getExitCodeProcess: kernel32.func('int GetExitCodeProcess(void *handle, _Out_ uint32_t *code)'),
    impersonateLoggedOnUser: advapi32.func('int ImpersonateLoggedOnUser(void *token)'),
    revertToSelf: advapi32.func('int RevertToSelf()'),
    createFile: kernel32.func(
      'void *CreateFileW(str16 name, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *template)',
    ),
    // `descriptor` is a plain pointer: a Buffer passes its own memory, and null asks only for the size.
    getKernelObjectSecurity: advapi32.func('int GetKernelObjectSecurity(void *handle, uint32_t info, void *descriptor, uint32_t length, _Out_ uint32_t *needed)'),
    descriptorToString: advapi32.func(
      'int ConvertSecurityDescriptorToStringSecurityDescriptorW(void *descriptor, uint32_t revision, uint32_t info, _Out_ void **text, void *length)',
    ),
    /*
     * Copied out with lstrlenW and RtlMoveMemory into a buffer this side owns. Not `koffi.decode(pointer, 'str16')`:
     * `str16` is a pointer type, so that reads the string's first eight bytes as an address and follows it, which
     * crashed the test worker with an access violation.
     */
    wide: (() => {
      const length: (text: Pointer) => number = kernel32.func('int lstrlenW(void *text)');
      const copy: (to: Buffer, from: Pointer, bytes: number) => void = kernel32.func('void RtlMoveMemory(void *to, void *from, size_t bytes)');
      return (pointer: Pointer): string => {
        if (pointer === null) return '';
        const out = Buffer.alloc(length(pointer) * 2);
        if (out.length > 0) copy(out, pointer, out.length);
        return out.toString('utf16le');
      };
    })(),
    leadingPointer: (buffer) => koffi.decode(buffer, 'void *') as Pointer,
  } satisfies Calls;
  return bound;
}

function check(ok: number, what: string, api: Calls): void {
  if (ok === 0) throw new Error(`${what} failed (error ${api.getLastError()})`);
}

/**
 * This process's token with Administrators deny-only and every privilege but change-notify removed. With `withoutUser`
 * the account's own SID is deny-only too, which leaves a token that matches only what every account holds (Everyone,
 * Users, Authenticated Users and the like): another account, as far as an access list can tell.
 */
function restrictedToken(api: Calls, withoutUser = false): Pointer {
  const own: Pointer[] = [null];
  check(api.openProcessToken(api.getCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ASSIGN_PRIMARY | TOKEN_QUERY, own), 'OpenProcessToken', api);
  const sid: Pointer[] = [null];
  try {
    check(api.convertStringSid(ADMINISTRATORS, sid), 'ConvertStringSidToSid', api);
    // TOKEN_USER.User.Sid points into this buffer, which stays alive until the token is made.
    const user = withoutUser ? tokenInformation(api, own[0] ?? null, TOKEN_USER) : null;
    const sids = user === null ? [sid[0] ?? 0n] : [sid[0] ?? 0n, api.leadingPointer(user) ?? 0n];
    const disable = Buffer.alloc(SID_AND_ATTRIBUTES_BYTES * sids.length); // { PSID Sid; DWORD Attributes; } padded to 16 on x64
    sids.forEach((each, index) => disable.writeBigUInt64LE(each, index * SID_AND_ATTRIBUTES_BYTES));
    const restricted: Pointer[] = [null];
    check(
      api.createRestrictedToken(own[0] ?? null, DISABLE_MAX_PRIVILEGE, sids.length, disable, 0, null, 0, null, restricted),
      'CreateRestrictedToken',
      api,
    );
    return restricted[0] ?? null;
  } finally {
    api.localFree(sid[0] ?? null);
    api.closeHandle(own[0] ?? null);
  }
}

/** One token information class, in a buffer of the size the token reports. */
function tokenInformation(api: Calls, token: Pointer, infoClass: number): Buffer {
  const needed = [0];
  api.getTokenInformation(token, infoClass, null, 0, needed); // fails by design, reporting the size it needs
  const size = needed[0] ?? 0;
  if (size < 8) throw new Error(`GetTokenInformation(${infoClass}) reported ${size} bytes (error ${api.getLastError()})`);
  const buffer = Buffer.alloc(size);
  check(api.getTokenInformation(token, infoClass, buffer, buffer.length, needed), `GetTokenInformation(${infoClass})`, api);
  return buffer;
}

/**
 * Opens the pipe at `address` for reading only, on this thread, as an identity that holds neither this account's SID nor
 * Administrators, and says whether the system let it. Reading is the least an access list can grant, and the named pipe
 * default grants it to Everyone. An opened pipe takes one instance for the moment it is held, and is closed at once.
 */
export function openForReadingAsAnotherIdentity(address: string): 'opened' | 'refused' | `failed (error ${number})` {
  const api = calls();
  const token = restrictedToken(api, true);
  try {
    check(api.impersonateLoggedOnUser(token), 'ImpersonateLoggedOnUser', api);
    let pipe: Pointer;
    let failure: number;
    try {
      pipe = api.createFile(address, GENERIC_READ, FILE_SHARE_READ_WRITE, null, OPEN_EXISTING, 0, null);
      failure = api.getLastError();
    } finally {
      check(api.revertToSelf(), 'RevertToSelf', api);
    }
    if (pipe !== null && pipe !== INVALID_HANDLE_VALUE) {
      api.closeHandle(pipe);
      return 'opened';
    }
    return failure === ERROR_ACCESS_DENIED ? 'refused' : `failed (error ${failure})`;
  } finally {
    api.closeHandle(token);
  }
}

/** A SID's string form. */
function sidText(api: Calls, sid: Pointer): string {
  const text: Pointer[] = [null];
  check(api.convertSidToString(sid, text), 'ConvertSidToStringSid', api);
  try {
    return api.wide(text[0] ?? null);
  } finally {
    api.localFree(text[0] ?? null);
  }
}

/**
 * What a failure needs to be read: the owner and access list of the pipe at `address` (opened for reading only, which
 * takes one of its free instances for a moment), and the owner this process gives what it creates.
 */
export function describeEndpoint(address: string): string {
  const api = calls();
  const facts: string[] = [];
  try {
    const own: Pointer[] = [null];
    check(api.openProcessToken(api.getCurrentProcess(), TOKEN_QUERY, own), 'OpenProcessToken', api);
    try {
      const needed = [0];
      api.getTokenInformation(own[0] ?? null, TOKEN_OWNER, null, 0, needed);
      // TOKEN_OWNER is { PSID Owner }: the SID pointer is its first eight bytes, and points into the same buffer.
      const size = needed[0] ?? 0;
      if (size < 8) throw new Error(`GetTokenInformation(TokenOwner) reported ${size} bytes (error ${api.getLastError()})`);
      const owner = Buffer.alloc(size);
      check(api.getTokenInformation(own[0] ?? null, TOKEN_OWNER, owner, owner.length, needed), 'GetTokenInformation(TokenOwner)', api);
      facts.push(`server token owner ${sidText(api, api.leadingPointer(owner))}`);
    } finally {
      api.closeHandle(own[0] ?? null);
    }
  } catch (error) {
    facts.push(`server token owner unreadable: ${String(error)}`);
  }
  try {
    facts.push(pipeDescriptor(api, address));
  } catch (error) {
    facts.push(`pipe descriptor unreadable: ${String(error)}`);
  }
  return facts.join('; ');
}

/** The pipe's owner and access list in SDDL. Throws when either cannot be read. */
function pipeDescriptor(api: Calls, address: string): string {
  const pipe = api.createFile(address, GENERIC_READ | READ_CONTROL, FILE_SHARE_READ_WRITE, null, OPEN_EXISTING, 0, null);
  if (pipe === null || pipe === INVALID_HANDLE_VALUE) return `pipe not opened (error ${api.getLastError()})`;
  try {
    // GetKernelObjectSecurity writes a self-relative descriptor into a buffer this side owns: asked once for the size
    // (it fails by design, with ERROR_INSUFFICIENT_BUFFER), then again with a buffer of that size.
    const info = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION;
    const needed = [0];
    api.getKernelObjectSecurity(pipe, info, null, 0, needed);
    const size = needed[0] ?? 0;
    if (size === 0) return `GetKernelObjectSecurity reported no size (error ${api.getLastError()})`;
    const descriptor = Buffer.alloc(size);
    if (api.getKernelObjectSecurity(pipe, info, descriptor, descriptor.length, needed) === 0) {
      return `GetKernelObjectSecurity failed (error ${api.getLastError()})`;
    }
    const text: Pointer[] = [null];
    check(api.descriptorToString(descriptor, SDDL_REVISION_1, info, text, null), 'ConvertSecurityDescriptorToStringSecurityDescriptor', api);
    try {
      return `pipe ${api.wide(text[0] ?? null)}`;
    } finally {
      api.localFree(text[0] ?? null);
    }
  } finally {
    api.closeHandle(pipe);
  }
}

/** Starts a Node client with a normal-rights token of this account, and reports how its exchange with `address` ended. */
export async function exchangeAsNormalRights(address: string): Promise<ClientOutcome> {
  const api = calls();
  const dir = mkdtempSync(join(tmpdir(), 'throng-restricted-'));
  const probe = join(dir, 'probe.mjs');
  writeFileSync(probe, PROBE);
  const token = restrictedToken(api);
  try {
    // CreateProcessW may write into the command line, so it is a buffer of its own, NUL-terminated.
    const commandLine = Buffer.from(`"${process.execPath}" "${probe}" "${address}"\0`, 'utf16le');
    const startup = Buffer.alloc(STARTUPINFOW_BYTES);
    startup.writeUInt32LE(STARTUPINFOW_BYTES, 0);
    const info = Buffer.alloc(PROCESS_INFORMATION_BYTES);
    check(api.createProcessAsUser(token, null, commandLine, null, null, 0, CREATE_NO_WINDOW, null, null, startup, info), 'CreateProcessAsUserW', api);
    const child = info.readBigUInt64LE(0);
    api.closeHandle(info.readBigUInt64LE(8));
    try {
      // Polled, not waited on: a blocking wait would stop this process's own pipe server from answering the probe.
      const giveUpAt = Date.now() + 12_000;
      const code = [STILL_ACTIVE];
      while (Date.now() < giveUpAt) {
        check(api.getExitCodeProcess(child, code), 'GetExitCodeProcess', api);
        if (code[0] !== STILL_ACTIVE) return OUTCOMES[code[0] ?? -1] ?? 'failed';
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return 'timed out';
    } finally {
      api.closeHandle(child);
    }
  } finally {
    api.closeHandle(token);
    rmSync(dir, { recursive: true, force: true });
  }
}
