/**
 * ShippedDefaultsService (feature 010) — the UI-main I/O applier for the
 * shipped-defaults record. Reads current on-disk config via {@link FileConfigStore},
 * computes plans with the pure `@throng/core` shipped-defaults functions, and
 * applies them atomically (whole-operation, with rollback) through
 * {@link FileConfigStore.writeFilesAtomic}. It ships NO UI; `014-theme-editor` and
 * `015-preferences-and-settings` build controls on top of these operations.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  applyKeybindingsUpgrade,
  DEFAULT_APP_SETTINGS,
  DEFAULT_KEYBINDINGS,
  guardedSettingsValidator,
  logExpected,
  parseKeybindings,
  applySettingsUpgrade,
  planThemeUpgrade,
  planThemeIconSetUpgrade,
  planLinkUnderlineAlphaUpgrade,
  planThemeValueUpgrade,
  reservedThemeNames,
  resetBindingValue,
  resetSettingValue,
  setAtPath,
  type AppSettings,
  type ConfigDocId,
  type ShippedDefaults,
  type Theme,
} from '@throng/core';
import { FileConfigStore, type WriteAllResult } from './config-store.js';
import { withDocumentLock, withDocumentsLock } from './config-write-lock.js';

export type RestoreResult = WriteAllResult;
export type UpgradeResult = { ok: true; added: string[]; filled: string[] } | Extract<WriteAllResult, { ok: false }>;
export interface ResetOne {
  ok: boolean;
  /**
   * `no-default` — the path names nothing in the shipped record, so there is nothing to reset to.
   *
   * `unreadable` — the document exists but does not parse, so there is no base to apply the reset
   * to (032, FR-006a). Refusing is the whole point: these methods used to read through a
   * `DEFAULT_APP_SETTINGS` / `DEFAULT_KEYBINDINGS` fallback, so resetting ONE leaf against a corrupt
   * file wrote the entire shipped document and silently discarded every other choice the user had
   * made. A reset that cannot read what it is modifying has to stop, not guess.
   */
  reason?: 'no-default' | 'unreadable';
  /** The document's path, when the failed write left it holding only part of its text. */
  partWritten?: string;
}

/** The applied-defaults version marker document, stored in the config root. */
const MARKER_FILE = 'defaults-state.json';

async function fileExists(path: string): Promise<boolean> {
  try {
    await readFile(path);
    return true;
  } catch (error) {
    logExpected('shipped-defaults-service: file exists', 'an existence probe answers false for a config file not yet written', error);
    return false;
  }
}

export class ShippedDefaultsService {
  constructor(
    private readonly store: FileConfigStore,
    private readonly shipped: ShippedDefaults,
  ) {}

  /** Absolute path of the applied-defaults version marker (`<root>/defaults-state.json`). */
  private markerPath(): string {
    const root = dirname(this.store.pathOf({ kind: 'settings' }));
    return join(root, MARKER_FILE);
  }

  private themeFile(name: string): { path: string; content: string } {
    return { path: this.store.pathOf({ kind: 'theme', name }), content: FileConfigStore.serialize(this.shipped.themes[name]) };
  }

  private settingsFile(): { path: string; content: string } {
    return { path: this.store.pathOf({ kind: 'settings' }), content: FileConfigStore.serialize(this.shipped.settings) };
  }

  private keybindingsFile(): { path: string; content: string } {
    return { path: this.store.pathOf({ kind: 'keybindings' }), content: FileConfigStore.serialize(this.shipped.keybindings) };
  }

  private markerFile(): { path: string; content: string } {
    return { path: this.markerPath(), content: FileConfigStore.serialize({ version: this.shipped.version }) };
  }

  /** FR-008: reset every built-in theme to its shipped values, recreating any the
   *  user deleted. Custom themes (names not in the record) are never touched. */
  async restoreAllThemes(): Promise<RestoreResult> {
    const names = reservedThemeNames(this.shipped);
    // Wholesale by definition — it writes the shipped values and reads nothing — but it still takes
    // the locks, so it cannot land in the middle of another writer's read-modify-write cycle.
    return withDocumentsLock(
      names.map((name): ConfigDocId => ({ kind: 'theme', name })),
      async () => this.store.writeFilesAtomic(names.map((name) => this.themeFile(name))),
    );
  }

