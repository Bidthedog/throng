/**
 * #750 — every tint, highlight and scrim throng draws, as a theme colour of its own.
 *
 * These were drawn by the stylesheets: a theme colour mixed toward transparent (or toward another colour) at a
 * strength the app chose, so the colour a user set was never the colour they saw. Each is now an RGBA theme
 * setting, picked with the shared colour picker's opacity strip and drawn exactly as stored.
 *
 * {@link TINT_RULES} is the one record of each tint's origin: the colour it was mixed from, at what strength, and
 * (for a mix toward another colour) the colour it is now LAYERED over. A colour at N% mixed into B is that colour
 * at alpha N/100 composited over B, so a layered tint draws the same pixels the mix did. The bundled themes, the
 * throng theme and a custom theme's upgrade all derive their values here, so every theme looks as it did before
 * until a user changes a tint. Pure. No OS, no DOM.
 */
import { parseHexAlpha, toHexAlpha } from './colour.js';

/** Where a tint's setting sits in the Themes editor (the same shape `theme-metadata.ts` places every token with). */
export interface TintPlacement {
  group: string;
  subgroup?: string;
}

export interface TintRule {
  /** The theme colour the tint is drawn from. */
  from: string;
  /** Its strength, as the stylesheet's `color-mix` percentage. */
  percent: number;
  /**
   * The theme colour the stylesheet layers the tint over, where the old mix went toward another colour rather
   * than toward transparent. Absent: the tint is drawn over whatever is beneath it, as before.
   */
  over?: string;
  /**
   * An opaque mix toward a fixed colour, for a border that cannot be layered: the result is `from` at `percent`
   * mixed into `toward`, stored opaque. Only the JSON tab's flash border, which mixed toward white.
   */
  toward?: string;
  placement: TintPlacement;
}

const GENERAL: TintPlacement = { group: 'General' };
const NOTIFICATIONS: TintPlacement = { group: 'General', subgroup: 'Notifications' };
const WORKSPACE: TintPlacement = { group: 'Main panel / workspace' };
const EDITOR: TintPlacement = { group: 'Editor' };
const CALLOUTS: TintPlacement = { group: 'Markdown preview', subgroup: 'Callouts' };
const EXPLORER: TintPlacement = {
  group: 'File Explorer',
};
const SIDEBAR: TintPlacement = { group: 'Projects / sidebar' };
const PREFERENCES: TintPlacement = { group: 'Preferences' };

