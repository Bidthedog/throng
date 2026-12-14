/**
 * #852 — closing the active panel while the user works somewhere else (the File Explorer, the Projects pane) leaves
 * another panel active, because a tab always has one. That change is the close's bookkeeping, not a place the user
 * went, so Follow active file lets it pass and the tree keeps the row the user is on.
 *
 * One change, taken by the next change of the active panel's file (`useFollowActiveFile`). The close makes that change
 * before the user can press anything, so the user's next press or key ends the pass: when the panel left active shows
 * the same file, or no file (two terminals, a blank panel), there is no change to take it, and a pass left standing
 * would swallow the change that press makes. It lapses after {@link FOLLOW_PASS_MS} as well.
 */
export const FOLLOW_PASS_MS = 1000;

let passUntil = 0;

const INPUT_EVENTS = ['pointerdown', 'keydown'] as const;

function endPass(): void {
  passUntil = 0;
  for (const type of INPUT_EVENTS) globalThis.removeEventListener?.(type, endPass, true);
}

/** Let the next change of the active panel's file go unfollowed, unless the user presses or types first. */
export function passNextActiveFileChange(): void {
  endPass();
  passUntil = Date.now() + FOLLOW_PASS_MS;
  // Capture phase: the press ends the pass before the handler it reaches makes another panel active.
  for (const type of INPUT_EVENTS) globalThis.addEventListener?.(type, endPass, true);
}

/** Whether a pass stands for this change. Taking it ends it either way. */
export function takeActiveFileChangePass(): boolean {
  const passed = Date.now() < passUntil;
  endPass();
  return passed;
}
