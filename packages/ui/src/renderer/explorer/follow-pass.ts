/**
 * #852 — closing the active panel while the user works somewhere else (the File Explorer, the Projects pane) leaves
 * another panel active, because a tab always has one. That change is the close's bookkeeping, not a place the user
 * went, so Follow active file lets it pass and the tree keeps the row the user is on.
 *
 * One change, taken by the next change of the active panel's file (`useFollowActiveFile`). It lapses after
 * {@link FOLLOW_PASS_MS} as well: when the panel left active shows the same file there is no change to take it, and a
 * pass left standing would swallow the next change the user does make.
 */
export const FOLLOW_PASS_MS = 1000;

let passUntil = 0;

/** Let the next change of the active panel's file go unfollowed. */
export function passNextActiveFileChange(): void {
  passUntil = Date.now() + FOLLOW_PASS_MS;
}

/** Whether a pass stands for this change. Taking it ends it either way. */
export function takeActiveFileChangePass(): boolean {
  const passed = Date.now() < passUntil;
  passUntil = 0;
  return passed;
}
