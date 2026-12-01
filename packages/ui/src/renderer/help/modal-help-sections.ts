/**
 * 082 FR-162 — the audit of every modal dialog and window against the guide: the section its (?) opens, and the one F1
 * opens in it, are this same entry. A surface with no section of its own is listed in {@link NO_GUIDE_SECTION} and shows no
 * (?). `packages/ui/tests/unit/modal-help-audit.test.ts` holds the two lists to the guide map and to the source: every
 * surface that draws a `<Modal>` names itself here, and a section that is not in the guide map fails the build.
 * The table in `specs/082-v1-review-fixes/research.md` records the same audit for reading.
 */
import { startPageUrl } from '@throng/core';
import { effectiveHelpBase } from './help-opener.js';
import { guideSectionUrl, type GuideSection } from './guide-section.js';

export const MODAL_HELP = {
  programs: { page: 'preferences', anchor: 'confirm-the-programs-at-first-start' },
  properties: { page: 'files', anchor: 'look-at-a-files-properties-and-folder-sizes' },
  projectSettings: { page: 'projects', anchor: 'hide-files-in-one-project-or-keep-them-out-of-its-searches' },
  listEditor: { page: 'preferences', anchor: 'edit-lists-and-tables' },
  chordCapture: { page: 'key-bindings', anchor: 'change-a-shortcut' },
  cellDialog: { page: 'csv-and-spreadsheets', anchor: 'set-column-widths-and-edit-long-cells' },
  gridNumberPrompt: { page: 'csv-and-spreadsheets', anchor: 'set-column-widths-and-edit-long-cells' },
  headingOutline: { page: 'previews', anchor: 'move-around-a-preview' },
  quickOpen: { page: 'finding', anchor: 'open-any-file-by-name' },
  tabPicker: { page: 'layout', anchor: 'find-a-tab-when-you-have-many' },
  preferencesWindow: { page: 'preferences' },
  resourceMonitorWindow: { page: 'resources' },
  printPreviewWindow: { page: 'previews', anchor: 'print-a-preview-or-save-it-as-a-pdf' },
} as const satisfies Record<string, GuideSection>;

export type HelpSurface = keyof typeof MODAL_HELP;

/** Surfaces that have no guide section of their own, so draw no (?): the reason is the guide's, not an oversight. */
export const NO_GUIDE_SECTION = {
  confirmation: 'a plain confirmation names its consequence in its own words',
  goTo: 'Go to Line, Go to Row and Go to Page have no section',
  nameDialog: 'a name prompt in Preferences is part of the row that opens it',
  aboutWindow: 'the About window states what throng is',
  helpWindow: 'the Help window is the guide itself',
} as const;

/**
 * The main window's (?), right of the cog menu (082 FR-162): the page F1 opens there, the guide's start page, through the
 * window dispatcher's `help.open`.
 */
export const MAIN_WINDOW_HELP = { url: startPageUrl(effectiveHelpBase()), label: 'throng' } as const;

/** What a surface hands to the shared `Modal`, or to a window's own (?): its guide URL and what the (?) is about. */
export function helpFor(surface: HelpSurface, label: string): { url: string; label: string } {
  return { url: guideSectionUrl(MODAL_HELP[surface]), label };
}
