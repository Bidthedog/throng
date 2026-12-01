import { createRequire } from 'node:module';
import process from 'node:process';
import { logExpected, type IProtectionCopy } from '@throng/core';

/** Stands for a list that could not be read; never a real SDDL string. */
const UNREADABLE = '\0unreadable';

/**
 * A Windows file's discretionary access control list in SDDL text, with its flags (`D:PAI(...)`): the DACL only, so the
 * owner and the audit list stay the new file's own.
 */
export type WindowsProtection = string;

/**
 * The two Win32 calls the copy needs, behind a seam so the rules are testable without Windows. Both throw when the system
 * refuses; `readDacl` answers `null` when there is no file at `path`.
 */
export interface WindowsAclPort {
  readDacl(path: string): WindowsProtection | null;
  writeDacl(path: string, sddl: WindowsProtection): void;
}

/**
 * Takes a file's access control list and puts it on its replacement (082 FR-090, FR-090a). A new file in a folder
 * inherits that folder's entries; a file the user shared with one more account carries entries the new one lacks. The list
 * is read and set in process: a save runs this twice, and two PowerShell starts made every settings save take seconds.
 */
export class WindowsProtectionCopy implements IProtectionCopy {
  constructor(private readonly port: WindowsAclPort = nativeAclPort()) {}

  capture(path: string): Promise<WindowsProtection | null> {
    try {
      const sddl = this.port.readDacl(path);
      return Promise.resolve(sddl === null || sddl === '' ? null : sddl);
    } catch (error) {
      // The list may exist but cannot be read, so the replacement cannot be shown to carry it and the save writes into the
      // existing file (082 FR-014d, FR-090a).
      logExpected('protection-copy: read acl', 'a list that cannot be read cannot be carried, so the save writes into the existing file', error);
      return Promise.resolve(UNREADABLE);
    }
  }

  applyTo(tmpPath: string, captured: unknown): Promise<boolean> {
    if (captured === UNREADABLE || typeof captured !== 'string') return Promise.resolve(false);
    try {
      this.port.writeDacl(tmpPath, captured);
      return Promise.resolve(true);
    } catch (error) {
      logExpected('protection-copy: set acl', 'a list that cannot be set makes the save write into the existing file', error);
      return Promise.resolve(false);
    }
  }
}

const require = createRequire(import.meta.url);

const SE_FILE_OBJECT = 1;
const DACL_SECURITY_INFORMATION = 0x4;
const PROTECTED_DACL_SECURITY_INFORMATION = 0x8000_0000;
const UNPROTECTED_DACL_SECURITY_INFORMATION = 0x2000_0000;
const SE_DACL_PROTECTED = 0x1000;
const SDDL_REVISION_1 = 1;
const ERROR_SUCCESS = 0;
const ERROR_FILE_NOT_FOUND = 2;
const ERROR_PATH_NOT_FOUND = 3;

/** A native pointer as koffi 3 hands it over: a BigInt address, or `null` for NULL. */
type Pointer = bigint | null;

/** The Win32 calls, bound once per process. Every `BOOL` is declared `int` and tested against 0. */
interface Win32Acl {
  localFree(memory: Pointer): Pointer;
  getLastError(): number;
  getNamedSecurityInfo(
    path: string,
    objectType: number,
    info: number,
    owner: null,
    group: null,
    dacl: Pointer[],
    sacl: null,
    descriptor: Pointer[],
  ): number;
  setNamedSecurityInfo(path: string, objectType: number, info: number, owner: null, group: null, dacl: Pointer, sacl: null): number;
  descriptorToString(descriptor: Pointer, revision: number, info: number, text: Pointer[], length: null): number;
  stringToDescriptor(text: string, revision: number, descriptor: Pointer[], length: null): number;
  getDacl(descriptor: Pointer, present: number[], dacl: Pointer[], defaulted: number[]): number;
  getControl(descriptor: Pointer, control: number[], revision: number[]): number;
  /** The UTF-16 text at `pointer`. `decode(pointer, 'str16')` would read the text's first characters as an address. */
  string16(pointer: Pointer): string;
}

let bound: Win32Acl | undefined;

