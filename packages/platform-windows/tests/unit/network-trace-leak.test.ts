/**
 * 082 FR-040 — the next elevated collector stops any trace an earlier throng collector left, whether or not another
 * process now holds that collector's process id, and stops no trace that throng did not start.
 *
 * Layer: unit — the rule that picks which session names to stop; the system calls themselves are proved by the pipeline's
 * Windows run.
 */
import { describe, expect, it } from 'vitest';
import { isLeftBehind } from '../../src/windows-network-trace.js';

const OWN = 'throng-net-4100';

describe('which trace sessions are stopped', () => {
  it('stops an earlier collector’s session whose process id is held by something else now', () => {
    expect(isLeftBehind('throng-net-1234', OWN)).toBe(true);
  });

  it('stops an earlier collector’s session whatever its number', () => {
    for (const pid of [1, 8, 65_536, 4_194_304]) expect(isLeftBehind(`throng-net-${pid}`, OWN)).toBe(true);
  });

  it('leaves the running collector’s own session', () => {
    expect(isLeftBehind(OWN, OWN)).toBe(false);
  });

  it.each(['NT Kernel Logger', 'EventLog-System', 'throng-net-', 'throng-net-abc', 'throng-net-12-extra', 'my-throng-net-12', 'other-net-12'])(
    'leaves a session throng did not start: %s',
    (name) => {
      expect(isLeftBehind(name, OWN)).toBe(false);
    },
  );
});
