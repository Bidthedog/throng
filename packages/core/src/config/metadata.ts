/**
 * Editor metadata registry (feature 007, FR-025a).
 *
 * The single declarative source of truth the visual preference editors render
 * from: one {@link FieldDescriptor} per configurable setting leaf, keybinding
 * action, and theme token. Pure — zero OS/DOM. A completeness test
 * ({@link assertEveryKeyDescribed}) asserts every configurable key has exactly
 * one descriptor, which is the enforcement mechanism behind FR-047/FR-048.
 */

/** The control a descriptor renders as, matched to the value's type. */
export type ControlKind =
  | 'number'
  | 'text'
  | 'toggle'
  | 'select' // single choice from allowedValues
  | 'multiselect' // subset of allowedValues
  | 'array' // add/remove/reorder free entries
  | 'colour'
  | 'font-family'
  | 'font-size'
  | 'enum'
  | 'chord' // keybinding chord (edited via the capture modal)
  | 'folder' // editable path + browse-to-pick folder (011, shared folder-picker)
  | 'map' // keyed table: key column + typed value columns (016, F5)
  /*
   * 019 / FR-018 — an ARRAY of records, each identified by a declared id field (`terminals.flavours`).
   *
   * It is a MODE of the keyed table, not a second table (FR-020): the rows are data with a declared
   * shape, exactly as `map`'s are, and the only real difference is what identifies a row and that
   * the order is the user's rather than alphabetical.
   *
   * Declared, NEVER inferred from the value. `control: 'array'` let the control type flip with the
   * data — `[].every(…)` is vacuously true, so an EMPTY `terminals.flavours` rendered as a
   * string-array control whose Add appended `''` (an empty STRING into an array of OBJECTS, which
   * the tolerant parser then dropped), and one entry later it was a JSON textarea. A control the
   * user cannot predict is a control they cannot learn.
   */
  | 'records'
  /*
   * 018 / FR-032 — a bounded numeric, edited by DRAGGING as well as typing. Sizes, delays and
   * widths are far easier to set by dragging than by typing.
   *
   * It is an EXPLICIT OPT-IN, not a property inferred from having bounds. An earlier draft rendered
   * a slider for any numeric declaring both a min and a max — which would have made this member of
   * a CLOSED vocabulary something no descriptor ever set and no code ever read (dead code, Principle
   * VIII), and would have forced an invented 2 GiB ceiling onto the maximum-file-size setting purely
   * so it could take a slider it should never have had: a slider from kilobytes to gigabytes moves in
   * megabyte jumps per pixel, which is a worse control than the text box it replaces.
   *
   * A descriptor declaring `slider` MUST also declare `min`, `max` and `step`.
   */
  | 'slider';

/**
 * One column of a `map` control (016). The key column is implicit; these are its VALUE columns,
 * each reusing an existing control rather than inventing a bespoke one.
 */
export interface MapColumn {
  /** Property of the entry this column edits. Omitted for a scalar-valued map (the value itself). */
  key?: string;
  label: string;
  control: ControlKind;
  allowedValues?: readonly (string | number)[];
  min?: number;
  max?: number;
  /** 077 FR-012 — a number column's step, as on {@link FieldDescriptor}. */
  step?: number;
  /** As on {@link FieldDescriptor}: the enforced bound where it differs from the control's range. */
  hardMin?: number;
  hardMax?: number;
}

/** 077 FR-001 — the unit a numeric setting is stored in. */
export type StoredUnit = 'bytes' | 'ms' | 'count' | 'characters' | 'px' | 'percent';

/** 077 FR-005 — the unit a numeric setting is shown in; `own` shows the stored unit itself. */
export type DisplayUnit = 'MB' | 'ms' | 's' | 'min' | 'days' | 'own';

