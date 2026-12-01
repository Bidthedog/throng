/**
 * What `will-quit` does about writes still waiting on a debounce (082 FR-110).
 *
 * With nothing pending the process stops at once. With an attention sync or a recovery snapshot pending, the quit is
 * held, both are written (bounded, so a stuck write cannot keep the process alive), and the process then stops and
 * exits itself: Electron stays "quitting" after a prevented will-quit, so a second `app.quit()` would be ignored.
 */
export interface ExitFlushDeps {
  attention: { hasPendingSync(): boolean; flush(): Promise<unknown> };
  recovery: { hasPendingRecovery(): boolean; flushRecovery(): Promise<unknown> };
  /** Stop the services the process owns. */
  stop(): void;
  exit(code: number): void;
  /** The longest the flush may hold the quit. */
  timeoutMs: number;
}

export function onWillQuit(event: { preventDefault(): void }, deps: ExitFlushDeps): void {
  const attentionPending = deps.attention.hasPendingSync();
  const recoveryPending = deps.recovery.hasPendingRecovery();
  if (!attentionPending && !recoveryPending) {
    deps.stop();
    return;
  }
  event.preventDefault();
  void Promise.race([
    Promise.all([attentionPending ? deps.attention.flush() : undefined, deps.recovery.flushRecovery()]),
    new Promise<void>((resolve) => setTimeout(resolve, deps.timeoutMs)),
  ]).finally(() => {
    deps.stop();
    deps.exit(0);
  });
}
