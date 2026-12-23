import { logCaught, logExpected } from '@throng/core';
import { RETRY_SAFE_METHODS } from '@throng/ipc-contract';
import { DaemonRpcError, RpcTimeoutError, type DaemonClient } from './daemon-client.js';

/** Result envelope for the generic renderer RPC bridge — preserves JSON-RPC
 *  error codes across the contextBridge boundary (002 / research D10). */
export type RpcEnvelope =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: number | null; message: string } };

/**
 * The renderer's generic daemon call (`throng:rpc`), its failure folded into the envelope.
 *
 * A call that is safe to send twice and timed out is sent once more before anything is reported (#860): one brief
 * stall in the daemon (a slow disk, a busy machine) otherwise fails the user's click outright, and the same click a
 * moment later works. The renderer's own wait spans both attempts, so whatever shows the action as pending keeps
 * showing it.
 */
export async function invokeDaemon(
  daemonClient: Pick<DaemonClient, 'call'>,
  method: string,
  params: unknown,
): Promise<RpcEnvelope> {
  try {
    const result = await callOnceMore(daemonClient, method, params);
    return { ok: true, result };
  } catch (error) {
    logCaught(`main: daemon call ${method}`, error);
    const code = error instanceof DaemonRpcError ? error.code : null;
    return { ok: false, error: { code, message: (error as Error).message } };
  }
}

async function callOnceMore(daemonClient: Pick<DaemonClient, 'call'>, method: string, params: unknown): Promise<unknown> {
  if (!RETRY_SAFE_METHODS.has(method)) return daemonClient.call<unknown>(method, params);
  try {
    return await daemonClient.call<unknown>(method, params, undefined, { willRetry: true });
  } catch (error) {
    if (!(error instanceof RpcTimeoutError)) throw error;
    logExpected(`main: daemon call ${method}`, 'the daemon was slow to answer; the call is sent once more before it is reported', error);
    // Another call may have timed out in the same stall and turned the link red: this try is still sent.
    return daemonClient.call<unknown>(method, params, undefined, { evenWhenDown: true });
  }
}
