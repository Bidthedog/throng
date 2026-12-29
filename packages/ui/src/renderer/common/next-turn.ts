/**
 * Runs `resume` in a later turn of the window, after any input and drawing already waiting (#922). The `defer` of core's
 * `runInSlices` in a renderer. The scheduler is asked first: nested timers are held to 4 ms each, which would add half as
 * much again to long work done in 10 ms pieces.
 */
export function nextTurn(resume: () => void): void {
  const { scheduler } = globalThis as { scheduler?: { postTask?: (task: () => void) => Promise<unknown> } };
  if (scheduler?.postTask) void scheduler.postTask(resume);
  else setTimeout(resume, 0);
}
