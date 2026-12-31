import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  ICON_KEYS,
  ICON_KEY_DESCRIPTIONS,
  THEME_METADATA,
  buildShippedDefaults,
  classifyThemes,
  cloneName,
  cloneTheme,
  emptyValueFor,
  filterFields,
  getAtPath,
  isThemeTokenOverridden,
  matchesQuery,
  meetsWcagAa,
  reservedThemeNames,
  setAtPath,
  themeTokenDiffersFromEntry,
  themeTokenHelpUrl,
  type FieldDescriptor,
  type IconKey,
  type Theme,
} from '@throng/core';
import { loadedThemeFromFile, toTheme, useActiveTheme, useAppSettings } from '../config/config-store.js';
import { writeConfig, scheduleWrite, debounce } from '../config/write-config.js';
import { createApplyClient } from './apply-client.js';
import { ThemeTokenControl } from './pickers.js';
import { foldKey, groupDescriptors, type DescriptorGroup } from './group-descriptors.js';
import { useRevealRow, type RevealRequest } from './use-reveal-row.js';
import { Subsection } from './subsection.js';
import { groupHelpUrl } from '../help/preferences-help.js';
import { FoldAllButtons, FoldHeading } from './fold-heading.js';
import { useTabFolding } from './use-preference-folds.js';
import { RowActions } from './row-actions.js';
import { IconSection } from './icon-section.js';
import { IconButton } from '../common/icon-button.js';
import { HelpLink, helpUrlOrNone } from '../common/help-link.js';
import { effectiveHelpBase } from '../help/help-opener.js';
import { Icon } from '../common/icon.js';
import { ROW_ACTION_TOKENS } from './row-action-tokens.js';
import { useConfirm } from '../confirm-dialog.js';
import { useNotify } from '../common/notification.js';
import { whatResetLeft } from './reset-notice.js';
import { NameDialog } from './name-dialog.js';
import { logCaught, logExpected } from '@throng/core';

/**
 * The Themes tab (feature 007 base + feature 014 restore/create controls).
 *
 * A compact toolbar: one **dropdown** naming the theme, then the actions that apply to the
 * **currently selected** theme (Restore, Clone, Rename, Delete), then a separator and **Restore
 * All**, which is set apart because it acts on every built-in rather than the selection — and
 * carries its own icon so the two restores never read as the same action.
 *
 * A built-in the user DELETES simply disappears from the picker (FR-005a); it is recovered only by
 * Restore All. Selecting a theme activates it (select = activate, as it always has).
 *
 * Every action control is a themeable icon carrying a hover title (constitution v3.12.0); the only
 * text is the dialogs' decision buttons and the name field (the stated dialog exception). Actions
 * report only FAILURES — a successful restore/clone is self-evident from the editor below, so it
 * raises no banner.
 *
 * Below the toolbar, the grouped token controls + icon section edit the ACTIVE theme via the
 * immediate-apply path (unchanged from 007).
 */
/** How long the typeahead waits after the last keystroke before filtering (FR-021). */
const SEARCH_DEBOUNCE_MS = 150;

/** The shipped record, once — the factory baseline a per-token Reset returns a built-in to (#76). */
const SHIPPED = buildShippedDefaults();

/** The theme's editable token descriptors (icons are not tokens; the icon section owns them). */
const THEME_TOKEN_FIELDS: readonly FieldDescriptor[] = THEME_METADATA;

/** The icon keys — searchable by name and description, filtered by the same typeahead (FR-021). */
const THEME_ICON_FIELDS: readonly { key: IconKey; label: string; description: string }[] = ICON_KEYS.map((key) => ({
  key,
  label: key,
  description: ICON_KEY_DESCRIPTIONS[key],
}));

/** The icon-set selector is a Theme property, not a token, so it needs its own searchable text. */
const ICON_PACK_FIELD = {
  key: 'iconPack',
  label: 'Icon set',
  description: 'The set of icons the app draws; keys a set does not hold use the default set.',
};

/**
 * Tokens the generic Colours group must NOT render, because they have a home of their own.
 *
 * `iconColour` is edited BESIDE THE ICON-SET SELECTOR (FR-027) — which is where the user is
 * standing when the icons look wrong, and is why the requirement puts it there. But it is also a
 * real colour token with a derived descriptor (that is what makes it editable at all, and what
 * satisfies the constitution's configuration-editor-completeness rule), so the generic loop would
 * otherwise render a SECOND control for it in the Colours group.
 *
 * Two controls for one value is not a cosmetic problem: edit one and the other silently disagrees
 * until the round-trip lands, and neither tells you the other exists.
 */
const RENDERED_ELSEWHERE = new Set(['colours.iconColour']);

