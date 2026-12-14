import { createRequire } from 'node:module';
import process from 'node:process';
import { EndpointAbsentError, logCaught, logExpected, type EndpointOptions, type IEndpointSecurity } from '@throng/core';

/** Every instance of the pipe was busy for the whole wait: who serves it was not asked, so nothing is known (082 FR-027). */
export class PipeBusyError extends Error {
  constructor() {
    super('the pipe was busy, so the account serving it could not be checked');
    this.name = 'PipeBusyError';
  }
}

/**
 * The Windows calls the endpoint rules need, behind a seam so the rules are testable without Windows.
 */
export interface WindowsSecurityPort {
  /**
   * Makes objects this process creates from now on reachable by the current user and the system only, and returns the
   * function that puts the previous setting back. A named pipe made with no explicit security takes this setting.
   */
  restrictNewObjectsToCurrentUser(elevatedClientsOnly: boolean): () => void;
  /**
   * Whether the process serving the named pipe `address` runs as the current user. `false` when it cannot be told.
   * Throws {@link PipeBusyError} when the pipe stayed busy, and {@link EndpointAbsentError} when no such pipe exists: neither is a refusal.
   */
  pipeServerIsCurrentUser(address: string): boolean;
}

/**
 * Endpoints on Windows (082 FR-026, FR-027). A pipe created by Node takes the process's default access list, which lets
 * other accounts read it. So, for the moment the pipe is created, that default is narrowed to the current user and the
 * system, and put back at once. Who serves a pipe is told from the server process the pipe names: its account must be the
 * current user's.
 */
export class WindowsEndpointSecurity implements IEndpointSecurity {
  constructor(private readonly port: WindowsSecurityPort = nativeSecurityPort()) {}

  createOwnerOnly(_address: string, options?: EndpointOptions): { begin(): void; end(): void } {
    let restore: (() => void) | undefined;
    return {
      begin: () => {
        restore = this.port.restrictNewObjectsToCurrentUser(options?.elevatedClientsOnly === true);
      },
      end: () => {
        const put = restore;
        restore = undefined;
        put?.();
      },
    };
  }

  confirmPeerIsCurrentUser(address: string): Promise<boolean> {
    try {
      return Promise.resolve(this.port.pipeServerIsCurrentUser(address));
    } catch (error) {
      // Not answers: the caller treats a busy pipe as unconfirmed and a missing one as absent.
      if (error instanceof PipeBusyError || error instanceof EndpointAbsentError) return Promise.reject(error);
      logCaught('windows-endpoint-security: confirm the pipe server', error);
      return Promise.resolve(false);
    }
  }
}

const require = createRequire(import.meta.url);

const TOKEN_QUERY = 0x0008;
const TOKEN_ADJUST_DEFAULT = 0x0080;
const TOKEN_USER = 1;
const TOKEN_OWNER = 4;
const TOKEN_DEFAULT_DACL = 6;
const GENERIC_ALL = 0x10000000;
const ACL_REVISION = 2;
/** An ACL header (8 bytes) and two access-allowed ACEs of at most 8 + 68 bytes each, with room to spare. */
const ACL_BYTES = 512;
const FILE_READ_ATTRIBUTES = 0x80;
const FILE_SHARE_READ_WRITE = 3;
const OPEN_EXISTING = 3;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const INVALID_HANDLE_VALUE = 0xffff_ffff_ffff_ffffn;
const ERROR_FILE_NOT_FOUND = 2;
const ERROR_PIPE_BUSY = 231;
const PIPE_BUSY_ATTEMPTS = 4;
const PIPE_BUSY_WAIT_MS = 500;
const LOCAL_SYSTEM = 'S-1-5-18';
const ADMINISTRATORS = 'S-1-5-32-544';

/** A native pointer or handle as koffi 3 hands it over: a BigInt address, or `null` for NULL. */
type Pointer = bigint | null;

/**
 * The Win32 calls, bound once per process. Every `BOOL` is declared `int` and tested against 0, since koffi's `bool` reads
 * only the low bit of the returned register.
 */
