import type { ReactElement } from 'react';
import { logExpected } from '@throng/core';
import { openHelp } from '../help/help-opener.js';
import { IconButton } from './icon-button.js';

/**
 * A (?) that opens one section of the guide or reference in the OS browser, never in a throng surface
 * (080 FR-011, FR-014, FR-017, FR-028).
 *
 * The shared themeable icon control, so it wears the active icon set's `help` glyph, takes its colours from the
 * theme, is a real button (a Tab stop, activated by Enter and Space) and carries a hover title that the window's
 * title tooltip draws in the one popup style. The title names where it goes — "Help: {label}" — and is also the
 * accessible name; the icon itself is decorative.
 *
 * The URL is built by the caller from `@throng/core` (`settingHelpUrl`, `keyBindingHelpUrl`, `themeTokenHelpUrl`
 * or `helpUrl`) and the effective base, never written out here (FR-009). A target those builders do not know — a row
 * from a registry other than the shipped one — has no section to open, so {@link helpUrlOrNone} hands back nothing and
 * no (?) is drawn.
 */
export function HelpLink({
  url,
  label,
  testId,
  className = 'icon-button settings-row__help',
  full = false,
}: {
  /** Where the (?) goes: a complete guide URL, built by the caller; none draws no (?). */
  url: string | undefined;
  /** What the (?) is about, as the surface labels it. */
  label: string;
  testId: string;
  className?: string;
  /**
   * A full-size icon control, level with the controls beside it, not 080 FR-055's small (?): in a window title bar and at
   * a modal's top right (082 FR-162). Every other placement keeps the small one.
   */
  full?: boolean;
}): ReactElement | null {
  if (url === undefined) return null;
  // `help-link` draws every (?) at one small size, whatever button class the surface lends it (theme.css); `full` opts out.
  return (
    <IconButton
      token="help"
      title={`Help: ${label}`}
      className={full ? `${className} help-link--full` : `${className} help-link`}
      testId={testId}
      dataAttrs={{ [HELP_LINK_URL_ATTR]: url }}
      onClick={() => openHelp(url)}
    />
  );
}

/** Set on every (?) button: the URL it opens, so F1 on a control beside it opens the same one (082 FR-175). */
export const HELP_LINK_URL_ATTR = 'data-help-link-url';

/**
 * The URL of the (?) that belongs to the control holding focus (082 FR-175): the nearest ancestor of `from` that holds a
 * (?), taken only when it holds exactly one, so a control in a row with its own (?) opens that row's section and a control
 * in a group of rows opens nothing here. The walk stops at `boundary` (the tab's panel, exclusive); `undefined` leaves F1 on its
 * window-level target.
 */
export function focusedHelpUrl(from: Element | null | undefined, boundary = '.prefs-tabpanel'): string | undefined {
  const stop = from?.closest?.(boundary) ?? null;
  if (!from || !stop) return undefined;
  for (let el: Element | null = from; el && el !== stop; el = el.parentElement) {
    const links = el.matches(`[${HELP_LINK_URL_ATTR}]`) ? [el] : [...el.querySelectorAll(`[${HELP_LINK_URL_ATTR}]`)];
    if (links.length === 0) continue;
    return links.length === 1 ? (links[0]!.getAttribute(HELP_LINK_URL_ATTR) ?? undefined) : undefined;
  }
  return undefined;
}

/** A help URL, or undefined when its builder does not know the target (it throws for an unknown id). */
export function helpUrlOrNone(build: () => string): string | undefined {
  try {
    return build();
  } catch (error) {
    logExpected('help-link: build URL', 'a row from a registry other than the shipped one has no reference section, so it draws no (?)', error);
    return undefined;
  }
}
