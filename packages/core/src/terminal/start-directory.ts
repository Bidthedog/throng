/**
 * Which directory a Terminal Panel's terminal starts in (025 FR-028/FR-030/FR-031).
 *
 * Pure, so every fallback is testable without a filesystem: the caller supplies the answer to
 * "does this path still exist as a directory?" rather than this module going and looking.
 */
import { isUnderPath, samePath } from '../fs/path-id.js';

/**
 * Which of a terminal's two candidate directories is the one to ASK for (033 FR-033, B6/B7).
 *
 * There are two sources and they are not equals. `rememberedCwd` is where this panel's shell was
 * last observed to be, so it is the more recent statement of where the user is working;
 * `startDirectory` is where the panel was CREATED from — the folder right-clicked in the tree — and
 * is what a panel restored from a persisted layout has instead of a memory.
 *
 * ══ WHY THIS IS A FUNCTION IN CORE RATHER THAN AN EXPRESSION AT THE CALL SITE ══
 *
 * It was an inline `req.rememberedCwd ?? req.startDirectory` in the IPC handler, and it has to feed
 * BOTH `resolveStartDirectory` and `fallbackToReport` — because FR-034 requires the fallback notice
 * to name the directory that was actually asked for. Passing it to one and not the other is exactly
 * the defect this feature shipped and then fixed: the resolver honoured `startDirectory` while the
 * report still described `rememberedCwd`, so a start directory deleted between the right-click and
 * the launch fell back to the project root **silently**.
 *
 * Left as an expression it was also untestable. The handler lives in `packages/ui/src/main`, the
 * tests live here, and a test that re-implements the precedence is asserting its own copy — the
 * expression could be reverted at the call site with the suite still green, which an adversarial
 * review demonstrated. Naming it puts the rule in one place that both callers and the tests share.
 */
export function requestedStartDirectory(
  rememberedCwd: string | undefined,
  startDirectory: string | undefined,
): string | undefined {
  return rememberedCwd ?? startDirectory;
}

/**
 * A requested directory spelled through the project root's real path, respelled under the root as the user chose it
 * (025 FR-030, 029 FR-005b, 082 FR-010).
 *
 * A shell reports the directory it is in by its real path: on macOS a project under `/var/folders/…` is reported as
 * `/private/var/folders/…`, because `/var` is a link. That directory is inside the project, and the containment rule
 * below compares spellings, so it is handed over in the root's own spelling first. Only the ROOT's real path is
 * consulted (`realRoot`, which the caller resolves); the requested directory is never probed here, so a directory
 * outside the project is still decided without touching the filesystem (082 FR-010).
 *
 * Returns `requested` unchanged when it is not under `realRoot`, when the two spellings agree, or when it is absent.
 */
export function inRootSpelling(
  requested: string | undefined,
  root: string,
  realRoot: string | undefined,
): string | undefined {
  if (!requested || !realRoot || samePath(root, realRoot)) return requested;
  if (isWithinOrEqual(requested, root) || !isWithinOrEqual(requested, realRoot)) return requested;
  const realBase = realRoot.replace(/[\\/]+$/, '');
  const rest = requested.slice(realBase.length).replace(/^[\\/]+/, '');
  if (rest === '') return root;
  const sep = /\\/.test(root) && !root.includes('/') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${sep}${rest}`;
}

/**
 * Resolve the start directory for a terminal.
 *
 * Precedence: the Panel's remembered directory, when it is still usable, otherwise the project
 * root. A remembered directory is usable only when it still exists AND is still inside the owning
 * project — a directory that has been deleted, or that now resolves outside the project, falls
 * back to the root **without an error** (FR-030). Project isolation (Principle I) is why the
 * containment check is not optional: a remembered path must never let one project's terminal open
 * inside another.
 *
 * A rootless (sub-workspace-owned) Panel passes its home directory as `root`, and the same rules
 * apply against that.
 */
export function resolveStartDirectory(
  root: string,
  rememberedCwd: string | undefined,
  directoryExists: (path: string) => boolean,
): string {
  if (!rememberedCwd) return root; // FR-031: no memory → the project root, exactly as today.
  if (!isWithinOrEqual(rememberedCwd, root)) return root; // escaped its project → root.
  if (!directoryExists(rememberedCwd)) return root; // gone, or no longer a directory → root.
  return rememberedCwd;
}

/**
 * The remembered directory to TELL THE USER about, or nothing when there is nothing to say
 * (029 FR-005a / FR-005b).
 *
 * ══ WHY THE FALLBACK STOPPED BEING SILENT, AND ONLY PARTLY ══
 *
 * 025 made the fallback silent on purpose and was right that it must never be an error: the terminal
 * starts, nothing is lost, and interrupting the user would be nagging. But silence has its own cost,
 * which #204's cycle exposed — restore a project root while a subfolder stays deleted, and the user
 * finds a shell at the root with no explanation, which reads as "remember-my-directory is broken".
 *
 * So exactly ONE of the two fallback reasons is reported. A directory that is GONE is news: the user
 * did not ask to be moved and can see the difference. A directory that ESCAPED ITS PROJECT is a
 * boundary throng enforces deliberately, and announcing it would be explaining our own rule at
 * someone who never crossed it on purpose.
 *
 * Pure and separate from `resolveStartDirectory` so the distinction is testable without a
 * filesystem, an Electron process or a shell — it used to live inline in an IPC handler, where the
 * only way to exercise it was to launch the app.
 */
export function fallbackToReport(
  rememberedCwd: string | undefined,
  resolvedCwd: string,
  directoryExists: (path: string) => boolean,
  root: string,
): string | undefined {
  if (!rememberedCwd) return undefined; // nothing was remembered, so nothing was lost
  if (samePath(rememberedCwd, resolvedCwd)) return undefined; // it was honoured; no fallback happened
  // 082 FR-010: a directory outside the project is a boundary, not news. It is decided before anything touches the
  // filesystem, so the path is never probed and never reported as vanished.
  if (!isWithinOrEqual(rememberedCwd, root)) return undefined;
  if (directoryExists(rememberedCwd)) return undefined; // still there, yet not used: nothing was lost
  return rememberedCwd;
}

/** Whether `candidate` is the root itself or sits underneath it. */
function isWithinOrEqual(candidate: string, root: string): boolean {
  return samePath(candidate, root) || isUnderPath(candidate, root);
}
