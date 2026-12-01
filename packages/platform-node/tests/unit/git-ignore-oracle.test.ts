import { describe, expect, it } from 'vitest';
import type { ProgramResolution } from '@throng/core';
import { GitIgnoreOracle, type ExecLike } from '@throng/platform-node';

/**
 * 081 FR-073 — on macOS, `/usr/bin/git` without the Command Line Tools is a shim that opens Apple's "install the
 * command line developer tools" dialog every time it runs. The explorer asks after every listing, so the oracle
 * checks `xcode-select -p` once first and, when no developer directory is set, treats git as unavailable: nothing
 * fades, and the user sees no dialog.
 */

interface Call {
  file: string;
  args: readonly string[];
}

const programs = (id: string): ProgramResolution => ({ kind: 'ok', path: id === 'xcodeSelect' ? 'xcode-select' : id });

function fakeExec(answer: (call: Call) => { code: number | null; stdout?: string }): { exec: ExecLike; calls: Call[] } {
  const calls: Call[] = [];
  const exec: ExecLike = (file, args, _options, callback) => {
    const call = { file, args };
    calls.push(call);
    const { code, stdout = '' } = answer(call);
    queueMicrotask(() =>
      code === 0 ? callback(null, stdout, '') : callback(Object.assign(new Error(`${file} exited ${code}`), { code }), '', ''),
    );
  };
  return { exec, calls };
}

describe('GitIgnoreOracle on macOS', () => {
  it('never starts git when xcode-select names no developer directory, and logs that once', async () => {
    const lines: string[] = [];
    const { exec, calls } = fakeExec((c) => ({ code: c.file === 'xcode-select' ? 2 : 0 }));
    const oracle = new GitIgnoreOracle({ exec, programs, platform: 'darwin', log: (m) => lines.push(m) });
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual([]);
    expect([...(await oracle.ignored('/q', ['b.log']))]).toEqual([]);
    expect(calls.map((c) => c.file)).toEqual(['xcode-select']);
    expect(lines).toHaveLength(1);
  });

  it('asks again once the program is confirmed, instead of keeping the answer its absence gave', async () => {
    let confirmed = false;
    const live = (id: string): ProgramResolution =>
      id === 'xcodeSelect' && !confirmed ? { kind: 'notSet', id } : programs(id);
    const { exec, calls } = fakeExec((c) => (c.file === 'xcode-select' ? { code: 0, stdout: '/Library/Developer/CommandLineTools\n' } : { code: 0, stdout: 'a.log\0' }));
    const oracle = new GitIgnoreOracle({ exec, programs: live, platform: 'darwin', log: () => undefined });
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual([]);
    confirmed = true;
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual(['a.log']);
    expect(calls.map((c) => c.file)).toEqual(['xcode-select', 'git']);
  });

  it('asks git once the developer tools are present, checking for them only once', async () => {
    const { exec, calls } = fakeExec((c) =>
      c.file === 'xcode-select' ? { code: 0, stdout: '/Library/Developer/CommandLineTools\n' } : { code: 0, stdout: 'a.log\0' },
    );
    const oracle = new GitIgnoreOracle({ exec, programs, platform: 'darwin' });
    expect([...(await oracle.ignored('/p', ['a.log', 'b.txt']))]).toEqual(['a.log']);
    await oracle.ignored('/p', ['c.log']);
    expect(calls.map((c) => c.file)).toEqual(['xcode-select', 'git', 'git']);
  });

  it('does not check for the developer tools anywhere else', async () => {
    const { exec, calls } = fakeExec(() => ({ code: 1 }));
    const oracle = new GitIgnoreOracle({ exec, programs, platform: 'linux' });
    await oracle.ignored('/p', ['a.log']);
    expect(calls.map((c) => c.file)).toEqual(['git']);
  });
});

describe('GitIgnoreOracle across a change of the git setting (082 FR-014c)', () => {
  it('fades nothing while git is not set, answers once it is set, and stops again when it is denied', async () => {
    let resolution: ProgramResolution = { kind: 'notSet', id: 'git' };
    const { exec, calls } = fakeExec(() => ({ code: 0, stdout: 'a.log\0' }));
    const oracle = new GitIgnoreOracle({ exec, platform: 'linux', programs: () => resolution, log: () => undefined });

    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual([]);
    resolution = { kind: 'ok', path: 'git' };
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual(['a.log']);
    resolution = { kind: 'notSet', id: 'git' };
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe('GitIgnoreOracle without a confirmed git (082 FR-016)', () => {
  it.each([
    ['not set', { kind: 'notSet', id: 'git' }],
    ['missing', { kind: 'missing', id: 'git', path: '/gone/git' }],
  ] as const)('starts nothing when git is %s, and fades nothing', async (_name, resolution) => {
    const { exec, calls } = fakeExec(() => ({ code: 0, stdout: 'a.log\0' }));
    const oracle = new GitIgnoreOracle({ exec, platform: 'linux', programs: () => resolution, log: () => undefined });
    expect([...(await oracle.ignored('/p', ['a.log']))]).toEqual([]);
    expect(calls).toEqual([]);
  });
});
