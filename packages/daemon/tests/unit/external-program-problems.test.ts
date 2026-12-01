/**
 * 082 FR-014d — a program the background component or its terminal host could not start is reported once to UI main, which
 * raises the one notice; it is reported again only after it has worked, or after the user's map changed.
 *
 * Layer: unit — the resolver and the publisher over fakes.
 */
import { describe, expect, it, vi } from 'vitest';
import { ExternalProgramResolver } from '../../src/external-program-resolver.js';
import { TerminalEvents } from '../../src/terminal-events.js';

describe('the background component’s program problems', () => {
  it('reports a program that is not set or has gone, once, however often it is asked for', () => {
    const resolver = new ExternalProgramResolver((p) => p === '/bin/ok');
    const seen = vi.fn();
    resolver.onProblem(seen);
    resolver.configure({ git: '/gone/git', sh: '/bin/ok' });
    for (let i = 0; i < 3; i += 1) {
      resolver.resolve('git');
      resolver.resolve('fcList');
      resolver.resolve('sh');
    }
    expect(seen).toHaveBeenCalledTimes(2);
    expect(seen).toHaveBeenCalledWith({ id: 'git', kind: 'missing', path: '/gone/git' });
    expect(seen).toHaveBeenCalledWith({ id: 'fcList', kind: 'notSet' });
  });

  it('reports again after the program worked, and after a new map', () => {
    let present = false;
    const resolver = new ExternalProgramResolver(() => present);
    const seen = vi.fn();
    resolver.onProblem(seen);
    resolver.configure({ git: '/x/git' });
    resolver.resolve('git');
    present = true;
    resolver.resolve('git');
    present = false;
    resolver.resolve('git');
    expect(seen).toHaveBeenCalledTimes(2);
    resolver.configure({ git: '/x/git' });
    resolver.resolve('git');
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it('is published to the events socket as one notification', () => {
    const frames: { method: string; params: unknown }[] = [];
    const events = new TerminalEvents();
    events.addSink({ write: (frame) => frames.push(JSON.parse(frame) as { method: string; params: unknown }) });
    events.publishProgramProblem({ id: 'git', kind: 'notSet' });
    expect(frames).toEqual([{ jsonrpc: '2.0', method: 'externalPrograms.problem', params: { id: 'git', kind: 'notSet' } }]);
  });
});
