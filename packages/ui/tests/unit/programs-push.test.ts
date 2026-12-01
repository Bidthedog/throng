/**
 * 082 FR-015 — the confirmed program map reaches the background component: one refused push does not poison later attaches,
 * is reported once, and a component that connects afresh is sent the map again.
 *
 * Layer: unit — the push scheduling over injected calls.
 */
import { describe, expect, it, vi } from 'vitest';
import { createProgramsPush } from '../../src/main/daemon-lifecycle.js';

function setup(pushes: Array<'ok' | 'fail'>) {
  const push = vi.fn(async () => {
    if (pushes.shift() === 'fail') throw new Error('refused');
  });
  const onFailure = vi.fn();
  return { push, onFailure, sender: createProgramsPush({ whenConfirmed: async () => undefined, push, onFailure }) };
}

describe('the program map push', () => {
  it('sends once however many attaches ask', async () => {
    const { push, sender } = setup(['ok']);
    await Promise.all([sender.send(), sender.send(), sender.send()]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('reports a refused push, resolves, and sends again on the next ask', async () => {
    const { push, onFailure, sender } = setup(['fail', 'ok']);
    await expect(sender.send()).resolves.toBeUndefined();
    expect(onFailure).toHaveBeenCalledTimes(1);
    await sender.send();
    expect(push).toHaveBeenCalledTimes(2);
    await sender.send();
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('sends again after a reset, for a component that has just connected', async () => {
    const { push, sender } = setup(['ok', 'ok']);
    await sender.send();
    sender.reset();
    await sender.send();
    expect(push).toHaveBeenCalledTimes(2);
  });
});
