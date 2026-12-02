/**
 * #772 — Show front matter, the ONE command body behind a preview's status-bar toggle and its body menu row.
 *
 * The toggle flips the provider's own `showFrontMatter` setting (044 FR-117), so every preview of the type follows,
 * as the Preferences row does. It writes the way `sync-scroll-toggle.ts` does: a key-scoped patch from the value this
 * window holds, no optimistic state, and a failed write reported once by the window's write-failure subscriber.
 */
import { writeConfigPatch, type ConfigWriteResult } from '../config/write-config.js';

/** Flip `providerId`'s Show front matter from `current`, the value this window's config store holds now. */
export function toggleFrontMatter(providerId: string, current: boolean): Promise<ConfigWriteResult> {
  return writeConfigPatch({ kind: 'settings' }, [{ path: ['editor', 'previews', 'providers', providerId, 'showFrontMatter'], value: !current }]);
}
