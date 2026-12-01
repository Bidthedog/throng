/**
 * 082 FR-175, FR-181, FR-183 — where F1 goes inside Preferences. One function for both routes: `useHelpKey` in the
 * window of its own, and the window dispatcher's `help.open` for the in-window panel.
 *
 * Precedence: the focused control's (?) (FR-175), then the (?) of the row under the pointer (FR-183), then a surface
 * that names its own section (the Settings search field, FR-181), then the top of the open tab's page (FR-181).
 * FR-185: a section title under the pointer ranks with the hovered row, and opens its group's page.
 */
import { helpUrl, keyBindingGroupHelpUrl, settingGroupHelpUrl, themeGroupHelpUrl, type GuidePageSlug } from '@throng/core';
import { HELP_LINK_URL_ATTR, focusedHelpUrl, helpUrlOrNone } from '../common/help-link.js';
import { effectiveHelpBase } from './help-opener.js';

/** A surface that opens its own guide section on F1: the Settings search field, each tab's panel. */
export const HELP_URL_ATTR = 'data-help-url';

/** Set by {@link markHoveredRow} on the Preferences row under the pointer. */
export const HOVERED_ROW_ATTR = 'data-pointer-over';

/** Set on a section's heading: the help URL F1 opens while the pointer is over it (082 FR-185). */
export const HELP_SECTION_ATTR = 'data-help-section';

/** Each tab's page, opened at its top (FR-181). */
const TAB_PAGE: Readonly<Record<'settings' | 'keybindings' | 'themes', GuidePageSlug>> = {
  settings: 'preferences',
  themes: 'themes-and-icons',
  keybindings: 'key-bindings',
};

export function tabHelpUrl(tab: keyof typeof TAB_PAGE): string {
  return helpUrl({ page: TAB_PAGE[tab] }, { base: effectiveHelpBase() });
}

/**
 * A group's help (082 FR-185): its page in the tab's reference, from the guide's own builder, or the tab's page top for
 * a group the reference does not hold.
 */
export function groupHelpUrl(tab: keyof typeof TAB_PAGE, group: string): string {
  const build = { settings: settingGroupHelpUrl, themes: themeGroupHelpUrl, keybindings: keyBindingGroupHelpUrl }[tab];
  return helpUrlOrNone(() => build(group, effectiveHelpBase())) ?? tabHelpUrl(tab);
}

/** The section that describes finding a setting: F1 with the Settings search field focused (FR-181). */
export function settingsSearchHelpUrl(): string {
  return helpUrl({ page: 'preferences', anchor: 'find-a-setting' }, { base: effectiveHelpBase() });
}

/**
 * Records which row is under the pointer: called from the tab panel's pointer events, with `target` null as the pointer
 * leaves. jsdom has no `:hover`, so the row carries an attribute that both the browser and a component test can read.
 */
export function markHoveredRow(panel: Element, target: EventTarget | null): void {
  const row = target instanceof Element ? target.closest(`.settings-row, [${HELP_SECTION_ATTR}]`) : null;
  for (const el of panel.querySelectorAll(`[${HOVERED_ROW_ATTR}]`)) if (el !== row) el.removeAttribute(HOVERED_ROW_ATTR);
  if (row && panel.contains(row)) row.setAttribute(HOVERED_ROW_ATTR, '');
}

/** The (?) of the row under the pointer, taken only when the row holds exactly one; or the title under it (FR-185). */
function hoveredRowHelpUrl(scope: ParentNode): string | undefined {
  const row = scope.querySelector(`[${HOVERED_ROW_ATTR}]`);
  const section = row?.getAttribute(HELP_SECTION_ATTR);
  if (section) return section;
  const links = row ? row.querySelectorAll(`[${HELP_LINK_URL_ATTR}]`) : [];
  return links.length === 1 ? (links[0]!.getAttribute(HELP_LINK_URL_ATTR) ?? undefined) : undefined;
}

/** Where F1 goes with `active` focused inside Preferences, `scope` being the Preferences root (or its document). */
export function preferencesHelpUrl(active: Element | null, scope: ParentNode): string | undefined {
  return (
    focusedHelpUrl(active) ??
    hoveredRowHelpUrl(scope) ??
    active?.closest?.(`[${HELP_URL_ATTR}]`)?.getAttribute(HELP_URL_ATTR) ??
    scope.querySelector(`.prefs-tabpanel[${HELP_URL_ATTR}]`)?.getAttribute(HELP_URL_ATTR) ??
    undefined
  );
}
