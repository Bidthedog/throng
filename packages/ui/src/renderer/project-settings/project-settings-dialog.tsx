import { useEffect, useRef, useState, type ReactElement } from 'react';
import { DESTRUCTIVE_ATTR } from '../common/destructive.js';
import { htmlSafeSourcesFrom, isExcluded, normaliseSafeSource, parseExcludeBox, safeSourceFault } from '@throng/core';

import { IconButton } from '../common/icon-button.js';
import { Modal } from '../common/modal.js';
import { helpFor } from '../help/modal-help-sections.js';
import { useAppSettings } from '../config/config-store.js';
import { useProjects } from '../state/projects-store.js';
import './project-settings.css';

/**
 * The project settings dialog (018 / US8, FR-041 … FR-047a; 060 #532 FR-035 / FR-036).
 *
 * "Hide in this project" was a ONE-WAY DOOR. The path went into the project's `hiddenPaths` and the
 * only way back out was to hand-edit the database — the feature had no inverse, and no surface that
 * even listed what a project was hiding. This is that surface.
 *
 * Three sections, each drawn by {@link ListSection}: the File Explorer's hidden list (`hiddenPaths`),
 * Find & Replace's (`searchExcludeGlobs`) and the safe HTML preview sources (`htmlSafeSources`, 074
 * FR-072a). Each is a heading with its add and Preferences buttons, an add form the add button opens,
 * the list in its OWN bordered scroll container, and the global list that also applies. A rule
 * separates the sections.
 *
 * The two hidden lists take the same glob syntax (#827): an entry is a glob, a path chosen from a menu
 * is stored escaped, and both add forms parse with `parseExcludeBox`.
 *
 * Every write REPLACES the stored list (`setHidden`, `setSearchExcludes`, `setHtmlSafeSources`), so
 * adding is the list plus one and removing is a filter over what the renderer is already holding.
 *
 * NOTE ON SCOPE (FR-045): these are PROJECT settings, and they deliberately do not go anywhere near the
 * Preferences window's settings registry — which is user-scoped, audited for completeness, and wired to
 * feature 015's reset/revert machinery. Introducing a scope concept into that registry to house two
 * project-scoped keys would cost far more than the dialog it saved.
 */

/** Test ids and words that differ between the three sections. */
interface SectionIds {
  /** `data-testid` of the section. */
  section: string;
  list: string;
  empty: string;
  addToggle: string;
  addInput: string;
  addButton: string;
  notice: string;
  prefs: string;
  globals: string;
  /** Prefix of each row's remove button test id; the entry follows. */
  remove: string;
}

/**
 * The add form a section's add button opens: a field and a submit button, `Enter` adding and `Escape`
 * closing it (without closing the dialog). It draws the accent border only when the keyboard opened it, to show
 * where focus went; opened by a click, the field under the pointer needs no marking.
 *
 * `onAdd` answers whether the text was taken. A refusal keeps the text so it can be corrected; an
 * acceptance, or a no-op such as a duplicate, empties the field and leaves it open for the next one.
 */
function AddForm({
  ids,
  placeholder,
  label,
  addTitle,
  onAdd,
  onEdit,
  onClose,
  byKeyboard,
}: {
  ids: SectionIds;
  placeholder: string;
  label: string;
  addTitle: string;
  onAdd: (text: string) => boolean;
  onEdit: () => void;
  onClose: () => void;
  byKeyboard: boolean;
}): ReactElement {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = (): void => {
    if (text.trim() === '') return;
    if (onAdd(text)) setText('');
  };
  return (
    <div className={`project-settings__add${byKeyboard ? ' project-settings__add--keyboard' : ''}`}>
      <input
        ref={input}
        type="text"
        className="field project-settings__add-input"
        data-testid={ids.addInput}
        value={text}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value);
          onEdit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // The form closes; the dialog stays.
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          if (e.key !== 'Enter') return;
          e.preventDefault();
          submit();
        }}
      />
      <IconButton
        token="send"
        className="icon-button project-settings__add-button"
        testId={ids.addButton}
        title={addTitle}
        onClick={submit}
      />
    </div>
  );
}