/**
 * The tab's grouping: the shared rule (040 FR-036), minus the tokens rendered elsewhere.
 *
 * It COMPOSES rather than configures. {@link groupDescriptors} takes no predicate — a hook only one
 * of its three callers would ever pass makes a shared helper carry a parameter to describe one
 * tab's exception — so the exception is applied here, before grouping, where it reads as what it is.
 *
 * The name this replaced (`groupNonIconDescriptors`) was misleading and worth not repeating: it
 * never filtered icon CONTROLS. That happens at module scope, in `THEME_TOKEN_FIELDS`. What is
 * excluded here is exactly `colours.iconColour` — see {@link RENDERED_ELSEWHERE}.
 */
function groupTokenDescriptors(items: readonly FieldDescriptor[]): DescriptorGroup[] {
  return groupDescriptors(items.filter((d) => !RENDERED_ELSEWHERE.has(d.key)));
}

/**
 * The fold key of the hand-built Icons section (056 data-model "FoldKey").
 *
 * The section is not generated from the registry, so nothing derives a key for it; it is `["Icons"]` in
 * the `themes` namespace, and is named here so Expand/Collapse All and the write-time prune cover it.
 */
const ICONS_FOLD_KEY = foldKey('Icons');
const EXTRA_FOLD_KEYS: readonly string[] = [ICONS_FOLD_KEY];

/* The `Pending` modal state is gone: the three confirmations are `await`ed on the shared model now,
   so there is no local "which dialog is open" to track. */

type NameFlow = { mode: 'clone' | 'rename'; source: string } | null;

/**
 * The one settings key this tab writes (032, FR-001).
 *
 * Named once rather than repeated at the four activation sites, because four literals are four
 * chances to typo a path that fails silently — a patch to `appearance.them` writes a new key and
 * changes nothing the app reads.
 */
const ACTIVE_THEME_PATH = ['appearance', 'theme'] as const;

