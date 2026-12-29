/** #923 — how far a project has loaded, from the parts its open waits for. */
import { describe, expect, it } from 'vitest';
import { isWaiting, NEW_LOAD, progressOf, settled, waitingFor, type LoadPartKind, type ProjectLoad } from '../../src/renderer/state/project-load-model.js';

const load = (...parts: [string, LoadPartKind][]): ProjectLoad => parts.reduce((l, [id, kind]) => waitingFor(l, id, kind), NEW_LOAD);

describe('a project load', () => {
  it('shows nothing before it waits for anything, and nothing once everything is done', () => {
    expect(progressOf(NEW_LOAD)).toBeNull();
    const one = settled(load(['layout', 'layout']), 'layout');
    expect(isWaiting(one)).toBe(false);
    expect(progressOf(one)).toBeNull();
  });

  it('measures the finished parts against all of them', () => {
    const l = load(['layout', 'layout'], ['files', 'files'], ['t1', 'terminal'], ['t2', 'terminal']);
    expect(progressOf(settled(l, 'files'))?.fraction).toBe(0.25);
  });

  it('names the first kind still waiting, in one order whatever finishes first', () => {
    let l = load(['p', 'preview'], ['e', 'editor'], ['t', 'terminal'], ['files', 'files'], ['layout', 'layout']);
    const said: (string | undefined)[] = [progressOf(l)?.status];
    for (const id of ['layout', 'files', 't', 'e']) {
      l = settled(l, id);
      said.push(progressOf(l)?.status);
    }
    expect(said).toEqual(['Restoring tabs…', 'Reading files…', 'Starting terminals…', 'Opening editors…', 'Opening previews…']);
  });

  it('names a kind for as long as one of it waits', () => {
    const l = settled(load(['t1', 'terminal'], ['t2', 'terminal'], ['e', 'editor']), 't1');
    expect(progressOf(l)?.status).toBe('Starting terminals…');
  });

  it('never goes back when the layout brings more parts with it', () => {
    let l = settled(load(['layout', 'layout'], ['files', 'files']), 'files');
    expect(progressOf(l)?.fraction).toBe(0.5);
    for (const id of ['a', 'b', 'c', 'd']) l = waitingFor(l, id, 'editor');
    expect(progressOf(l)?.fraction).toBe(0.5);
    for (const id of ['layout', 'a', 'b']) l = settled(l, id);
    expect(progressOf(l)?.fraction).toBeCloseTo(4 / 6);
  });

  it('is the same load when a part finishes twice, or was never in it', () => {
    const l = settled(load(['a', 'editor'], ['b', 'editor']), 'a');
    expect(settled(l, 'a')).toBe(l);
    expect(settled(l, 'nothing')).toBe(l);
    expect(waitingFor(l, 'b', 'editor')).toBe(l);
  });

  it('waits again for a panel shown again', () => {
    expect(isWaiting(waitingFor(settled(load(['a', 'editor']), 'a'), 'a', 'editor'))).toBe(true);
  });
});