/**
 * One section: `<title> [+] [cog]`, the add form while open, the list (bordered, scrolling on its own,
 * possibly empty) with a remove button per row, then the global list that also applies.
 */
function ListSection({
  title,
  ids,
  entries,
  rowClass,
  rowNote,
  removeTitle,
  onRemove,
  add,
  notice,
  prefsTitle,
  onPrefs,
  globalsLabel,
  globals,
}: {
  title: string;
  ids: SectionIds;
  entries: readonly string[];
  rowClass: string;
  /** A row's extra state: a class to add and a hover title saying why. */
  rowNote?: (entry: string) => { className: string; title: string } | null;
  removeTitle: (entry: string) => string;
  onRemove: (entry: string) => void;
  add: { placeholder: string; label: string; title: string; onAdd: (text: string) => boolean; onEdit: () => void };
  notice: string | null;
  prefsTitle: string;
  onPrefs: () => void;
  globalsLabel: string;
  globals: readonly string[];
}): ReactElement {
  // How the add form was opened, or null while it is closed.
  const [adding, setAdding] = useState<'pointer' | 'keyboard' | null>(null);
  return (
    <section className="project-settings__group" data-testid={ids.section}>
      <div className="project-settings__section-head">
        <h4 className="section-heading project-settings__section">{title}</h4>
        <IconButton
          token="add"
          className="icon-button project-settings__add-toggle"
          testId={ids.addToggle}
          title={add.title}
          ariaPressed={adding !== null}
          // A click the keyboard raised (Enter or Space on the button) carries no click count.
          onClick={(event) => setAdding((open) => (open !== null ? null : event.detail === 0 ? 'keyboard' : 'pointer'))}
        />
        <IconButton
          token="settings"
          className="icon-button project-settings__prefs"
          testId={ids.prefs}
          title={prefsTitle}
          onClick={onPrefs}
        />
      </div>
      {adding !== null ? (
        <AddForm
          ids={ids}
          placeholder={add.placeholder}
          label={add.label}
          addTitle={add.title}
          onAdd={add.onAdd}
          onEdit={add.onEdit}
          onClose={() => setAdding(null)}
          byKeyboard={adding === 'keyboard'}
        />
      ) : null}
      {notice !== null ? (
        <p className="project-settings__notice" data-testid={ids.notice} role="status">
          {notice}
        </p>
      ) : null}
      <ul className="project-settings__list" data-testid={ids.list} aria-label={title}>
        {entries.length === 0 ? (
          <li className="project-settings__empty" data-testid={ids.empty}>
            None
          </li>
        ) : (
          entries.map((entry) => {
            const note = rowNote?.(entry) ?? null;
            return (
              <li key={entry} className={`${rowClass}${note ? ` ${note.className}` : ''}`}>
                <span className="hidden-path__path" title={note?.title}>
                  {entry}
                </span>
                {/* 083 FR-031 — removes the entry: the danger hover. */}
                <IconButton
                  token="destroy"
                  dataAttrs={DESTRUCTIVE_ATTR}
                  className="icon-button hidden-path__remove"
                  testId={`${ids.remove}${entry}`}
                  title={removeTitle(entry)}
                  onClick={() => onRemove(entry)}
                />
              </li>
            );
          })
        )}
      </ul>
      <div className="project-settings__globals" data-testid={ids.globals}>
        <p className="project-settings__globals-desc">{globalsLabel}</p>
        <p className="project-settings__globs">{globals.join(', ') || 'none'}</p>
      </div>
    </section>
  );
}