  /**
   * Feature 014, FR-005/FR-005a: restore ONE built-in theme to its shipped value, recreating it
   * if the user had deleted it, touching no other theme. A thin single-file operation on top of
   * feature 010's shipped record + atomic write — it does not re-implement either. A name that is
   * not a reserved built-in is refused (`error:'not-reserved'`) and nothing is written.
   */
  async restoreTheme(name: string): Promise<RestoreResult> {
    if (!reservedThemeNames(this.shipped).includes(name)) {
      return { ok: false, failedPath: '', error: 'not-reserved' };
    }
    return withDocumentLock({ kind: 'theme', name }, async () =>
      this.store.writeFilesAtomic([this.themeFile(name)]),
    );
  }

  /**
   * Feature 015, FR-011/FR-011b: restore the whole SETTINGS document from the shipped
   * record — what the preferences window's per-tab "Reset to Defaults" runs on the
   * Settings tab. A thin single-file operation on top of the record + the atomic write,
   * exactly like {@link restoreTheme}. It exists so the RENDERER never computes a
   * defaults document: doing that is what gave the app a second, drifting notion of
   * "shipped default" in the first place.
   */
  async resetSettings(): Promise<RestoreResult> {
    return withDocumentLock({ kind: 'settings' }, async () =>
      this.store.writeFilesAtomic([await this.settingsFileKeepingPrograms()]),
    );
  }

  /**
   * 082 T379 — the shipped settings document with the user's confirmed programs carried over. `externalPrograms.paths`
   * and `.denied` are confirmations the user made (the program dialog, 005 FR-024), not preferences, so no Reset scope
   * may empty them; the show-at-start flag (`autoEmpty`) is a preference and resets. A document that cannot be read or
   * parsed has nothing to carry, so the shipped one is written whole, as a reset of a broken document must.
   */
  private async settingsFileKeepingPrograms(): Promise<{ path: string; content: string }> {
    const shipped = this.settingsFile();
    let current: AppSettings;
    try {
      current = guardedSettingsValidator(JSON.parse(await this.store.readRaw({ kind: 'settings' })));
    } catch (error) {
      logExpected('shipped-defaults-service: reset keeps programs', 'an absent or unparseable settings file has no confirmed programs to keep', error);
      return shipped;
    }
    const kept: AppSettings = {
      ...this.shipped.settings,
      externalPrograms: {
        ...this.shipped.settings.externalPrograms,
        paths: { ...current.externalPrograms.paths },
        denied: [...current.externalPrograms.denied],
      },
    };
    return { path: shipped.path, content: FileConfigStore.serialize(kept) };
  }

  /** Feature 015, FR-011/FR-011b: the Key Bindings counterpart of {@link resetSettings}. */
  async resetKeybindings(): Promise<RestoreResult> {
    return withDocumentLock({ kind: 'keybindings' }, async () =>
      this.store.writeFilesAtomic([this.keybindingsFile()]),
    );
  }

  /** FR-015: full reset — settings + keybindings + every built-in theme from the record. */
  async resetEverything(): Promise<RestoreResult> {
    const names = reservedThemeNames(this.shipped);
    /*
     * The widest operation there is, and the one that most needs the lock: it spans three document
     * kinds, so taking a single-document lock would leave the others racing every other writer for
     * the duration — atomic on disk and still losing edits.
     */
    return withDocumentsLock(
      [
        { kind: 'settings' },
        { kind: 'keybindings' },
        ...names.map((name): ConfigDocId => ({ kind: 'theme', name })),
      ],
      async () =>
        this.store.writeFilesAtomic([
          await this.settingsFileKeepingPrograms(),
          this.keybindingsFile(),
          ...names.map((name) => this.themeFile(name)),
        ]),
    );
  }

  /** FR-009/016: reset one action's binding to its shipped value; others untouched. */
  async resetBinding(action: string): Promise<ResetOne> {
    // The exact twin of resetSetting, and it had the exact same two defects: no serialisation, and a
    // DEFAULT_KEYBINDINGS fallback that replaced every OTHER chord the user had rebound when the
    // document could not be parsed (032, FR-001c).
    return withDocumentLock({ kind: 'keybindings' }, async () =>
      this.resetLeaf(
        { kind: 'keybindings' },
        DEFAULT_KEYBINDINGS,
        parseKeybindings,
        (current) => resetBindingValue(current, action, this.shipped),
      ),
    );
  }