/** One editor field: a configurable key plus how to render and constrain it. */
export interface FieldDescriptor {
  /** dotted path (settings) | ActionId (keybindings) | token (theme). Unique within a registry. */
  key: string;
  /** human-readable label (FR-027). */
  label: string;
  /** what it changes and why (FR-027). */
  description: string;
  /** labelled section the field is grouped into (FR-026/030/038). */
  group: string;
  /**
   * Optional second level of grouping INSIDE {@link group} (040, FR-035).
   *
   * **One level only.** There is no `subsubgroup` and no recursion: the requirement was a hierarchy
   * for the status-bar settings, and one level satisfies it. A general tree is a renderer nobody
   * needs and three tabs' worth of code to maintain — `settings-tab`, `keybindings-tab` and
   * `themes-tab` each group this one registry themselves.
   *
   * **A descriptor without one renders exactly as it did before this feature**: flat under its
   * group's heading, and above every subsection (FR-036b). That is what makes the field additive —
   * it was absent on every descriptor that existed before 040, and absence has to keep meaning what
   * it always meant.
   *
   * Only meaningful inside a group, which needs no check: {@link group} is required, so a subgroup
   * with nothing above it is not representable.
   *
   * It adds no {@link ControlKind}. This is a property of the field, not a way of editing one, so
   * 007 FR-028's exhaustive control vocabulary is untouched.
   */
  subgroup?: string;
  /**
   * 054 FR-050a — a second, last named level under {@link subgroup} (Editor → Previews → Markdown).
   * Valid only with a `subgroup`: {@link auditRegistry} reports one without as `invalidNesting`. There
   * is no third level and no recursion; 040 FR-036 – FR-036c govern its rendering as they do a
   * subgroup's.
   */
  subsection?: string;
  /**
   * 055 (research R11) — a line shown beside the control explaining what the stored value RESOLVES to,
   * where a rule between fields changes it: the capture interval raised to the history window's
   * minimum. `undefined` shows nothing. Display only; the stored value is never rewritten by it.
   */
  note?: (settings: import('./app-settings.js').AppSettings) => string | undefined;
  /**
   * 055 FR-004 — a minimum that depends on ANOTHER setting: the capture interval's follows the history
   * window. Where present it takes the place of the static {@link min} for the slider and the field, so
   * a value the rule would only raise cannot be chosen in the first place. `min` stays the floor of the
   * whole range (what the bounds guard clamps a hand-edited value to).
   */
  minFor?: (settings: import('./app-settings.js').AppSettings) => number;
  /** the control matched to the value type (FR-028/029/038). */
  control: ControlKind;
  /** allowed set for select/multiselect/enum (FR-029). */
  allowedValues?: readonly (string | number)[];
  /**
   * What to CALL each allowed value, where Title-Casing the token gets the name wrong (030, FR-001).
   *
   * The stored value is unchanged — this is display only, and the same idea the renderer already
   * applied to DYNAMIC option lists (a detected shell's id is `cmd`; what it is called is "Command
   * Prompt"). Static enums had no equivalent, so their labels came from a generic Title-Case of the
   * token and could not be corrected without hard-coding a value→label map in the renderer, which is
   * exactly the kind of un-externalised decision Principle X exists to prevent.
   *
   * Declare the WHOLE set or none of it. The renderer falls back per value, so a partial map renders
   * a dropdown in two registers at once, which reads as a bug in one option rather than an omission
   * in the descriptor. `settings-metadata.test.ts` holds every declaration to that.
   */
  optionLabels?: Readonly<Record<string, string>>;
  /** numeric/font-size constraints — the CONTROL's range. */
  min?: number;
  max?: number;
  step?: number;
  /*
   * 031 (#227) — the bound the read-side guard ENFORCES, where it differs from the control's range.
   *
   * Defaults to `min`/`max`, so every descriptor that declares neither is unaffected and the guard's
   * contract stays universal. It exists because a setting can need the two to differ: `diagnostics.maxFileBytes`
   * caps its slider so the control stays aimable while a hand-set 64 MB remains legitimate, and 077 gives every
   * debounce a hard maximum past its slider (research R6).
   *
   * That intent used to live in a COMMENT, which the guard cannot read — so enforcing the declared
   * maximum would have silently rewritten a user's 64 MB log cap to 4 MB. A wider hard bound must
   * therefore be declared, never implied.
   */
  hardMin?: number;
  hardMax?: number;
  /**
   * 077 FR-001 — the unit `settings.json` holds: every size in bytes, every duration in ms. Required for every numeric
   * SETTING (`slider-descriptors.test.ts`); a theme token's px or weight needs none.
   */
  storedUnit?: StoredUnit;
  /**
   * 077 FR-005 — the unit the slider and its value are SHOWN in, chosen from the range: `MB` for every size; `ms`,
   * `s`, `min` or `days` for a duration; `own` for a count, length, pixel or percentage. Display only — the slider's
   * `min`/`max`/`step` stay in {@link storedUnit}, so no rounding reaches the file (research R1).
   */
  display?: DisplayUnit;
  /** 077 — what a `count` is a count OF ("entries", "rows"); drawn beside the value. */
  unitLabel?: string;
  /** element control for an 'array' field. */
  itemControl?: ControlKind;
  /** value columns for a 'map' field — the keyed table's shape (016, F5). */
  columns?: readonly MapColumn[];
  /**
   * What the map's KEY column is called, and what a key IS (016).
   *
   * Without this the header said "Key" and the cell showed the raw internal id — so the per-language
   * indentation table read `csharp`, `cpp`, `powershell`, which are not what those languages are
   * called. Worse, adding a row meant TYPING one of those ids from memory, with a free-text box that
   * accepted anything and silently kept whatever you typed.
   */
  keyLabel?: string;
  /** `language` renders keys by their display name and offers a picker; `text` is free entry. */
  keyKind?: 'language' | 'text';
  /**
   * `records` only — the property that IDENTIFIES a row (019, FR-018).
   *
   * Immutable once created (C13): a flavour id keys `terminals.defaultShellArguments`, so renaming it in
   * place would silently orphan the parameters keyed to it. To rename, delete and re-add.
   */
  idKey?: string;
  /**
   * `records` only — what one row IS ('flavour'). It labels the affordances and names the test ids.
   */
  itemNoun?: string;
  /**
   * The contexts a keybinding command is live in (016, FR-017b0). Rendered in the Key Bindings
   * editor so a user seeing `Ctrl+X` on two rows can see WHY it is not a clash — and so the
   * conflict flow can tell a real collision from a scoped coexistence.
   *
   * Keybinding descriptors only; a setting or theme token has no dispatch scope.
   */
  scope?: readonly string[];
  /**
   * Empty is a valid value for this field, so the row may offer a **clear** affordance
   * (015, FR-016a).
   *
   * Declared, never inferred: whether a value may be emptied is a property of the FIELD, not of
   * whatever it happens to hold today. A required setting must not become emptiable into an
   * invalid state merely because it is currently a string.
   *
   * The bar is that empty is *valid* — the tolerant parser accepts it and a runtime fallback
   * supplies behaviour in its absence — not that the field's shipped default is itself empty.
   * The theme's font stack ships populated and is still legitimately clearable (FR-018).
   * {@link auditClearable} holds the declaration to that bar.
   */
  clearable?: boolean;
  /**
   * A colour that may be TRANSLUCENT (2026-11-29): its picker offers an opacity strip and writes `#rrggbbaa`. Only
   * for a colour the app draws over something else, where the alpha is the setting's own.
   */
  alpha?: boolean;
  /**
   * This control is LIVE only while another setting holds a particular value (043, FR-082b).
   *
   * ══ WHY IT IS DECLARED HERE, HAVING DELIBERATELY NOT BEEN FOR TWO FEATURES ══
   *
   * 030 needed it first and wrote it as a regular expression in `settings-tab.tsx` instead, on an
   * explicit YAGNI argument: a general dependency mechanism whose entire population is eight
   * descriptors is a framework with one caller, and we did not yet know whether the second would want
   * equality, a predicate, a hidden state rather than a disabled one, or a dependency on a sibling
   * rather than an arbitrary key. That file's own comment named the condition for lifting it — "a
   * second feature adding a third dependency should lift both of these into `FieldDescriptor` rather
   * than add a third regular expression" — and 043 FR-082 is that second feature.
   *
   * The second caller answered the open question, which is the whole reason to wait for one. It wants
   * equality (not a predicate) and a DISABLED state (not a hidden one) — but it cannot derive the
   * other key from its own, the way the regular expression did by swapping a final `.timeoutMs` for
   * `.mode`. `search.inFiles.summaryNoticeTimeoutMs`'s sibling is `…summaryNoticeMode`, so the
   * dependency has to be STATED. A third regular expression would have had to encode that spelling
   * too, in the renderer, where no reader of the setting would ever look for it.
   *
   * `key` is a FULL descriptor key, not a leaf and not a sibling suffix — the same dotted path the
   * form already resolves values with, so a dependency across groups is expressible and none of it is
   * positional.
   *
   * Absence means what it has always meant: the control is live whenever it is rendered.
   */
  enabledWhen?: { key: string; is: string | number | boolean };
  /** The one platform this control means anything on (062). Absent, every platform. Hidden elsewhere, not disabled. */
  onlyOn?: 'windows' | 'linux' | 'macos';
  /**
   * 077 FR-026 — another Preferences tab edits this setting, so the Settings tab draws no row for it. It is still a
   * configurable, described setting: Revert All restores it, the JSON tab checks it, and the completeness gate counts
   * it. Unlike an internal key, which nothing in the editor owns.
   */
  editedIn?: 'themes';
  /**
   * Committing THIS VALUE costs the user something they must agree to first (030 FR-008; 043 FR-082b).
   *
   * The population is every control that can stop a FAILURE reporting itself: the `error` and
   * `warning` notice modes, and — this is the one a reading of FR-082 alone would miss — the Find in
   * Files replace summary, whose notice reports which files could not be written and why. Offering
   * *Never display* on any of them is defensible only because the user is told, in the moment, that
   * the event will thereafter reach nothing but the diagnostic log.
   *
   * Declared rather than pattern-matched for the same reason as {@link enabledWhen}, and with more at
   * stake: the gate that was keyed to `^notifications\.` silently did not apply to the new pair, and
   * the failure mode of missing it is a user silencing failure reporting having consented to nothing.
   * A descriptor is where a reader learns what a setting is; "choosing this hides failures" is a fact
   * about the setting, not about the form that draws it.
   *
   * It says WHEN to ask, never what to say. The wording belongs to the renderer, which is where the
   * user's own label for the row lives.
   */
  confirmWhen?: {
    is: string | number | boolean;
    /**
     * 068 FR-092: ask only while another setting also holds a value — clearing a type's Toast silences
     * it only when its Panel is already clear, and the other way round.
     */
    alsoWhen?: { key: string; is: string | number | boolean };
  };
  /**
   * 057 FR-108: settings drawn together on one line. Consecutive descriptors of a group that share
   * `row.id` are one row in the form, labelled `row.label`, with one Reset / Revert for all of them.
   * Each is still its own descriptor over its own key (007 FR-025a) — the row only groups them.
   */
  row?: { id: string; label: string };
  /**
   * A rule the value must satisfy beyond its type, bounds and allowed set (053 FR-008): `null` when
   * the value is acceptable, else a message naming what is wrong. One function serves both the
   * control, which refuses to commit a value it rejects, and settings validity, which reports a
   * hand-edited one — a second copy of the rule would drift. Absent means no further rule.
   */
  validate?: (value: unknown) => string | null;
  /**
   * `array` of `text` only (074 FR-072c): the rule ONE entry must satisfy — `null` when acceptable, else a message
   * naming what is wrong. The list editor refuses to write an entry it rejects and shows the message beside it; the
   * read side drops such an entry. Absent means any text is an entry.
   */
  validateItem?: (item: string) => string | null;
  /**
   * The control sits on its own line under the description, the full width of the row, rather than
   * in the narrow column beside it (053 FR-014) — for a value too long to read in that column.
   */
  wide?: boolean;
}

