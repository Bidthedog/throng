/**
 * config-write-ipc — the renderer→main config **write** path (feature 007,
 * FR-016/017/042). The renderer is sandboxed (no `fs`); the preferences window
 * applies edits by sending raw JSON here, which this module validates, confines
 * to the config roots, and persists via the existing atomic {@link FileConfigStore}.
 * The existing config watcher then rebroadcasts `throng:config`, which is what
 * live-applies the change (immediate-apply = the existing hot-reload path).
 *
 * The decision logic ({@link writeConfigDoc}) is kept free of Electron so it is
 * unit/integration-testable; {@link registerConfigWriteIpc} is the thin `ipcMain`
 * adapter.
 */
import { ipcMain } from 'electron';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  applyConfigPatch,
  logExpected,
  parseSettingsGuarded,
  type ConfigChange,
  type ConfigDocId,
  type IConfigStore,
} from '@throng/core';
import { withDocumentLock } from './config-write-lock.js';
import type { ResetOne, RestoreResult } from './shipped-defaults-service.js';

export type WriteResult = { ok: true } | { ok: false; error: string; detail?: string; partWritten?: true };

/** Channel the preload `config.write` bridge invokes. */
export const CONFIG_WRITE_CHANNEL = 'throng:config:write';

/** Channel the preload `config.writePatch` bridge invokes (032, FR-001). */
export const CONFIG_WRITE_PATCH_CHANNEL = 'throng:config:writePatch';

/**
 * A theme `name` must be a single, safe path segment so it can never escape the
 * `themes/` directory (FR-042). Rejects path separators, drive-colon, and
 * Windows-reserved chars, but allows spaces/hyphens so names like
 * "Windows Terminal" and "English Garden" are valid. Settings/keybindings have
 * fixed, safe paths and need no name check.
 */
