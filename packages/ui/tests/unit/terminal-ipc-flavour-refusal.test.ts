import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, mergeFlavours, type IExternalProgramResolver, type TerminalFlavour } from '@throng/core';

/**
 * 082 FR-014, FR-014d, US3-AC3, US3-AC10 — a terminal starts only from a program the user confirmed: a custom flavour whose
 * file is not an absolute path is refused and listed unusable, and a built-in shell or custom file that is not there is
 * refused before anything is launched, the built-in through the resolver that raises the one notice.
 *
 * Layer: unit — main's attach decision over a recording daemon client and a fake resolver.
 */

const handlers = new Map<string, (...args: unknown[]) => unknown>();
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn), on: () => {} } }));
const { registerTerminalIpc } = await import('../../src/main/terminal-ipc.js');

const builtin = (id: string): TerminalFlavour => ({ id, label: id, file: `/bin/${id}`, args: [], source: 'builtin', defaultShellArguments: '', reportsDirectory: true });
const custom = (id: string, file: string): TerminalFlavour => ({ id, label: id, file, args: [], source: 'user', defaultShellArguments: '', reportsDirectory: true });

let calls: string[];
let asked: string[];
let present: Set<string>;
let flavours: TerminalFlavour[];
let reported: string[];
let cleared: string[];

beforeEach(() => {
  handlers.clear();
  calls = [];
  asked = [];
  present = new Set(['/opt/tools/nu']);
  flavours = [];
  reported = [];
  cleared = [];
  const programs: IExternalProgramResolver = {
    resolve: (id) => {
      asked.push(id);
      return id === 'shell:zsh' ? { kind: 'missing', id, path: '/gone/zsh' } : { kind: 'ok', path: `/bin/${id}` };
    },
    searchSkips: () => ({ launchDir: '', projectRoots: [] }),
  };
  registerTerminalIpc({
    outputRoutes: { add: () => undefined, remove: () => undefined, releaseWindow: () => undefined },
    daemonClient: { call: (method: string) => (calls.push(method), Promise.resolve({ sessionId: 1, status: 'running' })) } as never,
    shellDetection: { listFlavours: () => Promise.resolve(flavours) } as never,
    attachTimeoutMs: 1000,
    clipboard: { writeText: () => {}, writeRich: () => Promise.resolve(), readText: () => '' },
    foregroundHandoff: { handOffForeground: () => {} } as never,
    readTerminalSettings: () => DEFAULT_APP_SETTINGS.terminals,
    programs,
    fileExists: (p: string) => present.has(p),
    reportCustomProblem: (p: { id: string; path: string }) => reported.push(`${p.id}:${p.path}`),
    clearCustomProblem: (id: string) => cleared.push(id),
  } as never);
});

const attach = (flavourId: string) =>
  handlers.get('throng:terminal:attach')!({ sender: { id: 1, once: () => {} } }, {
    panelId: 'p1', projectId: 'proj', projectRoot: '/proj', flavourId, shellArguments: '', startupCommand: '', cols: 80, rows: 24,
  }) as Promise<{ ok: boolean; error?: { message: string } }>;

describe('a terminal start', () => {
  it('is refused for a custom flavour whose file is not an absolute path, and nothing is launched', async () => {
    flavours = [custom('nu', 'nu')];
    const result = await attach('nu');
    expect(result.ok).toBe(false);
    expect(result.error?.message).toMatch(/absolute path/);
    expect(calls).toEqual([]);
  });

  it('is refused for a custom flavour whose absolute file is not there', async () => {
    flavours = [custom('gone', '/opt/tools/gone')];
    const result = await attach('gone');
    expect(result.ok).toBe(false);
    // One surface for the condition: the program notice names the file and links the setting; the panel only points at it (P11).
    expect(result.error?.message).not.toMatch(/\/opt\/tools\/gone/);
    expect(result.error?.message).toMatch(/notice/i);
    expect(reported).toEqual(['flavour:gone:/opt/tools/gone']);
    expect(calls).toEqual([]);
  });

  it('raises the one program notice for a custom flavour whose file is missing, and clears it once the file is back (FR-014d, T297)', async () => {
    flavours = [custom('gone', '/opt/tools/gone')];
    await attach('gone');
    expect(reported).toEqual(['flavour:gone:/opt/tools/gone']);
    present.add('/opt/tools/gone');
    expect((await attach('gone')).ok).toBe(true);
    expect(cleared).toContain('flavour:gone');
  });

  it('starts a custom flavour whose absolute file is there', async () => {
    flavours = [custom('nu', '/opt/tools/nu')];
    expect((await attach('nu')).ok).toBe(true);
    expect(calls).toContain('terminal.attach');
  });

  it('asks for the merged id when a terminal shares its file with a helper (FR-014v)', async () => {
    flavours = [builtin('sh'), builtin('windows-powershell')];
    await attach('sh');
    await attach('windows-powershell');
    expect(asked).toEqual(['sh', 'powershell']);
  });

  it('asks the reporting resolver for a built-in shell, and is refused when it is gone', async () => {
    flavours = [builtin('zsh'), builtin('bash')];
    const refused = await attach('zsh');
    expect(asked).toContain('shell:zsh');
    expect(refused.ok).toBe(false);
    expect(calls).toEqual([]);
    expect((await attach('bash')).ok).toBe(true);
  });
});

describe('the flavour list', () => {
  it('marks a custom flavour with a non-absolute file unusable, and leaves the others', () => {
    const settings = { ...DEFAULT_APP_SETTINGS.terminals, flavours: [{ id: 'nu', label: 'Nu', file: 'nu', args: [], defaultShellArguments: '' }, { id: 'ok', label: 'Ok', file: '/usr/bin/ok', args: [], defaultShellArguments: '' }] };
    const merged = mergeFlavours([], settings as never);
    expect(merged.find((f) => f.id === 'nu')?.unusable).toMatch(/absolute path/);
    expect(merged.find((f) => f.id === 'ok')?.unusable).toBeUndefined();
  });
});