export type MetadataRegistry = readonly FieldDescriptor[];

/** The empty value for a field, by control kind — what a **clear** writes (015, FR-016a). */
export function emptyValueFor(field: FieldDescriptor): unknown {
  // A map empties to an empty RECORD. Without this arm a clear writes `''` into a
  // Record<string, …>, the tolerant parser discards it as a non-record, and the clearability
  // audit — which asks whether the empty value SURVIVES a round-trip — never sees the damage
  // (016, F6).
  if (field.control === 'map') return {};
  // …and a `records` field empties to an empty ARRAY, for the same reason one control-kind over
  // (019, T036a): without this arm a clear writes `''` into an array-valued setting, the tolerant
  // parser coerces it straight back to the fallback `[]`, and `auditClearable` — which asks only
  // whether what comes back is empty — reports success while the document on disk is wrong. That
  // is the "declaration that is a lie" the audit exists to catch, sailing past the audit.
  return field.control === 'array' || field.control === 'multiselect' || field.control === 'records'
    ? []
    : '';
}

/** True when a field currently holds something a **clear** would remove (015, FR-016a). */
export function isEmptyValue(field: FieldDescriptor, value: unknown): boolean {
  if (field.control === 'map') {
    return !isPlainObject(value) || Object.keys(value).length === 0;
  }
  if (Array.isArray(value)) return value.length === 0;
  return value === '' || value === undefined || value === null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The keys of every field that **declares** itself clearable but whose empty value does not
 * survive a round-trip through the tolerant parser — i.e. every declaration that is a lie
 * (015, FR-016a).
 *
 * `roundTrip` empties the field, parses the document, and reads the field back. A field passes
 * when what comes back is still empty: that is what proves the app can actually live with the
 * value the clear affordance would write. A field whose parser quietly substitutes a default is
 * NOT clearable, however much its descriptor would like to be.
 */
export function auditClearable<T extends FieldDescriptor>(
  registry: readonly T[],
  roundTrip: (field: T) => unknown,
): string[] {
  return registry
    .filter((d) => d.clearable === true)
    .filter((d) => !isEmptyValue(d, roundTrip(d)))
    .map((d) => d.key);
}

/** True for values that terminate a dotted path: primitives, arrays, and null. */
function isLeaf(value: unknown): boolean {
  return (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  );
}

/**
 * Dotted leaf paths of a plain object. Arrays and primitives are leaves (not
 * descended into) — e.g. `explorer.excludeGlobs` and `terminals.flavours` are
 * single leaves, matching how the editors treat array-valued settings.
 */
export function leavesOf(obj: unknown, prefix = ''): string[] {
  if (isLeaf(obj)) return prefix ? [prefix] : [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (isLeaf(v)) out.push(path);
    else out.push(...leavesOf(v, path));
  }
  return out;
}

/**
 * Dotted leaf paths, where a key a descriptor DECLARES to be a `map` is ONE leaf (016, F5).
 *
 * `leavesOf` recurses into plain objects, so a non-empty keyed map explodes into one leaf per
 * ENTRY — and the completeness rule then demands an editor descriptor for every entry the user
 * happens to have. `editor.indentByLanguage` ships non-empty, so without this the build fails.
 *
 * Map-ness is DECLARED, never inferred from the value: a map that is empty today is still a map,
 * and an ordinary settings group that is currently one key deep is still a group.
 */
export function leavesOfDeclared(
  obj: unknown,
  registry: MetadataRegistry,
  prefix = '',
): string[] {
  const maps = new Set(registry.filter((d) => d.control === 'map').map((d) => d.key));
  const walk = (value: unknown, path: string): string[] => {
    if (path && maps.has(path)) return [path];
    if (isLeaf(value)) return path ? [path] : [];
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      walk(v, path ? `${path}.${k}` : k),
    );
  };
  return walk(obj, prefix);
}

