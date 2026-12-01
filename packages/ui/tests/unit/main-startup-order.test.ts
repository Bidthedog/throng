/**
 * 082 FR-015, FR-014b, T316 — main reads `projectsByRoot` while the confirmed programs are sent to the background component
 * at start. A `const` read before its declaration throws "Cannot access before initialization", the push fails, and the
 * component never learns the confirmed paths.
 *
 * Layer: unit — the order of two statements in main.ts. Starting main needs Electron, so the order is read from the source.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('main.ts start order', () => {
  const main = readFileSync(new URL('../../src/main/main.ts', import.meta.url), 'utf8');

  it('declares projectsByRoot before the external programs service is bound and its first push is started', () => {
    const declared = main.indexOf('const projectsByRoot = new Map<');
    const bound = main.indexOf('bindExternalPrograms(container');
    const pushed = main.indexOf('void sendPrograms();');
    expect(declared).toBeGreaterThan(-1);
    expect(bound).toBeGreaterThan(-1);
    expect(pushed).toBeGreaterThan(-1);
    expect(declared).toBeLessThan(bound);
    expect(declared).toBeLessThan(pushed);
  });
});
