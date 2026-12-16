import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  COMMAND_SCOPES,
  KEYBINDINGS_METADATA,
  applyRemove,
  bindingDiffersFromEntry,
  buildShippedDefaults,
  chordLabel,
  descriptorsForThisPlatform,
  filterFields,
  isBindingOverridden,
  keyBindingHelpUrl,
  scopeNames,
  type ActionId,
  type FieldDescriptor,
} from '@throng/core';
import { useKeybindings } from '../config/config-store.js';
import { useContextMenu } from '../context-menu-provider.js';
import { debounce, reloadConfig, setBinding } from '../config/write-config.js';
import { bindingEditsHeld, holdBindingEdits } from './binding-reset-gate.js';
import { IconButton } from '../common/icon-button.js';
import { HelpLink, helpUrlOrNone } from '../common/help-link.js';
import { effectiveHelpBase } from '../help/help-opener.js';
import { useResetNotice } from './reset-notice.js';
import { useOnEntry } from './on-entry.js';
import { RowActions } from './row-actions.js';
import { CaptureModal } from './capture-modal.js';
import { foldKey, groupDescriptors } from './group-descriptors.js';
import { useRevealRow, type RevealRequest } from './use-reveal-row.js';
import { groupHelpUrl } from '../help/preferences-help.js';
import { Subsection } from './subsection.js';
import { FoldAllButtons, FoldHeading } from './fold-heading.js';
import { useTabFolding } from './use-preference-folds.js';

/**
 * The Key Bindings tab (feature 007, US3 + H2 — FR-030/031/033b). A grouped list
 * of bindings from {@link KEYBINDINGS_METADATA}, each row showing the action's
 * label, description, and current chord(s) as **deletable pills**. Double-clicking
 * a row opens the capture modal (FR-031) which ADDS a chord (FR-033); each pill's
 * remove control — and a right-click context menu — removes just that chord (FR-033b).
 * All changes write keybindings.json via the immediate-apply path.
 *
 * Feature 015 adds the per-action **reset** affordance (FR-001/FR-004a): it appears on a
 * row only while that action's chord SET differs from the shipped one, so it doubles as
 * the row's "modified" cue, and clicking it restores the FULL shipped chord set through
 * feature 010's reset API — immediately, with no confirmation (a single binding is a low
 * blast radius and instantly re-editable). Alongside it sit **revert** (back to the chords this
 * window opened with) and **clear** (unbind the action entirely) — FR-016.
 *
 * FR-017 adds the typeahead the Settings tab has always had. With ~50 actions the list cannot be
 * scanned, and the filter behind it is the SAME `filterFields` the Settings tab uses: it is
 * generic over how a field's value is fetched, so handing it an action's chord array makes the
 * chords searchable too — find a binding by what it is bound TO, not just by its name.
 */
/** The shipped record is frozen and pure — build it once for the overridden-test. */
const SHIPPED = buildShippedDefaults();

/** How long the typeahead waits after the last keystroke before filtering. */
const SEARCH_DEBOUNCE_MS = 150;

/*
 * 018 / FR-013 — the chord's right-click menu is REBUILT ON THE SHARED MENU.
 *
 * It used to be a bespoke re-implementation: its own markup, its own click-away and Escape
 * listeners, a raw left/top with NO edge flip (right-click a chord near the bottom of the window and
 * the menu ran off the screen), no icon on its item, and no participation in the single-menu-open
 * invariant.
 *
 * It also had ZERO end-to-end coverage — the only menu in the application with none. FR-019 makes
 * that an explicit obligation of this feature, and it is covered now.
 */

