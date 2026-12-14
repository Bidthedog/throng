import { createRequire } from 'node:module';
import process from 'node:process';
import { isMainThread } from 'node:worker_threads';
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
   * For an endpoint only elevated clients may use, makes what this process creates from now on owned by Administrators,
   * and returns the function that puts the previous owner back. For any other endpoint it changes nothing.
   */
  ownNewObjects(elevatedClientsOnly: boolean): () => void;
  /**
   * Puts throng's access list on the pipe this process has just started to serve at `address`: SYSTEM and the account
   * allowed to use it, nobody else. Throws when it cannot, so the pipe is not served without it.
   */
  protectPipe(address: string, elevatedClientsOnly: boolean): void;
  /**
   * Whether the process serving the named pipe `address` runs as the current user. `false` when it cannot be told.
   * Throws {@link PipeBusyError} when the pipe stayed busy, and {@link EndpointAbsentError} when no such pipe exists: neither is a refusal.
   */
  pipeServerIsCurrentUser(address: string): boolean;
}

/**
 * Endpoints on Windows (082 FR-026, FR-027). Node creates a named pipe with no security descriptor of its own, which gives
 * it the named pipe default: read access for Everyone and Anonymous (#893). So once `listen` has created the pipe, and
 * before the event loop accepts a single connection, the pipe's access list is replaced with one naming only SYSTEM and
 * the account allowed to use it. Who serves a pipe is told from the server process the pipe names: its account must be the
 * current user's.
 */
export class WindowsEndpointSecurity implements IEndpointSecurity {
  constructor(private readonly port: WindowsSecurityPort = nativeSecurityPort()) {}