interface Win32Security {
  getCurrentProcess(): Pointer;
  closeHandle(handle: Pointer): number;
  localFree(memory: Pointer): Pointer;
  getLastError(): number;
  openProcess(access: number, inherit: number, pid: number): Pointer;
  createFile(name: string, access: number, share: number, security: null, disposition: number, flags: number, template: null): Pointer;
  getServerPid(pipe: Pointer, pid: number[]): number;
  openProcessToken(process: Pointer, access: number, token: Pointer[]): number;
  getTokenInformation(token: Pointer, infoClass: number, info: Buffer | null, length: number, returned: number[]): number;
  setDefaultDacl(token: Pointer, infoClass: number, info: { DefaultDacl: Buffer | Pointer }, length: number): number;
  /** SetTokenInformation(TokenOwner): the owner the token gives what it creates. */
  setOwner(token: Pointer, infoClass: number, info: { Owner: Pointer }, length: number): number;
  /** `sizeof(TOKEN_OWNER)`. */
  readonly ownerSize: number;
  initializeAcl(acl: Buffer, length: number, revision: number): number;
  addAccessAllowedAce(acl: Buffer, revision: number, mask: number, sid: Pointer): number;
  convertStringSid(text: string, sid: Pointer[]): number;
  equalSid(a: Pointer, b: Pointer): number;
  waitNamedPipe(name: string, timeout: number): number;
  /** The pointer stored in the first eight bytes of `buffer` (TOKEN_USER.User.Sid, TOKEN_DEFAULT_DACL.DefaultDacl). */
  leadingPointer(buffer: Buffer): Pointer;
  /** `sizeof(TOKEN_DEFAULT_DACL)`. */
  readonly defaultDaclSize: number;
}

let bound: Win32Security | undefined;

/**
 * Binds the calls the first time one is needed, and never again: koffi's types and functions are process-wide, and the UI
 * builds several {@link WindowsEndpointSecurity} instances. The one struct is anonymous, so even a bind that failed part way
 * and is tried again registers no duplicate name.
 */
