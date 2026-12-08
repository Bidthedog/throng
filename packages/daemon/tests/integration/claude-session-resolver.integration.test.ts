import { skipUnlessLinux } from '@throng/core/testing';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClaudeSessionProcess, IProcessIdentity } from '@throng/core';
import { ClaudeSessionResolver } from '../../src/claude-session-resolver.js';

/**
 * 068 FR-043, FR-044, FR-046, FR-049 — the resolver reads Claude Code's own session record for a
 * running process.
 *
 * Layer: integration — the claim is about a real process: its argv and start time come from the
 * operating system and must agree with a record file on disk, which no fake can stand in for. The
 * Windows argv path (command line split) is one case on a fake identity, since it needs no OS.
 */

const SESSION = '11111111-2222-3333-4444-555555555555';
const NEXT_SESSION = '99999999-2222-3333-4444-555555555555';

let configDir: string;
let child: ChildProcess;
const opened: string[] = [];

/** The kernel's own start marker for a pid (field 22 of /proc/<pid>/stat), read independently. */
function procStartOf(pid: number): string {
  const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
  return text.slice(text.lastIndexOf(')') + 2).split(' ')[19] as string;
}

function writeRecord(pid: number, body: unknown): void {
  mkdirSync(join(configDir, 'sessions'), { recursive: true });
  writeFileSync(join(configDir, 'sessions', `${pid}.json`), typeof body === 'string' ? body : JSON.stringify(body));
}

function claudeProc(pid: number, startedAt = 1): ClaudeSessionProcess {
  return { pid, startedAt, commandLine: 'claude --model opus' };
}

const trackingRead = async (path: string): Promise<string> => {
  opened.push(path);
  return readFile(path, 'utf8');
};

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), 'throng-claude-cfg-'));
  opened.length = 0;
});

