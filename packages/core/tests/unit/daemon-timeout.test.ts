import { describe, expect, it } from 'vitest';
import { DAEMON_TIMEOUT_MESSAGE, isDaemonTimeout, isTransportFailure } from '@throng/core';

/** #860 — telling a daemon call that ran out of time from every other failure text. */
describe('isDaemonTimeout', () => {
  it('recognises the client timeout, bare and behind Electron’s wrapping', () => {
    expect(isDaemonTimeout('RPC "projects.categories.setMinimised" timed out')).toBe(true);
    expect(
      isDaemonTimeout(
        `Error invoking remote method 'throng:terminal:killAll': RpcTimeoutError: RPC "terminal.killAll" timed out`,
      ),
    ).toBe(true);
  });

  it('leaves other failures alone, a dead daemon included', () => {
    expect(isDaemonTimeout('ENOENT')).toBe(false);
    expect(isDaemonTimeout('A category with that name already exists.')).toBe(false);
    expect(isDaemonTimeout('The request timed out')).toBe(false);
  });

  it('is not a transport failure: the daemon is there, only slow', () => {
    expect(isTransportFailure('RPC "projects.list" timed out')).toBe(false);
  });

  it('speaks without the method name or the raw text', () => {
    expect(DAEMON_TIMEOUT_MESSAGE).not.toMatch(/RPC|timed out/);
  });
});