/** Every tint, keyed by its theme colour token. The strengths are the stylesheets' own, as shipped before #750. */
export const TINT_RULES: Readonly<Record<string, TintRule>> = Object.freeze({
  // The Notifications panel: each entry's row, its severity colour over the panel's raised surface.
  notificationErrorTint: { from: 'danger', percent: 16, over: 'surfaceActive', placement: NOTIFICATIONS },
  notificationWarningTint: { from: 'warning', percent: 16, over: 'surfaceActive', placement: NOTIFICATIONS },
  notificationAttentionTint: { from: 'attentionMark', percent: 16, over: 'surfaceActive', placement: NOTIFICATIONS },
  notificationInfoTint: { from: 'accent', percent: 16, over: 'surfaceActive', placement: NOTIFICATIONS },
  notificationSuccessTint: { from: 'success', percent: 16, over: 'surfaceActive', placement: NOTIFICATIONS },
  // A notice card's pulse when it is raised again, and the dotted rule beside its list of affected panels.
  noticePulseRing: { from: 'accent', percent: 45, placement: NOTIFICATIONS },
  noticeAffectedRule: { from: 'textMuted', percent: 35, placement: NOTIFICATIONS },

  // App-wide: dialogs, the links' resting underline, the status bar.
  modalScrimPanel: { from: 'appBg', percent: 45, placement: GENERAL },
  modalScrimApp: { from: 'appBg', percent: 60, placement: GENERAL },
  modalWarningTint: { from: 'danger', percent: 14, placement: GENERAL },
  clashNewerTint: { from: 'accent', percent: 14, placement: GENERAL },
  // The link underline was only ever drawn at 45% of itself, so it IS the resting underline: the token turns translucent.
  linkUnderline: { from: 'linkUnderline', percent: 45, placement: GENERAL },
  statusBarAdminTint: { from: 'danger', percent: 14, placement: GENERAL },

  // Panels, tabs and the docking targets; the previews drawn inside a panel.
  panelAttentionHeader: { from: 'attentionMark', percent: 30, over: 'sidebarBg', placement: WORKSPACE },
  panelNoticeFilesTint: { from: 'border', percent: 22, placement: WORKSPACE },
  panelNoticeFileRule: { from: 'border', percent: 55, placement: WORKSPACE },
  tabDropTarget: { from: 'accent', percent: 22, placement: WORKSPACE },
  dropZoneHover: { from: 'accent', percent: 35, placement: WORKSPACE },
  dropZonePreview: { from: 'accent', percent: 12, placement: WORKSPACE },
  gridSelection: { from: 'accent', percent: 22, placement: WORKSPACE },
  pdfTextSelection: { from: 'editorSelection', percent: 55, placement: WORKSPACE },

  // The editor, and the scroll-sync mark it shares with the Markdown and CSV previews.
  editorActiveLineTint: { from: 'editorFg', percent: 6, placement: EDITOR },
  editorFocusToggleOn: { from: 'accentText', percent: 22, placement: EDITOR },
  syncMark: { from: 'accent', percent: 22, placement: EDITOR },

  // A callout's background: its role colour over the preview background.
  calloutNeutralTint: { from: 'calloutNeutral', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutInfoTint: { from: 'calloutInfo', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutAccentTint: { from: 'calloutAccent', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutSuccessTint: { from: 'calloutSuccess', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutQuestionTint: { from: 'calloutQuestion', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutWarningTint: { from: 'calloutWarning', percent: 12, over: 'editorBg', placement: CALLOUTS },
  calloutDangerTint: { from: 'calloutDanger', percent: 12, over: 'editorBg', placement: CALLOUTS },

  explorerActiveFile: { from: 'accent', percent: 10, placement: EXPLORER },
  explorerDropTarget: { from: 'accent', percent: 22, placement: EXPLORER },

  categoryHeaderMinimised: { from: 'categoryHeaderBackground', percent: 45, over: 'sidebarBg', placement: SIDEBAR },

  // The Preferences window's JSON tab: an invalid document, its flash, a warning and an outside change.
  jsonErrorTint: { from: 'danger', percent: 12, placement: PREFERENCES },
  jsonErrorFlashTint: { from: 'danger', percent: 34, placement: PREFERENCES },
  jsonErrorHeldTint: { from: 'danger', percent: 28, placement: PREFERENCES },
  jsonErrorFlashBorder: { from: 'danger', percent: 80, toward: '#ffffff', placement: PREFERENCES },
  jsonWarningTint: { from: 'warning', percent: 12, placement: PREFERENCES },
  jsonExternalTint: { from: 'accent', percent: 14, placement: PREFERENCES },
});

/** The tint tokens, in the table's order. */
export const TINT_TOKENS: readonly string[] = Object.freeze(Object.keys(TINT_RULES));

/** Whether `token` is a tint, and so a translucent colour its picker offers an opacity strip for. */
export function isTintToken(token: string): boolean {
  return Object.prototype.hasOwnProperty.call(TINT_RULES, token);
}

/** One tint's value from its source colour: `#rrggbbaa`, or six digits when it comes out opaque. */
export function tintFrom(rule: TintRule, source: string): string | undefined {
  const c = parseHexAlpha(source);
  if (!c) return undefined;
  if (rule.toward !== undefined) {
    const t = parseHexAlpha(rule.toward);
    if (!t) return undefined;
    const p = rule.percent / 100;
    const mix = (x: number, y: number): number => Math.round(x * p + y * (1 - p));
    return toHexAlpha({ r: mix(c.r, t.r), g: mix(c.g, t.g), b: mix(c.b, t.b), a: 1 });
  }
  return toHexAlpha({ ...c, a: c.a * (rule.percent / 100) });
}

/**
 * Every tint, derived from the colours `lookup` resolves (a theme's own, with its split roles already resolved).
 * A tint whose source colour does not resolve, or is not a hex colour, is left out.
 */
export function deriveTintColours(lookup: (token: string) => string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [token, rule] of Object.entries(TINT_RULES)) {
    const source = lookup(rule.from);
    // A tint drawn from itself (`linkUnderline`) that is already translucent has been derived: never fade it twice.
    if (rule.from === token && source !== undefined && (parseHexAlpha(source)?.a ?? 1) < 1) continue;
    const value = source === undefined ? undefined : tintFrom(rule, source);
    if (value !== undefined) out[token] = value;
  }
  return out;
}

/** The shipped-defaults version that turned `linkUnderline` translucent; a configuration below it is owed the upgrade. */
export const LINK_UNDERLINE_ALPHA_VERSION = 44;

/**
 * #750 — the one-time upgrade for a theme file that still holds `linkUnderline` opaque. Before version 44 the
 * stylesheets drew it at 45% of itself, so giving the stored colour that alpha draws the same pixels. Every theme,
 * the user's own included: this changes how the value is written, not what anyone sees. `undefined` when the theme
 * owes nothing (already translucent, unset, or the configuration is past the version).
 */
export function planLinkUnderlineAlphaUpgrade<T extends { colours?: Record<string, string> }>(
  theme: T,
  appliedVersion: number,
): T | undefined {
  if (appliedVersion >= LINK_UNDERLINE_ALPHA_VERSION) return undefined;
  const value = theme.colours?.linkUnderline;
  const parsed = value === undefined ? null : parseHexAlpha(value);
  if (!parsed || parsed.a < 1) return undefined;
  const next = tintFrom(TINT_RULES.linkUnderline!, value!);
  return next === undefined ? undefined : { ...theme, colours: { ...theme.colours, linkUnderline: next } };
}

/**
 * `colour` at full strength: the same colour with its alpha dropped, as six digits (082 FR-139). The hover link underline
 * of a custom theme is its resting underline's colour drawn solid, never the faded 45% the resting one is stored at.
 * `undefined` for a value that is not a hex colour.
 */
export function atFullStrength(colour: string): string | undefined {
  const parsed = parseHexAlpha(colour);
  return parsed ? toHexAlpha({ ...parsed, a: 1 }) : undefined;
}
