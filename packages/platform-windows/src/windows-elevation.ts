import { createRequire } from 'node:module';
import process from 'node:process';
import { logCaught, type IElevationState } from '@throng/core';

/**
 * Windows {@link IElevationState} (005 Phase G, FR-025a). Reports whether THIS process runs at high integrity
 * ("as administrator") by asking the process token whether it is elevated: `advapi32!GetTokenInformation` with
 * `TokenElevation`. The result is cached for the process lifetime — elevation cannot change while a process runs —
 * so the question is asked at most once.
 *
 * It asks the operating system directly and starts no program (082 FR-014): this runs while the daemon composes, before
 * the UI can send the confirmed program paths, so there is no path to run `whoami` from.
 *
 * Consumed by the daemon (authoritative — it spawns the PTYs and reports `terminal.capabilities.elevated`) and by UI
 * main (to compare against the daemon).
 */
const require = createRequire(import.meta.url);

const TOKEN_QUERY = 0x0008;
const TOKEN_ELEVATION_CLASS = 20;

export class WindowsElevation implements IElevationState {
  private cached: boolean | undefined;

  isElevated(): boolean {
    if (this.cached === undefined) this.cached = probeElevated();
    return this.cached;
  }
}

function probeElevated(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const koffi = require('koffi');
    const kernel32 = koffi.load('kernel32.dll');
    const advapi32 = koffi.load('advapi32.dll');
    const getCurrentProcess = kernel32.func('void *GetCurrentProcess()') as () => unknown;
    const closeHandle = kernel32.func('bool CloseHandle(void *handle)') as (handle: unknown) => boolean;
    const openProcessToken = advapi32.func('bool OpenProcessToken(void *process, uint32_t access, _Out_ void **token)') as (
      proc: unknown,
      access: number,
      token: unknown[],
    ) => boolean;
    const getTokenInformation = advapi32.func(
      'bool GetTokenInformation(void *token, int infoClass, _Out_ uint32_t *info, uint32_t length, _Out_ uint32_t *returned)',
    ) as (token: unknown, infoClass: number, info: number[], length: number, returned: number[]) => boolean;

    const token: unknown[] = [null];
    if (!openProcessToken(getCurrentProcess(), TOKEN_QUERY, token)) return false;
    try {
      // TOKEN_ELEVATION is one DWORD: non-zero when the token is elevated.
      const info = [0];
      const returned = [0];
      if (!getTokenInformation(token[0], TOKEN_ELEVATION_CLASS, info, 4, returned)) return false;
      return (info[0] ?? 0) !== 0;
    } finally {
      closeHandle(token[0]);
    }
  } catch (error) {
    logCaught('windows-elevation: read the process token', error);
    // If the question cannot be asked we cannot prove elevation — default to NOT elevated so the "run as admin"
    // control stays disabled rather than falsely enabled.
    return false;
  }
}
