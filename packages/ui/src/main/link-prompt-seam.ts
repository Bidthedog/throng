/**
 * 082 FR-001b, FR-005, FR-014b3 — the E2E harness's switch for the link consent prompt, honoured only in a development
 * build. A shipped build never reads it, so a process environment cannot remove the prompt from a user's app.
 */
export function linkPromptDisabledByHarness(env: NodeJS.ProcessEnv, isPackaged: boolean): boolean {
  if (isPackaged) return false;
  return (env.THRONG_E2E_LINK_PROMPT ?? '').trim().toLowerCase() === 'off';
}