export function ProjectSettingsDialog({ onClose }: { onClose: () => void }): ReactElement | null {
  const { activeProject, setProjectHidden, setSearchExcludes, setHtmlSafeSources } = useProjects();
  const settings = useAppSettings();
  const globs = settings.explorer.excludeGlobs;
  const searchGlobs = settings.search.inFiles.excludeGlobs;
  const globalSources = htmlSafeSourcesFrom(settings.editor.previews);
  // One notice per add form, saying what is wrong with what was typed (CLAUDE.md: one condition, one notice).
  const [hiddenInvalid, setHiddenInvalid] = useState<string[]>([]);
  const [searchInvalid, setSearchInvalid] = useState<string[]>([]);
  const [sourceProblem, setSourceProblem] = useState<string | null>(null);
  // FR-046 — the project can be deleted, or switched away from, while this is open. A dialog that
  // carried on editing a project that no longer exists would write to a dead id; one that kept
  // rendering the previous project's paths would be lying about whose settings are on screen.
  const projectId = activeProject?.id ?? null;
  useEffect(() => {
    if (projectId === null) onClose();
  }, [projectId, onClose]);

  if (!activeProject) return null;

  const hidden = activeProject.hiddenPaths;
  const searchHidden = activeProject.searchExcludeGlobs ?? [];
  const projectSources = activeProject.htmlSafeSources ?? [];

  /**
   * Both hidden lists add the same way (#827): the text is parsed as `;`-separated globs, nothing is
   * written behind an entry that does not compile, and an entry already listed is not added twice.
   */
  const addGlobs =
    (existing: readonly string[], setInvalid: (invalid: string[]) => void, write: (next: string[]) => void) =>
    (text: string): boolean => {
      const parsed = parseExcludeBox(text);
      if (parsed.invalid.length > 0) {
        setInvalid(parsed.invalid);
        return false;
      }
      setInvalid([]);
      const fresh = parsed.globs.filter((g, i) => !existing.includes(g) && parsed.globs.indexOf(g) === i);
      if (fresh.length > 0) write([...existing, ...fresh]);
      return true;
    };

  /*
   * 060 FR-044 — each section's way to its GLOBAL list. 069 FR-053 (#638): Preferences opens at that very
   * setting, its section unfolded and the setting scrolled into view.
   */
  const editGlobalList = (
    key: 'explorer.excludeGlobs' | 'search.inFiles.excludeGlobs' | 'editor.previews.providers.html.safeSources',
  ): void => {
    onClose();
    window.throng?.openPreferences?.('settings', key);
  };

  /** 074 FR-072a — what is wrong with an entry that is not a source, in the user's words. */
  const addSource = (text: string): boolean => {
    const source = normaliseSafeSource(text);
    if (source === null) {
      setSourceProblem(safeSourceFault(text));
      return false;
    }
    setSourceProblem(null);
    if (!projectSources.includes(source)) void setHtmlSafeSources(activeProject.id, [...projectSources, source]);
    return true;
  };

  const invalidNotice = (invalid: readonly string[]): string | null =>
    invalid.length > 0 ? `Not a valid pattern: ${invalid.join(', ')}` : null;

  const globPlaceholder = 'Glob or path, e.g. **/fixtures';

  return (
    // The shared app modal (#732): same modality as the confirmation dialog, Tab stays in it, and Escape, the ✕ in
    // the title row (060 FR-044) or a press on the scrim closes it. FR-042 — the title NAMES the project: with several
    // projects open and one dialog, "which project's settings am I looking at?" must never be a matter of inference.
    <Modal
      scope="app"
      title={`${activeProject.name} — project settings`}
      onDismiss={onClose}
      closeTitle="Close project settings"
      closeTestId="project-settings-close"
      testId="project-settings-dialog"
      help={helpFor('projectSettings', 'Project settings')}
      overlayTestId="project-settings-overlay"
      className="modal project-settings"
    >
      {/* FR-036 — the sections share what is left of the viewport and each list scrolls inside its
          own box, so neither section pushes the other, or Close, out of reach. */}
      <div className="project-settings__sections">
        <ListSection
          title="Hidden in File Explorer"
          ids={{
            section: 'project-settings-explorer',
            list: 'project-settings-list',
            empty: 'project-settings-empty',
            addToggle: 'hidden-path-add-toggle',
            addInput: 'hidden-path-add-input',
            addButton: 'hidden-path-add',
            notice: 'hidden-path-notice',
            prefs: 'project-settings-explorer-prefs',
            globals: 'project-settings-globals',
            remove: 'hidden-path-remove-',
          }}
          entries={hidden}
          rowClass="hidden-path"
          // FR-047a — an entry a global glob ALSO matches: removing it here will not bring the file back.
          rowNote={(entry) =>
            isExcluded(entry, globs)
              ? { className: 'hidden-path--also-excluded', title: 'Also matched by a global exclusion' }
              : null
          }
          removeTitle={(entry) => `Stop hiding ${entry}`}
          onRemove={(entry) =>
            void setProjectHidden(
              activeProject.id,
              hidden.filter((p) => p !== entry),
            )
          }
          add={{
            placeholder: globPlaceholder,
            label: 'Pattern to hide in the File Explorer',
            title: 'Hide a pattern in the File Explorer',
            onAdd: addGlobs(hidden, setHiddenInvalid, (next) => void setProjectHidden(activeProject.id, next)),
            onEdit: () => setHiddenInvalid([]),
          }}
          notice={invalidNotice(hiddenInvalid)}
          prefsTitle="Edit the File Explorer’s excluded globs in Preferences"
          onPrefs={() => editGlobalList('explorer.excludeGlobs')}
          globalsLabel="Global exclusions:"
          globals={globs}
        />

        <hr className="project-settings__rule" />

        <ListSection
          title="Hidden to Find & Replace"
          ids={{
            section: 'project-settings-search',
            list: 'project-settings-search-list',
            empty: 'project-settings-search-empty',
            addToggle: 'search-exclude-add-toggle',
            addInput: 'search-exclude-add-input',
            addButton: 'search-exclude-add',
            notice: 'search-exclude-notice',
            prefs: 'project-settings-search-prefs',
            globals: 'project-settings-search-globals',
            remove: 'search-exclude-remove-',
          }}
          entries={searchHidden}
          rowClass="search-exclude"
          removeTitle={(entry) => `Stop hiding ${entry} from Find in Files`}
          onRemove={(entry) =>
            void setSearchExcludes(
              activeProject.id,
              searchHidden.filter((g) => g !== entry),
            )
          }
          add={{
            placeholder: globPlaceholder,
            label: 'Pattern to hide from Find in Files',
            title: 'Hide a pattern from Find in Files',
            onAdd: addGlobs(searchHidden, setSearchInvalid, (next) => void setSearchExcludes(activeProject.id, next)),
            onEdit: () => setSearchInvalid([]),
          }}
          notice={invalidNotice(searchInvalid)}
          prefsTitle="Edit the search exclusion list in Preferences"
          onPrefs={() => editGlobalList('search.inFiles.excludeGlobs')}
          globalsLabel="Global exclusions:"
          globals={searchGlobs}
        />

        <hr className="project-settings__rule" />

        <ListSection
          title="Safe HTML preview sources"
          ids={{
            section: 'project-settings-html',
            list: 'project-settings-html-list',
            empty: 'project-settings-html-empty',
            addToggle: 'html-source-add-toggle',
            addInput: 'html-source-add-input',
            addButton: 'html-source-add',
            notice: 'html-source-notice',
            prefs: 'project-settings-html-prefs',
            globals: 'project-settings-html-globals',
            remove: 'html-source-remove-',
          }}
          entries={projectSources}
          rowClass="search-exclude"
          removeTitle={(source) => `Stop allowing HTML previews to load from ${source}`}
          onRemove={(source) =>
            void setHtmlSafeSources(
              activeProject.id,
              projectSources.filter((s) => s !== source),
            )
          }
          add={{
            placeholder: 'https address, e.g. https://cdn.example.com',
            label: 'Source an HTML preview may load from',
            title: 'Allow HTML previews to load from a source',
            onAdd: addSource,
            onEdit: () => setSourceProblem(null),
          }}
          notice={sourceProblem}
          prefsTitle="Edit the global safe preview sources in Preferences"
          onPrefs={() => editGlobalList('editor.previews.providers.html.safeSources')}
          globalsLabel="Global sources:"
          globals={globalSources}
        />
      </div>
    </Modal>
  );
}