function isSafeThemeName(name: string): boolean {
  if (name.length === 0 || name === '.' || name === '..') return false;
  return !/[<>:"/\\|?*]/.test(name);
}

/**
 * True iff writing `id` resolves to a path within the config roots. Derives the
 * root from `pathOf({kind:'settings'})` (always `<root>/settings.json`) so it
 * needs no extra access to the store's private root, then checks the target does
 * not climb out via `..`.
 */
function isConfined(store: IConfigStore, id: ConfigDocId): boolean {
  if (id.kind === 'theme' && !isSafeThemeName(id.name)) return false;
  const root = resolve(dirname(store.pathOf({ kind: 'settings' })));
  const target = resolve(store.pathOf(id));
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Validate + confine + persist a config document supplied as raw JSON text.
 *
 * - Refuses anything that escapes the config roots (FR-042).
 * - Refuses text that is not a parseable JSON **object** — nothing is written
 *   and the last valid file on disk is left intact (FR-017). Structural
 *   tolerance/merge is a *read*-time concern (`parseAppSettings` etc.); on write
 *   we persist exactly what the caller supplied.
 * - A successful write is atomic (temp+rename) via {@link FileConfigStore.write}.
 */
export async function writeConfigDoc(
  store: IConfigStore,
  id: ConfigDocId,
  json: string,
): Promise<WriteResult> {
  if (!isConfined(store, id)) {
    return { ok: false, error: 'path-escape' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    logExpected('config-write-ipc: parse JSON tab text', 'the JSON tab may submit text the user has not finished editing; it is refused as invalid', err);
    return { ok: false, error: 'invalid-json' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'not-an-object' };
  }
  /*
   * Under the SAME lock every other writer takes (032, FR-002a / G12).
   *
   * This channel does not read before it writes, so on its own it cannot lose a change. It takes the
   * lock anyway, because the writers it races DO read first: a whole-document write landing between
   * a patch's read and its write would be silently reverted by that patch. Serialisation is only a
   * guarantee if EVERY writer is inside it — one that opts out because it personally does not need
   * it is exactly the hole G12 names.
   */
  // Report what the store actually did. This used to hardcode {ok:true}, so a write that never
  // reached disk (a transiently locked target on Windows) was announced as applied: the renderer
  // published it to `onConfigWritten`, the UI showed the new value, and the edit was gone (#75).
  return withDocumentLock(id, async () => store.write(id, parsed));
}

/**
 * Apply a KEY-SCOPED change to a configuration document (032, FR-001/FR-002, contract steps 0–8).
 *
 * The whole point is that the caller never assembles a document, so it can never assemble a stale
 * one. The current content is read HERE, inside the lock, milliseconds before it is written back.
 *
 * The step order is the contract's, and each step is a contract test. The two that look like
 * defensiveness and are not:
 *
 *   - **An unparseable base is refused** (`read-failed`), never treated as `{}`. Applying a change
 *     on top of an empty base would replace every setting the user has with the single key being
 *     written — a larger instance of the exact loss this feature exists to prevent (FR-006a, G10).
 *     An ABSENT document is different and reads as `{}`: there is nothing to lose.
 *   - **The result goes through the bounds guard** (031 FR-013a), so a patch cannot install a value
 *     that a hand edit would have been clamped for. A correction is applied, not rejected.
 */
export async function writeConfigPatch(
  store: IConfigStore,
  id: ConfigDocId,
  changes: readonly ConfigChange[],
): Promise<WriteResult> {
  // Steps 1–3 need no lock: they read nothing, so a refusal here cannot be affected by a concurrent
  // writer, and taking the lock to reject a malformed patch would queue it behind real work.
  if (!isConfined(store, id)) return { ok: false, error: 'path-escape' };
  if (id.kind !== 'settings') return { ok: false, error: 'unsupported-doc' };
  if (!Array.isArray(changes) || changes.length === 0) return { ok: false, error: 'empty-patch' };

  return withDocumentLock(id, async () => {
    const raw = await store.readRaw(id);
    let base: unknown = {};
    if (raw.trim().length > 0) {
      try {
        base = JSON.parse(raw);
      } catch (err) {
        logExpected('config-write-ipc: parse settings before patch', 'a hand-edited settings.json may be malformed; the patch is refused rather than overwrite it', err);
        return { ok: false, error: 'read-failed' };
      }
    }

    const patched = applyConfigPatch(base, changes);
    if (!patched.ok) return { ok: false, error: patched.error };

    /*
     * `applyDeclaredBounds`, NOT `parseSettingsGuarded`.
     *
     * They differ in a way that matters enormously on a write path. The guard clamps declared bounds
     * and leaves everything else exactly as it found it. `parseSettingsGuarded` then runs
     * `parseAppSettings`, which REBUILDS the document from a fixed shape — so it injects every
     * shipped default the file did not carry and DROPS every key it does not model.
     *
     * That is correct for a read, whose job is to hand the running app a complete object. On a write
     * it would break G1 outright: a key absent from `changes` must survive the write, and a
     * hand-added key would not. It would also rewrite the user's file in full on every single
     * setting change, which is the churn 031's `corrected` flag exists to avoid.
     */
    /*
     * NORMALISE THROUGH THE PARSE, exactly as the whole-document write has always done.
     *
     * `parseSettingsGuarded` clamps every declared bound (031 FR-013a) and then rebuilds the
     * document from the schema — which materialises defaults the file did not carry and DROPS every
     * key the schema does not model.
     *
     * An earlier revision of this used `applyDeclaredBounds` alone, to avoid both of those. The
     * reasoning was that G1 says "a key absent from `changes` has the same value after the write as
     * it had on disk before it", so dropping an unmodelled key looked like a violation.
     *
     * IT IS NOT. 019 FR-023 set the precedent for a retired key (not 007 FR-023, which is the
     * Reset to Defaults control and says nothing about unmodelled keys), and
     * `preferences-settings.e2e.ts` (#95, C1) asserts that a hand-written unknown key is STRIPPED by the next ordinary write, and its own
     * comment states the mechanism: "the key simply does not survive a parse, so the first ordinary
     * write drops it". That is a shipped, tested decision about what a settings write means, taken
     * before this feature existed — and G1 was never about unmodelled keys. It is about the keys
     * ANOTHER WINDOW changed, every one of which is modelled: `newProject.lastProjectFolder` is the
     * whole reason this feature exists, and it is in the schema.
     *
     * So the patch decides WHICH KEYS CHANGE, and the parse decides what a settings document looks
     * like — which is the division of labour the application already had. Nothing about the
     * stale-copy defect required changing the second half, and changing it broke a requirement two
     * releases old.
     */
    return store.write(id, parseSettingsGuarded(patched.value).value);
  });
}

/** Channel the preload `config.setBinding` bridge invokes (082 FR-136). */
export const CONFIG_SET_BINDING_CHANNEL = 'throng:config:setBinding';

/**
 * Set ONE action's chords in the key-bindings document as it stands on disk now (082 FR-136).
 *
 * The Key Bindings tab used to write the whole document from the copy it was rendering, so an edit made after a
 * Reset (or any change made since the tab last refreshed) put the stale chords of every OTHER action back. Here
 * the document is read inside the lock, one action is changed, and the rest is written back as it was found. An
 * unreadable document is refused, never treated as empty. The JSON tab keeps its whole-document write.
 */
export async function writeBindingPatch(
  store: IConfigStore,
  action: unknown,
  chords: unknown,
): Promise<WriteResult> {
  const id: ConfigDocId = { kind: 'keybindings' };
  if (!isConfined(store, id)) return { ok: false, error: 'path-escape' };
  if (typeof action !== 'string' || action.length === 0) return { ok: false, error: 'invalid-action' };
  if (!Array.isArray(chords) || chords.some((c) => typeof c !== 'string')) return { ok: false, error: 'invalid-chords' };

  return withDocumentLock(id, async () => {
    const raw = await store.readRaw(id);
    let base: Record<string, unknown> = {};
    if (raw.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'read-failed' };
        base = parsed as Record<string, unknown>;
      } catch (err) {
        logExpected('config-write-ipc: parse key bindings before patch', 'a hand-edited keybindings.json may be malformed; the edit is refused rather than overwrite it', err);
        return { ok: false, error: 'read-failed' };
      }
    }
    const held = base.bindings;
    const bindings: Record<string, unknown> =
      held !== null && typeof held === 'object' && !Array.isArray(held) ? { ...(held as Record<string, unknown>) } : {};
    bindings[action] = chords;
    return store.write(id, { ...base, bindings });
  });
}

/** Wire the `config.write` + `config.writePatch` handlers onto `ipcMain` (called from main.ts). */
export function registerConfigWriteIpc(store: IConfigStore): void {
  ipcMain.handle(
    CONFIG_SET_BINDING_CHANNEL,
    (_event, action: unknown, chords: unknown): Promise<WriteResult> => writeBindingPatch(store, action, chords),
  );
  ipcMain.handle(
    CONFIG_WRITE_CHANNEL,
    (_event, id: ConfigDocId, json: string): Promise<WriteResult> => writeConfigDoc(store, id, json),
  );
  ipcMain.handle(
    CONFIG_WRITE_PATCH_CHANNEL,
    (_event, id: ConfigDocId, changes: ConfigChange[]): Promise<WriteResult> =>
      writeConfigPatch(store, id, changes),
  );
}

/** Theme-file management + font discovery for the Themes tab (007/014). */
export interface ConfigManagementDeps {
  store: {
    listThemes(): Promise<string[]>;
    renameTheme(from: string, to: string): Promise<{ ok: boolean; error?: 'exists' | 'invalid' }>;
    deleteTheme(name: string): Promise<void>;
    readRaw(id: ConfigDocId): Promise<string>;
  };
  /**
   * Feature 010's restore/reset API. Feature 014 exposed the THEME half; feature 015
   * exposes the rest — until then `resetBinding`/`resetSetting`/`resetEverything`
   * existed on the service but were reachable from nowhere in the renderer.
   */
  shippedDefaults: {
    restoreAllThemes(): Promise<RestoreResult>;
    restoreTheme(name: string): Promise<RestoreResult>;
    resetBinding(action: string): Promise<ResetOne>;
    resetSetting(path: string): Promise<ResetOne>;
    resetEverything(): Promise<RestoreResult>;
    resetSettings(): Promise<RestoreResult>;
    resetKeybindings(): Promise<RestoreResult>;
  };
  listFonts(): Promise<string[]>;
}

export function registerConfigManagementIpc(deps: ConfigManagementDeps): void {
  ipcMain.handle('throng:config:readRaw', (_e, id: ConfigDocId) => {
    // A theme name reaches the filesystem here too — confine it exactly as the write path does.
    if (id?.kind === 'theme' && !isSafeThemeName(id.name)) return Promise.resolve('');
    return deps.store.readRaw(id);
  });
  ipcMain.handle('throng:config:listThemes', () => deps.store.listThemes());
  ipcMain.handle('throng:config:renameTheme', (_e, from: string, to: string) =>
    deps.store.renameTheme(from, to),
  );
  ipcMain.handle('throng:config:deleteTheme', (_e, name: string) => {
    // Never let a crafted name (e.g. '../settings') escape the themes directory.
    if (!isSafeThemeName(name)) return Promise.resolve();
    return deps.store.deleteTheme(name);
  });
  // Feature 014: the real "Restore All" (010 FR-008) + single-theme restore/recreate (FR-005/005a).
  // The old `throng:config:restoreDefaultThemes` channel is GONE: it was create-if-missing only
  // (it never reverted an edited built-in), and leaving a half-working restore callable from the
  // renderer is precisely what this feature set out to remove.
  ipcMain.handle('throng:config:restoreAllThemes', () => deps.shippedDefaults.restoreAllThemes());
  ipcMain.handle('throng:config:restoreTheme', (_e, name: string) =>
    deps.shippedDefaults.restoreTheme(name),
  );
  // Feature 015: the granular reset controls. These take an ACTION ID or a dotted
  // SETTINGS PATH — never a filesystem path — so unlike the theme channels there is no
  // path-escape surface to guard: the service resolves the target file itself.
  // `resetPreferences` is deliberately NOT called `resetEverything` on the wire: it
  // resets settings, key bindings and built-in themes, and nothing else — the project
  // list, window layout and workspace state are never touched (FR-005b).
  ipcMain.handle('throng:config:resetBinding', (_e, action: string) =>
    deps.shippedDefaults.resetBinding(action),
  );
  ipcMain.handle('throng:config:resetSetting', (_e, path: string) =>
    deps.shippedDefaults.resetSetting(path),
  );
  ipcMain.handle('throng:config:resetPreferences', () => deps.shippedDefaults.resetEverything());
  // The per-tab "Reset to Defaults" (FR-011): one whole editor, restored in MAIN from the
  // shipped record — the renderer never computes a defaults document.
  ipcMain.handle('throng:config:resetSettings', () => deps.shippedDefaults.resetSettings());
  ipcMain.handle('throng:config:resetKeybindings', () => deps.shippedDefaults.resetKeybindings());
  ipcMain.handle('throng:config:listFonts', () => deps.listFonts());
}