  /** FR-010/011/016: reset one setting leaf (dotted path) to its shipped value. */
  async resetSetting(path: string): Promise<ResetOne> {
    // 032 FR-002a — the read and the write are ONE critical section. Atomicity of the file replace
    // says nothing about the gap between them, and that gap is where a concurrent write is lost.
    return withDocumentLock({ kind: 'settings' }, async () =>
      this.resetLeaf(
        { kind: 'settings' },
        DEFAULT_APP_SETTINGS,
        guardedSettingsValidator,
        (current) => resetSettingValue(current, path, this.shipped),
      ),
    );
  }

  /**
   * Reset ONE leaf of a document to its shipped value (032, FR-001b/FR-001c/FR-006a).
   *
   * ══ WHAT THIS FIXES, AND WHAT IT DELIBERATELY DOES NOT ══
   *
   * It fixes the data-loss path: these methods used to read through a `DEFAULT_APP_SETTINGS` /
   * `DEFAULT_KEYBINDINGS` fallback, so resetting ONE leaf against a document that could not be
   * parsed wrote the entire shipped document and silently discarded every other choice the user had
   * made. Now an unparseable base is REFUSED and nothing is written.
   *
   * It does NOT try to preserve keys the schema does not model, and an earlier revision that did
   * was wrong. The pure `resetSettingValue`/`resetBindingValue` helpers take a TYPED document, so
   * the raw file goes through the parse — which drops unmodelled keys. That looked like data loss
   * and is in fact the shipped, tested behaviour of every write in this application: 007 FR-023 and
   * `preferences-settings.e2e.ts` (#95, C1) require a hand-written unknown key to be stripped by the
   * next ordinary write, and state the mechanism as "the key simply does not survive a parse".
   *
   * Reverting that over-correction is the point of this note. The test that appeared to find a
   * defect — a hand-written key not surviving a reset — was asserting a requirement nobody had, and
   * it contradicted one that shipped two releases ago.
   */
  private async resetLeaf<T>(
    doc: ConfigDocId,
    fallback: T,
    guard: (raw: unknown) => T,
    computeNext: (current: T) => T | null,
  ): Promise<ResetOne> {
    const raw = await this.store.readRaw(doc);

    let current: T;
    if (raw.trim().length === 0) {
      // Absent → first run. Falling back to the shipped record is correct: there is nothing to
      // preserve, and this is the one case where a defaults fallback is not the bug.
      current = fallback;
    } else {
      try {
        current = guard(JSON.parse(raw));
      } catch (error) {
        // Present but unparseable — the case FR-006a exists for. Refuse; write nothing.
        logExpected('shipped-defaults-service: reset leaf', 'a hand-edited config file may not parse; the reset is refused and the user told', error);
        return { ok: false, reason: 'unreadable' };
      }
    }

    const next = computeNext(current);
    if (next === null) return { ok: false, reason: 'no-default' };

    const res = await this.store.writeFilesAtomic([
      { path: this.store.pathOf(doc), content: FileConfigStore.serialize(next) },
    ]);
    return { ok: res.ok, ...(res.ok || res.partWritten === undefined ? {} : { partWritten: res.partWritten }) };
  }

  /**
   * FR-015: first-run seed — settings + keybindings + all built-in themes + the
   * version marker, sourced from the record. NON-DESTRUCTIVE (create-if-absent
   * per document): a document a user (or test) has already placed is preserved,
   * never clobbered. On a truly-empty config root every document is written, so
   * the result equals the shipped artifacts exactly.
   */
  async seed(): Promise<RestoreResult> {
    const candidates = [
      this.settingsFile(),
      this.keybindingsFile(),
      ...reservedThemeNames(this.shipped).map((name) => this.themeFile(name)),
      this.markerFile(),
    ];
    /*
     * Under the lock, and the reasoning is worth recording because it looked like an exemption.
     *
     * `seed` runs at startup before a window exists, so it is *probably* unraceable — and "probably
     * harmless" is precisely the reasoning that hid four writers across three rounds of this spec.
     * It also has a genuine read-modify-write shape of its own: it tests existence and then writes
     * on the strength of that test, so a document arriving in the gap would be clobbered. Taking the
     * lock costs a startup path nothing, because nothing is contending for it.
     */
    return withDocumentsLock(this.seedDocIds(), async () => {
      const absent: Array<{ path: string; content: string }> = [];
      for (const c of candidates) {
        if (!(await fileExists(c.path))) absent.push(c);
      }
      if (absent.length === 0) return { ok: true };
      return this.store.writeFilesAtomic(absent);
    });
  }

  /** Every document `seed`/`upgrade` may touch. The marker file is not a config document. */
  private seedDocIds(): ConfigDocId[] {
    return [
      { kind: 'settings' },
      { kind: 'keybindings' },
      ...reservedThemeNames(this.shipped).map((name): ConfigDocId => ({ kind: 'theme', name })),
    ];
  }