afterEach(() => {
  child?.kill('SIGKILL');
  rmSync(configDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function startChild(): number {
  // argv0 `claude` makes /proc/<pid>/cmdline read as Claude Code's would.
  child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '--model', 'opus'], {
    argv0: 'claude',
    stdio: 'ignore',
  });
  return child.pid as number;
}

async function linuxResolver(timeoutMs = 2000): Promise<ClaudeSessionResolver> {
  const { LinuxProcessIdentity } = await import('@throng/platform-linux');
  return new ClaudeSessionResolver({
    configDir,
    os: 'linux',
    identity: new LinuxProcessIdentity(),
    readFile: trackingRead,
    timeoutMs,
  });
}

describe.skipIf(skipUnlessLinux('reads real /proc argv and start times'))('ClaudeSessionResolver on a real process', () => {

  it('returns the record session id and the process argv when pid and procStart match', async () => {
    const pid = startChild();
    writeRecord(pid, { pid, sessionId: SESSION, procStart: procStartOf(pid), name: 'ignored' });
    const resolver = await linuxResolver();

    const result = await resolver.resolve(claudeProc(pid), []);

    expect(result).toMatchObject({ sessionId: SESSION });
    expect('argv' in result && result.argv).toEqual(expect.arrayContaining(['--model', 'opus']));
    expect('argv' in result && result.argv[0]).toBe('claude');
  });

  it('is no-record when there is no file, mismatch when procStart disagrees, unreadable when malformed', async () => {
    const pid = startChild();
    const resolver = await linuxResolver();
    expect(await resolver.resolve(claudeProc(pid), [])).toEqual({ none: 'no-record' });

    writeRecord(pid, { pid, sessionId: SESSION, procStart: '1' });
    expect(await resolver.resolve(claudeProc(pid), [])).toEqual({ none: 'mismatch' });

    writeRecord(pid, '{not json');
    expect(await resolver.resolve(claudeProc(pid), [])).toEqual({ none: 'unreadable' });

    writeRecord(pid, { pid, sessionId: 'not a uuid; rm -rf', procStart: procStartOf(pid) });
    expect(await resolver.resolve(claudeProc(pid), [])).toEqual({ none: 'unreadable' });
  });

  it('is not-claude for a process that is not Claude Code, without reading anything', async () => {
    const pid = startChild();
    writeRecord(pid, { pid, sessionId: SESSION, procStart: procStartOf(pid) });
    const resolver = await linuxResolver();

    const result = await resolver.resolve({ pid, startedAt: 1, commandLine: 'codex --full-auto' }, []);

    expect(result).toEqual({ none: 'not-claude' });
    expect(opened).toEqual([]);
  });

  it('never opens a .key file, only sessions/<pid>.json', async () => {
    const pid = startChild();
    writeRecord(pid, { pid, sessionId: SESSION, procStart: procStartOf(pid) });
    writeFileSync(join(configDir, 'sessions', `${pid}.abc123.key`), 'secret');
    const resolver = await linuxResolver();

    await resolver.resolve(claudeProc(pid), []);

    expect(opened).toEqual([join(configDir, 'sessions', `${pid}.json`)]);
  });

  it('picks up a record rewritten under the same pid, while the start marker is cached by pid and start time', async () => {
    const pid = startChild();
    const start = procStartOf(pid);
    writeRecord(pid, { pid, sessionId: SESSION, procStart: start });
    let identityReads = 0;
    const { LinuxProcessIdentity } = await import('@throng/platform-linux');
    const real = new LinuxProcessIdentity();
    const counting: IProcessIdentity = {
      argv: (p) => real.argv(p),
      startMarker: (p) => (identityReads++, real.startMarker(p)),
    };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: counting, timeoutMs: 2000 });

    expect(await resolver.resolve(claudeProc(pid, 5), [])).toMatchObject({ sessionId: SESSION });
    const readsAfterFirst = identityReads;
    writeRecord(pid, { pid, sessionId: NEXT_SESSION, procStart: start });
    expect(await resolver.resolve(claudeProc(pid, 5), [])).toMatchObject({ sessionId: NEXT_SESSION });

    expect(identityReads).toBe(readsAfterFirst);
  });

  it('finds Claude among the descendants when the foreground process is a launcher', async () => {
    const pid = startChild();
    writeRecord(pid, { pid, sessionId: SESSION, procStart: procStartOf(pid) });
    const resolver = await linuxResolver();

    const result = await resolver.resolve({ pid: 1, startedAt: 1, commandLine: 'node launcher.js' }, [claudeProc(pid)]);

    expect(result).toMatchObject({ sessionId: SESSION });
  });
});

