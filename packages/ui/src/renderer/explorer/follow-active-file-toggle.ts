/**
 * Follow the active file (#794): the ONE command body behind the File Explorer toolbar's toggle. It writes
 * `explorer.autoRevealActiveFile`, the setting Preferences shows as the same toggle, so the two cannot disagree.
 *
 * A key-scoped patch with no optimistic state, as `preview/sync-scroll-toggle.ts` is: the toolbar passes the value
 * this window's config store holds, the pressed state moves only when the store does, and a failed write is reported
 * once by the window's config-write subscriber.
 */
import { writeConfigPatch, type ConfigWriteResult } from '../config/write-config.js';

const FOLLOW_PATH = ['explorer', 'autoRevealActiveFile'] as const;

/** The toggle's name, as the setting's label. */
export const FOLLOW_ACTIVE_FILE_LABEL = 'Follow the active file';

/** Flip Follow the active file from `current`, the value this window's config store holds now. */
export function toggleFollowActiveFile(current: boolean): Promise<ConfigWriteResult> {
  return writeConfigPatch({ kind: 'settings' }, [{ path: FOLLOW_PATH, value: !current }]);
}
