/**
 * 082 FR-043, FR-014b, T320 — a malformed or unreadable settings.json must not trap the user behind the non-dismissable
 * dialog: Confirm completes, the choices are kept for this session, the seen record is written, the raw text is never
 * overwritten, and the existing malformed-settings notice stays the one surface.
 *
 * Layer: unit — the service with the writer main builds over a config store that refuses to write.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService, writeOrKeepInMemory } from '../../src/main/external-programs-service.js';

function build(write: (next: ExternalProgramsSettings) => Promise<{ ok: true } | { ok: false; error: string }>) {
  let current: ExternalProgramsSettings = { paths: {}, autoEmpty: [], denied: [] };
  const log = vi.fn();
  const seenWrites: string[] = [];
  const attempts: ExternalProgramsSettings[] = [];
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => current,
    writeSettings: writeOrKeepInMemory(
      async (next) => {
        attempts.push(next);
        return write(next);
      },
      (next) => {
        current = next;
      },
      log,
    ),
    detection: { detect: () => null },
    skip: () => ({ launchDir: '', projectRoots: [] }),
    exists: (p) => p === '/bin/sh',
    seen: {
      read: async () => null,
      write: async (state) => void seenWrites.push(state),
    },
  });
  return { service, log, seenWrites, attempts, current: () => current };
}

describe('Confirm over a settings file that cannot be read', () => {
  it('completes, keeps the choices for this session, writes the seen record and releases the gate', async () => {
    const { service, seenWrites, current, log } = build(async () => ({ ok: false, error: 'read-failed' }));
    let released = false;
    void service.whenConfirmed().then(() => (released = true));
    const all = service.state().all.map((p) => p.id);
    await service.confirm({ paths: Object.fromEntries(all.map((id) => [id, id === 'sh' ? '/bin/sh' : ''])), denied: [] });
    await Promise.resolve();
    expect(released).toBe(true);
    expect(service.isConfirmed()).toBe(true);
    expect(current().paths.sh).toBe('/bin/sh');
    expect(service.resolve('sh')).toMatchObject({ kind: 'ok', path: '/bin/sh' });
    expect(seenWrites).toContain('seen');
    expect(log).toHaveBeenCalled();
  });

  it('tries the write once and does not retry it in a way that could replace the user’s own text', async () => {
    const write = vi.fn(async () => ({ ok: false as const, error: 'read-failed' }));
    const { service, attempts } = build(write);
    await service.confirm({ paths: { sh: '/bin/sh' }, denied: [] });
    expect(write).toHaveBeenCalledTimes(1);
    expect(attempts).toHaveLength(1);
  });

  it('writes normally, with nothing kept in memory beyond the write, when the file is fine', async () => {
    const { service, log } = build(async () => ({ ok: true }));
    await service.confirm({ paths: { sh: '/bin/sh' }, denied: [] });
    expect(log).not.toHaveBeenCalled();
  });
});
