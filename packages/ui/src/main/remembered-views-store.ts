import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { logCaught, logExpected, parseRememberedView, parseRememberedViews, remembersView, type RememberedViews } from '@throng/core';

/**
 * 082 FR-178 — the view each preview type last had, kept per user in the app's state folder, never in settings.json.
 *
 * One small JSON file, written whole through a temp file and a rename so a crash leaves the old one or the new one, never
 * half of either. Read once and validated field by field (`parseRememberedViews`): a missing file is "nothing remembered",
 * a damaged one is ignored with a log line and replaced by the next write. A write for one type leaves the others as they
 * were, and writes are serialised so two changes in quick succession cannot lose one.
 */
export interface RememberedViewsStore {
  get(): Promise<RememberedViews>;
  /** Replaces one type's remembered view. An unknown type, or a view with no valid field, is refused (returns false). */
  set(providerId: unknown, view: unknown): Promise<boolean>;
}

export function fileRememberedViews(path: string): RememberedViewsStore {
  let cache: RememberedViews | undefined;
  let chain: Promise<unknown> = Promise.resolve();

  const load = async (): Promise<RememberedViews> => {
    if (cache) return cache;
    try {
      cache = parseRememberedViews(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      logExpected('remembered-views: read the file', 'no file yet on a first run, or a damaged one: either counts as nothing remembered', error);
      cache = {};
    }
    return cache;
  };

  const exclusive = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job, job);
    // The caller gets the failure through `run`; the chain only has to stay usable for the next job, and says why one failed.
    chain = run.catch((error: unknown) => logCaught('remembered-views: a read or write failed', error));
    return run;
  };

  return {
    get: () => exclusive(load).then((views) => structuredClone(views)),
    set: (providerId, view) =>
      exclusive(async () => {
        if (typeof providerId !== 'string' || !remembersView(providerId)) return false;
        const parsed = parseRememberedView(providerId, view);
        if (!parsed) return false;
        const next: RememberedViews = { ...(await load()), [providerId]: parsed };
        await mkdir(dirname(path), { recursive: true });
        const temp = `${path}.tmp`;
        await writeFile(temp, JSON.stringify(next), 'utf8');
        await rename(temp, path);
        cache = next;
        return true;
      }),
  };
}
