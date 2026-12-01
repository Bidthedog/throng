import { createRequire } from 'node:module';
import process from 'node:process';
import { logCaught } from '@throng/core';

const require = createRequire(import.meta.url);

const TOKEN_QUERY = 0x0008;
const TOKEN_USER = 1;

/** The part of koffi the reader uses, so a test can stand in for it. */
export interface KoffiLike {
  load(library: string): { func(declaration: string): (...args: never[]) => unknown };
  /**
   * `decode(pointer, type)` reads a value of `type` stored AT `pointer`. For a string type that value is itself a pointer, so
   * `decode(text, 'str16')` would read the text's first characters as an address. `decode.string16` reads the text there.
   */
  decode: ((value: unknown, type: string) => unknown) & { string16(pointer: unknown): string };
}

/**
 * Makes the reader of this account's string SID (`S-1-5-21-...`). The answer is kept: an account's SID does not change while
 * the process runs. `undefined` when it cannot be read.
 */
export function makeAccountSidReader(koffi: KoffiLike): () => string | undefined {
  let answer: { sid: string | undefined } | undefined;
  return () => {
    if (answer) return answer.sid;
    let sid: string | undefined;
    try {
      const kernel32 = koffi.load('kernel32.dll');
      const advapi32 = koffi.load('advapi32.dll');
      const getCurrentProcess = kernel32.func('void *GetCurrentProcess()') as unknown as () => unknown;
      const closeHandle = kernel32.func('int CloseHandle(void *handle)') as unknown as (handle: unknown) => number;
      const localFree = kernel32.func('void *LocalFree(void *mem)') as unknown as (mem: unknown) => unknown;
      const openProcessToken = advapi32.func('int OpenProcessToken(void *process, uint32_t access, _Out_ void **token)') as unknown as (
        p: unknown,
        a: number,
        t: unknown[],
      ) => number;
      // `info` is a plain pointer: a Buffer passes its own memory, and null asks only for the size.
      const getTokenInformation = advapi32.func(
        'int GetTokenInformation(void *token, int infoClass, void *info, uint32_t length, _Out_ uint32_t *returned)',
      ) as unknown as (token: unknown, infoClass: number, info: Buffer | null, length: number, returned: number[]) => number;
      const toString = advapi32.func('int ConvertSidToStringSidW(void *sid, _Out_ void **text)') as unknown as (sid: unknown, text: unknown[]) => number;

      const token: unknown[] = [null];
      if (openProcessToken(getCurrentProcess(), TOKEN_QUERY, token) !== 0) {
        try {
          const needed = [0];
          getTokenInformation(token[0], TOKEN_USER, null, 0, needed); // fails by design, reporting the size it needs
          const buffer = Buffer.alloc(needed[0] ?? 0);
          if (buffer.length > 0 && getTokenInformation(token[0], TOKEN_USER, buffer, buffer.length, needed) !== 0) {
            const owner = koffi.decode(buffer, 'void *'); // TOKEN_USER.User.Sid, the first member, points into `buffer`
            const text: unknown[] = [null];
            if (toString(owner, text) !== 0) {
              try {
                sid = koffi.decode.string16(text[0]);
              } finally {
                localFree(text[0]);
              }
            }
          }
        } finally {
          closeHandle(token[0]);
        }
      }
    } catch (error) {
      logCaught('windows-account-sid: read the account SID', error);
    }
    answer = { sid };
    return sid;
  };
}

let reader: (() => string | undefined) | undefined;

/**
 * The string SID of the account this process runs as, or `undefined` when it cannot be read or this is not Windows
 * (082 FR-026). A user name is not an identity: two accounts can share one across domains, and a name can be chosen to
 * collide. The SID is what the system itself checks, so the endpoint names derive from it.
 */
export function windowsAccountSid(): string | undefined {
  if (process.platform !== 'win32') return undefined;
  try {
    reader ??= makeAccountSidReader(require('koffi') as KoffiLike);
  } catch (error) {
    logCaught('windows-account-sid: load koffi', error);
    return undefined;
  }
  return reader();
}
