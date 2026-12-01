/**
 * 082 FR-026, T244 — the account SID reader may be called more than once in a process (the UI reads it for the pipe and
 * again for the legacy name), and it must read the SID text where ConvertSidToStringSidW put it.
 *
 * koffi's `decode(pointer, 'str16')` reads a string POINTER stored at `pointer`, so handing it the text itself made the real
 * koffi read "S-1-5-…" as an address and crash the process with an access violation (0xC0000005), before any endpoint
 * listened. The stand-in models that: the generic decode refuses a string type, and only `decode.string16` reads text.
 *
 * Layer: unit — a stand-in for koffi; the Windows contract test reads the real SID.
 */
import { describe, expect, it } from 'vitest';
import { makeAccountSidReader, type KoffiLike } from '../../src/windows-account-sid.js';

const TEXT = Symbol('the SID text ConvertSidToStringSidW allocated');

function fakeKoffi(): { koffi: KoffiLike; loads: string[] } {
  const loads: string[] = [];
  const func = (declaration: string) => (...args: never[]): unknown => {
    const out = args as unknown as unknown[][];
    if (declaration.includes(' OpenProcessToken(')) (out[2] as unknown[])[0] = 'token';
    if (declaration.includes(' GetTokenInformation(')) (out[4] as unknown[])[0] = 44; // TOKEN_USER plus a domain SID
    if (declaration.includes(' ConvertSidToStringSidW(')) (out[1] as unknown[])[0] = TEXT;
    return 1;
  };
  const decode = Object.assign(
    (value: unknown, type: string): unknown => {
      if (/str|char/.test(type)) throw new Error(`decode(pointer, '${type}') reads a pointer stored at the text: access violation`);
      return value instanceof Buffer && type === 'void *' ? 'sid' : undefined;
    },
    { string16: (pointer: unknown): string => (pointer === TEXT ? 'S-1-5-21-1-2-3-1001' : 'garbage') },
  );
  const koffi: KoffiLike = {
    load: (library) => {
      loads.push(library);
      return { func };
    },
    decode,
  };
  return { koffi, loads };
}

describe('the account SID reader', () => {
  it('reads the SID text where Windows wrote it, and answers the same SID every time without asking again', () => {
    const { koffi, loads } = fakeKoffi();
    const read = makeAccountSidReader(koffi);
    expect(read()).toBe('S-1-5-21-1-2-3-1001');
    expect(read()).toBe('S-1-5-21-1-2-3-1001');
    expect(loads).toEqual(['kernel32.dll', 'advapi32.dll']);
  });
});