export function KeybindingsTab({
  searchDebounceMs = SEARCH_DEBOUNCE_MS,
  focusSection,
}: {
  searchDebounceMs?: number;
  /** 080 FR-064 — a binding (by action id) or a group to unfold and scroll to. */
  focusSection?: RevealRequest;
} = {}): ReactElement {
  const keybindings = useKeybindings();
  const entry = useOnEntry().keybindings;
  const { report } = useResetNotice();
  const [capturing, setCapturing] = useState<{ action: ActionId; label: string } | null>(null);
  const { openMenu } = useContextMenu();

  // `query` drives the input (instant); `applied` drives the filter (debounced) — the same
  // split the Settings tab uses, so typing is never blocked by the filter.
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
    applySearch.cancel(); // the clear is immediate, never debounced
    setQuery('');
    setApplied('');
  };

  // The commands this platform has: one that means nothing here is hidden, as a setting is (062; 070 FR-024a). Read
  // at render, not import, because the renderer configures its host traits after its modules load.
  const platformKeybindings = useMemo(() => descriptorsForThisPlatform(KEYBINDINGS_METADATA), []);
  const matches = useMemo(
    // The chords ARE the value here, so they land in the haystack: searching "ctrl+shift+p"
    // finds the action bound to it.
    () =>
      filterFields(applied, platformKeybindings, (d) => {
        const chords = keybindings.bindings[d.key] ?? [];
        // The stored token and the label the row shows (Cmd+S on macOS, 070 FR-029) both find it.
        return [...chords, ...chords.map((c) => chordLabel(c))];
      }),
    [applied, keybindings, platformKeybindings],
  );
  // 056 — the same fold wiring the Settings tab uses (FR-013), in this tab's own namespace (FR-010). The
  // unfiltered grouping is reused as the shown one while no query is applied.
  const allGroups = useMemo(() => groupDescriptors(platformKeybindings), [platformKeybindings]);
  const groups = useMemo(
    () => (applied.trim() === '' ? allGroups : groupDescriptors(matches)),
    [applied, allGroups, matches],
  );
  const { folds, countOf } = useTabFolding('keybindings', query, applied, allGroups, groups);
  useRevealRow(focusSection, platformKeybindings, allGroups, folds, {
    row: (key) => `binding-${key}`,
    group: (group) => `keybindings-group-${group}`,
  });

  /**
   * Send the actions `next` changes, and ONLY those, one patch each (082 FR-136).
   *
   * `next` is the whole map the tab or the capture modal built from the copy this window is showing. Writing it as
   * a document would put that copy's chords back for every action the user did not touch, undoing whatever main
   * changed since the tab last refreshed (a Reset it carried out in the background, a hand edit). Main applies each
   * patch to the document as it stands on disk.
   */
  const writeBindings = (next: Record<string, string[]>): void => {
    for (const [action, chords] of Object.entries(next)) {
      // A Reset of this action (or of every binding) is still on its way to the screen: no edit to it yet (FR-137).
      if (bindingEditsHeld(action)) continue;
      const held = keybindings.bindings[action];
      if (held !== undefined && held.length === chords.length && held.every((c, i) => c === chords[i])) continue;
      void setBinding(action, chords);
    }
  };

  /** Run a Reset in main, then show what it left before the tab takes another edit. */
  const resetThenReload = async <T,>(action: string, run: () => Promise<T> | undefined): Promise<T | undefined> => {
    const release = holdBindingEdits(action);
    try {
      return await Promise.resolve(run());
    } finally {
      try {
        await reloadConfig();
      } finally {
        release();
      }
    }
  };

  const applyBindings = (next: Record<string, string[]>): void => {
    writeBindings(next);
    setCapturing(null);
  };

  const removeChord = (action: ActionId, token: string): void => {
    writeBindings(applyRemove(keybindings.bindings, action, token));
  };

  /** Open the chord's menu on the SHARED menu — flip/clamp, Escape, click-away and the one-menu
   *  invariant all come from there, and none of them existed here before. */
  const openChordMenu = (e: React.MouseEvent, action: ActionId, token: string): void => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(
      e.clientX,
      e.clientY,
      [
        {
          label: `Remove “${chordLabel(token)}”`,
          icon: 'destroy',
          // 033 US5 (FR-052, T066): exempt from GROUPING while it holds one item — one section has
          // no boundary, so there is nothing to draw — but not exempt from FR-049. The section is
          // declared here so a second item added later lands somewhere deliberate.
          section: 'destroy',
          testId: 'binding-context-remove',
          onClick: () => removeChord(action, token),
        },
      ],
      { testId: 'binding-context-menu' },
    );
  };

  return (
    <div className="keybindings-tab" data-testid="keybindings-tab">
      <div className="settings-search">
        <div className="settings-search__field">
          <input
            type="text"
            className="settings-search__input"
            data-testid="keybindings-search"
            placeholder="Search key bindings…"
            aria-label="Search key bindings"
            value={query}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {query ? (
            <IconButton
              token="dismiss"
              className="settings-search__clear"
              testId="keybindings-search-clear"
              title="Clear search"
              onClick={clearSearch}
            />
          ) : null}
        </div>
        {/* 056 FR-011b — beside the search box, disabled while it has text. */}
        <FoldAllButtons
          tab="keybindings"
          onExpandAll={folds.expandAll}
          onCollapseAll={folds.collapseAll}
          disabled={folds.searching}
        />
      </div>

      {groups.length === 0 ? (
        <p className="settings-search__empty" data-testid="keybindings-search-empty">
          No key bindings match “{query}”.
        </p>
      ) : null}

      {groups.map(({ group, items, subgroups }) => (
        <section className="settings-group" key={group} data-testid={`keybindings-group-${group}`}>
          {/* 056 FR-001 — the group heading folds, through the one shared `FoldHeading` (FR-013). */}
          <FoldHeading
            level={3}
            testId={`keybindings-group-${group}`}
            name={group}
            titleClassName="settings-group__title"
            helpUrl={groupHelpUrl('keybindings', group)}
            folded={folds.isFolded(foldKey(group))}
            onToggle={() => folds.toggle(foldKey(group))}
            {...countOf(foldKey(group))}
          >
            {/* 040 FR-036 — this registry declares NO subgroups today, and the rendering is here
                anyway. `subgroup` is a field on the one `FieldDescriptor` all three tabs read; a tab
                that ignored it would render the first descriptor to carry one silently flat, in one
                tab out of three, with nothing to say so. FR-036b: the ungrouped bindings first. */}
            {items.map(row)}
            {/* Shared markup, this tab's OWN id prefix — matching `keybindings-group-${group}`. */}
            {subgroups.map(({ subgroup, items: subItems, subsections }) => (
              <Subsection
                key={subgroup}
                testIdPrefix="keybindings-subgroup"
                group={group}
                helpUrl={groupHelpUrl('keybindings', group)}
                subgroup={subgroup}
                folded={folds.isFolded(foldKey(group, subgroup))}
                onToggle={() => folds.toggle(foldKey(group, subgroup))}
                count={countOf(foldKey(group, subgroup))}
              >
                {subItems.map(row)}
                {/* 054 FR-050a — every tab renders the third level, for the same reason as the second. */}
                {subsections.map(({ subsection, items: sectionItems }) => (
                  <Subsection
                    key={subsection}
                    testIdPrefix="keybindings-subsection"
                    group={group}
                    helpUrl={groupHelpUrl('keybindings', group)}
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

      {capturing ? (
        <CaptureModal
          action={capturing.action}
          label={capturing.label}
          bindings={keybindings.bindings}
          onApply={applyBindings}
          onClose={() => setCapturing(null)}
        />
      ) : null}
    </div>
  );

  /** One binding row, rendered from the group and from each subsection (040 FR-036a/b). Hoisted
   *  below the `return` so the row's body is unchanged and the diff is the grouping alone. */
  function row(d: FieldDescriptor): ReactElement {
            const action = d.key as ActionId;
            const chords = keybindings.bindings[d.key] ?? [];
            return (
              <div
                className="settings-row keybinding-row"
                key={d.key}
                data-testid={`binding-${d.key}`}
                onDoubleClick={() => setCapturing({ action, label: d.label })}
                title="Double-click to add a binding"
              >
                <div className="settings-row__meta">
                  {/* 080 FR-028 — the (?) beside the command's title, in the label line. */}
                  <div className="settings-row__title">
                  <label className="settings-row__label">
                    {d.label}
                    {/**
                     * WHERE this command's chord is live (016, FR-017b0).
                     *
                     * This is the only thing that explains why `Ctrl+X` appears twice in this list
                     * without being a mistake: one cuts a LINE in an editor, the other cuts a FILE
                     * in the tree, and they can never both fire. Without it a user sees a duplicate,
                     * concludes something is broken, and "fixes" it by rebinding one of the two —
                     * breaking something that worked perfectly.
                     */}
                    <span className="keybinding-scopes" data-testid={`binding-${d.key}-scope`}>
                      {scopeNames(COMMAND_SCOPES[action]).map((scope) => (
                        <span className="keybinding-scope" key={scope}>
                          {scope}
                        </span>
                      ))}
                    </span>
                  </label>
                  <HelpLink
                    url={helpUrlOrNone(() => keyBindingHelpUrl(d.key, effectiveHelpBase()))}
                    label={d.label}
                    testId={`help-link-binding-${d.key}`}
                  />
                  </div>
                  <p className="settings-row__desc">{d.description}</p>
                </div>
                <div className="settings-row__control">
                  <span className="keybinding-chord" data-testid={`binding-${d.key}-chord`}>
                    {chords.length ? (
                      chords.map((c, i) => (
                        // ONE box per binding, holding the chord AND its remove control. It used
                        // to be a box inside a box — a <kbd> border nested in a pill border — so
                        // three chords read as six objects (FR-019a). The pills wrap, because the
                        // preferences window is resizable down to a small size and an unwrapping
                        // row squashes its chords into illegibility (FR-019).
                        <span
                          className="kb-pill"
                          key={c}
                          data-testid={`binding-${d.key}-pill-${i}`}
                          onContextMenu={(e) => openChordMenu(e, action, c)}
                        >
                          {/* Cmd and Option on macOS (070 FR-029); the stored token is untouched. */}
                          <span className="kb-pill__chord">{chordLabel(c)}</span>
                          <IconButton
                            token="destroy"
                            className="kb-pill__x"
                            testId={`binding-${d.key}-remove-${i}`}
                            title={`Remove ${chordLabel(c)}`}
                            onClick={() => removeChord(action, c)}
                          />
                        </span>
                      ))
                    ) : (
                      <em className="keybinding-chord__unbound">unbound</em>
                    )}
                  </span>
                  {/* The keyboard's route to a new chord; a double-click on the row is the pointer's. */}
                  <IconButton
                    token="add"
                    className="settings-row__action keybinding-add"
                    testId={`binding-${d.key}-add`}
                    title={`Add a binding for ${d.label}`}
                    onClick={() => setCapturing({ action, label: d.label })}
                  />
                </div>
                <RowActions
                  kind="binding"
                  itemKey={d.key}
                  label={d.label}
                  overridden={isBindingOverridden(keybindings, d.key, SHIPPED)}
                  changed={bindingDiffersFromEntry(keybindings, entry, d.key)}
                  // Every action is clearable — unbound is a valid state for ALL of them, so
                  // unlike a setting this needs no declaration (FR-016). The only thing that
                  // disables the affordance is the action already being unbound.
                  clearable={chords.length > 0}
                  onReset={() => {
                    // See settings-tab: neither a missing bridge nor a throw may be silent.
                    void resetThenReload(d.key, () => window.throng?.config?.resetBinding?.(d.key)).then(
                      (r) => report(`Resetting ${d.label}`, r),
                      () => report(`Resetting ${d.label}`, undefined),
                    );
                  }}
                  onRevert={() =>
                    writeBindings({ ...keybindings.bindings, [d.key]: entry.bindings[d.key] ?? [] })
                  }
                  onClear={() => writeBindings({ ...keybindings.bindings, [d.key]: [] })}
                />
              </div>
            );
  }
}
