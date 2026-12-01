/**
 * 082 FR-014b1, FR-014d — a program that is not set or no longer exists starts nothing, raises one notice for that
 * program, and the feature that needs it reads as unavailable with a way to the setting.
 *
 * Layer: unit — the start gate with a fake detection and file check, and the notice model that turns its report
 * into text and disabled states.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ProgramDetection } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { newProblems, programDisabledReason, programNoticeMessage } from '../../src/renderer/external-programs/program-notice.js';

const detection: ProgramDetection = { detect: () => null };

function make(paths: Record<string, string>, present: string[], onProblem = vi.fn(), found: ProgramDetection = detection) {
  let stored = { paths, autoEmpty: [] as string[], denied: [] as string[] };
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => stored,
    writeSettings: async (next) => {
      stored = next;
    },
    detection: found,
    skip: () => ({ launchDir: '', projectRoots: [] }),
    exists: (p) => present.includes(p),
    onProblem,
  });
  return { service, onProblem, setPaths: (p: Record<string, string>) => (stored = { paths: p, autoEmpty: [], denied: [] }) };
}

describe('a program that cannot be started', () => {
  it('starts nothing and reports a path that no longer exists', () => {
    const { service, onProblem } = make({ git: '/gone/git' }, []);
    expect(service.resolve('git')).toEqual({ kind: 'missing', id: 'git', path: '/gone/git' });
    expect(onProblem).toHaveBeenCalledTimes(1);
  });

  it('reports one program once however often it is asked for', () => {
    const { service, onProblem } = make({ git: '' }, []);
    for (let i = 0; i < 5; i += 1) service.resolve('git');
    expect(onProblem).toHaveBeenCalledTimes(1);
  });

  it('reports each program separately', () => {
    const { service, onProblem } = make({ git: '', fcList: '' }, []);
    service.resolve('git');
    service.resolve('fcList');
    expect(onProblem).toHaveBeenCalledTimes(2);
  });

  it('lists the problems it has reported, with what each program is for', () => {
    const { service } = make({ git: '/gone/git' }, []);
    service.resolve('git');
    expect(service.state().problems).toEqual([
      expect.objectContaining({ id: 'git', kind: 'missing', path: '/gone/git', purpose: expect.any(String), withoutIt: expect.any(String) }),
    ]);
  });

  it('reports again when the program fails again after it has worked', () => {
    const present = ['/usr/bin/git'];
    const { service, onProblem, setPaths } = make({ git: '/gone/git' }, present);
    service.resolve('git');
    setPaths({ git: '/usr/bin/git' });
    service.resolve('git');
    setPaths({ git: '/gone/git' });
    service.resolve('git');
    expect(onProblem).toHaveBeenCalledTimes(2);
  });

  it('clears the problem once the program is found again', () => {
    const present = ['/usr/bin/git'];
    const { service, setPaths } = make({ git: '/gone/git' }, present);
    service.resolve('git');
    setPaths({ git: '/usr/bin/git' });
    expect(service.resolve('git')).toMatchObject({ kind: 'ok' });
    expect(service.state().problems).toEqual([]);
  });

  it('says nothing for a program that resolves', () => {
    const { service, onProblem } = make({ git: '/usr/bin/git' }, ['/usr/bin/git']);
    service.resolve('git');
    expect(onProblem).not.toHaveBeenCalled();
  });
});

describe('what is unavailable', () => {
  it('lists a program stored as not set and one stored where nothing is, and no program that works or is unconfirmed', async () => {
    // The rest have no stored path and the search finds them: the dialog is offering them, so they are pending, not unset.
    const { service } = make({ git: '', fcList: '/gone/fc-list', sh: '/bin/sh' }, ['/bin/sh'], vi.fn(), { detect: (p) => (p.id === 'git' ? null : `/found/${p.id}`) });
    await service.prepare();
    expect(service.state().unavailable.map((p) => [p.id, p.kind])).toEqual([
      ['git', 'notSet'],
      ['fcList', 'missing'],
    ]);
  });
});

describe('the notice model', () => {
  const problem = { id: 'git', kind: 'missing' as const, path: '/gone/git', purpose: 'Shows which files git ignores.', withoutIt: 'Ignored files are not faded.' };

  it('says what is wrong and what stops working, not what the user may not do', () => {
    const text = programNoticeMessage(problem);
    expect(text).toContain('/gone/git');
    expect(text).toContain('Ignored files are not faded');
    expect(text.startsWith(problem.purpose)).toBe(false); // the problem comes first (FR-014w)
  });

  it('says a program that is not set is not configured (FR-014x)', () => {
    expect(programNoticeMessage({ ...problem, kind: 'notSet', path: undefined })).toMatch(/is not configured/i);
  });

  it('offers only the problems that are new since the last look', () => {
    const second = { ...problem, id: 'fcList' };
    expect(newProblems(new Set(['git']), [problem, second]).map((p) => p.id)).toEqual(['fcList']);
  });

  it('gives a dependent feature its reason to be disabled, or nothing when the program works', () => {
    expect(programDisabledReason([problem], 'git')).toContain('Ignored files are not faded');
    expect(programDisabledReason([problem], 'git')).toMatch(/^git is no longer at \/gone\/git, so /);
    expect(programDisabledReason([problem], 'git')).toContain('/gone/git');
    expect(programDisabledReason([problem], 'fcList')).toBeNull();
  });
});
