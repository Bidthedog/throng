/**
 * 029 FR-005b, 025 FR-030, 082 FR-010 — a project whose root is reached through a linked folder, and a shell that
 * reports its directory in the real spelling.
 *
 * macOS puts temporary folders under `/var`, a link to `/private/var`, and a shell there reports `/private/var/…` as
 * its directory. The project root keeps the spelling the user chose. A remembered directory in the real spelling is
 * still inside the project: when it has vanished the panel says so, and when it is there the terminal starts in it.
 *
 * Layer: integration — a real link on a real disk decides the answer; the attach handler runs with a stub daemon.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, type TerminalFlavour } from '@throng/core';

const handlers = new Map<string, (...args: unknown[]) => unknown>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
    on: () => {},
  },
}));

const { registerTerminalIpc } = await import('../../src/main/terminal-ipc.js');

const SHELL: TerminalFlavour = { id: 'plain', label: 'Plain', file: '/bin/sh', args: [] };

let base: string;
let realRoot: string;
let linkedRoot: string;
let launches: Array<{ cwd: string }> = [];

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'throng-linked-root-'));
  // `real/` holds the project; `link` -> `real`, as `/var` -> `/private/var` on macOS.
  mkdirSync(join(base, 'real', 'proj'), { recursive: true });
  symlinkSync(join(base, 'real'), join(base, 'link'));
  linkedRoot = join(base, 'link', 'proj');
  realRoot = realpathSync(linkedRoot);
  launches = [];
  handlers.clear();
  registerTerminalIpc({
    outputRoutes: { add: () => undefined, remove: () => undefined, releaseWindow: () => undefined },
    daemonClient: {
      call: (method: string, params: unknown) => {
        if (method === 'terminal.attach') launches.push((params as { launch: { cwd: string } }).launch);
        return Promise.resolve({ sessionId: 's1', status: 'running' });
      },
    } as never,
    shellDetection: { listFlavours: () => Promise.resolve([SHELL]) } as never,
    attachTimeoutMs: 1000,
    clipboard: { writeText: () => {}, writeRich: () => Promise.resolve(), readText: () => '' },
    foregroundHandoff: { handOffForeground: () => {} } as never,
    readTerminalSettings: () => DEFAULT_APP_SETTINGS.terminals,
  });
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

async function attach(rememberedCwd: string): Promise<{ ok: boolean; cwdFallback?: string }> {
  return (await handlers.get('throng:terminal:attach')!({ sender: { id: 1, once: () => {} } }, {
    panelId: 'panel-1',
    projectId: 'project-1',
    projectRoot: linkedRoot,
    flavourId: SHELL.id,
    shellArguments: '',
    startupCommand: '',
    cols: 80,
    rows: 24,
    rememberedCwd,
  })) as { ok: boolean; cwdFallback?: string };
}

describe('a remembered directory in the real spelling of a linked project root', () => {
  it('is reported when it has vanished, and the terminal starts at the root', async () => {
    const gone = join(realRoot, 'Deep'); // never created: the folder the shell was in has been deleted
    const res = await attach(gone);
    expect(res.ok).toBe(true);
    expect(launches.at(-1)?.cwd).toBe(linkedRoot);
    expect(res.cwdFallback, 'a vanished folder inside the project is news (029 FR-005b)').toBeDefined();
    expect(res.cwdFallback).toMatch(/Deep$/);
  });

  it('is where the terminal starts when it is still there', async () => {
    mkdirSync(join(realRoot, 'Deep'));
    const res = await attach(join(realRoot, 'Deep'));
    expect(res.ok).toBe(true);
    expect(res.cwdFallback).toBeUndefined();
    expect(launches.at(-1)?.cwd).toBe(join(linkedRoot, 'Deep'));
  });

  it('still starts at the root, unreported, for a directory outside the real root too (082 FR-010)', async () => {
    mkdirSync(join(base, 'real', 'other'));
    const res = await attach(join(base, 'real', 'other'));
    expect(launches.at(-1)?.cwd).toBe(linkedRoot);
    expect(res.cwdFallback).toBeUndefined();
  });
});
