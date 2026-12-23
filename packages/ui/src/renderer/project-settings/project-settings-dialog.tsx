import { useEffect, useRef, useState, type ReactElement } from 'react';
import { DESTRUCTIVE_ATTR } from '../common/destructive.js';
import { htmlSafeSourcesFrom, isExcluded, normaliseSafeSource, parseExcludeBox, safeSourceFault } from '@throng/core';

import { IconButton } from '../common/icon-button.js';
import { Modal } from '../common/modal.js';
import { helpFor } from '../help/modal-help-sections.js';
import { useAppSettings } from '../config/config-store.js';
import { useProjects } from '../state/projects-store.js';
import './project-settings.css';
import { NEEDS_DAEMON, refuseWhileDaemonDown } from '../common/daemon-link.js';

/**
 * The project settings dialog (018 / US8, FR-041 … FR-047a; 060 #532 FR-035 / FR-036).
 *
 * "Hide in this project" was a ONE-WAY DOOR. The path went into the project's `hiddenPaths` and the
 * only way back out was to hand-edit the database — the feature had no inverse, and no surface that
 * even listed what a project was hiding. This is that surface.
 *
 * Three sections, each drawn by {@link ListSection}: the File Explorer's hidden list (`hiddenPaths`),
 * Find & Replace's (`searchExcludeGlobs`) and the safe HTML preview sources (`htmlSafeSources`, 074
 * FR-072a). Each is a heading with its add and Preferences buttons, the list in its OWN bordered scroll
 * container, whose rows edit in place, and the global list that also applies. A rule separates the sections.
 *
 * The two hidden lists take the same glob syntax (#827): an entry is a glob, a path chosen from a menu
 * is stored escaped, and both parse what is typed with `parseExcludeBox`.
 *
 * Every write REPLACES the stored list (`setHidden`, `setSearchExcludes`, `setHtmlSafeSources`), so
 * adding is the list plus one, editing replaces an entry in its place, and removing is a filter over what the
 * renderer is already holding.
 *
 * NOTE ON SCOPE (FR-045): these are PROJECT settings, and they deliberately do not go anywhere near the
 * Preferences window's settings registry — which is user-scoped, audited for completeness, and wired to
 * feature 015's reset/revert machinery. Introducing a scope concept into that registry to house two
 * project-scoped keys would cost far more than the dialog it saved.
 */

/** Test ids that differ between the three sections. */
interface SectionIds {
  /** `data-testid` of the section. */
  section: string;
  list: string;
  empty: string;
  /** The add button in the heading. */
  addToggle: string;
  /** The new row's field, its confirm and its cancel. */
  addInput: string;
  addButton: string;
  addCancel: string;
  notice: string;
  prefs: string;
  globals: string;
  /** Prefixes of each row's edit and remove buttons; the entry follows. */
  edit: string;
  remove: string;
  /** The field, confirm and cancel of a row being edited. */
  editInput: string;
  editConfirm: string;
  editCancel: string;
}

/** A taken entry: the list written, and the write on its way. */
type Saved = { next: readonly string[]; written: Promise<unknown> };

/** What a section's editor row is doing: adding a new entry, or editing the entry at `index`. */
type Editing = { kind: 'new' } | { kind: 'edit'; index: number };

/**
 * The row a section edits in: a field in the row's own place, then confirm and cancel where the row's edit and remove
 * buttons sit, so confirming swaps it for the entry with nothing moving. `Enter` confirms and `Escape` cancels
 * (without closing the dialog).
 *
 * `onSave` answers whether the text was taken; a refusal keeps the row open with the text, to be corrected. The field
 * draws the accent border only when the keyboard opened it: opened by a click, the field under the pointer needs no
 * marking.
 */
function EditorRow({
  rowClass,
  initial,
  inputTestId,
  confirmTestId,
  cancelTestId,
  placeholder,
  label,
  confirmTitle,
  byKeyboard,
  onSave,
  onEdit,
  onClose,
}: {
  rowClass: string;
  initial: string;
  inputTestId: string;
  confirmTestId: string;
  cancelTestId: string;
  placeholder: string;
  label: string;
  confirmTitle: string;
  byKeyboard: boolean;
  onSave: (text: string) => boolean;
  onEdit: () => void;
  onClose: () => void;
}): ReactElement {
  const [text, setText] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const confirm = (): void => {
    if (text.trim() === '' || refuseWhileDaemonDown()) return;
    if (onSave(text)) onClose();
  };
  return (
    <li className={`${rowClass} project-settings__editing`}>
      <input
        ref={input}
        type="text"
        className={`field project-settings__entry-input${byKeyboard ? '' : ' project-settings__entry-input--quiet'}`}
        data-testid={inputTestId}
        value={text}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value);
          onEdit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // The row closes; the dialog stays.
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          if (e.key !== 'Enter') return;
          e.preventDefault();
          confirm();
        }}
      />
      <IconButton token="send" className="icon-button project-settings__confirm" testId={confirmTestId} dataAttrs={NEEDS_DAEMON} title={confirmTitle} onClick={confirm} />
      <IconButton token="dismiss" className="icon-button project-settings__cancel" testId={cancelTestId} title="Cancel" onClick={onClose} />
    </li>
  );
}

