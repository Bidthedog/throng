import { describe, expect, it, vi } from 'vitest';
import { RpcTimeoutError } from '../../src/main/daemon-client.js';
import { UNLOAD_RPC_TIMEOUT_MS } from '../../src/main/terminal-ipc.js';
import { terminateSteps, type EndTerminals } from '../../src/main/terminate-steps.js';
import { DEFAULT_PING_TIMEOUT_MS } from '../../src/main/ui-settings.js';

const signal = new AbortController().signal;
const terminals = [
  { projectId: 'a', meta: { projectName: 'Alpha' } },
  { projectId: 'b', meta: { projectName: 'Beta' } },
  { projectId: 'a', meta: { projectName: 'Alpha' } },
  {},
];

/** Runs the steps as the driver does: one after another, going on past a failure. */
async function runAll(endTerminals: EndTerminals): Promise<void> {
  for (const step of terminateSteps(terminals, endTerminals)) await step.run(signal).catch(() => {});
}

describe('terminateSteps (#933)', () => {
  it('has a step for each project, with its terminal count, then one for the rest', () => {
    const steps = terminateSteps(terminals, vi.fn());
    expect(steps.map((s) => [s.id, s.terminals?.count])).toEqual([['terminals-a', 2], ['terminals-b', 1], ['terminals-rest', undefined]]);
  });

  it('escalates every end and waits for the end and the forced one, not the 2 s default', async () => {
    const end = vi.fn<EndTerminals>(async () => {});
    await runAll(end);
    expect(end.mock.calls).toEqual([
      [{ projectId: 'a', escalate: true }, UNLOAD_RPC_TIMEOUT_MS],
      [{ projectId: 'b', escalate: true }, UNLOAD_RPC_TIMEOUT_MS],
      [{ escalate: true }, UNLOAD_RPC_TIMEOUT_MS],
    ]);
  });

  it('still sends every end once the daemon stops answering, without the long wait each time', async () => {
    const end = vi.fn<EndTerminals>(() => Promise.reject(new RpcTimeoutError('terminal.killAll')));
    await runAll(end);
    expect(end.mock.calls.map(([params, ms]) => [params, ms])).toEqual([
      [{ projectId: 'a', escalate: true }, UNLOAD_RPC_TIMEOUT_MS],
      [{ projectId: 'b', escalate: true }, DEFAULT_PING_TIMEOUT_MS],
      [{ escalate: true }, DEFAULT_PING_TIMEOUT_MS],
    ]);
  });

  it('keeps the long wait after an end the daemon answered with an error', async () => {
    const end = vi.fn<EndTerminals>(() => Promise.reject(new Error('one would not end')));
    await runAll(end);
    expect(end.mock.calls.map(([, ms]) => ms)).toEqual([UNLOAD_RPC_TIMEOUT_MS, UNLOAD_RPC_TIMEOUT_MS, UNLOAD_RPC_TIMEOUT_MS]);
  });
});