describe('ClaudeSessionResolver without a real process', () => {
  it('answers timeout when a read outlasts the bound', async () => {
    const hung: IProcessIdentity = { argv: () => new Promise(() => undefined), startMarker: () => new Promise(() => undefined) };
    const resolver = new ClaudeSessionResolver({ configDir: tmpdir(), os: 'linux', identity: hung, timeoutMs: 50 });

    expect(await resolver.resolve(claudeProc(42), [])).toEqual({ none: 'timeout' });
  });

  it('on Windows splits the command line for argv and compares the record startedAt with the process table start', async () => {
    const identity: IProcessIdentity = { argv: async () => undefined, startMarker: async () => undefined };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'windows', identity, timeoutMs: 2000 });
    writeRecord(7, { pid: 7, sessionId: SESSION, procStart: '5555945', startedAt: 1_700_000_000_500 });

    const result = await resolver.resolve(
      { pid: 7, startedAt: 1_700_000_000_000 + 400, commandLine: '"C:\\Program Files\\claude.exe" --add-dir "C:\\My Dir"' },
      [],
    );

    expect(result).toEqual({
      sessionId: SESSION,
      argv: ['C:\\Program Files\\claude.exe', '--add-dir', 'C:\\My Dir'],
    });
  });

  it('on Windows needs no procStart, only the record startedAt; on Linux procStart is required', async () => {
    const windows = new ClaudeSessionResolver({
      configDir,
      os: 'windows',
      identity: { argv: async () => undefined, startMarker: async () => undefined },
      timeoutMs: 2000,
    });
    writeRecord(8, { pid: 8, sessionId: SESSION, startedAt: 1_700_000_000_000 });
    expect(await windows.resolve({ pid: 8, startedAt: 1_700_000_000_100, commandLine: 'claude' }, [])).toMatchObject({ sessionId: SESSION });

    const linux = new ClaudeSessionResolver({
      configDir,
      os: 'linux',
      identity: { argv: async () => ['claude'], startMarker: async () => '5555' },
      timeoutMs: 2000,
    });
    expect(await linux.resolve({ pid: 8, startedAt: 1_700_000_000_100, commandLine: 'claude' }, [])).toEqual({ none: 'unreadable' });
  });

  it('keeps its identity cache bounded however many processes it sees', async () => {
    const identity: IProcessIdentity = { argv: async () => ['claude'], startMarker: async () => '1' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity, timeoutMs: 2000 });

    for (let pid = 1000; pid < 1600; pid += 1) await resolver.resolve(claudeProc(pid, pid), []);

    expect(resolver.cachedIdentityCount).toBeLessThanOrEqual(256);
  });

  /*
   * #826 — Claude Code's background sessions fork a resumed conversation into a new session run by a
   * `claude bg-spare` process outside the panel's tree. The panel's own record keeps the id it was
   * resumed with and names the fork only through `parkedJobId`; the fork's record carries that job id.
   */
  const PANEL_PID = 461894;
  const BG_PID = 460365;
  const FORKED = '10b226d0-1bfa-407b-bb4c-8c822e5c2998';
  const panelIdentity: IProcessIdentity = { argv: async () => ['claude', '--resume', SESSION], startMarker: async () => '630252' };

  it('resumes the session a background fork continued the conversation in, not the one the panel was resumed with', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: panelIdentity, readFile: trackingRead, timeoutMs: 2000 });
    writeRecord(PANEL_PID, { pid: PANEL_PID, sessionId: SESSION, procStart: '630252', kind: 'interactive', parkedJobId: '10b226d0' });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, procStart: '628512', kind: 'bg', jobId: '10b226d0' });
    writeFileSync(join(configDir, 'sessions', `${BG_PID}.abc123.key`), 'secret');

    const result = await resolver.resolve(claudeProc(PANEL_PID), []);

    expect(result).toEqual({ sessionId: FORKED, argv: ['claude', '--resume', SESSION] });
    expect(opened.filter((path) => path.endsWith('.key'))).toEqual([]);
  });

  it('keeps the panel session when its parked job has no record, or the record is not a background session with a valid id', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: panelIdentity, timeoutMs: 2000 });
    writeRecord(PANEL_PID, { pid: PANEL_PID, sessionId: SESSION, procStart: '630252', kind: 'interactive', parkedJobId: '4e43a07b' });
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: SESSION });

    writeRecord(BG_PID, { pid: BG_PID, sessionId: 'not a uuid; rm -rf', kind: 'bg', jobId: '4e43a07b' });
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: SESSION });

    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, kind: 'interactive', jobId: '4e43a07b' });
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: SESSION });

    writeRecord(BG_PID, '{not json');
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: SESSION });
  });

  /*
   * #826 — `claude --resume <id>` of a session a background job is running turns the panel's process into
   * `claude attach <job>`, which writes no record of its own. Its session is the job's.
   */
  it('resumes the background session an attached panel is showing', async () => {
    const attach: IProcessIdentity = { argv: async () => ['/home/u/.local/bin/claude', 'attach', '10b226d0'], startMarker: async () => '630252' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: attach, timeoutMs: 2000 });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, procStart: '628512', kind: 'bg', jobId: '10b226d0' });

    const result = await resolver.resolve({ pid: PANEL_PID, startedAt: 1, commandLine: '/home/u/.local/bin/claude attach 10b226d0' }, []);

    expect(result).toEqual({ sessionId: FORKED, argv: ['/home/u/.local/bin/claude'] });
  });

  /*
   * #826 — Claude Code's session list (`claude agents`) opens a session in the same process, whose
   * command line never changes. Only the terminal title says where the user is: the open session's
   * name, or `claude agents` on the list.
   */
  const agentsView: IProcessIdentity = { argv: async () => ['/home/u/.local/bin/claude', 'agents'], startMarker: async () => '630252' };
  const agentsProc = { pid: PANEL_PID, startedAt: 1, commandLine: '/home/u/.local/bin/claude agents' };

  it('resumes the session the session list has open, found by the terminal title', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: agentsView, timeoutMs: 2000 });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, procStart: '628512', kind: 'bg', jobId: '10b226d0', name: 'mt826b' });

    const result = await resolver.resolve(agentsProc, [], 'mt826b');

    expect(result).toEqual({ sessionId: FORKED, argv: ['/home/u/.local/bin/claude'] });
  });

  it('is agent-list while the session list itself is showing', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: agentsView, timeoutMs: 2000 });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, procStart: '628512', kind: 'bg', jobId: '10b226d0', name: 'mt826b' });

    expect(await resolver.resolve(agentsProc, [], 'claude agents')).toEqual({ none: 'agent-list' });
    expect(await resolver.resolve(agentsProc, [], '3 awaiting input · claude agents')).toEqual({ none: 'agent-list' });
    expect(await resolver.resolve(agentsProc, [])).toEqual({ none: 'agent-list' });
  });

  /*
   * #826 — Claude Code rewrites its own command line: `claude --resume <id>` becomes `claude attach <job>`,
   * then `claude agents`, all under one pid and start time.
   */
  it('reads the command line afresh for a process that rewrote it', async () => {
    let argv = ['claude', '--resume', SESSION];
    const rewriting: IProcessIdentity = { argv: async () => argv, startMarker: async () => '630252' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: rewriting, timeoutMs: 2000 });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, kind: 'bg', jobId: '10b226d0', name: 'mt826b' });

    expect(await resolver.resolve(agentsProc, [], '')).toEqual({ none: 'no-record' });
    argv = ['claude', 'agents'];
    expect(await resolver.resolve(agentsProc, [], 'claude agents')).toEqual({ none: 'agent-list' });
    expect(await resolver.resolve(agentsProc, [], 'mt826b')).toMatchObject({ sessionId: FORKED });
  });

  /*
   * #826 — `claude --resume` with no id shows a picker, and a fresh `claude` has not been sent anything:
   * both write a record whose session has no conversation yet, and `claude --resume <that id>` fails
   * with "No conversation found".
   */
  const pickerIdentity: IProcessIdentity = { argv: async () => ['claude', '--resume'], startMarker: async () => '630252' };
  const CWD = '/data/storage/git/throng_tests/UPPER TEST';
  const transcriptIn = (dir: string, id: string): void => {
    mkdirSync(join(configDir, 'projects', dir), { recursive: true });
    writeFileSync(join(configDir, 'projects', dir, `${id}.jsonl`), '');
  };

  it('is no-conversation for a session nothing has been said in yet', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: pickerIdentity, readFile: trackingRead, timeoutMs: 2000 });
    writeRecord(PANEL_PID, { pid: PANEL_PID, sessionId: SESSION, procStart: '630252', kind: 'interactive', cwd: CWD });

    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toEqual({ none: 'no-conversation' });
    expect(opened.filter((path) => path.endsWith('.jsonl')), 'a conversation was read').toEqual([]);
  });

  it('resumes a session whose conversation exists, under its folder or any other', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: pickerIdentity, timeoutMs: 2000 });
    writeRecord(PANEL_PID, { pid: PANEL_PID, sessionId: SESSION, procStart: '630252', kind: 'interactive', cwd: CWD });

    transcriptIn('-data-storage-git-throng-tests-other', SESSION);
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: SESSION });

    transcriptIn('-data-storage-git-throng-tests-UPPER-TEST', NEXT_SESSION);
    writeRecord(PANEL_PID, { pid: PANEL_PID, sessionId: NEXT_SESSION, procStart: '630252', kind: 'interactive', cwd: CWD });
    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toMatchObject({ sessionId: NEXT_SESSION });
  });

  it('is no-record, not agent-list, for a title that names no session yet (a new session shows its prompt first)', async () => {
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: agentsView, timeoutMs: 2000 });
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, procStart: '628512', kind: 'bg', jobId: '10b226d0', name: 'mt826b' });

    expect(await resolver.resolve(agentsProc, [], 'Reply with the…')).toEqual({ none: 'no-record' });
  });

  it('follows the title, not the attach target, once an attached panel moves to the list or another session', async () => {
    const attach: IProcessIdentity = { argv: async () => ['claude', 'attach', '10b226d0'], startMarker: async () => '630252' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: attach, timeoutMs: 2000 });
    const S2 = 'cdc9b389-0000-4000-8000-000000000000';
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, kind: 'bg', jobId: '10b226d0', name: 'mt826b' });
    writeRecord(BG_PID + 1, { pid: BG_PID + 1, sessionId: S2, kind: 'bg', jobId: 'cdc9b389', name: 'codeword skill invocation' });
    const proc = { pid: PANEL_PID, startedAt: 1, commandLine: 'claude attach 10b226d0' };

    expect(await resolver.resolve(proc, [], '')).toMatchObject({ sessionId: FORKED });
    expect(await resolver.resolve(proc, [], 'claude agents')).toEqual({ none: 'agent-list' });
    expect(await resolver.resolve(proc, [], '✳ codeword skill invocation')).toMatchObject({ sessionId: S2 });
  });

  it('finds a new session by the job id it is named after until Claude Code names it, or by a former name', async () => {
    const attach: IProcessIdentity = { argv: async () => ['claude', 'attach', '10b226d0'], startMarker: async () => '630252' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: attach, timeoutMs: 2000 });
    const S2 = 'cdc9b389-0000-4000-8000-000000000000';
    writeRecord(BG_PID, { pid: BG_PID, sessionId: FORKED, kind: 'bg', jobId: '10b226d0', name: 'mt826b' });
    writeRecord(BG_PID + 1, {
      pid: BG_PID + 1,
      sessionId: S2,
      kind: 'bg',
      jobId: 'cdc9b389',
      name: 'codeword skill invocation',
      formerNames: [{ name: 'draft name', until: 1, sessionId: S2 }],
    });
    const proc = { pid: PANEL_PID, startedAt: 1, commandLine: 'claude attach 10b226d0' };

    expect(await resolver.resolve(proc, [], 'cdc9b389')).toMatchObject({ sessionId: S2 });
    expect(await resolver.resolve(proc, [], 'draft name')).toMatchObject({ sessionId: S2 });
  });

  it('is no-record for an attached panel whose job has no background record', async () => {
    const attach: IProcessIdentity = { argv: async () => ['claude', 'attach', '4e43a07b'], startMarker: async () => '630252' };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'linux', identity: attach, timeoutMs: 2000 });
    mkdirSync(join(configDir, 'sessions'), { recursive: true });

    expect(await resolver.resolve(claudeProc(PANEL_PID), [])).toEqual({ none: 'no-record' });
  });

  it('on Windows refuses a stale record whose pid was reused by a process that started at another time', async () => {
    const identity: IProcessIdentity = { argv: async () => undefined, startMarker: async () => undefined };
    const resolver = new ClaudeSessionResolver({ configDir, os: 'windows', identity, timeoutMs: 2000 });
    writeRecord(7, { pid: 7, sessionId: SESSION, procStart: '5555945', startedAt: 1_700_000_000_000 });

    const result = await resolver.resolve({ pid: 7, startedAt: 1_700_000_000_000 + 60_000, commandLine: 'claude' }, []);

    expect(result).toEqual({ none: 'mismatch' });
  });
});