  /**
   * The SETTINGS half of {@link upgrade} — guarded leaves (033 FR-070a/FR-070b;
   * 043 FR-074/FR-075). `planSettingsUpgrade` owns which leaves those are and what guards them.
   *
   * Returns the file to write, or `null` when nothing is owed. Reads and rewrites the RAW document
   * rather than a parsed `AppSettings`, so a key the schema does not model survives an upgrade the
   * user never asked for; the guard in `planSettingsUpgrade` is what keeps a customised value safe.
   *
   * An unparseable settings file is left ALONE. `resetLeaf` established the rule and its reasoning
   * holds twice over here: this runs unattended at startup, so guessing at a document it cannot read
   * would replace choices the user could still repair by hand.
   */
  private async settingsUpgradeFile(): Promise<{ path: string; content: string } | null> {
    const doc: ConfigDocId = { kind: 'settings' };
    const raw = await this.store.readRaw(doc);
    if (raw.trim().length === 0) return null; // absent → `seed` writes the shipped document
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      logExpected('shipped-defaults-service: upgrade settings', 'a hand-edited settings.json may not parse; it is left alone for the user to repair', error);
      return null;
    }
    // One implementation of "how a plan becomes a document" (077 FR-002 adds renames, which remove a key as well).
    const next = applySettingsUpgrade(parsed, this.shipped);
    if (next === parsed) return null; // nothing owed
    return { path: this.store.pathOf(doc), content: FileConfigStore.serialize(next) };
  }

  /**
   * The KEYBINDINGS half of {@link upgrade} — the guarded `zoom.reset` leaf rewrite (046 FR-025).
   * The exact twin of {@link settingsUpgradeFile}, and for the same reason: reads and rewrites the
   * RAW document, so every other saved chord and any key the schema does not model survives
   * untouched, and an unparseable file is left ALONE rather than guessed at.
   *
   * Delegates the leaf-application itself to core's {@link applyKeybindingsUpgrade} rather than
   * re-deriving it from {@link planKeybindingsUpgrade}'s output by hand — one implementation of
   * "how a plan becomes a document", proven by that function's own unit tests plus the
   * service-level wiring tests beside `shipped-defaults-seed-upgrade.test.ts`.
   */
  private async keybindingsUpgradeFile(): Promise<{ path: string; content: string } | null> {
    const doc: ConfigDocId = { kind: 'keybindings' };
    const raw = await this.store.readRaw(doc);
    if (raw.trim().length === 0) return null; // absent → `seed` writes the shipped document
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      logExpected('shipped-defaults-service: upgrade keybindings', 'a hand-edited keybindings.json may not parse; it is left alone for the user to repair', error);
      return null;
    }
    const next = applyKeybindingsUpgrade(parsed, this.shipped);
    if (next === parsed) return null; // nothing owed
    return { path: this.store.pathOf(doc), content: FileConfigStore.serialize(next) };
  }

  /**
   * FR-015a: the startup upgrade. Adds newly-shipped themes absent from config, materialises
   * newly-added theme properties into existing theme files (built-ins from their shipped value,
   * customs from the base throng default), and carries an enumerated set of guarded value changes.
   * Records the current version. Idempotent.
   *
   * ══ THE CONTRACT, WHICH IS NO LONGER "ADDITIVE-ONLY" ══
   *
   * It said *"NEVER changing a value the user already has"* until 043, and that promise is now
   * narrowed rather than broken (043 plan D1, R28). What it says today:
   *
   * > **Additive** for tokens and themes the install does not have; and, for an **enumerated,
   * > frozen** set of leaves and tokens, a **rewrite** where the on-disk value is still
   * > byte-identical to what a **named earlier version** shipped.
   *
   * **The guard IS the contract.** It is not "additive-only plus an exception", and it is not a
   * free hand to overwrite: every rewrite compares against a frozen literal record of what a named
   * version wrote to users' disks — `V4_EXCLUDE_GLOBS`, `V6_SEARCH_MATCH_COLOURS`,
   * `V6_FIND_IN_FILES_ICON`, `V6_SEARCH_IN_FILES_SETTINGS` — never against the live definitions,
   * which have moved on. A value the user has touched is left exactly as they set it, always.
   *
   * The enumerated set, and the version that added each:
   *
   * - **033 FR-070a** — `explorer.excludeGlobs`, when it still deep-equals the v4 list.
   * - **043 FR-074/FR-075** — `search.inFiles.trigger` and `.settleMs`, when the WHOLE six-leaf
   *   `search.inFiles` section still equals what v6 shipped. Wider than the leaf itself on purpose:
   *   `'run'` is both the shipped value and a value a user might have chosen, so the section is the
   *   only available evidence that nobody has been in there. R28 states it as the proxy it is.
   * - **043 FR-065/FR-067** — `colours.searchMatch{,Current,CurrentBorder}` and
   *   `icons.findInFiles`, per token, in BUILT-IN themes only. This is the project's **first
   *   non-additive theme upgrade**.
   * - **046 FR-025** — the keybinding `zoom.reset`, when it still set-equals (order-insensitive)
   *   what v11 shipped AND no other action already binds the physical or pre-046-produced token a
   *   Ctrl+Shift+Digit0 press can resolve to (`planKeybindingsUpgrade`'s collision guard — without
   *   it the addition could silently steal that key from whatever already owned it, invisibly to
   *   Preferences). The project's first non-additive KEYBINDINGS upgrade.
   *
   * ══ WHY THE NARROWING WAS TAKEN ══
   *
   * Without it those four changes reach FRESH INSTALLS ONLY — `seed()` writes the materialised
   * documents, and v6 already put all four values on every existing disk — and no test in this
   * repository represents the population that misses out, because every run starts from an empty
   * config root. The asymmetry decided it: a false positive costs one preference the user restores
   * in a click, while fresh-install-only reach costs the person who ASKED for the new default the
   * whole change.
   *
   * The settings document joins the lock set for the same reason every other document is in it —
   * this is a read-modify-write, and the gap between the read and the write is where a concurrent
   * edit is lost.
   */
  async upgrade(): Promise<UpgradeResult> {
    /*
     * The clearest read-modify-write in the file: it reads every theme on disk, computes a plan from
     * what it found, and writes the result. Under the lock for the same reason as `seed` — and here
     * the shape is not even arguably exempt.
     *
     * The lock set spans the CUSTOM themes as well as the built-ins, because `fillThemes` writes
     * customs too (materialising newly-added properties from the throng base). Listing happens
     * before the lock, which is not a gap worth closing: `upgrade` runs at startup, and a theme file
     * appearing between the list and the lock would have to be created by a window that does not
     * exist yet.
     */
    const names = new Set([...reservedThemeNames(this.shipped), ...(await this.store.listThemes())]);
    return withDocumentsLock(
      [
        ...[...names].map((name): ConfigDocId => ({ kind: 'theme', name })),
        { kind: 'settings' },
        // 046 FR-025 — the guarded `zoom.reset` rewrite joins the lock set for the same
        // read-modify-write reason the settings document is in it.
        { kind: 'keybindings' },
      ],
      async () => {
        const { present, unusable } = await this.readThemeFiles();
        // 069 — the version this configuration was last brought to, before this upgrade moves the marker on.
        // A missing marker means nothing was ever applied, so it counts as predating icon sets.
        const appliedVersion = (await this.readAppliedVersion()) ?? 0;
        const planned = planThemeUpgrade({ shipped: this.shipped, present, throngBase: this.shipped.themes.throng });
        // 082 FR-138 — a built-in that exists but cannot be used is left byte for byte; only an ABSENT one is added.
        for (const [name, why] of unusable) {
          console.warn(`[shipped-defaults] left theme "${name}" unchanged: ${why}`);
        }
        const plan = { ...planned, addThemes: planned.addThemes.filter((a) => !unusable.has(a.name)) };
        /*
         * One entry per theme, not one per plan. A theme can be owed BOTH an additive fill and a
         * 043 value rewrite, and two entries for the same path in one `writeFilesAtomic` is a
         * defect neither plan function can express — so they are composed here, the value rewrite
         * applied on top of whatever the additive plan produced. The guard reads `present` (what is
         * actually on disk), which is the same thing: the additive fill never changes a value that
         * is already there.
         */
        const toWrite = new Map<string, Theme>();
        for (const { name, theme } of plan.addThemes) toWrite.set(name, theme);
        for (const { name, theme } of plan.fillThemes) toWrite.set(name, theme);
        // 043 R28 / FR-065 / FR-067 — the first NON-additive theme upgrade. Built-ins only, per
        // token, and only where the on-disk value is still byte-identical to what version 6
        // shipped. Not reported in `filled`, which means what it says: a property that was absent.
        for (const { name, leaves } of planThemeValueUpgrade({ shipped: this.shipped, present })) {
          let theme = toWrite.get(name) ?? present[name];
          if (!theme) continue;
          for (const leaf of leaves) theme = setAtPath(theme, leaf.path, leaf.value);
          toWrite.set(name, theme);
        }
        // 069 FR-017, FR-018 — the glyph map and the per-icon overrides leave every theme, built-in and the
        // user's own, and so does the choice of set when this configuration predates icon sets. Composed last, on
        // top of whatever the plans above produced, so one theme is still one entry; a second pass finds nothing (FR-020).
        for (const name of new Set([...Object.keys(present), ...toWrite.keys()])) {
          const current = toWrite.get(name) ?? present[name];
          if (!current) continue;
          const iconSets = planThemeIconSetUpgrade(current, appliedVersion);
          if (iconSets) toWrite.set(name, iconSets.theme as Theme);
        }
        // #750 — a theme still holding `linkUnderline` opaque takes the alpha the stylesheets used to draw it at, every
        // theme alike: the same pixels, written as the translucent colour the setting now is. Composed last, once.
        for (const name of new Set([...Object.keys(present), ...toWrite.keys()])) {
          const current = toWrite.get(name) ?? present[name];
          if (!current) continue;
          const underline = planLinkUnderlineAlphaUpgrade(current, appliedVersion);
          if (underline) toWrite.set(name, underline);
        }
        const files: Array<{ path: string; content: string }> = [];
        for (const [name, theme] of toWrite) {
          files.push({ path: this.store.pathOf({ kind: 'theme', name }), content: FileConfigStore.serialize(theme) });
        }
        // 033 FR-070a, 043 FR-074/FR-075 — the guarded settings leaves, or nothing at all.
        const settingsFile = await this.settingsUpgradeFile();
        if (settingsFile) files.push(settingsFile);
        // 046 FR-025 — the guarded `zoom.reset` binding, or nothing at all.
        const keybindingsFile = await this.keybindingsUpgradeFile();
        if (keybindingsFile) files.push(keybindingsFile);
        files.push(this.markerFile());
        const res: WriteAllResult = await this.store.writeFilesAtomic(files);
        if (!res.ok) return res;
        return { ok: true, added: plan.addThemes.map((a) => a.name), filled: plan.fillThemes.map((f) => f.name) };
      },
    );
  }

  /** Read the applied-defaults version marker (`null` if absent or unreadable). */
  async readAppliedVersion(): Promise<number | null> {
    try {
      const text = await readFile(this.markerPath(), 'utf8');
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && typeof (parsed as { version?: unknown }).version === 'number') {
        return (parsed as { version: number }).version;
      }
      return null;
    } catch (error) {
      logExpected('shipped-defaults-service: read applied version', 'the marker is absent before the first seed; defaults are then applied', error);
      return null;
    }
  }

  /**
   * Themes on disk, parsed, and the names of those that are THERE but cannot be used (082 FR-138): text that does
   * not parse, an empty file, or a file that cannot be read. Absent is a different answer — `listThemes` names only
   * files that exist — and only an absent built-in is added back by the upgrade.
   */
  private async readThemeFiles(): Promise<{ present: Record<string, Theme>; unusable: Map<string, string> }> {
    const present: Record<string, Theme> = {};
    const unusable = new Map<string, string>();
    for (const name of await this.store.listThemes()) {
      const raw = await this.store.readRaw({ kind: 'theme', name });
      if (!raw || raw.trim().length === 0) {
        unusable.set(name, 'the file is empty or cannot be read');
        continue;
      }
      try {
        present[name] = JSON.parse(raw) as Theme;
      } catch (error) {
        unusable.set(name, 'the file is not valid JSON');
        logExpected('shipped-defaults-service: read present theme', 'a hand-edited theme may not parse; the upgrade leaves it alone and Restore All Themes brings a built-in back', error);
        // Malformed on disk → omit from `present`, and report it as unusable. The upgrade then leaves the file
        // exactly as it is, built-in or custom (082 FR-138, superseding the old "a corrupt built-in is
        // recreated"): a hand-edit the user can still repair must not be overwritten at startup. Restore All
        // Themes is the explicit way back (010 US2 scenario 5).
        //
        // A theme omitted here is also invisible to the 043 value rewrite, which reads `present`: a file this
        // method could not parse has no readable on-disk value, so the guard has nothing to compare against.
      }
    }
    return { present, unusable };
  }
}