/**
 * The stylable token paths of a theme — every leaf except the `name`
 * identifier (which names the theme rather than styling it).
 */
export function tokensOf(theme: unknown): string[] {
  return leavesOf(theme).filter((k) => k !== 'name');
}

/** Read the value at a dotted `key` path within a config object (undefined if absent). */
export function getAtPath(obj: unknown, key: string): unknown {
  let cur: unknown = obj;
  for (const seg of key.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/**
 * Immutably set the value at a dotted `key` path, returning a shallow-cloned copy
 * of `obj` along the path (siblings shared). Missing intermediate objects are
 * created. Used by the settings form to build the next document from one edit.
 */
export function setAtPath<T>(obj: T, key: string, value: unknown): T {
  const segs = key.split('.');
  const root: Record<string, unknown> = { ...(obj as Record<string, unknown>) };
  let cur = root;
  for (let i = 0; i < segs.length - 1; i += 1) {
    const seg = segs[i];
    const child = cur[seg];
    cur[seg] = child !== null && typeof child === 'object' && !Array.isArray(child)
      ? { ...(child as Record<string, unknown>) }
      : {};
    cur = cur[seg] as Record<string, unknown>;
  }
  cur[segs[segs.length - 1]] = value;
  return root as T;
}

/** Diagnostics for a registry against the set of keys it must cover. */
export interface RegistryAudit {
  /** keys with no descriptor. */
  missing: string[];
  /** descriptor keys that are not in the configurable-key set. */
  unknown: string[];
  /** descriptor keys that appear more than once. */
  duplicated: string[];
  /** descriptor keys with a `subsection` but no `subgroup` (054 FR-050a). */
  invalidNesting: string[];
}

/**
 * Compare a registry against the authoritative set of configurable keys. Pure;
 * returns the three defect classes so a completeness test can assert on them
 * (FR-047).
 */
export function auditRegistry(
  keys: readonly string[],
  registry: MetadataRegistry,
): RegistryAudit {
  const keySet = new Set(keys);
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  const unknown: string[] = [];
  const invalidNesting: string[] = [];
  for (const d of registry) {
    if (seen.has(d.key)) duplicated.add(d.key);
    seen.add(d.key);
    if (!keySet.has(d.key)) unknown.push(d.key);
    if (d.subsection !== undefined && d.subgroup === undefined) invalidNesting.push(d.key);
  }
  const missing = keys.filter((k) => !seen.has(k));
  return { missing, unknown, duplicated: [...duplicated], invalidNesting };
}

/**
 * Assert that every configurable key has exactly one descriptor and the
 * registry has no descriptor for an unknown key. Throws a diagnostic Error
 * otherwise (the FR-047/048 enforcement point).
 */
export function assertEveryKeyDescribed(
  keys: readonly string[],
  registry: MetadataRegistry,
): void {
  const { missing, unknown, duplicated, invalidNesting } = auditRegistry(keys, registry);
  const problems: string[] = [];
  if (invalidNesting.length) problems.push(`subsection without a subgroup for: ${invalidNesting.join(', ')}`);
  if (missing.length) problems.push(`missing descriptors for: ${missing.join(', ')}`);
  if (unknown.length) problems.push(`descriptors for unknown keys: ${unknown.join(', ')}`);
  if (duplicated.length) problems.push(`duplicate descriptors for: ${duplicated.join(', ')}`);
  if (problems.length) {
    throw new Error(`metadata registry incomplete — ${problems.join('; ')}`);
  }
}