  createOwnerOnly(address: string, options?: EndpointOptions): { begin(): void; end(): void; listenCalled(listening: boolean): void } {
    const elevatedClientsOnly = options?.elevatedClientsOnly === true;
    let restore: (() => void) | undefined;
    return {
      begin: () => {
        restore = this.port.ownNewObjects(elevatedClientsOnly);
      },
      // A listen that failed made no pipe of ours: its error reaches the server's own handler.
      listenCalled: (listening) => {
        if (listening) this.port.protectPipe(address, elevatedClientsOnly);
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
/** Every right a pipe has ("FA"). Named in full, not GENERIC_ALL: an access list set on an existing object is stored as given. */
const FILE_ALL_ACCESS = 0x001f_01ff;
const READ_CONTROL = 0x0002_0000;
const ACL_REVISION = 2;
/** An ACL header (8 bytes) and three access-allowed ACEs of at most 8 + 68 bytes each, with room to spare. */
const ACL_BYTES = 512;
const SE_KERNEL_OBJECT = 6;
const DACL_SECURITY_INFORMATION = 0x4;
const PROTECTED_DACL_SECURITY_INFORMATION = 0x8000_0000;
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
/** OWNER RIGHTS: an ACE for it replaces the rights an owner otherwise holds implicitly (read and change the access list). */
const OWNER_RIGHTS = 'S-1-3-4';
/** libuv's `UV_NAMED_PIPE` in `uv_handle_type`. */
const UV_NAMED_PIPE = 7;
/** Room for any pipe name libuv returns, in UTF-8. */
const PIPE_NAME_BYTES = 1024;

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
  /** SetTokenInformation(TokenOwner): the owner the token gives what it creates. */
  setOwner(token: Pointer, infoClass: number, info: { Owner: Pointer }, length: number): number;
  /** `sizeof(TOKEN_OWNER)`. */
  readonly ownerSize: number;
  initializeAcl(acl: Buffer, length: number, revision: number): number;
  addAccessAllowedAce(acl: Buffer, revision: number, mask: number, sid: Pointer): number;
  /** Returns a Win32 error code: 0 is success. */
  setSecurityInfo(handle: Pointer, objectType: number, info: number, owner: null, group: null, dacl: Buffer, sacl: null): number;
  checkTokenMembership(token: null, sid: Pointer, member: number[]): number;
  convertStringSid(text: string, sid: Pointer[]): number;
  equalSid(a: Pointer, b: Pointer): number;
  waitNamedPipe(name: string, timeout: number): number;
  /** The pointer stored in the first eight bytes of `buffer` (TOKEN_USER.User.Sid, TOKEN_OWNER.Owner). */
  leadingPointer(buffer: Buffer): Pointer;
}

/**
 * The libuv calls that find the pipe handle behind a listening server, from the Node (or Electron) binary this process
 * runs, which exports libuv for native addons. Every one is public libuv API.
 */
interface Libuv {
  /** Calls `visit` with every handle on the main thread's loop. */
  walk(visit: (handle: Pointer) => void): void;
  handleGetType(handle: Pointer): number;
  pipeGetsockname(handle: Pointer, buffer: Buffer, size: number[]): number;
  fileno(handle: Pointer, fd: Pointer[]): number;
}

let bound: Win32Security | undefined;
let boundUv: Libuv | undefined;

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
    setOwner: advapi32.func('SetTokenInformation', 'int', ['void *', 'int', koffi.pointer(owner), 'uint32_t']),
    initializeAcl: advapi32.func('int InitializeAcl(void *acl, uint32_t length, uint32_t revision)'),
    addAccessAllowedAce: advapi32.func('int AddAccessAllowedAce(void *acl, uint32_t revision, uint32_t mask, void *sid)'),
    setSecurityInfo: advapi32.func(
      'uint32_t SetSecurityInfo(void *handle, int objectType, uint32_t info, void *owner, void *group, void *dacl, void *sacl)',
    ),
    checkTokenMembership: advapi32.func('int CheckTokenMembership(void *token, void *sid, _Out_ int *member)'),
    convertStringSid: advapi32.func('int ConvertStringSidToSidW(str16 text, _Out_ void **sid)'),
    equalSid: advapi32.func('int EqualSid(void *a, void *b)'),
    leadingPointer: (buffer) => koffi.decode(buffer, 'void *') as Pointer,
    ownerSize: koffi.sizeof(owner) as number,
  } satisfies Win32Security;
  return bound;
}

/** Binds the libuv calls once, as {@link win32} does. The callback type is anonymous for the same reason as the struct. */
function libuv(): Libuv {
  if (boundUv) return boundUv;
  const koffi = require('koffi');
  const host = koffi.load(process.execPath);
  const visitor = koffi.pointer(koffi.proto(null, 'void', ['void *', 'void *']));
  const defaultLoop: () => Pointer = host.func('void *uv_default_loop()');
  const walk: (loop: Pointer, visit: bigint, arg: null) => void = host.func('uv_walk', 'void', ['void *', visitor, 'void *']);
  boundUv = {
    walk: (visit) => {
      const callback = koffi.register((handle: Pointer) => visit(handle), visitor) as bigint;
      try {
        walk(defaultLoop(), callback, null);
      } finally {
        koffi.unregister(callback);
      }
    },
    handleGetType: host.func('int uv_handle_get_type(void *handle)'),
    pipeGetsockname: host.func('int uv_pipe_getsockname(void *handle, void *buffer, _Inout_ size_t *size)'),
    fileno: host.func('int uv_fileno(void *handle, _Out_ void **fd)'),
  } satisfies Libuv;
  return boundUv;
}

const NO_NATIVE_CALLS: WindowsSecurityPort = {
  ownNewObjects: () => () => undefined,
  protectPipe: () => undefined,
  pipeServerIsCurrentUser: () => false,
};

/** The real port. Building it touches no native code; the calls are bound when first used. */
function nativeSecurityPort(): WindowsSecurityPort {
  if (process.platform !== 'win32') return NO_NATIVE_CALLS;
  return {
    ownNewObjects: (elevatedClientsOnly) => ownNewObjects(win32(), elevatedClientsOnly),
    protectPipe: (address, elevatedClientsOnly) => protectPipe(win32(), libuv(), address, elevatedClientsOnly),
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
 * The pipe's access list (#893): full access for SYSTEM and for whoever may use the endpoint, read-control only for its
 * owner, and nothing for anyone else. Applied to one instance, it governs the pipe: every instance there is, and every one
 * libuv creates later ([Named Pipe Security and Access Rights](https://learn.microsoft.com/windows/win32/ipc/named-pipe-security-and-access-rights)).
 *
 * Whoever may use it is also who serves it, since libuv creates each new instance with this process's token, and that
 * needs read, write, access-list and create-instance rights on the pipe. So an endpoint for elevated clients only names
 * Administrators when this process holds them, and names this account when it does not: the de-elevated terminal host
 * runs with Administrators deny-only and could not create its next instance otherwise. That host's access list cannot keep
 * out a normal-rights process of the same account; its hello check does that.
 *
 * Libuv created the pipe with WRITE_DAC on its instance handles, which is what makes this possible. The list is set before
 * the event loop runs, so before any connection is accepted. A client that opened the pipe in the moment between its
 * creation and this call holds at most read access, and every throng server waits for its client to speak first.
 */
function protectPipe(api: Win32Security, uv: Libuv, address: string, elevatedClientsOnly: boolean): void {
  const pipe = servingHandle(uv, address);
  const acl = Buffer.alloc(ACL_BYTES);
  if (api.initializeAcl(acl, acl.length, ACL_REVISION) === 0) throw new Error(`InitializeAcl failed (error ${api.getLastError()})`);
  const allow = (sid: Pointer, mask: number, who: string): void => {
    // AddAccessAllowedAce copies the SID into the ACL, so the SID may be released once this returns.
    if (api.addAccessAllowedAce(acl, ACL_REVISION, mask, sid) === 0) {
      throw new Error(`AddAccessAllowedAce(${who}) failed (error ${api.getLastError()})`);
    }
  };
  withWellKnownSid(api, LOCAL_SYSTEM, (sid) => allow(sid, FILE_ALL_ACCESS, 'system'));
  if (elevatedClientsOnly && holdsAdministrators(api)) {
    withWellKnownSid(api, ADMINISTRATORS, (sid) => allow(sid, FILE_ALL_ACCESS, 'administrators'));
  } else {
    // TOKEN_USER.User.Sid points into this buffer, which outlives the call that copies it.
    const user = withToken(api, api.getCurrentProcess(), TOKEN_QUERY, (token) => tokenInformation(api, token, TOKEN_USER));
    allow(api.leadingPointer(user), FILE_ALL_ACCESS, 'user');
  }
  withWellKnownSid(api, OWNER_RIGHTS, (sid) => allow(sid, READ_CONTROL, 'owner rights'));
  // Protected: the list is the whole of it, with nothing inherited or merged in.
  const failure = api.setSecurityInfo(pipe, SE_KERNEL_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, null, null, acl, null);
  if (failure !== 0) throw new Error(`SetSecurityInfo on the pipe failed (error ${failure})`);
}

/** Whether this process's token holds Administrators enabled: elevated, not a normal-rights token where it is deny-only. */
function holdsAdministrators(api: Win32Security): boolean {
  const member = [0];
  const ok = withWellKnownSid(api, ADMINISTRATORS, (sid) => api.checkTokenMembership(null, sid, member));
  if (ok === 0) throw new Error(`CheckTokenMembership failed (error ${api.getLastError()})`);
  return (member[0] ?? 0) !== 0;
}

/**
 * The instance handle of the pipe this process serves at `address`, found among the main loop's libuv handles: a bound
 * pipe server is the only kind whose socket name is its address. Node offers no handle for a pipe server on Windows.
 */
function servingHandle(uv: Libuv, address: string): Pointer {
  // A worker has its own loop, and libuv's default loop belongs to the main thread.
  if (!isMainThread) throw new Error('an owner-only pipe is served from the main thread only');
  const wanted = pipeKey(address);
  let found: Pointer = null;
  let fault: unknown;
  uv.walk((handle) => {
    // Nothing may throw across the native callback; a fault is carried out and rethrown below.
    try {
      if (found !== null || uv.handleGetType(handle) !== UV_NAMED_PIPE) return;
      const name = Buffer.alloc(PIPE_NAME_BYTES);
      const size = [name.length];
      if (uv.pipeGetsockname(handle, name, size) !== 0 || pipeKey(name.toString('utf8', 0, size[0] ?? 0)) !== wanted) return;
      const fd: Pointer[] = [null];
      if (uv.fileno(handle, fd) === 0) found = fd[0] ?? null;
    } catch (error) {
      fault = error;
      logCaught('windows-endpoint-security: read a libuv handle while finding the served pipe', error);
    }
  });
  if (fault !== undefined) throw fault instanceof Error ? fault : new Error(String(fault));
  if (found === null) throw new Error(`no pipe served at ${address} was found to protect`);
  return found;
}

/** A pipe address with its `\\.\pipe\` or `\\?\pipe\` prefix removed, case folded as Windows compares pipe names. */
function pipeKey(address: string): string {
  return address.replaceAll('/', '\\').replace(/^\\\\[.?]\\pipe\\/i, '').toLowerCase();
}

/**
 * Makes what this process creates owned by Administrators, for an endpoint only elevated clients may use, and returns the
 * function that puts the previous owner back. The access list {@link protectPipe} sets decides who may use the pipe and
 * caps what its owner may do; the owner makes the pipe an administrators' object to every tool that reads it.
 */
function ownNewObjects(api: Win32Security, elevatedClientsOnly: boolean): () => void {
  if (!elevatedClientsOnly) return () => undefined;
  return withToken(api, api.getCurrentProcess(), TOKEN_QUERY | TOKEN_ADJUST_DEFAULT, (token) => ownNewObjectsAsAdministrators(api, token)) ?? (() => undefined);
}

/**
 * #880: Windows usually makes an administrator's objects owned by Administrators, but not always (a policy, or the
 * built-in Administrator account, can make the user the owner). So, for an endpoint only elevated clients may use, the
 * owner is set to Administrators for the creation.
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
