import { createContext, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  SETTINGS_METADATA,
  descriptorsForThisPlatform,
  buildShippedDefaults,
  canRunAsAdmin,
  emptyValueFor,
  filterFields,
  orderRanked,
  rankField,
  SPLIT_TIER,
  getAtPath,
  setAtPath,
  isSettingOverridden,
  LANGUAGES,
  raisedIntervalFor,
  settingDiffersFromEntry,
  unitNote,
  type FieldDescriptor,
} from '@throng/core';
import type { DetectedFlavourDto } from '../global.js';
import { useAppSettings } from '../config/config-store.js';
import { debounce } from '../config/write-config.js';
import { IconButton } from '../common/icon-button.js';
import { HelpLink, helpUrlOrNone } from '../common/help-link.js';
import { effectiveHelpBase } from '../help/help-opener.js';
import { useConfirm, type ConfirmOptions } from '../confirm-dialog.js';
import { useResetNotice } from './reset-notice.js';
import { useOnEntry } from './on-entry.js';
import { useProgramsStartFlag } from './programs-start-flag.js';
import { RowActions } from './row-actions.js';
import { FieldNote, SettingControl } from './form-controls.js';
import { FileManagerItemControl } from './file-manager-item-control.js';
import { FormHistoryControl } from './form-history-control.js';
import { useRevealRow } from './use-reveal-row.js';
import { foldKey, groupDescriptors } from './group-descriptors.js';
import { Subsection } from './subsection.js';
import { FoldAllButtons, FoldHeading } from './fold-heading.js';
import { useTabFolding, type FoldCount } from './use-preference-folds.js';
import { useCapabilities } from '../panel-type/use-capabilities.js';
import { createApplyClient } from './apply-client.js';
import { HELP_URL_ATTR, groupHelpUrl, settingsSearchHelpUrl } from '../help/preferences-help.js';
import { logCaught, settingHelpUrl } from '@throng/core';

/**
 * 069 FR-067, FR-068 — the File Manager item sits under General as its last subgroup, and folds like one. It is
 * not a setting (the OS registration is the state), so it has no descriptor and the tab names its key itself.
 */
const GENERAL = 'General';
const FILE_MANAGER = 'File Manager';
const FILE_MANAGER_FOLD_KEY = foldKey(GENERAL, FILE_MANAGER);
/** What a query must name to find the File Manager item (067 FR-034). */
const FILE_MANAGER_QUERY = /file manager|open as throng project|context menu|explorer|nautilus|dolphin|nemo/i;
const EXTRA_FOLD_KEYS: readonly string[] = [FILE_MANAGER_FOLD_KEY];
/** A window with no file manager bridge draws no File manager category, so Collapse All has no key to write for it. */
const NO_EXTRA_FOLD_KEYS: readonly string[] = [];

/**
 * The Settings tab (feature 007, US2 — FR-026/027/028). A generic form rendered
 * entirely from {@link SETTINGS_METADATA}: descriptors grouped into labelled
 * sections, each row a label + description + a type-matched control. Editing a
 * control writes the whole settings document via the immediate-apply pipeline
 * (FR-016); the write rides the config watcher so the running app reacts live.
 *
 * FR-043 (form side): the values come from `useAppSettings()`, which is the
 * tolerant, defaults-merged parse of `settings.json`. A malformed file therefore
 * renders the defaults-merged form here without crashing, and a subsequent valid
 * edit repairs the file on write.
 *
 * FR-049: a typeahead at the top narrows the form to the settings matching any
 * typed word (name / description / value). Typing is never blocked — the query
 * updates the field immediately and the filter settles after a short debounce.
 */

/**
 * The descriptors this tab draws (044 FR-070, FR-071, SC-003).
 *
 * The app never provides it, so the form draws `SETTINGS_METADATA` exactly as it always has. A test —
 * SC-003's provider-seam test above all — wraps the tab with descriptors generated from a registry of
 * its own and sees that registry's rows appear, which is the claim "a new provider needs no edit to the
 * preferences editor" made observable. One generic seam, never a per-provider branch.
 */
export const SettingsMetadataContext = createContext<readonly FieldDescriptor[]>(SETTINGS_METADATA);

/** How long the typeahead waits after the last keystroke before filtering. */
const SEARCH_DEBOUNCE_MS = 150;

/** The shipped record is frozen and pure — build it once for the overridden-test. */
const SHIPPED = buildShippedDefaults();

