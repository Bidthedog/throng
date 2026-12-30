import { RpcTimeoutError, type DaemonClient } from './daemon-client.js';
import type { ShutdownStep } from './shutdown-driver.js';
import { UNLOAD_RPC_TIMEOUT_MS } from './terminal-ipc.js';
import { DEFAULT_PING_TIMEOUT_MS } from './ui-settings.js';

/** A running terminal, as far as ending it needs. */
export interface TerminalToEnd {
  readonly projectId?: string;
  readonly meta?: { readonly projectName?: string };
}

/** Send `terminal.killAll` with these params, waiting at most `timeoutMs` for the answer. */
export type EndTerminals = (params: Record<string, unknown>, timeoutMs: number) => Promise<unknown>;

/** Sent even while the daemon cannot be reached: one that is only stalled still ends the terminals once it goes on. */
export const endTerminalsThrough =
  (daemon: DaemonClient): EndTerminals =>
  (params, timeoutMs) => daemon.call('terminal.killAll', params, timeoutMs, { evenWhenDown: true });

/**
 * Terminate all, as steps. Each project's terminals end in turn, then a sweep ends whatever is left, because
 * a project-scoped end leaves rootless and sub-workspace sessions, and closing must leave nothing.
 *
 * Every end escalates to a forced one and waits long enough for both. That wait is for terminals that are
 * slow to end. Once one end goes unanswered the daemon itself is not answering, so the rest are still sent but wait only
 * as long as any other call: with many projects open, each full wait in turn would keep throng open for minutes (#933).
 */
export function terminateSteps(terminals: readonly TerminalToEnd[], endTerminals: EndTerminals): ShutdownStep[] {
  const byProject = new Map<string, { name: string; count: number }>();
  for (const t of terminals) {
    if (!t.projectId) continue;
    const entry = byProject.get(t.projectId) ?? { name: t.meta?.projectName ?? 'a project', count: 0 };
    entry.count += 1;
    byProject.set(t.projectId, entry);
  }
  let unanswered = false;
  const end = (params: Record<string, unknown>) => async (): Promise<void> => {
    try {
      await endTerminals({ ...params, escalate: true }, unanswered ? DEFAULT_PING_TIMEOUT_MS : UNLOAD_RPC_TIMEOUT_MS);
    } catch (error) {
      if (error instanceof RpcTimeoutError) unanswered = true;
      throw error; // the driver logs it and goes on
    }
  };
  return [
    ...[...byProject].map(([projectId, { name, count }]): ShutdownStep => ({
      id: `terminals-${projectId}`,
      summary: `Closing terminals in ${name}`,
      terminals: { count, projectName: name },
      expectedMs: 1500,
      run: end({ projectId }),
    })),
    { id: 'terminals-rest', summary: 'Closing any remaining terminals', expectedMs: 500, run: end({}) },
  ];
}