/**
 * One section: `<title> [+] [cog]`, the list (bordered, scrolling on its own, possibly empty) with an edit and a remove
 * button per row, then the global list that also applies. The add button opens a new row at the end of the list; the
 * edit button turns its row into a field in place.
 */
function ListSection({
  title,
  ids,
  entries,
  rowClass,
  rowNote,
  editTitle,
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
  editTitle: (entry: string) => string;
  removeTitle: (entry: string) => string;
  onRemove: (entry: string) => void;
  add: {
    placeholder: string;
    label: string;
    title: string;
    /**
     * Saves `text` as a new entry, or in place of `replacing`. `null` refuses it; otherwise the list it wrote and the
     * write, which settles once the store holds the list or the write has failed.
     */
    onSave: (text: string, replacing: string | null) => Saved | null;
    onEdit: () => void;
  };
  notice: string | null;
  prefsTitle: string;
  onPrefs: () => void;
  globalsLabel: string;
  globals: readonly string[];
}): ReactElement {
  const [editing, setEditing] = useState<Editing | null>(null);
  /*
   * The list just written, drawn until the write settles. The store has the list only once main answers, and drawing
   * `entries` meanwhile dropped the confirmed row for that moment: the list shrank by a row and grew back (#827).
   * A failed write settles too, and the stored list comes back.
   */
  const [written, setWritten] = useState<readonly string[] | null>(null);
  const shown = written ?? entries;
  const save = (text: string, replacing: string | null): boolean => {
    const saved = add.onSave(text, replacing);
    if (saved === null) return false;
    setWritten(saved.next);
    const settle = (): void => setWritten((cur) => (cur === saved.next ? null : cur));
    saved.written.then(settle, settle);
    return true;
  };
  // Whether the keyboard opened the editor row (Enter or Space raises a click with no click count).
  const [byKeyboard, setByKeyboard] = useState(false);
  // Where focus goes once the editor row closes: the add button, or the edit button of the row at an index.
  const [returnFocus, setReturnFocus] = useState<'add' | number | null>(null);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (returnFocus === null) return;
    const root = section.current;
    const target =
      returnFocus === 'add'
        ? root?.querySelector<HTMLElement>('.project-settings__add-toggle')
        : root?.querySelectorAll<HTMLElement>('.project-settings__edit')[returnFocus];
    (target ?? root?.querySelector<HTMLElement>('.project-settings__add-toggle'))?.focus();
    setReturnFocus(null);
  }, [returnFocus]);

  const open = (next: Editing, event: { detail: number }): void => {
    add.onEdit();
    setByKeyboard(event.detail === 0);
    setEditing(next);
  };
  const close = (): void => {
    add.onEdit();
    setReturnFocus(editing?.kind === 'edit' ? editing.index : 'add');
    setEditing(null);
  };
  const editor = (initial: string, replacing: string | null, testIds: [string, string, string]): ReactElement => (
    <EditorRow
      key={replacing === null ? '\u0000new' : `\u0000edit\u0000${replacing}`}
      rowClass={rowClass}
      initial={initial}
      inputTestId={testIds[0]}
      confirmTestId={testIds[1]}
      cancelTestId={testIds[2]}
      placeholder={add.placeholder}
      label={replacing === null ? add.label : `Edit ${replacing}`}
      confirmTitle={replacing === null ? add.title : 'Save this entry'}
      byKeyboard={byKeyboard}
      onSave={(text) => save(text, replacing)}
      onEdit={add.onEdit}
      onClose={close}
    />
  );

  return (
    <section ref={section} className="project-settings__group" data-testid={ids.section}>
      <div className="project-settings__section-head">
        <h4 className="section-heading project-settings__section">{title}</h4>
        <IconButton
          token="add"
          className="icon-button project-settings__add-toggle"
          testId={ids.addToggle}
          dataAttrs={NEEDS_DAEMON}
          title={add.title}
          ariaPressed={editing?.kind === 'new'}
          onClick={(event) => (editing?.kind === 'new' ? close() : open({ kind: 'new' }, event))}
        />
        <IconButton
          token="settings"
          className="icon-button project-settings__prefs"
          testId={ids.prefs}
          title={prefsTitle}
          onClick={onPrefs}
        />
      </div>
      {notice !== null ? (
        <p className="project-settings__notice" data-testid={ids.notice} role="status">
          {notice}
        </p>
      ) : null}
      <ul className="project-settings__list" data-testid={ids.list} aria-label={title}>
        {shown.length === 0 && editing?.kind !== 'new' ? (
          <li className="project-settings__empty" data-testid={ids.empty}>
            None
          </li>
        ) : null}
        {shown.map((entry, index) => {
          if (editing?.kind === 'edit' && editing.index === index) {
            return editor(entry, entry, [ids.editInput, ids.editConfirm, ids.editCancel]);
          }
          const note = rowNote?.(entry) ?? null;
          return (
            <li key={entry} className={`${rowClass}${note ? ` ${note.className}` : ''}`}>
              <span className="hidden-path__path" title={note?.title}>
                {entry}
              </span>
              <IconButton
                token="rename"
                className="icon-button project-settings__edit"
                testId={`${ids.edit}${entry}`}
                dataAttrs={NEEDS_DAEMON}
                title={editTitle(entry)}
                onClick={(event) => open({ kind: 'edit', index }, event)}
              />
              {/* 083 FR-031 — removes the entry: the danger hover. */}
              <IconButton
                token="destroy"
                dataAttrs={{ ...DESTRUCTIVE_ATTR, ...NEEDS_DAEMON }}
                className="icon-button hidden-path__remove"
                testId={`${ids.remove}${entry}`}
                title={removeTitle(entry)}
                onClick={() => onRemove(entry)}
              />
            </li>
          );
        })}
        {editing?.kind === 'new' ? editor('', null, [ids.addInput, ids.addButton, ids.addCancel]) : null}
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

  /** `next` written unless it is `existing` unchanged. */
  const writeIfChanged = (existing: readonly string[], next: string[], write: (next: string[]) => Promise<void>): Saved => {
    const changed = next.length !== existing.length || next.some((entry, i) => entry !== existing[i]);
    return { next, written: changed ? write(next) : Promise.resolve() };
  };

  /**
   * Both hidden lists save the same way (#827): the text is parsed as `;`-separated globs, nothing is written behind an
   * entry that does not compile, and an entry already listed is not added twice. An edited entry is replaced in its own
   * place.
   */
  const saveGlobs =
    (existing: readonly string[], setInvalid: (invalid: string[]) => void, write: (next: string[]) => Promise<void>) =>
    (text: string, replacing: string | null): Saved | null => {
      const parsed = parseExcludeBox(text);
      if (parsed.invalid.length > 0) {
        setInvalid(parsed.invalid);
        return null;
      }
      setInvalid([]);
      const others = existing.filter((e) => e !== replacing);
      const fresh = parsed.globs.filter((g, i) => !others.includes(g) && parsed.globs.indexOf(g) === i);
      const at = replacing === null ? others.length : existing.indexOf(replacing);
      return writeIfChanged(existing, [...others.slice(0, at), ...fresh, ...others.slice(at)], write);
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
  const saveSource = (text: string, replacing: string | null): Saved | null => {
    const source = normaliseSafeSource(text);
    if (source === null) {
      setSourceProblem(safeSourceFault(text));
      return null;
    }
    setSourceProblem(null);
    const others = projectSources.filter((s) => s !== replacing);
    const fresh = others.includes(source) ? [] : [source];
    const at = replacing === null ? others.length : projectSources.indexOf(replacing);
    return writeIfChanged(projectSources, [...others.slice(0, at), ...fresh, ...others.slice(at)], (next) =>
      setHtmlSafeSources(activeProject.id, next),
    );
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
            addCancel: 'hidden-path-add-cancel',
            notice: 'hidden-path-notice',
            prefs: 'project-settings-explorer-prefs',
            globals: 'project-settings-globals',
            edit: 'hidden-path-edit-',
            remove: 'hidden-path-remove-',
            editInput: 'hidden-path-edit-input',
            editConfirm: 'hidden-path-edit-confirm',
            editCancel: 'hidden-path-edit-cancel',
          }}
          entries={hidden}
          rowClass="hidden-path"
          // FR-047a — an entry a global glob ALSO matches: removing it here will not bring the file back.
          rowNote={(entry) =>
            isExcluded(entry, globs)
              ? { className: 'hidden-path--also-excluded', title: 'Also matched by a global exclusion' }
              : null
          }
          editTitle={(entry) => `Edit ${entry}`}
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
            onSave: saveGlobs(hidden, setHiddenInvalid, (next) => setProjectHidden(activeProject.id, next)),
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
            addCancel: 'search-exclude-add-cancel',
            notice: 'search-exclude-notice',
            prefs: 'project-settings-search-prefs',
            globals: 'project-settings-search-globals',
            edit: 'search-exclude-edit-',
            remove: 'search-exclude-remove-',
            editInput: 'search-exclude-edit-input',
            editConfirm: 'search-exclude-edit-confirm',
            editCancel: 'search-exclude-edit-cancel',
          }}
          entries={searchHidden}
          rowClass="search-exclude"
          editTitle={(entry) => `Edit ${entry}`}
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
            onSave: saveGlobs(searchHidden, setSearchInvalid, (next) => setSearchExcludes(activeProject.id, next)),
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
            addCancel: 'html-source-add-cancel',
            notice: 'html-source-notice',
            prefs: 'project-settings-html-prefs',
            globals: 'project-settings-html-globals',
            edit: 'html-source-edit-',
            remove: 'html-source-remove-',
            editInput: 'html-source-edit-input',
            editConfirm: 'html-source-edit-confirm',
            editCancel: 'html-source-edit-cancel',
          }}
          entries={projectSources}
          rowClass="search-exclude"
          editTitle={(source) => `Edit ${source}`}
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
            onSave: saveSource,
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