function win32(): Win32Security {
  if (bound) return bound;
  const koffi = require('koffi');
  const kernel32 = koffi.load('kernel32.dll');
  const advapi32 = koffi.load('advapi32.dll');
  const defaultDacl = koffi.struct({ DefaultDacl: 'void *' });
  const owner = koffi.struct({ Owner: 'void *' });
  bound = {
    getCurrentProcess: kernel32.func('void *GetCurrentProcess()'),
    closeHandle: kernel32.func('int CloseHandle(void *handle)'),
    localFree: kernel32.func('void *LocalFree(void *memory)'),
    getLastError: kernel32.func('uint32_t GetLastError()'),
    openProcess: kernel32.func('void *OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
    createFile: kernel32.func(
      'void *CreateFileW(str16 name, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *template)',
    ),
    getServerPid: kernel32.func('int GetNamedPipeServerProcessId(void *pipe, _Out_ uint32_t *pid)'),
    waitNamedPipe: kernel32.func('int WaitNamedPipeW(str16 name, uint32_t timeout)'),
    openProcessToken: advapi32.func('int OpenProcessToken(void *process, uint32_t access, _Out_ void **token)'),
    // `info` is a plain pointer: a Buffer passes its own memory, and null asks only for the size.
    getTokenInformation: advapi32.func('int GetTokenInformation(void *token, int infoClass, void *info, uint32_t length, _Out_ uint32_t *returned)'),
    setDefaultDacl: advapi32.func('SetTokenInformation', 'int', ['void *', 'int', koffi.pointer(defaultDacl), 'uint32_t']),
    setOwner: advapi32.func('SetTokenInformation', 'int', ['void *', 'int', koffi.pointer(owner), 'uint32_t']),
    initializeAcl: advapi32.func('int InitializeAcl(void *acl, uint32_t length, uint32_t revision)'),
    addAccessAllowedAce: advapi32.func('int AddAccessAllowedAce(void *acl, uint32_t revision, uint32_t mask, void *sid)'),
    convertStringSid: advapi32.func('int ConvertStringSidToSidW(str16 text, _Out_ void **sid)'),
    equalSid: advapi32.func('int EqualSid(void *a, void *b)'),
    leadingPointer: (buffer) => koffi.decode(buffer, 'void *') as Pointer,
    defaultDaclSize: koffi.sizeof(defaultDacl) as number,
    ownerSize: koffi.sizeof(owner) as number,
  } satisfies Win32Security;
  return bound;
}

const NO_NATIVE_CALLS: WindowsSecurityPort = {
  restrictNewObjectsToCurrentUser: () => () => undefined,
  pipeServerIsCurrentUser: () => false,
};

/** The real port. Building it touches no native code; the calls are bound when first used. */
function nativeSecurityPort(): WindowsSecurityPort {
  if (process.platform !== 'win32') return NO_NATIVE_CALLS;
  return {
    restrictNewObjectsToCurrentUser: (elevatedClientsOnly) => restrictNewObjectsToCurrentUser(win32(), elevatedClientsOnly),
    pipeServerIsCurrentUser: (address) => pipeServerIsCurrentUser(win32(), address),
  };
}

/** One token information class, in a buffer of exactly the size the token reports. Throws when it cannot be read. */
function tokenInformation(api: Win32Security, token: Pointer, infoClass: number): Buffer {
  const needed = [0];
  api.getTokenInformation(token, infoClass, null, 0, needed); // fails by design, reporting the size it needs
  const size = needed[0] ?? 0;
  if (size === 0) throw new Error(`GetTokenInformation(${infoClass}) reported no size (error ${api.getLastError()})`);
  const buffer = Buffer.alloc(size);
  if (api.getTokenInformation(token, infoClass, buffer, size, needed) === 0) {
    throw new Error(`GetTokenInformation(${infoClass}) failed (error ${api.getLastError()})`);
  }
  return buffer;
}

function withToken<T>(api: Win32Security, owner: Pointer, access: number, use: (token: Pointer) => T): T {
  const token: Pointer[] = [null];
  if (api.openProcessToken(owner, access, token) === 0) throw new Error(`OpenProcessToken failed (error ${api.getLastError()})`);
  try {
    return use(token[0] ?? null);
  } finally {
    api.closeHandle(token[0] ?? null);
  }
}

/** A well-known SID from its string form, released with LocalFree once `use` returns. */
function withWellKnownSid<T>(api: Win32Security, text: string, use: (sid: Pointer) => T): T {
  const sid: Pointer[] = [null];
  if (api.convertStringSid(text, sid) === 0) throw new Error(`ConvertStringSidToSid(${text}) failed (error ${api.getLastError()})`);
  try {
    return use(sid[0] ?? null);
  } finally {
    api.localFree(sid[0] ?? null);
  }
}

/**
 * Narrows the token's default DACL to the allowed client and the system, and returns the function that puts the previous one
 * back. Throws, before changing anything, when the previous DACL cannot be read: restoring a DACL that was never read would
 * leave the token with none, and objects made with no default DACL get no protection at all.
 */
function restrictNewObjectsToCurrentUser(api: Win32Security, elevatedClientsOnly: boolean): () => void {
  return withToken(api, api.getCurrentProcess(), TOKEN_QUERY | TOKEN_ADJUST_DEFAULT, (token) => {
    // `previous` holds the token's own TOKEN_DEFAULT_DACL, whose DefaultDacl points into the same buffer (or is NULL when the
    // token has none), so the buffer is what the restore passes back.
    const previous = tokenInformation(api, token, TOKEN_DEFAULT_DACL);
    const user = tokenInformation(api, token, TOKEN_USER); // TOKEN_USER.User.Sid points into this buffer
    const acl = Buffer.alloc(ACL_BYTES);
    if (api.initializeAcl(acl, acl.length, ACL_REVISION) === 0) throw new Error(`InitializeAcl failed (error ${api.getLastError()})`);
    const allow = (sid: Pointer, who: string): void => {
      // AddAccessAllowedAce copies the SID into the ACL, so the SID may be released once this returns.
      if (api.addAccessAllowedAce(acl, ACL_REVISION, GENERIC_ALL, sid) === 0) {
        throw new Error(`AddAccessAllowedAce(${who}) failed (error ${api.getLastError()})`);
      }
    };
    // Who may open the endpoint: the current user, or (for a host an elevated component started) the Administrators group,
    // which a normal-rights token of the same user holds only as deny-only and so cannot use.
    if (elevatedClientsOnly) withWellKnownSid(api, ADMINISTRATORS, (sid) => allow(sid, 'administrators'));
    else allow(api.leadingPointer(user), 'user');
    withWellKnownSid(api, LOCAL_SYSTEM, (sid) => allow(sid, 'system'));
    // The token copies the ACL, so `acl` need not outlive this call.
    if (api.setDefaultDacl(token, TOKEN_DEFAULT_DACL, { DefaultDacl: acl }, api.defaultDaclSize) === 0) {
      throw new Error(`SetTokenInformation(TokenDefaultDacl) failed (error ${api.getLastError()})`);
    }
    const restoreOwner = elevatedClientsOnly ? ownNewObjectsAsAdministrators(api, token) : undefined;
    return () => {
      restoreOwner?.();
      try {
        withToken(api, api.getCurrentProcess(), TOKEN_ADJUST_DEFAULT, (again) => {
          // Read from `previous` here, so the buffer the pointer leads into is alive for the call.
          if (api.setDefaultDacl(again, TOKEN_DEFAULT_DACL, { DefaultDacl: api.leadingPointer(previous) }, api.defaultDaclSize) === 0) {
            throw new Error(`SetTokenInformation(TokenDefaultDacl) restore failed (error ${api.getLastError()})`);
          }
        });
      } catch (error) {
        logCaught('windows-endpoint-security: restore the default access list', error);
      }
    };
  });
}

/**
 * #880: who may use a named pipe made with no security descriptor of its own, which is how Node makes one, is decided by
 * the pipe's owner, not by the token's default DACL. Such a pipe takes the named pipe default (CreateNamedPipeW, its
 * lpSecurityAttributes): full control to SYSTEM, Administrators and the creator owner, read to Everyone and Anonymous.
 * Windows usually makes an administrator's objects owned by Administrators, but not always (a policy, or the built-in
 * Administrator account, can make the user the owner), and an owner that is the user hands full control to every
 * normal-rights process of the same account. So, for an endpoint only elevated clients may use, the owner is set to
 * Administrators for the creation: a normal-rights process then holds read access at most, and cannot send a request.
 *
 * Returns the function that puts the previous owner back, or nothing when the owner could not be changed: a token that
 * holds Administrators deny-only (the de-elevated terminal host) cannot name it as owner, and that endpoint keeps the
 * owner it had.
 */
function ownNewObjectsAsAdministrators(api: Win32Security, token: Pointer): (() => void) | undefined {
  let previous: Buffer;
  try {
    // TOKEN_OWNER.Owner points into this buffer, so the buffer is what the restore passes back.
    previous = tokenInformation(api, token, TOKEN_OWNER);
  } catch (error) {
    logCaught('windows-endpoint-security: read the default owner', error);
    return undefined;
  }
  // The token copies the SID, so it may be released once this returns.
  const changed = withWellKnownSid(api, ADMINISTRATORS, (sid) => api.setOwner(token, TOKEN_OWNER, { Owner: sid }, api.ownerSize) !== 0);
  if (!changed) {
    logExpected(
      'windows-endpoint-security: own the endpoint as Administrators',
      'a token that holds Administrators deny-only cannot name it as owner; the endpoint keeps its default owner',
      new Error(`SetTokenInformation(TokenOwner) failed (error ${api.getLastError()})`),
    );
    return undefined;
  }
  return () => {
    try {
      withToken(api, api.getCurrentProcess(), TOKEN_ADJUST_DEFAULT, (again) => {
        // Read from `previous` here, so the buffer the pointer leads into is alive for the call.
        if (api.setOwner(again, TOKEN_OWNER, { Owner: api.leadingPointer(previous) }, api.ownerSize) === 0) {
          throw new Error(`SetTokenInformation(TokenOwner) restore failed (error ${api.getLastError()})`);
        }
      });
    } catch (error) {
      logCaught('windows-endpoint-security: restore the default owner', error);
    }
  };
}

function pipeServerIsCurrentUser(api: Win32Security, address: string): boolean {
  // Opened for its attributes only: nothing is read from, or written to, the server.
  let pipe: Pointer = null;
  for (let attempt = 0; attempt < PIPE_BUSY_ATTEMPTS && pipe === null; attempt += 1) {
    const opened = api.createFile(address, FILE_READ_ATTRIBUTES, FILE_SHARE_READ_WRITE, null, OPEN_EXISTING, 0, null);
    // CreateFileW answers INVALID_HANDLE_VALUE on failure, never NULL. koffi keeps the thread's last error across its calls.
    if (opened !== null && opened !== INVALID_HANDLE_VALUE) {
      pipe = opened;
      break;
    }
    const failure = api.getLastError();
    if (failure === ERROR_FILE_NOT_FOUND) throw new EndpointAbsentError(); // no pipe of that name: nobody serves it
    if (failure !== ERROR_PIPE_BUSY) return false; // access refused, or another fault: not confirmed
    api.waitNamedPipe(address, PIPE_BUSY_WAIT_MS); // every instance is in use: wait for one to free
  }
  if (pipe === null) throw new PipeBusyError(); // busy throughout: not a refusal
  try {
    const pid = [0];
    if (api.getServerPid(pipe, pid) === 0) return false;
    const serverProcess = api.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0] ?? 0);
    if (serverProcess === null) return false;
    try {
      // A server whose token this process may not read (an elevated one, say) cannot be confirmed: that is an answer, not a fault.
      const serverToken: Pointer[] = [null];
      if (api.openProcessToken(serverProcess, TOKEN_QUERY, serverToken) === 0) return false;
      let theirs: Buffer;
      try {
        theirs = tokenInformation(api, serverToken[0] ?? null, TOKEN_USER);
      } finally {
        api.closeHandle(serverToken[0] ?? null);
      }
      const mine = withToken(api, api.getCurrentProcess(), TOKEN_QUERY, (token) => tokenInformation(api, token, TOKEN_USER));
      return api.equalSid(api.leadingPointer(theirs), api.leadingPointer(mine)) !== 0;
    } finally {
      api.closeHandle(serverProcess);
    }
  } finally {
    api.closeHandle(pipe);
  }
}
