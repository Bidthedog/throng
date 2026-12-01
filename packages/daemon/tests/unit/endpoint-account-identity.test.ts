/**
 * 082 FR-026, T065 — the daemon and instance endpoint names derive from what the system knows the account by (the SID on
 * Windows), not from a user name; the user name stays the stored records' owner.
 *
 * Layer: unit — the user context and the name derivation over an injected account identity.
 */
import { describe, expect, it } from 'vitest';
import { defaultPipeName } from '@throng/core';
import { NodeUserContext } from '@throng/platform-node';

const token = (sid: string | undefined): string => {
  const user = new NodeUserContext(() => sid).currentUser();
  return user.accountId ?? user.userId;
};

describe('the account identity', () => {
  it('is the system’s own identity when it has one, and the stored owner stays the user name', () => {
    const user = new NodeUserContext(() => 'S-1-5-21-1-2-3-1001').currentUser();
    expect(user.accountId).toBe('S-1-5-21-1-2-3-1001');
    expect(user.userId).toBe(user.userName);
  });

  it('is the user name where the system has no separate identity to give', () => {
    expect(new NodeUserContext().currentUser().accountId).toBeUndefined();
    expect(new NodeUserContext(() => '').currentUser().accountId).toBeUndefined();
  });

  it('gives two accounts that share a user name two different endpoints', () => {
    expect(defaultPipeName(token('S-1-5-21-1-2-3-1001'))).not.toBe(defaultPipeName(token('S-1-5-21-9-9-9-1001')));
  });

  it('gives one account the same endpoint every time', () => {
    expect(defaultPipeName(token('S-1-5-21-1-2-3-1001'))).toBe(defaultPipeName(token('S-1-5-21-1-2-3-1001')));
  });
});