/** `focusSection` (080 FR-064): a theme setting (by key) or a group to unfold and scroll to. */
export function ThemesTab({ focusSection }: { focusSection?: RevealRequest } = {}): ReactElement {
  const settings = useAppSettings();
  const activeTheme = useActiveTheme();
  const activeName = settings.appearance.theme;

  const applySettings = useMemo(() => createApplyClient({ kind: 'settings' }), []);
  // FR-021: the third and last tab to get the typeahead — and the one that needs it most, with
  // several hundred token rows. Same shared `filterFields` the other two use; a theme value is
  // matched on its label, its description and its current value.
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const applySearch = useMemo(() => debounce((q: string) => setApplied(q), SEARCH_DEBOUNCE_MS), []);
  useEffect(() => () => applySearch.cancel(), [applySearch]);

  const onSearchChange = (next: string): void => {
    setQuery(next);
    applySearch(next);
  };
  const clearSearch = (): void => {
    applySearch.cancel(); // the clear is immediate, never debounced
    setQuery('');
    setApplied('');
  };

  const matches = useMemo(
    () => filterFields(applied, THEME_TOKEN_FIELDS, (d) => getAtPath(activeTheme, d.key)),
    [applied, activeTheme],
  );
  // 056 — fold state in the `themes` namespace (FR-010): FR-013's shared wiring, with the Icons key added
  // because that section is hand-built and owns no registry group. The unfiltered grouping is reused as
  // the shown one while no query is applied.
  const allGroups = useMemo(() => groupTokenDescriptors(THEME_TOKEN_FIELDS), []);
  const groups = useMemo(
    () => (applied.trim() === '' ? allGroups : groupTokenDescriptors(matches)),
    [applied, allGroups, matches],
  );
  const { folds, countOf } = useTabFolding('themes', query, applied, allGroups, groups, EXTRA_FOLD_KEYS);
  useRevealRow(focusSection, THEME_TOKEN_FIELDS, allGroups, folds, {
    row: (key) => `theme-row-${key}`,
    group: (group) => `settings-group-${group}`,
  });

  /**
   * The icon section is part of the theme, so it is part of the search (FR-021). It used to sit
   * outside the filtered groups and simply ignore the query — search for "terminal" and you got
   * two matching colour rows and, still, the entire icon grid underneath. A section that ignores
   * the filter is worse than one with no filter, because it looks like a result.
   */
  const iconFilter = useMemo(() => {
    if (!applied.trim()) return null; // no search (a blank query is none: `searchTokens`) → show it all
    const fields = filterFields(applied, THEME_ICON_FIELDS, () => '');
    return {
      tokens: fields.map((d) => d.key),
      packRowMatches: matchesQuery(applied, ICON_PACK_FIELD, activeTheme.iconPack ?? ''),
    };
  }, [applied, activeTheme]);

  const iconSectionMatches = !iconFilter || iconFilter.tokens.length > 0 || iconFilter.packRowMatches;
  // Reserved built-in names come straight from the pure 010 record — no IPC needed,
  // so a DELETED built-in's name is still reserved (FR-007).
  const reserved = useMemo(() => reservedThemeNames(), []);

  const [themes, setThemes] = useState<string[]>([]);
  const [fonts, setFonts] = useState<string[]>([]);
  const [nameFlow, setNameFlow] = useState<NameFlow>(null);

  const confirm = useConfirm();
  const { notify } = useNotify();

  /**
   * Only FAILURES are surfaced. A successful restore / clone / rename is immediately visible in the
   * editor below, so announcing it in a banner is noise — but a restore that silently did nothing
   * (a locked file, say) must never look like it worked (SC-007).
   *
   * 018: through THE notification model. This surface used to own the app's FIFTH dismissable error
   * strip — the one the specification's count of four missed — whose colour fell through a variable
   * defined nowhere to `--accent`, rendering a failure in the success colour.
   */
  /*
   * NO SUBJECT (030 FR-019/FR-027). A THEME is not a member of `NoticeSubject`'s closed union —
   * that union is the workspace's vocabulary (Pane, Tab, Panel, Panel Type, Project, Sub-workspace)
   * and a theme belongs to none of it. Calling it a `file` because it happens to be one on disk
   * would name it in a vocabulary the Themes surface never uses, which FR-024 forbids more clearly
   * than it forbids saying nothing. Each message below already names the theme it is about, in the
   * position where it reads as a sentence, so FR-027 leaves them alone.
   */
  const setError = (message: string): void => {
    notify({ severity: 'error', subject: { kind: 'none' }, message, testId: 'theme-notice-error' });
  };

  /**
   * The three confirmations, on the SHARED model — which this window can finally reach.
   *
   * The rival dialog they used to open existed for exactly one reason: `useConfirm()` throws outside
   * a provider, and the preferences window never mounted one. Its identifiers are preserved.
   */
  const askOnThemes = (
    title: string,
    message: string,
    confirmLabel: string,
    // The DELETE confirmation carried its own identifier, distinct from the other two, and a suite
    // reads it. Collapsing them would have been a rename, and FR-053 says identifiers are preserved.
    dialogTestId = 'theme-confirm-dialog',
  ): Promise<boolean> =>
    confirm({
      title,
      message,
      confirmLabel,
      testIds: { dialog: dialogTestId },
      choices: [
        { label: 'Cancel', value: 'cancel', testId: 'theme-confirm-no' },
        { label: confirmLabel, value: 'accept', danger: true, testId: 'theme-confirm-yes' },
      ],
    });

  const askRestoreAll = (): void => {
    void askOnThemes(
      'Restore all themes to default?',
      'Every built-in theme returns to its shipped values and any deleted built-in is recreated. Your edits to built-in themes will be lost. Custom themes are not touched.',
      'Restore All',
    ).then((ok) => {
      if (ok) void doRestoreAll();
    });
  };

  const askRestoreTheme = (name: string): void => {
    void askOnThemes(
      `Restore “${name}” to default?`,
      'This theme returns to its shipped values. Your edits to it will be lost. No other theme is affected.',
      'Restore',
    ).then((ok) => {
      if (ok) void doRestoreTheme(name);
    });
  };

  /**
   * REVERT the whole theme: back to exactly what it was when this window opened.
   *
   * Distinct from Restore, and the distinction is the point. Restore asks "what does Throng SHIP?" —
   * so it exists only for a built-in, and it throws away work you may have done deliberately months
   * ago. Revert asks "what did I OPEN this window with?" — so it exists for every theme, custom ones
   * included, and it undoes only this sitting. Every row already offered both; the theme as a WHOLE
   * offered only Restore, so a custom theme you had just made a mess of had no way back at all short
   * of undoing each token by hand.
   */
  const askRevertTheme = (name: string): void => {
    void askOnThemes(
      `Revert “${name}” to how it was?`,
      'Every change you have made to this theme since opening Preferences is undone. Changes you made in an earlier session are kept — this is not a restore to the shipped default.',
      'Revert',
    ).then((ok) => {
      if (ok) applyTheme(entryThemes.current[activeNameRef.current] ?? themeRef.current);
    });
  };

  const askDelete = (name: string): void => {
    void askOnThemes(
      `Delete “${name}”?`,
      reserved.includes(name)
        ? 'This is a built-in theme. It will be removed from the list; the only way to bring it back is “Restore all themes to default”.'
        : 'This custom theme has no shipped default, so it cannot be restored afterwards.',
      'Delete',
      'theme-delete-confirm',
    ).then((ok) => {
      if (ok) void doDelete(name);
    });
  };

  const refreshThemes = (): void => {
    void window.throng?.config
      ?.listThemes?.()
      .then(setThemes)
      .catch((error: unknown) => logCaught('themes-tab: list themes', error));
  };
  useEffect(refreshThemes, []);
  useEffect(() => {
    void window.throng?.config
      ?.listFonts?.()
      .then(setFonts)
      .catch((error: unknown) => logCaught('themes-tab: list fonts', error));
  }, []);

  // The PRESENT themes only, tagged built-in | custom (pure, unit-tested in @throng/core). A built-in
  // the user deleted is not listed at all — Restore All is the only way back (FR-005a).
  const rows = useMemo(() => classifyThemes(themes, reserved), [themes, reserved]);
  // The toolbar acts on the ACTIVE theme (selecting a theme activates it). The dropdown's value is
  // bound to it rather than to the click, because activation round-trips through the config watcher
  // and the token editor below edits the *active* theme — a picker that jumped ahead of activation
  // would show one theme while the controls beneath it still edited the previous one.
  const target = useMemo(() => rows.find((r) => r.name === activeName) ?? null, [rows, activeName]);
  const targetName = target?.name ?? activeName;
  const isBuiltIn = target?.kind === 'built-in';
  // 078 FR-007/FR-011: measured live from the active theme as painted, so an edit moves the mark at once.
  const activeConforms = useMemo(() => meetsWcagAa(activeTheme), [activeTheme]);
  const isCustom = target?.kind === 'custom';

  // Optimistic latest theme: rapid edits (e.g. select a set then change a
  // token, or drag the colour swatch) compound off this ref within one debounce
  // window instead of being lost to a stale render. It RESYNCS to `activeTheme`
  // whenever the active theme's content changes for any reason — a reset, an
  // external/JSON-tab edit, our own write round-tripping, or a theme switch — so
  // edits made after a Reset build on the reset value, not a stale buffer.
  const activeNameRef = useRef(activeName);
  activeNameRef.current = activeName;
  const themeRef = useRef<Theme>(activeTheme);
  useEffect(() => {
    themeRef.current = activeTheme;
  }, [activeTheme]);

  /**
   * Update the optimistic ref and schedule the (debounced) theme-file write.
   *
   * Debounced so a colour drag's many change events coalesce into one atomic write (rather than
   * flooding the file + watcher), and scheduled through the write MODULE (019 FR-010, C25) so a
   * close can settle it — the flush this tab used to do on unmount never ran on the path that
   * loses the edit, because a closing window is DESTROYED and unmounts nothing.
   *
   * The TARGET THEME NAME is still captured when the edit is made, not when the debounce fires:
   * activating another theme (or Clone, which activates the new theme) within the debounce
   * window would otherwise land theme A's pending document in theme B's file. That guarantee
   * (018 FR-023) is now ENFORCED by the module's per-id keying rather than carried by a payload
   * convention — theme A's pending write is keyed to A and B's to B, so neither displaces the
   * other.
   */
  const applyTheme = (next: Theme): void => {
    themeRef.current = next;
    const name = activeNameRef.current;
    scheduleWrite({ kind: 'theme', name }, () => JSON.stringify(next), 150);
  };

  /**
   * The active theme's content has reached this window (082 FR-134). Switching themes changes the active NAME
   * first and the content a moment later; until both agree, `activeTheme` is the previous theme's document, and an
   * edit built on it would write that document to the new theme's file.
   */
  // The active theme's FILE, as the window completes every theme it holds. "Loaded" is the window's document being that
  // content: not its `name` field (a rename or a hand edit changes that, and two themes can share one), and not a count
  // of broadcasts (T239, T296). Read again whenever the document the window holds changes.
  const [fileDoc, setFileDoc] = useState<{ file: string; keys: string[] | null } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      let keys: string[] | null = null;
      try {
        const raw = await window.throng?.config?.readRaw?.({ kind: 'theme', name: activeName });
        const parsedDoc: unknown = raw ? JSON.parse(raw) : null;
        // A document that is not a theme at all cannot say what was loaded: judged by the name field instead.
        if (raw && parsedDoc !== null && typeof parsedDoc === 'object' && 'colours' in parsedDoc) {
          const parsed = parsedDoc;
          // As main loads it (filled from the theme's own record), or as the window completes a document alone.
          keys = [JSON.stringify(loadedThemeFromFile(activeName, parsed)), JSON.stringify(toTheme(parsed))];
        }
      } catch (error) {
        logExpected('themes-tab: read the active theme file', 'an unreadable file is judged by its name field instead', error);
      }
      if (live) setFileDoc({ file: activeName, keys });
    })();
    return () => {
      live = false;
    };
  }, [activeName, activeTheme]);
  const contentLoaded =
    fileDoc !== null &&
    fileDoc.file === activeName &&
    (fileDoc.keys !== null ? fileDoc.keys.includes(JSON.stringify(activeTheme)) : activeTheme.name === activeName);
  const contentLoadedRef = useRef(contentLoaded);
  contentLoadedRef.current = contentLoaded;
  const queuedEdits = useRef<Array<(theme: Theme) => Theme>>([]);

  /** An edit to the active theme: applied to its own content, now, or queued until that content has loaded. */
  const editTheme = (edit: (theme: Theme) => Theme): void => {
    if (contentLoadedRef.current) applyTheme(edit(themeRef.current));
    else queuedEdits.current.push(edit);
  };

  useEffect(() => {
    if (!contentLoaded || queuedEdits.current.length === 0) return;
    for (const edit of queuedEdits.current.splice(0)) applyTheme(edit(themeRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyTheme only reads refs and the write module
  }, [contentLoaded, activeName]);

  /**
   * Activate a theme by writing the ONE key that says which theme is active (032, FR-001).
   *
   * All four activation sites went through `applySettings.applyNow(activateTheme(settings, name))`,
   * which built a complete settings document from this window's copy and wrote all of it — so
   * activating a theme reverted whatever the main window had changed since the last broadcast. That
   * is exactly the #249 mechanism, in a file the spec's own audit had cleared: it enumerated
   * `themes-tab.tsx:316` and `:441` as retained WHOLE-THEME writers, which they are, and stopped —
   * without noticing that the same file writes SETTINGS four separate times through the apply
   * client. Same shape as the four misses before it: a claim about a file standing in for a check of
   * its call sites.
   *
   * `activateTheme` is gone from here as a result. It exists to build a settings document, and this
   * file no longer builds one.
   */
  const selectTheme = (name: string): void => {
    void applySettings.applyChange(ACTIVE_THEME_PATH, name);
  };

  const commitToken = (key: string, value: unknown): void => {
    editTheme((theme) => setAtPath(theme, key, value) as Theme);
  };

  /**
   * The per-token Reset / Revert baselines (issue #76).
   *
   * A theme file IS the theme — no override layer — so both are ordinary token edits through
   * `commitToken`: Reset writes the shipped leaf, Revert writes the on-entry leaf. Neither needs a
   * restore IPC, which is what keeps a per-token reset clear of 015 FR-013's duplicate-write rule:
   * it is a *different write scope* from 014's whole-theme restore and takes the editor's own path.
   *
   * Reset applies only to a **built-in** — a custom/cloned theme has no factory value to return to,
   * so `shippedTheme` is undefined and the Reset affordance is DECLINED (not merely disabled).
   *
   * Revert's baseline is captured **per theme, the first time this session activates it** — the
   * value it had when the window opened. Lazy because the user may switch between (and edit) several
   * themes without leaving the window; each keeps its own on-entry value, so reverting one never
   * restores another's.
   */
  const shippedTheme: Theme | undefined = isBuiltIn ? SHIPPED.themes[targetName] : undefined;
  const entryThemes = useRef<Record<string, Theme>>({});
  // 082 FR-132 — only a theme's OWN content is its baseline: while the active name has changed and its content
  // has not yet arrived, `activeTheme` is another theme's document and must not be recorded under this name.
  if (contentLoaded && !Object.prototype.hasOwnProperty.call(entryThemes.current, activeName)) {
    entryThemes.current[activeName] = activeTheme;
  }
  const entryTheme = entryThemes.current[activeName] ?? activeTheme;

  // Has THIS theme been touched since the window opened? Asked with the same predicate each row uses,
  // so the toolbar's Revert appears exactly when at least one row's Revert does — one rule, so the two
  // can never disagree about whether there is anything to undo.
  const dirtyTheme = useMemo(
    () => THEME_METADATA.some((d) => themeTokenDiffersFromEntry(activeTheme, entryTheme, d.key)),
    [activeTheme, entryTheme],
  );

  /**
   * Offer a clear only where the field declares empty a valid value AND the value is not already
   * empty — clearing an empty value is a no-op, and a no-op affordance is noise (FR-016a).
   */
  const canClear = (d: FieldDescriptor): boolean => {
    if (!d.clearable) return false;
    const value = getAtPath(activeTheme, d.key);
    return Array.isArray(value) ? value.length > 0 : value !== '';
  };

  const setIconSet = (name: string | undefined): void => {
    editTheme((theme) => {
      const next: Theme = { ...theme };
      if (name) next.iconPack = name;
      else delete next.iconPack;
      return next;
    });
  };

  /**
   * FR-001/002/003: the real Restore All — 010's atomic restore-all-built-in-themes.
   * A MISSING bridge method resolves to `undefined`; that is a failure, not a success — reporting
   * "restored" when nothing happened would be an untruthful result (SC-007).
   */
  const doRestoreAll = async (): Promise<void> => {
    const res = await window.throng?.config?.restoreAllThemes?.();
    if (!res || !res.ok) {
      const why = res ? res.failedPath || res.error || 'unknown error' : 'unavailable';
      setError(`Restore failed: ${why}. ${whatResetLeft(res, 'No theme was changed.')}`);
    }
    refreshThemes();
  };

  /** FR-005: restore the selected built-in to its shipped values. */
  const doRestoreTheme = async (name: string): Promise<void> => {
    const res = await window.throng?.config?.restoreTheme?.(name);
    if (!res || !res.ok) {
      const why = res ? res.failedPath || res.error || 'unknown error' : 'unavailable';
      setError(`Restore failed: ${why}. ${whatResetLeft(res, `“${name}” was not changed.`)}`);
    }
    refreshThemes();
  };

  const doDelete = async (name: string): Promise<void> => {
    await window.throng?.config?.deleteTheme?.(name);
    if (name === activeName) {
      // Fall back to a still-present theme (or throng) so the UI never renders unstyled.
      const remaining = themes.filter((t) => t !== name);
      void applySettings.applyChange(ACTIVE_THEME_PATH, remaining[0] ?? 'throng');
    }
    refreshThemes();
  };

  /**
   * FR-006: Clone is the sole creation path. Copies the SOURCE theme's document to the new name
   * (retargeting its `name` field) and activates it.
   *
   * If the source cannot be read or is malformed we ABORT with an error rather than falling back
   * to the active theme: silently cloning a *different* theme than the one selected, while
   * reporting success, is worse than doing nothing. The write result is checked for the same
   * reason — activating a theme whose file was never written leaves the app unstyled (SC-007).
   */
  const doClone = async (source: string, newName: string): Promise<void> => {
    const raw = await window.throng?.config?.readRaw?.({ kind: 'theme', name: source });
    if (!raw || raw.trim().length === 0) {
      setError(`Could not read “${source}” — nothing was created.`);
      return;
    }
    let base: Theme;
    try {
      base = JSON.parse(raw) as Theme;
    } catch (error) {
      logExpected('themes-tab: parse the theme being cloned', 'a hand-edited theme file may be malformed; reported in the tab\'s error line', error);
      setError(`“${source}” is not valid JSON — nothing was created.`);
      return;
    }
    const next = cloneTheme(base, newName); // starts on the default icon set, FR-014
    const res = await writeConfig({ kind: 'theme', name: newName }, JSON.stringify(next));
    if (!res.ok) {
      setError(`Could not create “${newName}”: ${res.error}.`);
      refreshThemes();
      return;
    }
    void applySettings.applyChange(ACTIVE_THEME_PATH, newName);
    refreshThemes();
  };

  /** FR-008: rename via the same modal name dialog (007's in-place field is gone). */
  const doRename = async (from: string, to: string): Promise<void> => {
    const res = await window.throng?.config?.renameTheme?.(from, to);
    if (res && !res.ok) {
      setError(res.error === 'exists' ? 'A theme with that name already exists, so the theme was not renamed.' : 'That name is not valid, so the theme was not renamed.');
      return;
    }
    if (from === activeName) void applySettings.applyChange(ACTIVE_THEME_PATH, to); // follow the rename
    refreshThemes();
  };

  const closeName = (): void => setNameFlow(null);

  return (
    <div className="themes-tab" data-testid="themes-tab">
      <div className="themes-toolbar">
        <label className="themes-toolbar__field">
          <span>Theme</span>
          <select
            className="ctl ctl--select"
            data-testid="theme-select"
            value={targetName}
            onChange={(e) => selectTheme(e.target.value)}
          >
            {rows.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
          {/* 078 FR-009/FR-010: a positive mark only — nothing at all in its place when the theme does not conform. */}
          {activeConforms && (
            <span
              className="themes-toolbar__wcag"
              data-testid="theme-wcag-mark"
              role="img"
              aria-label="Meets WCAG AA contrast"
              title="Meets WCAG AA contrast"
            >
              <Icon token="wcagConformant" />
            </span>
          )}
        </label>

        {/* Actions on the SELECTED theme… */}
        <span className="themes-toolbar__actions">
          {/*
            069 FR-049 — every action is always on screen, greyed out with its reason as the title when
            it cannot be used, so the toolbar never changes shape as the selection or the edits change.
            Undo this sitting's edits is offered for every theme, and usable once there is something to undo.
          */}
          <IconButton
            token={ROW_ACTION_TOKENS.revert}
            title={
              dirtyTheme
                ? `Revert “${targetName}” to how it was when this window opened`
                : `“${targetName}” has not changed since this window opened`
            }
            testId="theme-revert"
            disabled={!dirtyTheme}
            onClick={() => askRevertTheme(targetName)}
          />
          <IconButton
            token="retry"
            title={
              isBuiltIn
                ? `Restore “${targetName}” to default`
                : `“${targetName}” is your own theme; only a built-in theme has a default to restore`
            }
            testId="theme-restore"
            disabled={!isBuiltIn}
            onClick={() => askRestoreTheme(targetName)}
          />
          <IconButton
            token="add"
            title={`Clone “${targetName}”`}
            testId="theme-clone"
            onClick={() => setNameFlow({ mode: 'clone', source: targetName })}
          />
          <IconButton
            token="rename"
            title={isCustom ? `Rename “${targetName}”` : `“${targetName}” is built in and cannot be renamed`}
            testId="theme-rename"
            disabled={!isCustom}
            onClick={() => setNameFlow({ mode: 'rename', source: targetName })}
          />
          <IconButton
            token="destroy"
            title={`Delete “${targetName}”`}
            testId="theme-delete"
            onClick={() => askDelete(targetName)}
          />

          {/*
            …then, set apart, Restore All — it acts on EVERY built-in rather than the selection, so
            it is separated and carries its own icon rather than reusing the per-theme restore glyph.
          */}
          <span className="themes-toolbar__sep" aria-hidden="true" />
          <IconButton
            token="restoreAll"
            title="Restore all themes to default"
            testId="theme-restore-all"
            onClick={askRestoreAll}
          />
        </span>
      </div>

      {/*
       * 018 / FR-051 — the themes surface's RIVAL confirmation dialog and its FIFTH error strip are
       * both gone.
       *
       * The rival dialog existed for exactly one reason: `useConfirm()` throws outside a
       * ConfirmProvider, and the preferences window never mounted one. So this surface could not
       * reach the shared confirmation and had to grow a second, incompatible implementation — built
       * on different CSS, with a different z-index, a different overlay opacity and different
       * buttons. It would never have looked the same beside the one it duplicated.
       *
       * The error strip was the fifth in the app, and the specification's count of four missed it.
       * Its colour came from `--danger`, a variable defined nowhere, so it fell through to
       * `--accent` and rendered a FAILURE IN THE SUCCESS COLOUR — directly contradicting the comment
       * that used to sit above it.
       *
       * Both are the shared models now. Every identifier is preserved.
       */}

      {nameFlow?.mode === 'clone'
        ? (() => {
            const initial = cloneName(nameFlow.source);
            return (
              <NameDialog
                title={`Clone “${nameFlow.source}”`}
                initialValue={initial}
                // Pre-select the trailing "Clone" word so the user types straight over it.
                preselect={{ start: initial.length - 'Clone'.length, end: initial.length }}
                reserved={reserved}
                existing={themes}
                confirmLabel="Create"
                onConfirm={(name) => {
                  const { source } = nameFlow;
                  closeName();
                  void doClone(source, name);
                }}
                onCancel={closeName}
              />
            );
          })()
        : null}

      {nameFlow?.mode === 'rename' ? (
        <NameDialog
          title={`Rename “${nameFlow.source}”`}
          initialValue={nameFlow.source}
          reserved={reserved}
          existing={themes}
          renamingFrom={nameFlow.source}
          confirmLabel="Rename"
          onConfirm={(name) => {
            const { source } = nameFlow;
            closeName();
            void doRename(source, name);
          }}
          onCancel={closeName}
        />
      ) : null}

      <div className="settings-search">
        <div className="settings-search__field">
          <input
            type="text"
            className="settings-search__input"
            data-testid="themes-search"
            placeholder="Search theme values…"
            aria-label="Search theme values"
            value={query}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          <IconButton
            token="dismiss"
            className="settings-search__clear"
            testId="themes-search-clear"
            title={query ? 'Clear search' : 'The search is empty'}
            disabled={!query}
            onClick={clearSearch}
          />
        </div>
        {/* 056 FR-011b — beside the search box, disabled while it has text. Collapse All and Expand All
            cover the Icons key too (it is in `EXTRA_FOLD_KEYS`). */}
        <FoldAllButtons
          tab="themes"
          onExpandAll={folds.expandAll}
          onCollapseAll={folds.collapseAll}
          disabled={folds.searching}
        />
      </div>

      {groups.length === 0 && !iconSectionMatches ? (
        <p className="settings-search__empty" data-testid="themes-search-empty">
          No theme values match “{query}”.
        </p>
      ) : null}

      {groups.map(({ group, items, subgroups }) => (
        <section className="settings-group" key={group} data-testid={`settings-group-${group}`}>
          {/* 056 FR-001 — folds through the shared `FoldHeading` (FR-013). The test id keeps the
              inherited `settings-group-` prefix; the fold KEY is built from the name, never from it
              (research R4), and lives in the `themes` namespace. */}
          <FoldHeading
            level={3}
            testId={`settings-group-${group}`}
            name={group}
            titleClassName="settings-group__title"
            helpUrl={groupHelpUrl('themes', group)}
            folded={folds.isFolded(foldKey(group))}
            onToggle={() => folds.toggle(foldKey(group))}
            {...countOf(foldKey(group))}
          >
            {/* 040 FR-036 — one rendering rule for all three registries. Since 079 FR-013/FR-014 the theme
                registry declares its nested blocks on the heading fields (Editor → Syntax, General →
                Buttons → Confirm / Cancel / Destroy, File Explorer → File Icons, Markdown preview →
                Callouts) instead of sibling group strings. FR-036b: the ungrouped tokens first. */}
            {items.map(row)}
            {/* Shared markup; `themes-subgroup-`, NOT `settings-subgroup-`. This tab already borrows
                the Settings tab's `settings-group-` prefix for its sections (a collision inherited,
                not chosen); reusing the settings prefix here would extend it into ids this feature is
                adding. */}
            {subgroups.map(({ subgroup, items: subItems, subsections }) => (
              <Subsection
                key={subgroup}
                testIdPrefix="themes-subgroup"
                group={group}
                helpUrl={groupHelpUrl('themes', group)}
                subgroup={subgroup}
                folded={folds.isFolded(foldKey(group, subgroup))}
                onToggle={() => folds.toggle(foldKey(group, subgroup))}
                count={countOf(foldKey(group, subgroup))}
              >
                {subItems.map(row)}
                {/* 054 FR-050a — the third level, as in the other two tabs. */}
                {subsections.map(({ subsection, items: sectionItems }) => (
                  <Subsection
                    key={subsection}
                    testIdPrefix="themes-subsection"
                    group={group}
                    helpUrl={groupHelpUrl('themes', group)}
                    subgroup={subgroup}
                    subsection={subsection}
                    level={5}
                    folded={folds.isFolded(foldKey(group, subgroup, subsection))}
                    onToggle={() => folds.toggle(foldKey(group, subgroup, subsection))}
                    count={countOf(foldKey(group, subgroup, subsection))}
                  >
                    {sectionItems.map(row)}
                  </Subsection>
                ))}
              </Subsection>
            ))}
          </FoldHeading>
        </section>
      ))}

      <IconSection
        folded={folds.isFolded(ICONS_FOLD_KEY)}
        onToggleFold={() => folds.toggle(ICONS_FOLD_KEY)}
        theme={activeTheme}
        entryTheme={entryTheme}
        shippedTheme={shippedTheme}
        onSetIconSet={setIconSet}
        // An ordinary token edit — the same debounced, theme-captured write path every colour uses,
        // so the icon colour cannot misfile itself into another theme any more than a colour can.
        onSetIconColour={(hex) => commitToken('colours.iconColour', hex)}
        filter={iconFilter}
      />
    </div>
  );

  /** One token row, rendered from the group and from each subsection (040 FR-036a/b). Hoisted
   *  below the `return` so the row's body is unchanged and the diff is the grouping alone. */
  function row(d: FieldDescriptor): ReactElement {
    return (
            <div className="settings-row" key={d.key} data-testid={`theme-row-${d.key}`}>
              <div className="settings-row__meta">
                {/* 080 FR-028 — the (?) beside the token's title, in the label line. */}
                <div className="settings-row__title">
                  <label className="settings-row__label">{d.label}</label>
                  <HelpLink
                    url={helpUrlOrNone(() => themeTokenHelpUrl(d.key, effectiveHelpBase()))}
                    label={d.label}
                    testId={`help-link-theme-${d.key}`}
                  />
                </div>
                <p className="settings-row__desc">{d.description}</p>
              </div>
              <div className="settings-row__control">
                <ThemeTokenControl
                  descriptor={d}
                  value={getAtPath(activeTheme, d.key)}
                  fonts={fonts}
                  onCommit={(v) => commitToken(d.key, v)}
                />
              </div>
              {/* Per-token Reset / Revert / Clear (issue #76) — the Themes tab now matches Settings
                  and Key Bindings. All three are ordinary token edits through `commitToken` (Reset →
                  shipped leaf, Revert → on-entry leaf, Clear → empty), so none needs a restore IPC
                  and none duplicates 014's whole-theme restore (a different write scope). Reset is
                  DECLINED on a custom theme, which has no shipped value to return to. */}
              <RowActions
                kind="theme"
                itemKey={d.key}
                label={d.label}
                overridden={isThemeTokenOverridden(activeTheme, shippedTheme, d.key)}
                changed={themeTokenDiffersFromEntry(activeTheme, entryTheme, d.key)}
                clearable={canClear(d)}
                onReset={
                  shippedTheme
                    ? () => commitToken(d.key, getAtPath(shippedTheme, d.key))
                    : undefined
                }
                onRevert={() => commitToken(d.key, getAtPath(entryTheme, d.key))}
                // A colour clears inside its own picker (maintainer, 2026-11-29), so its row declines Clear.
                {...(d.control === 'colour' ? {} : { onClear: () => commitToken(d.key, emptyValueFor(d)) })}
              />
            </div>
    );
  }
}