/*
 * ══ THE TWO REGULAR EXPRESSIONS THAT USED TO BE HERE, AND WHY THEY ARE GONE (043 T204, FR-082b) ══
 *
 * 030 gave this file two rules keyed to `^notifications\.` — one greying an inert duration
 * (`NOTICE_TIMEOUT_KEY`), one gating the consent FR-008 requires before *Never display* silences a
 * failure (`SILENCEABLE_FAILURE_KEY`) — and its comment set out both the YAGNI argument for writing
 * them here and the condition for undoing it: "a second feature adding a third dependency should
 * lift both of these into `FieldDescriptor` rather than add a third regular expression. Written as
 * two patterns and two small functions precisely so that lift is a move, not a rewrite."
 *
 * 043 FR-082 is that second feature, and the lift is that move. Both rules are now DECLARED, on
 * `FieldDescriptor.enabledWhen` and `FieldDescriptor.confirmWhen`; the two functions below read the
 * declaration instead of the key's spelling.
 *
 * The second caller is what settled the design question 030 deliberately left open, which is the
 * whole reason to wait for one. It wants equality and a disabled state, as 030's did — but its
 * sibling is not spelled `mode` at all, so a rule that DERIVED the mode key by swapping a
 * final `.timeoutMs` could never have reached it. The dependency had to become something a
 * descriptor states rather than something a pattern infers.
 *
 * `dynamicOptions` further down still matches three keys by name, and that is not the same thing:
 * those are values discovered at RUNTIME (the themes on disk, the shells this machine has), which a
 * static registry cannot hold. A dependency between two settings is not runtime knowledge.
 */

/**
 * The one setting whose meaning is taken away by something OUTSIDE the settings file (039 FR-008a).
 *
 * A literal key rather than a pattern, because there is exactly one and inventing a pattern for it
 * would imply a family that does not exist. If a second such setting ever appears, this becomes the
 * pattern the two above already are.
 */
const ELEVATION_GATED_KEY = 'terminals.defaultRunAsAdmin';

/** 067 FR-130 — the setting the form-history clear control follows, and the words that find that control. */
const FORM_HISTORY_LAST_KEY = 'terminals.formHistory.maxEntries';
const FORM_HISTORY_QUERY = /remembered|history|startup command|shell arguments|clear/i;

/**
 * The consent FR-008 requires before a failure stops reporting itself.
 *
 * *Never display* is offerable at all only because the user is told, in the moment, what it costs:
 * a failed operation will say nothing on screen, and the only record left will be the log. That is
 * the bargain, and it is stated as an OUTCOME — "are you sure?" asks someone to confirm a word.
 *
 * WHICH controls ask is the descriptor's to say (`confirmWhen`), not this file's. Under the old
 * pattern it was every `notifications.{error,warning}.mode` — `info` and `success` report things that
 * already happened and worked, so there is no failure to miss and a prompt would be nagging. 043
 * FR-082 adds one more: the Find in Files replace summary, whose notice reports which files could not
 * be written and why. The pattern did not reach it, and the whole point of FR-008 is that it must.
 *
 * The WORDING stays here. It is built from the setting named the way the user just read it — the
 * row's label for a type's Toast or Panel checkbox (068 FR-092), else `d.label` — and a descriptor has
 * no business carrying a sentence the form composes.
 *
 * FR-092 makes the question two-keyed: clearing Toast silences a type only while Panel is already
 * clear, and the other way round, so `alsoWhen` names the other switch and the question is asked only
 * when both would be clear.
 *
 * Returns `null` when no consent is needed, so the caller has one branch and not four.
 */
function silenceConfirmation(d: FieldDescriptor, value: unknown, settings: unknown): ConfirmOptions | null {
  if (d.confirmWhen === undefined || value !== d.confirmWhen.is) return null;
  const also = d.confirmWhen.alsoWhen;
  if (also !== undefined && getAtPath(settings, also.key) !== also.is) return null;
  // "Error notices" / "Warning notices" from a type's row, or "Replace summary notices" — the setting
  // named the way the user just read it, never a token this file re-spells.
  const name = d.row !== undefined && also !== undefined ? `${d.row.label} notices` : d.label;
  return {
    title: `Never display ${name.toLowerCase()}?`,
    message:
      `${name} will not be shown anywhere in the application. When one of these events happens ` +
      `it will report nothing on screen, and the only record of it will be the diagnostic log. ` +
      // 057 FR-110 — the OS route is independent of Toast and Panel, so the consent says so.
      `If its OS Notify is on, it will still reach the operating system while throng is not focused.`,
    confirmLabel: 'Never display them',
    danger: true,
  };
}

/** 057 FR-108 — descriptors sharing a `row.id` render as one row. */
function rowOf(d: FieldDescriptor): { id: string; label: string } | undefined {
  return d.row;
}