/** Binds the calls the first time one is needed, and never again: koffi's functions are process-wide. */
function win32(): Win32Acl {
  if (bound) return bound;
  const koffi = require('koffi');
  const kernel32 = koffi.load('kernel32.dll');
  const advapi32 = koffi.load('advapi32.dll');
  bound = {
    localFree: kernel32.func('void *LocalFree(void *memory)'),
    getLastError: kernel32.func('uint32_t GetLastError()'),
    getNamedSecurityInfo: advapi32.func(
      'uint32_t GetNamedSecurityInfoW(str16 path, int objectType, uint32_t info, void *owner, void *group, _Out_ void **dacl, void *sacl, _Out_ void **descriptor)',
    ),
    setNamedSecurityInfo: advapi32.func(
      'uint32_t SetNamedSecurityInfoW(str16 path, int objectType, uint32_t info, void *owner, void *group, void *dacl, void *sacl)',
    ),
    descriptorToString: advapi32.func(
      'int ConvertSecurityDescriptorToStringSecurityDescriptorW(void *descriptor, uint32_t revision, uint32_t info, _Out_ void **text, void *length)',
    ),
    stringToDescriptor: advapi32.func(
      'int ConvertStringSecurityDescriptorToSecurityDescriptorW(str16 text, uint32_t revision, _Out_ void **descriptor, void *length)',
    ),
    getDacl: advapi32.func('int GetSecurityDescriptorDacl(void *descriptor, _Out_ int *present, _Out_ void **dacl, _Out_ int *defaulted)'),
    getControl: advapi32.func('int GetSecurityDescriptorControl(void *descriptor, _Out_ uint16_t *control, _Out_ uint32_t *revision)'),
    string16: (pointer) => koffi.decode.string16(pointer) as string,
  } satisfies Win32Acl;
  return bound;
}

/** The real port. Building it touches no native code; the calls are bound when first used. */
function nativeAclPort(): WindowsAclPort {
  if (process.platform !== 'win32') {
    const unsupported = (): never => {
      throw new Error('access control lists are read only on Windows');
    };
    return { readDacl: unsupported, writeDacl: unsupported };
  }
  return { readDacl: (path) => readDacl(win32(), path), writeDacl: (path, sddl) => writeDacl(win32(), path, sddl) };
}

function readDacl(api: Win32Acl, path: string): WindowsProtection | null {
  const dacl: Pointer[] = [null];
  const descriptor: Pointer[] = [null];
  const status = api.getNamedSecurityInfo(path, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, null, null, dacl, null, descriptor);
  if (status === ERROR_FILE_NOT_FOUND || status === ERROR_PATH_NOT_FOUND) return null; // a first write: nothing to carry
  if (status !== ERROR_SUCCESS) throw new Error(`GetNamedSecurityInfo failed (error ${status})`);
  try {
    // The DACL section's text carries its flags with it: P for a protected list, AI for one that takes inherited entries.
    const text: Pointer[] = [null];
    if (api.descriptorToString(descriptor[0] ?? null, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, text, null) === 0) {
      throw new Error(`ConvertSecurityDescriptorToStringSecurityDescriptor failed (error ${api.getLastError()})`);
    }
    try {
      return api.string16(text[0] ?? null);
    } finally {
      api.localFree(text[0] ?? null);
    }
  } finally {
    api.localFree(descriptor[0] ?? null); // `dacl` points into the descriptor, so it goes with it
  }
}

/**
 * Sets the DACL in `sddl` on `path`, as Set-Acl did: the DACL only, protected from inheritance when the original was, and
 * otherwise taking the folder's inherited entries afresh.
 */
function writeDacl(api: Win32Acl, path: string, sddl: WindowsProtection): void {
  const descriptor: Pointer[] = [null];
  if (api.stringToDescriptor(sddl, SDDL_REVISION_1, descriptor, null) === 0) {
    throw new Error(`ConvertStringSecurityDescriptorToSecurityDescriptor failed (error ${api.getLastError()})`);
  }
  try {
    const sd = descriptor[0] ?? null;
    const present = [0];
    const defaulted = [0];
    const dacl: Pointer[] = [null];
    if (api.getDacl(sd, present, dacl, defaulted) === 0) throw new Error(`GetSecurityDescriptorDacl failed (error ${api.getLastError()})`);
    if (present[0] === 0) throw new Error('the captured list holds no DACL section');
    const control = [0];
    const revision = [0];
    if (api.getControl(sd, control, revision) === 0) throw new Error(`GetSecurityDescriptorControl failed (error ${api.getLastError()})`);
    const inheritance = ((control[0] ?? 0) & SE_DACL_PROTECTED) !== 0 ? PROTECTED_DACL_SECURITY_INFORMATION : UNPROTECTED_DACL_SECURITY_INFORMATION;
    // A present DACL whose pointer is NULL is a null DACL ("D:NO_ACCESS_CONTROL"), and is set as one: the copy is faithful.
    const status = api.setNamedSecurityInfo(path, SE_FILE_OBJECT, (DACL_SECURITY_INFORMATION | inheritance) >>> 0, null, null, dacl[0] ?? null, null);
    if (status !== ERROR_SUCCESS) throw new Error(`SetNamedSecurityInfo failed (error ${status})`);
  } finally {
    api.localFree(descriptor[0] ?? null);
  }
}
