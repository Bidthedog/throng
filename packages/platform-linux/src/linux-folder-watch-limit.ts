import { readFileSync } from 'node:fs';
import { logExpected } from '@throng/core';

const LIMIT_FILE = '/proc/sys/fs/inotify/max_user_watches';

/**
 * How many folders this user may follow for changes, over every program they run (inotify's per-user limit). Null when
 * the kernel does not say, which leaves the limit to be met rather than planned for.
 */
export function linuxFolderWatchLimit(read: () => string = () => readFileSync(LIMIT_FILE, 'utf8')): number | null {
  try {
    const limit = Number(read().trim());
    return Number.isSafeInteger(limit) && limit > 0 ? limit : null;
  } catch (error) {
    logExpected('linux-folder-watch-limit: read', 'a container may hide /proc/sys; the watch then meets the limit and says so', error);
    return null;
  }
}