export function SettingsTab({
  searchDebounceMs = SEARCH_DEBOUNCE_MS,
  focusSection,
}: {
  searchDebounceMs?: number;
  /**
   * 068 (contracts/ipc.md "Preferences deep link"): a section to open and scroll to — the Notification
   * panel's limit warning links to "Notifications". `nonce` makes each request distinct, so asking for the
   * same section twice scrolls twice. An unknown name is ignored.
   *
   * 069 FR-053 (#638): the name may also be a SETTING KEY — the project settings dialog links to
   * `explorer.excludeGlobs` — and then the setting's section and any subsections holding it are unfolded and
   * the setting itself is scrolled into view.
   */
  focusSection?: { name: string; nonce: number };
} = {}): ReactElement {
  const settings = useAppSettings();
  const allMetadata = useContext(SettingsMetadataContext);
  const metadata = useMemo(() => descriptorsForThisPlatform(allMetadata), [allMetadata]);
  // 039 FR-008a — the daemon capability that gates "Run as administrator by default". The same
  // signal 005 FR-025a requires the per-panel control to use; the renderer never probes the OS.
  const { elevated } = useCapabilities();
  const entry = useOnEntry().settings;
  // 082 FR-166 — the External programs row's Reset and Revert act on the show-at-start flag, not on the stored paths.
  const programsFlag = useProgramsStartFlag();
  const { report } = useResetNotice();
  // THE confirmation model — the one `preferences-app.tsx` already mounts around this tab. A second
  // dialog in this window is the exact duplication 018/FR-054 exists to have removed.
  const confirm = useConfirm();
  const apply = useMemo(() => createApplyClient({ kind: 'settings' }), []);

  // `query` drives the input (instant); `applied` drives the filter (debounced).
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const applySearch = useMemo(
    () => debounce((q: string) => setApplied(q), searchDebounceMs),
    [searchDebounceMs],
  );
  useEffect(() => () => applySearch.cancel(), [applySearch]);

  const onSearchChange = (next: string): void => {
    setQuery(next);
    applySearch(next);
  };
  const clearSearch = (): void => {
    applySearch.cancel(); // the reset is immediate, never debounced
    setQuery('');
    setApplied('');
  };

  const matches = useMemo(() => {
    const found = filterFields(applied, metadata, (d) => getAtPath(settings, d.key));
    // 067 FR-130 — the clear control is not a setting, so it has no haystack of its own: a query that
    // names it keeps the row it follows, and with it the Terminal group, in the result.
    if (!FORM_HISTORY_QUERY.test(applied) || found.some((d) => d.key === FORM_HISTORY_LAST_KEY)) return found;
    // 079 research R6: the anchor row joins the RANKED result at the weakest rank, rather than the result
    // being rebuilt in registry order, which would undo the ranking for this one query.
    const valueOf = (d: FieldDescriptor): unknown => getAtPath(settings, d.key);
    const entries = [...found, ...metadata.filter((d) => d.key === FORM_HISTORY_LAST_KEY)].map((field) => ({
      field,
      index: metadata.indexOf(field),
      rank: rankField(applied, field, valueOf(field)) ?? { tier: SPLIT_TIER, exact: 4 },
    }));
    return orderRanked(entries);
  }, [applied, settings, metadata]);
  // 056 — the UNFILTERED grouping gives the fold totals (and the keys that exist); with no query applied
  // it IS what is shown, so it is reused rather than grouped a second time. The fold wiring is shared
  // with the other two tabs (FR-013); see `useTabFolding`.
  // 082 FR-168: General is the first category here; the rest keep the registry's order (the sort is stable).
  const generalFirst = (gs: ReturnType<typeof groupDescriptors>): ReturnType<typeof groupDescriptors> =>
    [...gs].sort((a, b) => Number(b.group === 'General') - Number(a.group === 'General'));
  const allGroups = useMemo(() => generalFirst(groupDescriptors(metadata)), [metadata]);
  const groups = useMemo(
    () => (applied.trim() === '' ? allGroups : generalFirst(groupDescriptors(matches))),
    [applied, allGroups, matches],
  );
  const fileManagerAvailable = window.throng?.fileManagerItem !== undefined;
  const showFileManager = fileManagerAvailable && (query.trim() === '' || FILE_MANAGER_QUERY.test(query));
  const { folds, countOf } = useTabFolding(
    'settings',
    query,
    applied,
    allGroups,
    groups,
    fileManagerAvailable ? EXTRA_FOLD_KEYS : NO_EXTRA_FOLD_KEYS,
  );

  // 068, 080 FR-064 — open and scroll to the requested section or setting, through the shared reveal.
  useRevealRow(focusSection, metadata, allGroups, folds, {
    row: (key) => `setting-${key}`,
    group: (group) => `settings-group-${group}`,
  });

  // Dynamic options for the theme selector (the themes present on disk).
  const [themes, setThemes] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    // listThemes lands with the Themes phase (US4); until then this rejects and we
    // simply keep the current value as the only option.
    void window.throng?.config
      ?.listThemes?.()
      .then((list) => {
        if (active) setThemes(list);
      })
      .catch((error: unknown) => logCaught('settings-tab: list themes', error));
    return () => {
      active = false;
    };
  }, []);

  /**
   * The built-ins this machine actually has — the hidden-built-ins picker's catalogue (019, C10).
   *
   * Fetched once, exactly as the theme list above is, because the answer arrives over IPC and the
   * form renders before it does. It comes from `listDetectedFlavours`, NOT `listFlavours`: the
   * latter has already subtracted the hidden ones, so a picker built from it could not offer back
   * the built-in the user just hid, and hiding would be a one-way door.
   */
  const [detected, setDetected] = useState<DetectedFlavourDto[]>([]);
  useEffect(() => {
    let active = true;
    void Promise.resolve(window.throng?.terminal?.listDetectedFlavours?.())
      .then((list) => {
        // Detection finding nothing renders an EMPTY picker — never a text box (007 FR-029).
        if (active && Array.isArray(list)) setDetected(list);
      })
      .catch((error: unknown) => logCaught('settings-tab: list detected shells', error));
    return () => {
      active = false;
    };
  }, []);

  /**
   * Apply an edit — and SAY SO when it could not be applied (FR-006a).
   *
   * The `ConfigWriteResult` used to be dropped on the floor here (`void apply.applyNow(next)`), so a
   * write that failed left the form showing a value the settings file does not contain, with nothing
   * said anywhere: the silent-config-write class of #75, on the way out instead of the way in. The
   * reporter is the one the reset path has always used — the failure is the same failure, and
   * "nothing was changed" is a promise the atomic write actually keeps.
   *
   * It takes the DESCRIPTOR rather than a bare key because a message has to name the setting the way
   * the user does. `notify` replaces a notice carrying the same test id, so a control that commits as
   * you type reports one failure, not one per keystroke.
   */
  /**
   * 055 FR-004b — the capture interval this window raised when the history window was lengthened past its band: "the
   * interval MUST be raised to the new minimum, and Preferences MUST say so beside the interval". The raise is written,
   * so the stored pair no longer shows anything was raised; this remembers it until either field is edited again.
   */
  const [raisedHere, setRaisedHere] = useState<{ intervalMs: number; historyMinutes: number } | null>(null);

  const applyEdit = (d: FieldDescriptor, value: unknown): void => {
    /*
     * NO FAILURE REPORT HERE (032, #265). The chokepoint owns it.
     *
     * This used to call `report(\`Saving ${d.label}\`, r)`, and it produced two defects at once.
     *
     * It DOUBLED every message: `config-write-notices.ts` already subscribes to the one point every
     * write passes through, so a failed save raised two notices. The chokepoint's docblock predicted
     * they would collapse — "`notify` replaces a live notice carrying the same [test id]" — but 030
     * moved de-duplication onto `causeKey`, and neither carried one.
     *
     * And the surviving half was WRONG. `d.label` is the setting's label, so the sentence read
     * "Saving Remove a project failed" when the user had changed a confirmation preference and
     * removed nothing at all.
     *
     * The reset path below still reports, and must: a reset goes through `config.resetSetting` in
     * the main process and never touches `writeConfig`, so the chokepoint cannot see it.
     */
    /*
     * ONE KEY, not the whole document (032, FR-001).
     *
     * This used to be `apply.applyNow(setAtPath(settings, d.key, value))` — build a complete
     * settings document from the copy this window is rendering, and write all of it. `settings` here
     * is whatever the watcher last broadcast, so it is stale by however long it has been since the
     * main window changed something. Writing it reverted that change, silently. That is #249.
     *
     * `d.key` is a dotted descriptor key and splits safely: a table descriptor's key names the table
     * (`editor.indentByLanguage`), never a path through it, so no segment here contains a dot.
     */
    void apply.applyChange(d.key.split('.'), value);
    // FR-004b: a longer history window raises the capture interval to its new minimum AT ONCE, in the same
    // gesture — not left stored below the minimum (resolved around at read time) until the interval is touched.
    if (d.key === 'resourceMonitor.historyMs' && typeof value === 'number') {
      // The rule is in minutes and seconds; the settings are in ms (077 FR-001).
      const raised = raisedIntervalFor(value / 60_000, settings.resourceMonitor.captureIntervalMs / 1000);
      if (raised !== undefined) void apply.applyChange(['resourceMonitor', 'captureIntervalMs'], raised * 1000);
      setRaisedHere(raised === undefined ? null : { intervalMs: raised * 1000, historyMinutes: Math.round(value / 60_000) });
    }
    if (d.key === 'resourceMonitor.captureIntervalMs') setRaisedHere(null);
  };

  /**
   * Apply an edit, ASKING FIRST where the edit costs the user something they should agree to
   * (030 FR-008).
   *
   * Declining writes nothing at all — not the old value back, nothing. The control that raised this
   * is React-controlled from `settings`, which has not changed, so React restores what it was
   * showing on its own; a dialog whose Cancel branch performs a write would be a dialog that
   * changes the setting whichever button you press, which looks like a choice and is not one.
   *
   * Revert and clear come through here too, and that is correct: choosing *Never display* by
   * reverting to a remembered `never` is still choosing it.
   */
  const commit = (d: FieldDescriptor, value: unknown): void => {
    const question = silenceConfirmation(d, value, settings);
    if (question === null) {
      applyEdit(d, value);
      return;
    }
    void confirm(question).then(
      (accepted) => {
        if (accepted) applyEdit(d, value);
      },
      // A confirmation that fails to settle must not apply the change it was guarding — the
      // unconsented outcome is the one this dialog exists to prevent.
      () => {},
    );
  };

  /**
   * Apply several settings as ONE action (082 FR-135): a row's Revert or Clear over a type's Toast and Panel.
   *
   * The Never display question is asked from the state the whole action LEAVES, once, before anything is written.
   * Asked leaf by leaf, each answer looked at the setting beside it as it stood before the action, so an action
   * that cleared both said nothing. Declining changes nothing; so does an action that changes nothing.
   */
  const commitMany = (changes: ReadonlyArray<readonly [FieldDescriptor, unknown]>): void => {
    const moving = changes.filter(([d, value]) => JSON.stringify(getAtPath(settings, d.key)) !== JSON.stringify(value));
    if (moving.length === 0) return;
    let after: unknown = settings;
    for (const [d, value] of moving) after = setAtPath(after, d.key, value);
    const question = moving.map(([d, value]) => silenceConfirmation(d, value, after)).find((q) => q !== null) ?? null;
    const applyAll = (): void => moving.forEach(([d, value]) => applyEdit(d, value));
    if (question === null) {
      applyAll();
      return;
    }
    void confirm(question).then(
      (accepted) => {
        if (accepted) applyAll();
      },
      () => {},
    );
  };

  /**
   * Is this control SHOWN BUT INERT, because the value beside it has taken its meaning away
   * (FR-011)?
   *
   * A notice duration means nothing under *Never display* or *Dismiss only* — the number is real,
   * stored and preserved, but nothing reads it. Leaving it live invites the user to tune a value
   * that will not be consulted, which is the same class of lie as a button that does nothing.
   *
   * WHICH setting it depends on, and on what value, is the descriptor's to say (`enabledWhen`, 043
   * T204). This used to derive the sibling from the key — swap a final `.timeoutMs` for `.mode` —
   * which is a rule about one family's spelling that could not reach a second pair spelled any other
   * way, and FR-082's is (`summaryNoticeMode`).
   *
   * The dependency is read from `settings`, the same defaults-merged parse the control's own value
   * comes from, so a section missing from the file disables nothing by accident.
   */
  const isInert = (d: FieldDescriptor): boolean => {
    if (inertReason(d) !== null) return true;
    if (d.enabledWhen === undefined) return false;
    return getAtPath(settings, d.enabledWhen.key) !== d.enabledWhen.is;
  };

  /**
   * Why a control is inert, in the user's words — or `null` when it is live (039 FR-008a).
   *
   * Separate from {@link isInert} because the two answer different questions and only one setting
   * currently has an answer to this one. A notice duration under *Never display* is inert for a
   * reason the mode dropdown beside it already makes obvious; "Run as administrator by default" is
   * inert for a reason that is nowhere on this screen, and a control that is simply grey with no
   * explanation is the thing 005 FR-025a exists to prevent.
   *
   * The wording is the per-panel checkbox's, verbatim (`terminal-inputs.tsx`), so the two controls
   * explain themselves identically rather than in two dialects of the same fact.
   */
  const inertReason = (d: FieldDescriptor): string | null => {
    if (d.key !== ELEVATION_GATED_KEY || canRunAsAdmin(elevated)) return null;
    return 'Relaunch throng as administrator to enable admin terminals';
  };

  /**
   * What the control SHOWS, which is not always what the file HOLDS (039 FR-008a).
   *
   * With throng unelevated, `terminals.defaultRunAsAdmin` resolves to off wherever it is read —
   * the New Panel seed, and here. Rendering the stored `true` on a disabled toggle would repeat
   * the exact complaint this fix answers: a control that says "on" and cannot be turned off.
   *
   * READ-SIDE ONLY. Nothing is written back, so a `true` the user set during an elevated session
   * survives in `settings.json` and takes effect again the next time they run elevated — FR-006,
   * and the half of FR-008a that is easy to get backwards.
   */
  const shownValue = (d: FieldDescriptor): unknown => {
    const stored = getAtPath(settings, d.key);
    if (d.key === ELEVATION_GATED_KEY) return stored === true && canRunAsAdmin(elevated);
    return stored;
  };

  /**
   * A row's value is clearable when the field declares empty a valid value for it AND it is not
   * already empty — offering "clear" on an empty value is offering a no-op (the same reasoning
   * that hides the reset affordance on a row that is not overridden, FR-004a).
   */
  /**
   * Options a descriptor cannot declare statically, because they are discovered at runtime.
   *
   * Generalised from a single hard-coded check for the theme list: 016 adds a second such field (the
   * language column of `editor.languageByExtension`), and a third would have meant a third `d.key
   * === …` in the JSX. The list of languages is the registry's, so a language added to the registry
   * appears here without anyone remembering to update a settings file.
   */
  const dynamicOptions = (
    d: FieldDescriptor,
    themeNames: readonly string[],
    detectedFlavours: readonly DetectedFlavourDto[],
  ): readonly (string | number)[] | undefined => {
    if (d.key === 'appearance.theme') return themeNames;
    if (d.key === 'editor.languageByExtension') return LANGUAGES.map((l) => l.id);
    // Every detected built-in is offered — INCLUDING the ones currently hidden, which show checked
    // (019, FR-017). The catalogue is the detected set, never the visible set.
    if (d.key === 'terminals.disabledBuiltins') return detectedFlavours.map((f) => f.id);
    return undefined;
  };

  /** What an option's id is CALLED — `cmd` stores, "Command Prompt" reads (019, FR-016). */
  const dynamicOptionLabels = (
    d: FieldDescriptor,
    detectedFlavours: readonly DetectedFlavourDto[],
  ): Record<string, string> | undefined => {
    if (d.key !== 'terminals.disabledBuiltins') return undefined;
    return Object.fromEntries(detectedFlavours.map((f) => [f.id, f.label]));
  };

  /**
   * Is there anything TO clear?
   *
   * The old rule tested `value !== ''`, which is true of every object — so an already-EMPTY map lit
   * its clear button, and clicking it did nothing at all. A control that offers an action it cannot
   * perform teaches the user to distrust the ones that can (016, F6).
   */
  const canClear = (d: FieldDescriptor): boolean => {
    if (!d.clearable) return false;
    const value = getAtPath(settings, d.key);
    if (Array.isArray(value)) return value.length > 0;
    if (value !== null && typeof value === 'object') return Object.keys(value).length > 0;
    return value !== '';
  };

  return (
    <div className="settings-form" data-testid="settings-tab">
      <div className="settings-search">
        <div className="settings-search__field">
          <input
            type="text"
            className="settings-search__input"
            data-testid="settings-search"
            // 082 FR-181: F1 here opens the guide's section on finding a setting.
            {...{ [HELP_URL_ATTR]: settingsSearchHelpUrl() }}
            placeholder="Search settings…"
            aria-label="Search settings"
            value={query}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {query ? (
            <IconButton
              token="dismiss"
              className="settings-search__clear"
              testId="settings-search-clear"
              title="Clear search"
              onClick={clearSearch}
            />
          ) : null}
        </div>
        {/* 056 FR-011b — beside the search box, disabled while a search is active (it owns the folds). */}
        <FoldAllButtons
          tab="settings"
          onExpandAll={folds.expandAll}
          onCollapseAll={folds.collapseAll}
          disabled={folds.searching}
        />
      </div>

      {groups.length === 0 ? (
        <p className="settings-search__empty" data-testid="settings-search-empty">
          No settings match “{query}”.
        </p>
      ) : null}

      {groups.map(({ group, items, subgroups }) => (
        <section className="settings-group" key={group} data-testid={`settings-group-${group}`}>
          {/* 056 FR-001 — the section heading folds. The heading and its content container come from
              `FoldHeading`, shared by all three tabs (FR-013); the keys are built from the names, never
              from the test ids (research R4). */}
          <FoldHeading
            level={3}
            testId={`settings-group-${group}`}
            name={group}
            titleClassName="settings-group__title"
            helpUrl={groupHelpUrl('settings', group)}
            folded={folds.isFolded(foldKey(group))}
            onToggle={() => folds.toggle(foldKey(group))}
            {...groupCount(group)}
          >
            {/* FR-036b — the fields with no subgroup FIRST. A field must never appear below a
                subsection heading it does not belong to. */}
            {renderRows(items)}
            {/* FR-036a — then each subsection, in declaration order. The markup itself lives in
                `Subsection`, shared with the other two tabs: `contracts/metadata.md` pins six
                rendering rules on all three at once, and three copies of it meant three edits to
                change one rule, with nothing failing if a copy was missed. */}
            {subgroups.map(({ subgroup, items: subItems, subsections }) => (
              <Subsection
                key={subgroup}
                testIdPrefix="settings-subgroup"
                group={group}
                helpUrl={groupHelpUrl('settings', group)}
                subgroup={subgroup}
                folded={folds.isFolded(foldKey(group, subgroup))}
                onToggle={() => folds.toggle(foldKey(group, subgroup))}
                count={countOf(foldKey(group, subgroup))}
              >
                {renderRows(subItems)}
                {/* 054 FR-050a — the subgroup's own rows first, then its nested subsections. */}
                {subsections.map(({ subsection, items: sectionItems }) => (
                  <Subsection
                    key={subsection}
                    testIdPrefix="settings-subsection"
                    group={group}
                    helpUrl={groupHelpUrl('settings', group)}
                    subgroup={subgroup}
                    subsection={subsection}
                    level={5}
                    folded={folds.isFolded(foldKey(group, subgroup, subsection))}
                    onToggle={() => folds.toggle(foldKey(group, subgroup, subsection))}
                    count={countOf(foldKey(group, subgroup, subsection))}
                  >
                    {renderRows(sectionItems)}
                  </Subsection>
                ))}
              </Subsection>
            ))}
            {group === GENERAL ? fileManagerSubgroup() : null}
          </FoldHeading>
        </section>
      ))}
      {/* A query that finds only the File Manager item still shows it, under its General heading. */}
      {showFileManager && !groups.some((g) => g.group === GENERAL) ? (
        <section className="settings-group" data-testid={`settings-group-${GENERAL}`}>
          <FoldHeading
            level={3}
            testId={`settings-group-${GENERAL}`}
            name={GENERAL}
            titleClassName="settings-group__title"
            helpUrl={groupHelpUrl('settings', GENERAL)}
            folded={folds.isFolded(foldKey(GENERAL))}
            onToggle={() => folds.toggle(foldKey(GENERAL))}
            {...groupCount(GENERAL)}
          >
            {fileManagerSubgroup()}
          </FoldHeading>
        </section>
      ) : null}

    </div>
  );

  /**
   * 067 FR-034's file manager item, under General as its own subgroup (069 FR-067, FR-068), found by search
   * like a setting. Its key is in `EXTRA_FOLD_KEYS`, so Expand All and Collapse All reach it.
   */
  function fileManagerSubgroup(): ReactElement | null {
    if (!showFileManager) return null;
    return (
      <Subsection
        key={FILE_MANAGER}
        testIdPrefix="settings-subgroup"
        group={GENERAL}
        subgroup={FILE_MANAGER}
        folded={folds.isFolded(FILE_MANAGER_FOLD_KEY)}
        onToggle={() => folds.toggle(FILE_MANAGER_FOLD_KEY)}
        count={{ total: 1, matches: applied.trim() !== '' ? 1 : undefined }}
      >
        <FileManagerItemControl />
      </Subsection>
    );
  }

  /** A group's fold count; General's counts the File Manager item too, when it is shown. */
  function groupCount(group: string): FoldCount {
    const count = countOf(foldKey(group));
    if (group !== GENERAL || !fileManagerAvailable) return count;
    return {
      total: count.total + 1,
      matches: count.matches === undefined ? undefined : count.matches + (showFileManager ? 1 : 0),
    };
  }

  /**
   * Render a list of descriptors, folding CONSECUTIVE ones that share a `row.id` into one row (057
   * FR-108). A descriptor without a `row` renders through {@link row} exactly as it always did.
   */
  function renderRows(list: readonly FieldDescriptor[]): ReactElement[] {
    const out: ReactElement[] = [];
    let i = 0;
    while (i < list.length) {
      const r = rowOf(list[i]);
      if (r === undefined) {
        out.push(row(list[i]));
        // 067 FR-130 — the clear control follows the last of the two form-history rows, in the Terminal group.
        if (list[i].key === FORM_HISTORY_LAST_KEY && window.throng?.formHistory !== undefined) {
          out.push(<FormHistoryControl key="form-history-clear" />);
        }
        i += 1;
        continue;
      }
      const leaves = [list[i]];
      let j = i + 1;
      while (j < list.length && rowOf(list[j])?.id === r.id) {
        leaves.push(list[j]);
        j += 1;
      }
      out.push(groupedRow(r, leaves));
      i = j;
    }
    return out;
  }

  /**
   * ONE row holding several settings (057 FR-108): the row's label once, each leaf's control inline on
   * one line, and ONE Reset / Revert / Clear set acting on all of them. Every leaf is still its own
   * setting with its own descriptor (007 FR-025a) and keeps its `control-<key>` test id, its inertness
   * (`enabledWhen`) and its consent (`confirmWhen`) — the row only groups them.
   *
   * The inline container wraps rather than overflows (015 FR-019): the controls are bounded by the
   * row and drop to a second line before they leave it.
   */
  function groupedRow(r: { id: string; label: string }, leaves: readonly FieldDescriptor[]): ReactElement {
    const overridden = leaves.some((d) => isSettingOverridden(settings, d.key, SHIPPED));
    const changed = leaves.some((d) => settingDiffersFromEntry(settings, entry, d.key));
    const clearable = leaves.some(canClear);
    return (
      <div className="settings-row settings-row--grouped" key={r.id} data-testid={`setting-row-${r.id}`}>
        <div className="settings-row__meta">
          <label className="settings-row__label">{r.label}</label>
        </div>
        <div className="settings-row__control settings-row__control--inline">
          {leaves.map((d) => (
            <div
              className="settings-row__leaf"
              key={d.key}
              data-testid={`setting-${d.key}`}
              data-inert={isInert(d) ? 'true' : 'false'}
              title={inertReason(d) ?? d.description}
            >
              {d.control === 'toggle' ? (
                <>
                  <span className="settings-row__leaf-label">{d.label}</span>
                  {/* 080 FR-027 — a toggle leaf's title is its own label, so its (?) sits right after it. */}
                  <HelpLink url={helpUrlOrNone(() => settingHelpUrl(d.key, effectiveHelpBase()))} label={d.label} testId={`help-link-${d.key}`} />
                </>
              ) : null}
              <SettingControl
                descriptor={d}
                value={shownValue(d)}
                options={dynamicOptions(d, themes, detected)}
                optionLabels={dynamicOptionLabels(d, detected)}
                disabled={isInert(d)}
                asks={(v) => silenceConfirmation(d, v, settings) !== null}
                onCommit={(v) => commit(d, v)}
              />
              {/* 080 FR-014 — each leaf is its own setting (007 FR-025a), so each has its own (?). A leaf with
                  no label of its own is titled by the row, so its (?) follows its control. */}
              {d.control === 'toggle' ? null : (
                <HelpLink url={helpUrlOrNone(() => settingHelpUrl(d.key, effectiveHelpBase()))} label={d.label} testId={`help-link-${d.key}`} />
              )}
            </div>
          ))}
        </div>
        <RowActions
          kind="setting"
          itemKey={r.id}
          label={r.label}
          overridden={overridden}
          changed={changed}
          clearable={clearable}
          onReset={() => {
            // Each leaf goes through the main process's shipped record (FR-011b), then ONE report.
            void Promise.all(leaves.map((d) => Promise.resolve(window.throng?.config?.resetSetting?.(d.key)))).then(
              (results) => report(`Resetting ${r.label}`, results.find((x) => x !== undefined && !x.ok) ?? results[0]),
              () => report(`Resetting ${r.label}`, undefined),
            );
          }}
          onRevert={() => commitMany(leaves.map((d) => [d, getAtPath(entry, d.key)] as const))}
          onClear={clearable ? () => commitMany(leaves.filter(canClear).map((d) => [d, emptyValueFor(d)] as const)) : undefined}
        />
      </div>
    );
  }

  /**
   * ONE row, rendered from TWO places now — the group's own fields and each of its subsections
   * (040 FR-036a/b). A hoisted declaration below the `return`, rather than a `const` above it, so
   * the row's body is byte-identical to what it was and the diff shows the grouping change alone;
   * it still closes over `commit`, `shownValue`, `inertReason` and the rest exactly as the inline
   * map did.
   */
  function row(d: FieldDescriptor): ReactElement {
    // 053 FR-014 — a wide setting's control takes its own line under the description, the full width
    // of the text column, instead of the narrow column beside it.
    const control = (
      <div
        className={d.wide ? 'settings-row__control settings-row__control--wide' : 'settings-row__control'}
        title={inertReason(d) ?? undefined}
      >
        <SettingControl
          // 055 FR-004 — a minimum that follows another setting replaces the static one in the control.
          descriptor={d.minFor ? { ...d, min: d.minFor(settings) } : d}
          value={shownValue(d)}
          options={dynamicOptions(d, themes, detected)}
          optionLabels={dynamicOptionLabels(d, detected)}
          disabled={isInert(d)}
          asks={(v) => silenceConfirmation(d, v, settings) !== null}
          onCommit={(v) => commit(d, v)}
        />
      </div>
    );
    return (
            <div className="settings-row" key={d.key} data-testid={`setting-${d.key}`}>
              <div className="settings-row__meta">
                {/* 080 FR-027 — the (?) sits beside the title, in the label line, not after the description. Drawn
                    here, in the row `descriptorsForThisPlatform` already filtered, so a setting hidden on this
                    platform has no (?) either. */}
                <div className="settings-row__title">
                  <label className="settings-row__label">{d.label}</label>
                  <HelpLink url={helpUrlOrNone(() => settingHelpUrl(d.key, effectiveHelpBase()))} label={d.label} testId={`help-link-${d.key}`} />
                </div>
                <p className="settings-row__desc">
                  {d.description}
                  {/* 077 FR-003 — a size row says what its MB means, once, with its description. */}
                  {unitNote(d) !== null ? ` ${unitNote(d)}` : null}
                </p>
                {/* 055 R11 — a rule between fields that changes what is in force says so beside the field. */}
                <FieldNote
                  descriptor={d}
                  settings={settings}
                  // 055 FR-004b — the raise this window wrote, said beside the interval while it is the one stored.
                  fallback={
                    d.key === 'resourceMonitor.captureIntervalMs' &&
                    raisedHere !== null &&
                    settings.resourceMonitor.captureIntervalMs === raisedHere.intervalMs
                      ? `Raised to ${raisedHere.intervalMs / 1000} s: the minimum for a ${raisedHere.historyMinutes}-minute history`
                      : undefined
                  }
                />
                {/* 039 FR-008a — DISABLED WITH A REASON, never hidden. A control that vanishes
                    takes its explanation with it; a grey one with nothing beside it is a control
                    the user is entitled to think is broken. It sits with the description rather
                    than as a hover title so it is readable without aiming at anything. */}
                {inertReason(d) !== null ? (
                  <p className="settings-row__inert" data-testid={`setting-inert-${d.key}`}>
                    {inertReason(d)}
                  </p>
                ) : null}
                {d.wide ? control : null}
              </div>
              {d.wide ? null : control}
              {d.key === 'externalPrograms.paths' ? (
                <RowActions kind="setting" itemKey={d.key} label={d.label} {...programsFlag.rowActions} />
              ) : (
              <RowActions
                kind="setting"
                itemKey={d.key}
                label={d.label}
                overridden={isSettingOverridden(settings, d.key, SHIPPED)}
                changed={settingDiffersFromEntry(settings, entry, d.key)}
                clearable={canClear(d)}
                onReset={() => {
                  // A reset restores the SHIPPED value, so it goes through feature 010's record in
                  // the main process — never a value this renderer computed (FR-011b).
                  //
                  // `Promise.resolve` + a rejection handler: optional chaining short-circuits the
                  // WHOLE chain when the bridge is missing, and a throw inside the handler would be
                  // an unhandled rejection — both are the silent failure FR-006a forbids.
                  void Promise.resolve(window.throng?.config?.resetSetting?.(d.key)).then(
                    (r) => report(`Resetting ${d.label}`, r),
                    () => report(`Resetting ${d.label}`, undefined),
                  );
                }}
                // Revert and clear are ordinary EDITS — to a remembered value and to an empty one
                // — so they take the same write path as typing in the box. Only a reset consults
                // the shipped record, and only a reset needs an IPC channel of its own.
                onRevert={() => commit(d, getAtPath(entry, d.key))}
                onClear={() => commit(d, emptyValueFor(d))}
              />
              )}
            </div>
    );
  }
}
