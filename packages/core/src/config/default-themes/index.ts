/**
 * Bundled default themes (feature 007, FR-044/045/046). 14 themes in addition to
 * the built-in `throng`, each styling the full token set (so no UI surface is left
 * unstyled) and pairwise-distinct. Brand-derived themes are best-effort colour
 * approximations, not official assets; **SUBNET is an explicit placeholder** until
 * the user supplies its branding. Pure data. No OS/DOM.
 *
 * Authored via {@link makeTheme}, which expands a compact palette into the full
 * colour token set, so each theme is complete without hand-listing 22 colours.
 */
import { THRONG_THEME, TOKEN_PARENT, resolveSplitColour, type Theme } from '../theme.js';
import { deriveTintColours } from '../tint-colours.js';
import { deriveFileIconColours } from '../file-icon-colours.js';
import { deriveCalloutColours } from '../callout-colours.js';
import { SYNTAX_SELECTION_MIN } from '../theme-quality.js';
import {
  CURRENT_MATCH_SEPARATION,
  INACTIVE_SELECTION_FROM_PAGE,
  MATCH_DISTINCTNESS_THRESHOLD,
  ciede2000,
  contrastRatio,
  hexToRgb,
  relativeLuminance,
  rgbToLab,
} from '../theme-quality.js';

/**
 * Derive every carved-out surface role from its parent, reading the parentage from the ONE place it
 * is stated (`TOKEN_PARENT`).
 *
 * A bundled theme supplies the parents (`surface`, `accent`); this expands them into the children.
 * The result is that every bundled theme is visually IDENTICAL after the split — the roles exist so
 * that an author *can* differentiate them, not so that throng does.
 */
function splitRolesFrom(parents: Record<string, string>): Record<string, string> {
  const roles: Record<string, string> = {};
  // 045 FR-138: a chain can be two deep (`linkUnderlineHover` → `linkUnderline` → `accent`), so walk
  // it until a supplied parent answers — the same walk `resolveSplitColour` does.
  for (const token of Object.keys(TOKEN_PARENT)) {
    let parent: string | undefined = TOKEN_PARENT[token];
    for (let hops = 0; parent !== undefined && hops < Object.keys(TOKEN_PARENT).length; hops += 1) {
      const value = parents[parent];
      if (value !== undefined) {
        roles[token] = value;
        break;
      }
      parent = TOKEN_PARENT[parent];
    }
  }
  return roles;
}

const MONO = "Consolas, 'Cascadia Mono', 'Courier New', monospace";

/** Mix a hex colour toward white (amount>0) or black (amount<0) by |amount|. */
function mixToward(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const target = amount >= 0 ? 255 : 0;
  const f = Math.abs(amount);
  const mix = (c: number): number => Math.round(c + (target - c) * f);
  const to2 = (c: number): string => mix(c).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/**
 * Default editor-gutter background: a subtle offset from the editor body — lighter
 * on dark themes, darker on light themes — so the gutter reads as a distinct strip
 * (009, FR-012). Dark themes lift ~9% toward white; light themes drop ~6% to black.
 */
function gutterBgFor(editorBg: string): string {
  const light = relativeLuminance(hexToRgb(editorBg)) > 0.5;
  return mixToward(editorBg, light ? -0.06 : 0.09);
}

/** Linear blend between two hex colours (`t` = 0 → `a`, 1 → `b`). */
function blend(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const mix = (x: number, y: number): number => Math.round(x + (y - x) * t);
  const to2 = (c: number): string => c.toString(16).padStart(2, '0');
  return `#${to2(mix(ca.r, cb.r))}${to2(mix(ca.g, cb.g))}${to2(mix(ca.b, cb.b))}`;
}

/**
 * Active-panel focus-context indicator colours (012, FR-002 / SC-001), derived so
 * every bundled theme is legible without hand-listing them. The FOREGROUND border
 * keeps the theme accent where it already clears the WCAG AA non-text floor (≥3:1
 * against the panel surface); where the accent is too dark/low-contrast (some dark
 * themes), it is pulled toward the theme's own text colour — which is designed to
 * contrast the surface — until it clears the floor. The dimmed BACKGROUND border is
 * the foreground one pulled back toward the surface so it reads as de-emphasised,
 * but never below the identifiable floor (≥1.6:1).
 */
function activePanelBorders(accent: string, surface: string, text: string): {
  active: string;
  inactive: string;
} {
  let active = accent;
  for (let t = 0; t <= 1 && contrastRatio(active, surface) < 3.2; t += 0.1) {
    active = blend(accent, text, t);
  }
  let inactive = blend(active, surface, 0.55);
  for (let t = 0.5; t > 0 && contrastRatio(inactive, surface) < 1.6; t -= 0.1) {
    inactive = blend(active, surface, t);
  }
  return { active, inactive };
}

/** ΔE00 between two hex colours — the same instrument `theme-quality` gates these surfaces with. */
function deltaE(a: string, b: string): number {
  return ciede2000(rgbToLab(hexToRgb(a)), rgbToLab(hexToRgb(b)));
}

/**
 * The granularity of the ordinary-match search along the neutral axis. Finer than the accent walk's
 * 0.05 because this search is an OPTIMISATION rather than a first-fit: separation is the scarce
 * quantity on the tight themes, and a coarse grid throws some of it away. Measured on Snake, which
 * is the theme with the least of it to spare: **2.860 at a 0.05 step, 3.509 at 0.02, 3.766 at 0.01**,
 * against a floor of 3.0. The step alone decides whether that theme passes.
 */
const ORDINARY_MATCH_GRID = 100;

/** The largest ordinary-match tint considered — the accent walk's own ceiling, on the other axis. */
const ORDINARY_MATCH_MAX = 70;

/**
 * Search match-highlight surfaces (013, FR-019 / SC-005; 043 FR-067), derived so every bundled
 * theme is legible — and now MUTUALLY DISTINGUISHABLE — without hand-listing them. Both surfaces
 * lift the editor background, but only as far as keeps the editor's OWN text and the theme's ten
 * syntax hues readable on top (WCAG AA text floor, 4.5:1), because a highlight you cannot read
 * through is worse than none. The outline is the accent pulled toward the text until it clears the
 * non-text floor (3:1) against the current-match fill, so the match you are on stays identifiable on
 * any palette.
 *
 * ══ TWO AXES, AND WHY ONE WAS NEVER ENOUGH (043, FR-067 / R24) ══
 *
 * This used to put both fills on the SAME ray — `blend(editorBg, accent, strongest)` for the current
 * match and `strongest * 0.45` for an ordinary one. The 45% is a fraction of a quantity that is
 * itself small on a dark theme, because `strongest` is capped by the readability walk below, so the
 * whole separation budget shrank with it: the shipped values had SUBNET's ordinary match ten units
 * of green off its own page with its blue going the wrong way, and every dark theme rendering
 * soft-select and hard-select as very nearly one colour. FR-067 forbids that outright.
 *
 * So the current match keeps the accent ray exactly as 016 FR-007a tuned it — including
 * `searchMatchCurrentBorder`'s 3:1 relationship with it — and the ordinary match moves to the
 * NEUTRAL ray, `blend(editorBg, editorFg, t)`. It then differs from the current match in chroma and
 * hue as well as lightness, which is where ΔE00 finds separation that a single ray cannot supply,
 * and it differs from the surface in lightness.
 *
 * ══ WHY THE SEARCH MAXIMISES THE SMALLER GAP RATHER THAN TAKING THE LARGEST READABLE TINT ══
 *
 * Taking simply the largest readable `t` — the shape the accent walk uses, and the obvious way to
 * read "searched downward" — is wrong, and measurably so on the two themes whose foreground and
 * accent are the same family. Measured before this was written: Matrix's largest readable neutral
 * tint lands at ΔE00 **2.03** from its current match (both are green on black) and Snake's at
 * **3.06** — worse than the values they ship today. A search that can return a collision is not a
 * search. So the walk keeps the readable candidate that maximises the SMALLER of the two gaps it
 * controls (against the current match, and against the surface), with ties going to the larger tint
 * because the walk runs downward. Matrix then measures 10.66 and Snake 3.77.
 *
 * The ordinary match must also stay the WEAKER of the two, which is what the old 45% was protecting.
 * `weakerThanCurrent` below is that rule, and it is two measurements rather than one because on a
 * light theme they disagree. A candidate failing either is rejected outright, so an ordinary match
 * still sits nearer the page and reads as less emphatic. The smallest tint on the grid is always a
 * candidate, and it is adjacent to the surface, so the walk cannot come back empty.
 *
 * NOTE the deliberate absence: this function never reads `MATCH_DISTINCTNESS_THRESHOLD`. A
 * derivation that searched until it cleared the gate would make the gate a tautology — it would
 * report only that the search terminated — and would leave the floor with no measurement to follow.
 * The search maximises separation; `theme-quality` independently measures what it achieved.
 */
function searchHighlights(
  accent: string,
  editorBg: string,
  editorFg: string,
  overlaid: readonly string[] = [],
): {
  match: string;
  current: string;
  border: string;
  outline: string;
  occurrence: string;
  occurrenceInactive: string;
} {
  // What is drawn ON a match is not editorFg — it is SYNTAX-COLOURED CODE (016, FR-007a). So the
  // tint must be weak enough that every one of those colours stays readable through it, not just
  // the plain body text. Constraining the SURFACE is what preserves the code's colours; the
  // alternative — lifting each syntax colour until it survives a strong tint — drags a whole
  // palette toward the foreground and flattens a theme's ten hues into four near-identical ones.
  // The current match stays identifiable regardless, because it also carries an outline.
  const readable = (surface: string): boolean =>
    contrastRatio(editorFg, surface) >= 4.5 &&
    overlaid.every((c) => contrastRatio(c, surface) >= 4.5);

  let strongest = 0.05;
  for (let t = 0.7; t > 0.05; t -= 0.05) {
    if (readable(blend(editorBg, accent, t))) {
      strongest = t;
      break;
    }
  }
  const current = blend(editorBg, accent, strongest);
  const currentFromSurface = deltaE(current, editorBg);
  const currentAgainstSurface = contrastRatio(current, editorBg);

  /**
   * "The ordinary match sits nearer the page than the current one", measured BOTH ways — and it has
   * to be both, because on a light theme they disagree and 016 already shipped a test that reads it
   * the second way.
   *
   * `theme-syntax.test.ts` ("keeps the current match stronger than an ordinary one, so 'the one you
   * are on' still reads") compares WCAG contrast against `editorBg`. On Light that is a very small
   * number for the current match — a pale saturated blue on white is barely a luminance step at all,
   * 1.36:1 — while a neutral grey of the SAME perceptual distance is a much bigger one. Measured:
   * the first cut of this search, filtering on ΔE00 alone, chose `#ddddde` for Light at 1.357:1
   * against a current match of 1.327:1, and inverted the two marks by that older rule while
   * satisfying this one. ΔE00 said the ordinary match was the nearer of the two (7.18 against 12.86)
   * and it was right about perceived difference; luminance is what "reads as stronger" means for a
   * highlight, and the two are not the same question.
   *
   * So both ceilings apply. FR-067 does not supersede 016 here — it never says the ordinary match
   * may become the louder one, and R24 restates the opposite.
   */
  const weakerThanCurrent = (candidate: string): boolean =>
    deltaE(candidate, editorBg) <= currentFromSurface &&
    contrastRatio(candidate, editorBg) < currentAgainstSurface;

  // The ordinary match, on the neutral axis. The score is the smaller of the two gaps the tint
  // actually moves — against the current match, and against the page.
  let match = blend(editorBg, editorFg, 1 / ORDINARY_MATCH_GRID);
  let bestScore = -1;
  for (let step = ORDINARY_MATCH_MAX; step >= 1; step -= 1) {
    const candidate = blend(editorBg, editorFg, step / ORDINARY_MATCH_GRID);
    if (!readable(candidate) || !weakerThanCurrent(candidate)) continue;
    const score = Math.min(deltaE(candidate, current), deltaE(candidate, editorBg));
    if (score > bestScore) {
      bestScore = score;
      match = candidate;
    }
  }

  let border = accent;
  for (let t = 0; t <= 1 && contrastRatio(border, current) < 3; t += 0.1) {
    border = blend(accent, editorFg, t);
  }

  // 047 FR-074 (MT-01) — the ORDINARY match's outline. A fill alone did not read clearly enough, so
  // every match now carries a 1px frame, and this is its colour. It sits on the neutral ray the
  // ordinary fill already uses, so it reads as that match's edge rather than as a second accent
  // competing with the current match's outline, and it is walked up from the page only until it
  // clears the non-text floor (3:1) against BOTH things it borders — the page outside, and the fill
  // inside. The first tint that does is taken: the outline is a boundary, not an emphasis, and the
  // current match must stay the louder of the two.
  let outline = editorFg;
  for (let step = 1; step <= ORDINARY_MATCH_GRID; step += 1) {
    const candidate = blend(editorBg, editorFg, step / ORDINARY_MATCH_GRID);
    if (contrastRatio(candidate, editorBg) >= 3 && contrastRatio(candidate, match) >= 3) {
      outline = candidate;
      break;
    }
  }

  // 049 FR-009a — where the walk above leaves the two fills nearer than the hand-tested floor, the ordinary
  // fill alone moves. `current`, `border` and `outline` are already final, so they keep their shipped values.
  const separated = deltaE(match, current) < CURRENT_MATCH_SEPARATION;
  if (separated) match = separatedMatch(match, current, editorBg, readable, weakerThanCurrent, outline);

  // 049 — computed after the four above, from them. The focused occurrence tint IS `match`: one soft tint
  // means "another instance" (FR-010).
  const occurrenceInactive = inactiveOccurrence(match, editorBg, editorFg, readable, separated);
  return { match, current, border, outline, occurrence: match, occurrenceInactive };
}

/**
 * Directions the ordinary fill may leave the page in when the neutral ray cannot hold it far enough from the
 * current match (049 FR-009a): black, white and the six primaries and secondaries. The neutral ray runs toward
 * the text, so on a theme whose text and accent are one family (Snake's olives) every candidate on it is near the
 * current match; a hue away from the accent is where the separation is.
 */
/** The ordinary match's luminance floor against the page (`theme-syntax.test.ts`, "a search match must stay VISIBLE"). */
const ORDINARY_MATCH_MIN_CONTRAST = 1.04;
/** The margin above 043 FR-067's 3.0 floor a moved ordinary fill keeps from the page; the gate requires 0.5. */
const SEPARATION_PAGE_HEADROOM = 0.6;

const SEPARATION_DIRECTIONS = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff'];

/**
 * 049 FR-009a — the ordinary-match fill nearest the one the neutral walk chose (so a theme keeps as much of its
 * character as the floor allows) among the candidates that clear {@link CURRENT_MATCH_SEPARATION} from the current
 * match, while every rule the walk enforces still holds: syntax readable through it, weaker than the current match
 * by both measures, a perceptible tint on the page (043 FR-067), and its own outline still clearing 3:1 against it
 * (047 FR-074). Unlike the walk, this reads a floor: the spec states the floor as the requirement, and
 * `theme-occurrence-surfaces.test.ts` measures it independently. Measured feasible on every bundled theme before it
 * was written; if no candidate clears it, the walk's choice stands and that test fails, naming the theme.
 */
function separatedMatch(
  match: string,
  current: string,
  editorBg: string,
  readable: (surface: string) => boolean,
  weakerThanCurrent: (candidate: string) => boolean,
  outline: string,
): string {
  let best = match;
  let bestMove = Infinity;
  for (const toward of SEPARATION_DIRECTIONS) {
    for (let step = 1; step <= ORDINARY_MATCH_MAX; step += 1) {
      const candidate = blend(editorBg, toward, step / ORDINARY_MATCH_GRID);
      if (deltaE(candidate, current) < CURRENT_MATCH_SEPARATION) continue;
      // 043 FR-067's floor plus the half-unit of headroom its measurement must keep (`theme-match-distinctness`).
      if (deltaE(candidate, editorBg) < MATCH_DISTINCTNESS_THRESHOLD + SEPARATION_PAGE_HEADROOM) continue;
      // 013 SC-005 / 016's visibility floor: a match is a tint you can SEE, not only one ΔE00 can tell apart.
      if (contrastRatio(candidate, editorBg) <= ORDINARY_MATCH_MIN_CONTRAST) continue;
      if (!readable(candidate) || !weakerThanCurrent(candidate)) continue;
      if (contrastRatio(outline, candidate) < 3) continue;
      const move = deltaE(candidate, match);
      if (move < bestMove) {
        bestMove = move;
        best = candidate;
      }
    }
  }
  return best;
}

/**
 * 049 FR-018a — the occurrence tint of an UNFOCUSED panel. It walks toward the page strictly nearer it than
 * `match`, keeping the readable candidate that maximises the smaller of
 * its two gaps (to `match`, and to the page): weaker than the focused tint, and still a tint. Like the
 * ordinary-match walk it never reads a gate threshold; `theme-occurrence-surfaces.test.ts` measures what
 * it achieved. Separate so the hand-authored `throng` theme can be measured by the same walk.
 */
function inactiveOccurrence(
  match: string,
  editorBg: string,
  editorFg: string,
  readable: (surface: string) => boolean,
  offNeutral = false,
): string {
  const matchFromSurface = deltaE(match, editorBg);
  const matchAgainstSurface = contrastRatio(match, editorBg);
  let best = blend(editorBg, editorFg, 1 / ORDINARY_MATCH_GRID);
  let bestScore = -1;
  // The neutral ray — plus, where FR-009a moved the ordinary fill off it (`offNeutral`), the ray from the page
  // toward `match` itself, without which nothing weaker than the moved fill is reachable.
  const candidates: string[] = [];
  for (let step = ORDINARY_MATCH_MAX; step >= 1; step -= 1) candidates.push(blend(editorBg, editorFg, step / ORDINARY_MATCH_GRID));
  if (offNeutral) {
    for (let step = ORDINARY_MATCH_GRID - 1; step >= 1; step -= 1) candidates.push(blend(editorBg, match, step / ORDINARY_MATCH_GRID));
  }
  for (const candidate of candidates) {
    const fromSurface = deltaE(candidate, editorBg);
    if (!readable(candidate) || fromSurface >= matchFromSurface) continue;
    if (contrastRatio(candidate, editorBg) > matchAgainstSurface) continue;
    const score = Math.min(deltaE(candidate, match), fromSurface);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * 049 FR-025 — the selection colour of a panel that does not have focus, derived from the theme's own
 * active selection rather than hand-listed per theme. It walks from the selection toward the page (an
 * inactive selection reads quieter than the active one), keeping the candidate that code stays readable
 * on and that maximises its SMALLEST perceptual gap to everything it must not be mistaken for: the
 * active selection, the page, and every match surface. The same maximise-the-smaller-gap shape as the
 * ordinary match above, and for the same reason — a first-fit walk can land on a collision.
 */
export function inactiveSelection(
  selection: string,
  editorBg: string,
  editorFg: string,
  accent: string,
  matchSurfaces: readonly string[],
  overlaid: readonly string[] = [],
): string {
  // Every comparand is fixed, so its luminance and Lab are computed once and each candidate is parsed
  // once: this walk runs for every bundled theme at module load, and the naive form measured ~90 ms.
  const textLums = [editorFg, ...overlaid].map((c) => relativeLuminance(hexToRgb(c)));
  const avoidLabs = [selection, editorBg, ...matchSurfaces].map((c) => rgbToLab(hexToRgb(c)));
  const pageLab = avoidLabs[1]!;
  // FR-025a: a candidate at least INACTIVE_SELECTION_FROM_PAGE from the page always beats one that is not, so
  // the walk optimises among the plainly visible candidates and falls back to the old optimum only if none exist
  // (the floor's own test then names the theme).
  const seen = new Set<string>();
  // Toward the page (quieter), then optionally a little toward the text (a neutral lift) or the accent
  // (the theme's own hue). The page ray alone runs between the selection and a match surface with no
  // room either side on the tight themes — measured: SUBNET peaked at ΔE00 2.89 and Snake at 2.83 —
  // and a second direction finds it: the neutral lift for Snake (3.06), the accent for SUBNET (5.36),
  // whose selection sits only 9.5 from its own page.
  let best = blend(selection, editorBg, 0.5);
  let bestScore = -1;
  for (let s = 1; s < INACTIVE_SELECTION_GRID; s += 1) {
    const toPage = blend(selection, editorBg, s / INACTIVE_SELECTION_GRID);
    for (let u = 0; u <= INACTIVE_SELECTION_LIFT_STEPS * 2; u += 1) {
      const toward = u <= INACTIVE_SELECTION_LIFT_STEPS ? editorFg : accent;
      const amount = (u <= INACTIVE_SELECTION_LIFT_STEPS ? u : u - INACTIVE_SELECTION_LIFT_STEPS) * INACTIVE_SELECTION_LIFT;
      const candidate = amount === 0 ? toPage : blend(toPage, toward, amount);
      if (seen.has(candidate)) continue; // neighbouring grid points often round to the same hex
      seen.add(candidate);
      const rgb = hexToRgb(candidate);
      const lum = relativeLuminance(rgb);
      const readable = textLums.every(
        (l) => (Math.max(l, lum) + 0.05) / (Math.min(l, lum) + 0.05) >= 4.5,
      );
      if (!readable) continue;
      const lab = rgbToLab(rgb);
      let score = Infinity;
      for (const avoid of avoidLabs) score = Math.min(score, ciede2000(lab, avoid));
      if (score >= MATCH_DISTINCTNESS_THRESHOLD && ciede2000(lab, pageLab) >= INACTIVE_SELECTION_FROM_PAGE) {
        score += VISIBLE_BONUS;
      }
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
  }
  if (bestScore >= VISIBLE_BONUS) return best;

  // FR-025a fallback: nothing between the selection and the page is both readable and 9.0 from the page. Measured
  // on Snake, whose olive syntax hues are legible on almost no surface that far from its page, and whose few
  // legible ones land on its current match. Leave the page along other hues instead (as FR-009a's ordinary fill
  // does) and take the qualifying candidate nearest the active selection, so it still reads as that selection.
  const selectionLab = avoidLabs[0]!;
  let nearest = best;
  let nearestMove = Infinity;
  for (const toward of [...SEPARATION_DIRECTIONS, selection, accent]) {
    for (let step = 1; step < ORDINARY_MATCH_GRID; step += 1) {
      const candidate = blend(editorBg, toward, step / ORDINARY_MATCH_GRID);
      const rgb = hexToRgb(candidate);
      const lum = relativeLuminance(rgb);
      if (!textLums.every((l) => (Math.max(l, lum) + 0.05) / (Math.min(l, lum) + 0.05) >= 4.5)) continue;
      const lab = rgbToLab(rgb);
      if (ciede2000(lab, pageLab) < INACTIVE_SELECTION_FROM_PAGE) continue;
      if (avoidLabs.some((avoid) => avoid !== pageLab && ciede2000(lab, avoid) < MATCH_DISTINCTNESS_THRESHOLD)) continue;
      const move = ciede2000(lab, selectionLab);
      if (move < nearestMove) {
        nearestMove = move;
        nearest = candidate;
      }
    }
  }
  return nearest;
}

/** The inactive-selection walk's grid toward the page (049 FR-025): steps of 1/50. */
const INACTIVE_SELECTION_GRID = 50;
/** The lift toward the text or the accent: up to 10 steps of 0.04, at most 0.4. */
const INACTIVE_SELECTION_LIFT_STEPS = 10;
const INACTIVE_SELECTION_LIFT = 0.04;
/** Larger than any ΔE00 a score can reach, so the FR-025a page floor ranks before the smallest-gap score. */
const VISIBLE_BONUS = 1000;

/**
 * A theme's syntax hues (016, FR-007/FR-007c) — the ten colours code is painted with.
 *
 * REQUIRED, not optional, and that is deliberate: a copy-pasted palette provably fails the
 * distinctness build gate (identical tokens contribute ΔE00 = 0 across a theme pair, dragging the
 * mean below the threshold), so every theme must draw these from its OWN character. Making the
 * field required means a theme that forgets to is a COMPILE error rather than a runtime surprise.
 *
 * These are SEEDS. {@link syntaxColours} lifts any that would be illegible on the theme's own
 * editor or search-match surfaces — a highlight you cannot read through is worse than none.
 */
interface SyntaxSeeds {
  keyword: string;
  string: string;
  comment: string;
  number: string;
  type: string;
  function: string;
  variable: string;
  operator: string;
  punctuation: string;
  invalid: string;
}

/**
 * Lift `colour` toward `text` until it clears `min` against EVERY background it will be seen on —
 * the editor body and both search-match surfaces (FR-007a). The hue is preserved as far as
 * legibility allows; the walk terminates at `text` itself, which the contrast pairings already
 * guarantee is legible on all three.
 */
function legibleOn(colour: string, backgrounds: readonly string[], text: string, min = 4.5): string {
  let out = colour;
  for (let t = 0.05; t <= 1.001; t += 0.05) {
    if (backgrounds.every((bg) => contrastRatio(out, bg) >= min)) break;
    out = blend(colour, text, t);
  }
  return out;
}

/**
 * The theme's ten syntax colours AND the search surfaces they will be seen on — derived together,
 * because they constrain each other (016, FR-007/FR-007a).
 *
 * Order matters. The hues are lifted to clear the EDITOR BODY first, preserving each theme's
 * character; the match surfaces are then tinted only as far as those hues survive. Doing it the
 * other way — fixing the surfaces, then lifting the code to cope — is what flattens a palette:
 * measured on the real themes it turned Bash's magenta keywords, green strings and grey comments
 * into three shades of the same off-white, and collapsed Matrix's ten greens into four. Every
 * contrast assertion still passed, and the highlighting was useless. The gate is not the goal.
 */
function syntaxAndSearch(
  seeds: SyntaxSeeds,
  editorBg: string,
  editorFg: string,
  accent: string,
): {
  syntax: Record<string, string>;
  match: string;
  current: string;
  border: string;
  outline: string;
  occurrence: string;
  occurrenceInactive: string;
  /** The body-lifted syntax hues the surfaces were derived against — 049's inactive selection uses them. */
  onBody: readonly string[];
} {
  // Lifted to 6:1 on the body, not the bare 4.5:1 floor. The extra 1.5 is HEADROOM, and it is what
  // pays for a visible search highlight: a match surface can only be tinted as far as the weakest
  // syntax colour still clears 4.5:1 on it, so a comment authored at exactly 4.5 on the body leaves
  // NO budget and forces the match tint to collapse to invisibility. Comments are the binding
  // constraint here — they are deliberately the quietest hue — and a readable comment is not a
  // regression.
  const onBody = Object.fromEntries(
    Object.entries(seeds).map(([k, c]) => [k, legibleOn(c, [editorBg], editorFg, 6)]),
  ) as Record<keyof SyntaxSeeds, string>;

  const { match, current, border, outline, occurrence, occurrenceInactive } = searchHighlights(
    accent,
    editorBg,
    editorFg,
    Object.values(onBody),
  );

  // A final pass against the (now code-aware) match surfaces. Ordinarily a no-op — it only bites
  // where even the weakest usable tint cannot carry a particular hue, and then it moves that ONE
  // colour rather than the whole palette.
  const lift = (c: string): string => legibleOn(c, [editorBg, match, current], editorFg);
  return {
    syntax: {
      syntaxKeyword: lift(onBody.keyword),
      syntaxString: lift(onBody.string),
      syntaxComment: lift(onBody.comment),
      syntaxNumber: lift(onBody.number),
      syntaxType: lift(onBody.type),
      syntaxFunction: lift(onBody.function),
      syntaxVariable: lift(onBody.variable),
      syntaxOperator: lift(onBody.operator),
      syntaxPunctuation: lift(onBody.punctuation),
      syntaxInvalid: lift(onBody.invalid),
    },
    match,
    current,
    border,
    outline,
    occurrence,
    occurrenceInactive,
    onBody: Object.values(onBody),
  };
}

/**
 * The editor status strip (016, FR-010) — the band along the bottom of an editor panel. It offsets
 * from the editor body exactly as the gutter does, so the two read as the same family of chrome,
 * and its label is lifted to the body-text floor because SC-007 promises the language indicator is
 * readable on every bundled theme. The hover surface tints toward the accent: the indicator is a
 * CLICKABLE control, and it has to look like one.
 */
function statusStrip(
  editorBg: string,
  textMuted: string,
  text: string,
  accent: string,
): { bg: string; fg: string; hover: string } {
  const bg = gutterBgFor(editorBg);
  return {
    bg,
    fg: legibleOn(textMuted, [bg], text),
    hover: blend(bg, accent, 0.22),
  };
}

interface Palette {
  bg: string;
  sidebar?: string;
  surface: string;
  surfaceActive?: string;
  text: string;
  textMuted?: string;
  accent: string;
  danger?: string;
  success?: string;
  warning?: string;
  border?: string;
  statusBar?: string;
  terminalBg?: string;
  terminalFg?: string;
  editorBg?: string;
  editorFg?: string;
  editorGutterBg?: string;
  editorGutterFg?: string;
  selection?: string;
  unsavedDot?: string;
  /**
   * 078 FR-005 — the text drawn ON the accent fill: the accent text, the Confirm button's text at rest and on hover,
   * and the Cancel button's hover text. One value, because it is one pair. Defaults to `bg`, which is what every
   * theme drew there before 078; set only where `bg` falls below 4.5:1 on the accent.
   */
  onAccent?: string;
  /**
   * 078 FR-005a — the text drawn ON the danger fill: the danger text and the Destroy button's text at rest and on
   * hover. Defaults to white, which every theme drew there before 078; set only where white falls below 3:1.
   */
  onDanger?: string;
  fontFamily?: string;
  monoFamily?: string;
  /** The theme's own ten syntax hues (016) — required; see {@link SyntaxSeeds}. */
  syntax: SyntaxSeeds;
}

/**
 * #105 — the editor selection, the other background code is painted on: the theme's own selection, walked toward
 * the editor body only as far as every syntax colour and the editor text clear WCAG AA body text on it
 * (`SYNTAX_SELECTION_MIN` in theme-quality.ts). A selection that already clears it is returned unchanged.
 *
 * Toward the body because the hues are lifted to 6:1 there (`syntaxAndSearch`), so the walk always ends readable;
 * the first readable step keeps as much of the selection's own colour as legibility allows.
 */
export function readableSelection(selection: string, editorBg: string, editorFg: string, code: readonly string[]): string {
  const text = [editorFg, ...code];
  for (let step = 0; step <= SELECTION_WALK_GRID; step += 1) {
    const candidate = step === 0 ? selection : blend(selection, editorBg, step / SELECTION_WALK_GRID);
    if (text.every((c) => contrastRatio(c, candidate) >= SYNTAX_SELECTION_MIN)) return candidate;
  }
  return editorBg;
}

/** The selection walk's grid toward the body (#105): steps of 1/50, the inactive selection's grid. */
const SELECTION_WALK_GRID = 50;

function makeTheme(name: string, p: Palette): Theme {
  const mono = p.monoFamily ?? MONO;
  const editorBg = p.editorBg ?? p.bg;
  const editorFg = p.editorFg ?? p.text;
  const onAccent = p.onAccent ?? p.bg;
  const onDanger = p.onDanger ?? '#ffffff';
  const strip = statusStrip(editorBg, p.textMuted ?? p.text, p.text, p.accent);
  // The syntax hues and the search-match surfaces are derived TOGETHER: code is what gets drawn on
  // a match, so the surfaces are tinted only as far as the code stays readable on them (FR-007a).
  const code = syntaxAndSearch(p.syntax, editorBg, editorFg, p.accent);
  // #105, and for every theme since 078 FR-001: the selection walked toward the body until the code on it reads.
  const authoredSelection = p.selection ?? p.surfaceActive ?? p.surface;
  const selection = readableSelection(authoredSelection, editorBg, editorFg, Object.values(code.syntax));
  return {
    name,
    colours: {
      appBg: p.bg,
      sidebarBg: p.sidebar ?? p.bg,
      surface: p.surface,
      surfaceActive: p.surfaceActive ?? p.surface,
      text: p.text,
      textMuted: p.textMuted ?? p.text,
      accent: p.accent,
      danger: p.danger ?? '#e5534b',
      /*
       * The ERROR NOTICE's own surface — DERIVED per theme, not copied from one.
       *
       * Blending the theme's danger colour into its own background gives a card that is unmistakably
       * an error AND unmistakably part of THIS theme: dark and wine-coloured on a dark theme, pale and
       * pink on a light one, without fifteen hand-picked values to keep in step. The foreground is
       * then chosen for CONTRAST against that surface rather than assumed, so the message is readable
       * on every one of them — which the previous three-pixel red edge on the ordinary card was not.
       */
      errorSurface: mix(p.danger ?? '#e5534b', p.bg, 0.18),
      errorText: readableOn(mix(p.danger ?? '#e5534b', p.bg, 0.18), p.text),
      success: p.success ?? '#3fb950',
      warning: p.warning ?? '#d29922',
      // 057 (R11): the attention mark follows the theme's accent. Round 13 (FR-135, FR-139) retired the
      // Failed variant's danger-coloured twin: every mark is one circle in this colour.
      attentionMark: p.accent,
      railBg: p.sidebar ?? p.bg,
      // `categoryHeaderBackground` (046, FR-072) is NOT set here — it is a carved-out role that
      // follows `surfaceActive` (see TOKEN_PARENT), derived below via `splitRolesFrom` exactly the
      // way `linkHintBackground` already is, so it stays visibly distinct from `sidebarBg`/`railBg`
      // (review finding IMPORTANT 5) rather than painted the same colour as the pane body.
      border: p.border ?? p.surface,
      statusBarBg: p.statusBar ?? p.bg,
      terminalBg: p.terminalBg ?? p.bg,
      terminalFg: p.terminalFg ?? p.text,
      terminalCursor: p.accent,
      terminalSelection: p.selection ?? p.surfaceActive ?? p.surface,
      editorBg: p.editorBg ?? p.bg,
      editorFg: p.editorFg ?? p.text,
      editorCursor: p.accent,
      editorSelection: selection,
      // Editor gutter (009): a subtle offset from the editor body; line numbers
      // reuse the theme's muted foreground (≥3:1 on the gutter background).
      editorGutterBg: p.editorGutterBg ?? gutterBgFor(p.editorBg ?? p.bg),
      editorGutterFg: p.editorGutterFg ?? p.textMuted ?? p.text,
      unsavedDot: p.unsavedDot ?? '#e3b341',
      // Search match highlights (013, FR-019 / SC-005): derived per palette so text stays readable
      // through a highlight on every bundled theme — and, since 016, so does the SYNTAX-COLOURED
      // code that is what a match is actually drawn over (FR-007a).
      searchMatch: code.match,
      searchMatchCurrent: code.current,
      searchMatchCurrentBorder: code.border,
      searchMatchBorder: code.outline,
      // 049 (#324, #325): selection occurrences, from the SAME derivation as the search surfaces —
      // the focused tint is the ordinary-match tint (FR-010), the unfocused one quieter (FR-018a).
      searchMatchOccurrence: code.occurrence,
      searchMatchOccurrenceInactive: code.occurrenceInactive,
      // 049 FR-025: a selection kept in an unfocused panel, derived from the theme's own selection.
      editorSelectionInactive: inactiveSelection(
        selection,
        editorBg,
        editorFg,
        p.accent,
        [code.match, code.current, code.occurrenceInactive],
        code.onBody,
      ),
      // Active-pane highlight (012, FR-002 / SC-001; 021 consolidated the File Explorer's separate
      // highlight onto this one token): a contrast-guaranteed accent marks the active pane/panel when
      // the window is foreground; a dimmed variant marks it when the window is background — still
      // identifiable but visibly de-emphasised. Derived per theme so every palette stays legible. At
      // runtime the active project's colour paints it (Principle I); this is the no-project fallback.
      activePanelBorder: activePanelBorders(p.accent, p.surface, p.text).active,
      activePanelBorderInactive: activePanelBorders(p.accent, p.surface, p.text).inactive,
      // Three-type button model (021, US7, FR-027). Six tokens per type, DERIVED (data-model §6) so
      // every bundled theme looks exactly as it did at rest: Confirm ← accent/accentText, Destroy ←
      // danger/dangerText, Cancel ← the former button surface/text (raised surface, accent on hover,
      // hover text flipping to the app background) with the theme border. `migrateTheme` seeds the
      // identical values for a legacy user theme on load, so bundled and migrated themes agree.
      confirmButtonBg: p.accent,
      confirmButtonHoverBg: p.accent,
      confirmButtonBorder: p.accent,
      confirmButtonHoverBorder: p.accent,
      confirmButtonText: onAccent,
      confirmButtonHoverText: onAccent,
      cancelButtonBg: p.surfaceActive ?? p.surface,
      cancelButtonHoverBg: p.accent,
      cancelButtonBorder: p.border ?? p.surface,
      cancelButtonHoverBorder: p.border ?? p.surface,
      cancelButtonText: p.text,
      cancelButtonHoverText: onAccent,
      destroyButtonBg: p.danger ?? '#e5534b',
      destroyButtonHoverBg: p.danger ?? '#e5534b',
      destroyButtonBorder: p.danger ?? '#e5534b',
      destroyButtonHoverBorder: p.danger ?? '#e5534b',
      destroyButtonText: onDanger,
      destroyButtonHoverText: onDanger,
      // Syntax highlighting (016): the theme's own hues, guaranteed readable on the editor body
      // and through a search-match highlight alike (FR-007a).
      ...code.syntax,
      // The editor status strip (016, FR-010) — its own surface, not the app's status bar.
      editorStatusStripBg: strip.bg,
      editorStatusStripFg: strip.fg,
      editorStatusStripHover: strip.hover,
      // 018 / FR-001. The roles carved out of the overloaded surface token, each DERIVED from its
      // parent so every bundled theme looks EXACTLY as it did before the split. That is the point:
      // the split does not restyle throng, it gives a theme author the second dial they never had.
      //
      // The parentage is READ FROM `TOKEN_PARENT`, not restated here. It is one piece of knowledge,
      // and the resolver and this derivation are the two things that must agree about it — so
      // writing it out twice is precisely how they would come to disagree.
      // 045 FR-165g widens the map with the three carve-outs whose parent is not `surface`/`accent`
      // directly — `surfaceActive`, `text` and `border` are themselves base tokens, computed the same
      // way the literal properties above are, so `linkHintBackground` etc. land byte-identical to them.
      ...splitRolesFrom({
        surface: p.surface,
        accent: p.accent,
        surfaceActive: p.surfaceActive ?? p.surface,
        text: p.text,
        border: p.border ?? p.surface,
      }),
      // The foreground ON the accent colour — hard-coded as a near-black literal in several places
      // before 018. `p.bg` is what the button tokens already use for text on accent, so it is the
      // value that keeps every theme looking the same.
      accentText: onAccent,
      // White on the danger red in every palette — which is what all three call sites hard-coded,
      // so the token preserves every theme's appearance exactly while making it themeable.
      dangerText: onDanger,
      // 018 / FR-009. Before this, only the terminal's scrollbar was styled at all — it borrowed
      // `border` for the thumb and `textMuted` for the hover, and hard-coded `transparent` for the
      // track. Every other scrollable surface rendered the browser engine's default: a light-grey
      // bar in an otherwise dark application. These keep the terminal's existing colours and give
      // every other surface the same ones.
      scrollbarTrack: p.bg,
      scrollbarThumb: p.border ?? THRONG_THEME.colours.border,
      // 069 FR-061 — the file icon categories: each keeps its hue, its lightness set for this theme so it
      // clears 4.5:1 on the tree's pane, a hovered or selected row and the app background.
      ...deriveFileIconColours([p.sidebar ?? p.bg, p.surface, p.surfaceActive ?? p.surface, p.bg]),
      // 075 FR-022 — the seven callout roles, per theme, legible on their own tint over the editor background.
      ...deriveCalloutColours(editorBg, editorFg),
    },
    fonts: {
      family: p.fontFamily ?? THRONG_THEME.fonts.family,
      baseSizePx: 13,
      weights: { normal: 400, bold: 600 },
    },
    typography: {
      ...THRONG_THEME.typography,
      editor: { family: mono, sizePx: 14 },
      terminal: { family: mono, sizePx: 14 },
    },
    // The non-colour measurements (018 follow-up) — icon edge and scrollbar width. Every bundled theme
    // carries the SAME concrete defaults throng ships, spelled out rather than left to inherit. Not for
    // appearance (these ARE throng's 16 / 12, so nothing renders differently) but so the Themes editor's
    // per-token Reset has a shipped baseline to return to: without a `sizes` leaf on the theme,
    // `isThemeTokenOverridden` saw no shipped value and reported Reset permanently disabled for icon size
    // and scrollbar width on every bundled theme — the exact defect this pass fixes.
    sizes: { ...THRONG_THEME.sizes },
  };
}

/** How each bundled default theme is derived; published as {@link DEFAULT_THEMES}. */
const DEFAULT_THEME_DEFINITIONS: Record<string, () => Theme> = {
  // A light theme needs DARK syntax hues — the one place a dark theme's palette cannot simply be
  // reused, and the reason no single built-in highlight style could ever serve both.
  Light: () => makeTheme('Light', {
    bg: '#f5f6f8', sidebar: '#eceef2', surface: '#ffffff', surfaceActive: '#e4e8ef',
    text: '#1a1d23', textMuted: '#5b6470', accent: '#2563eb', border: '#d5dae2',
    statusBar: '#e4e8ef', terminalBg: '#ffffff', terminalFg: '#1a1d23', editorBg: '#ffffff',
    editorFg: '#1a1d23', selection: '#cfe0ff',
    syntax: {
      keyword: '#8250df', string: '#0a6b2e', comment: '#5b6470', number: '#8a4b00',
      type: '#0550ae', function: '#7c2d91', variable: '#1a1d23', operator: '#374151',
      punctuation: '#57606a', invalid: '#b91c1c',
    },
  }),
  // Snake's olive/moss character: greens against a warm khaki, kept apart by warmth not hue.
  Snake: () => makeTheme('Snake', {
    bg: '#1a1e14', sidebar: '#141810', surface: '#242a1c', surfaceActive: '#323a28',
    text: '#c8d0b0', textMuted: '#8b936f', accent: '#8a9a5b', border: '#39412a',
    terminalBg: '#12160c', terminalFg: '#c8d0b0', selection: '#3a4426',
    syntax: {
      keyword: '#b3c66a', string: '#d3c98a', comment: '#7b8560', number: '#e0b070',
      type: '#9fd0a0', function: '#d8dfa8', variable: '#c8d0b0', operator: '#a8b48a',
      punctuation: '#8b936f', invalid: '#d9705a',
    },
  }),
  // Gothic: crimson and dusty violet on near-black plum.
  Gothic: () => makeTheme('Gothic', {
    bg: '#140f16', sidebar: '#0e0a10', surface: '#211a24', surfaceActive: '#2f2434',
    text: '#d8c8d0', textMuted: '#8b7d86', accent: '#8b1a2f', danger: '#c0392b',
    border: '#332738', terminalBg: '#0f0b11', selection: '#3a2540',
    // 078 FR-005: its own text colour on the oxblood, 5.73:1 — the background colour was 2.06:1.
    onAccent: '#d8c8d0',
    syntax: {
      keyword: '#c96a86', string: '#b9a2c9', comment: '#7d6c78', number: '#d29a6a',
      type: '#9ec5c9', function: '#e0b7c6', variable: '#d8c8d0', operator: '#a893a0',
      punctuation: '#8b7d86', invalid: '#e05252',
    },
  }),
  // Windows Terminal: the classic console 16-colour family — steel blue, olive, brick.
  'Windows Terminal': () => makeTheme('Windows Terminal', {
    bg: '#0c0c0c', sidebar: '#0c0c0c', surface: '#1b1b1b', surfaceActive: '#2a2a2a',
    text: '#cccccc', textMuted: '#8a8a8a', accent: '#3a96dd', border: '#2a2a2a',
    terminalBg: '#0c0c0c', terminalFg: '#cccccc', selection: '#264f78', fontFamily: MONO,
    syntax: {
      keyword: '#61afef', string: '#98c379', comment: '#7f7f7f', number: '#d19a66',
      type: '#56b6c2', function: '#c8a2e0', variable: '#cccccc', operator: '#abb2bf',
      punctuation: '#9a9a9a', invalid: '#e06c75',
    },
  }),
  // Multi-hue Git Bash prompt on black (009, FR-001): light-grey text with green
  // (user@host), magenta (shell tag), yellow (path), teal and cyan (git branch)
  // accents — deliberately far from Matrix's mono-green identity.
  Bash: () => makeTheme('Bash', {
    bg: '#000000', sidebar: '#000000', surface: '#101010', surfaceActive: '#1c1c1c',
    text: '#d7d7d7', textMuted: '#8a8a8a', accent: '#2bd4ee', danger: '#d160c9',
    success: '#2ecc71', border: '#1aa08a', statusBar: '#000000',
    terminalBg: '#000000', terminalFg: '#d7d7d7', editorBg: '#000000', editorFg: '#d7d7d7',
    selection: '#264f4a', unsavedDot: '#e5c07b', fontFamily: MONO,
    // Bash's identity is the multi-hue prompt itself: green user@host, magenta shell tag, yellow
    // path, teal/cyan git branch. The syntax palette is drawn straight from those five.
    syntax: {
      keyword: '#d160c9', string: '#2ecc71', comment: '#7a7a7a', number: '#e5c07b',
      type: '#2bd4ee', function: '#5fd7ff', variable: '#d7d7d7', operator: '#b0b0b0',
      punctuation: '#9a9a9a', invalid: '#ff5f5f',
    },
  }),
  // SUBNET brand palette (009, FR-003/004): Deep Space Blue base, Neon Core Green
  // + Neon Cyan reserved for accents/active states (never large blocks), Burnt
  // Amber callouts, Gunmetal Grey chrome, Midnight Slate as the secondary surface.
  SUBNET: (): Theme => {
    const t = makeTheme('SUBNET', {
      bg: '#001B40', sidebar: '#001330', surface: '#303841', surfaceActive: '#3b4753',
      text: '#d6e6f5', textMuted: '#9fb0c2', accent: '#39FF14', danger: '#FF6F32',
      success: '#39FF14', border: '#4C4C4C', statusBar: '#001330',
      terminalBg: '#001B40', terminalFg: '#d6e6f5', editorBg: '#001B40', editorFg: '#d6e6f5',
      selection: '#0a3350', unsavedDot: '#FFE600',
      // 078 FR-005a: white on Burnt Amber is 2.77:1; Deep Space Blue on it is 6.15:1.
      onDanger: '#001B40',
      // The brand's own vocabulary: Neon Core Green and Neon Cyan as the two accents, Burnt Amber
      // for callouts, Electric Yellow for values — on Deep Space Blue.
      syntax: {
        keyword: '#39FF14', string: '#FFE600', comment: '#7d92a8', number: '#FF6F32',
        type: '#00EFFF', function: '#8CFF6B', variable: '#d6e6f5', operator: '#a8c4dc',
        // Burnt Amber is the brand's callout and belongs to NUMBERS here, so broken code takes a
        // distinct red. Two token types sharing one colour is two token types you cannot tell apart.
        punctuation: '#9fb0c2', invalid: '#FF3B4E',
      },
    });
    // Neon Cyan is the second accent — placed on the cursors so both neons appear
    // as active-state accents alongside Neon Core Green (highlights / hover).
    t.colours.terminalCursor = '#00EFFF';
    t.colours.editorCursor = '#00EFFF';
    return t;
  },
  // The Dark+ family it is named for: blue keywords, terracotta strings, olive comments.
  VSCode: () => makeTheme('VSCode', {
    bg: '#1e1e1e', sidebar: '#252526', surface: '#2d2d2d', surfaceActive: '#37373d',
    text: '#d4d4d4', textMuted: '#858585', accent: '#007acc', border: '#333333',
    terminalBg: '#1e1e1e', terminalFg: '#d4d4d4', editorBg: '#1e1e1e', selection: '#264f78',
    // 078 FR-005 (#716): white on its blue, as VS Code draws it — the background colour was 3.70:1.
    onAccent: '#ffffff',
    syntax: {
      keyword: '#569cd6', string: '#ce9178', comment: '#6a9955', number: '#b5cea8',
      type: '#4ec9b0', function: '#dcdcaa', variable: '#9cdcfe', operator: '#d4d4d4',
      punctuation: '#a0a0a0', invalid: '#f44747',
    },
  }),
  // VI/VIM's muted terminal palette: moss green, mustard, and a restrained slate.
  'VI-VIM': () => makeTheme('VI-VIM', {
    bg: '#1c1c1c', sidebar: '#161616', surface: '#262626', surfaceActive: '#303030',
    text: '#cccccc', textMuted: '#808080', accent: '#5f875f', border: '#303030',
    terminalBg: '#1c1c1c', selection: '#5f5f00', fontFamily: MONO,
    // 078 FR-005: black on the moss green, 5.12:1 — the background colour was 4.15:1.
    onAccent: '#000000',
    syntax: {
      keyword: '#87afd7', string: '#87af87', comment: '#6c6c6c', number: '#d7af5f',
      type: '#5fafaf', function: '#d7d7af', variable: '#cccccc', operator: '#afafaf',
      punctuation: '#949494', invalid: '#d75f5f',
    },
  }),
  // A light theme: dark, botanical hues on a pale green ground.
  'English Garden': () => makeTheme('English Garden', {
    bg: '#f0f4e8', sidebar: '#e5ecd6', surface: '#ffffff', surfaceActive: '#dfe8cd',
    text: '#2a3a1a', textMuted: '#5f6f4a', accent: '#6a8a3a', danger: '#a3502f',
    border: '#cdd9b5', terminalBg: '#f7faf0', terminalFg: '#2a3a1a', selection: '#cfe0a8',
    // 078 FR-005: a near-black green on the moss accent, 4.90:1 — the pale ground was 3.54:1.
    onAccent: '#0a0f05',
    syntax: {
      keyword: '#7a2f6a', string: '#3a6b2a', comment: '#5f6f4a', number: '#8a4b1a',
      type: '#1f5f6a', function: '#6a4a1a', variable: '#2a3a1a', operator: '#44563a',
      // Distinct from the comment hue: the body lift converges them if they start this close, and
      // brackets that read as comments are brackets you stop seeing.
      punctuation: '#6b6152', invalid: '#a3231a',
    },
  }),
  // Matrix is mono-green ON PURPOSE, and that is the hardest case: the palette has to stay
  // recognisably one hue while still telling ten token types apart. It does it with LUMINANCE
  // — bright phosphor for keywords down to dim green for punctuation — plus a single amber
  // for what is broken, because an error that is also green is an error you do not see.
  Matrix: () => makeTheme('Matrix', {
    bg: '#000000', sidebar: '#020402', surface: '#031003', surfaceActive: '#052205',
    text: '#00ff41', textMuted: '#0aa028', accent: '#00ff41', border: '#0a3a0a',
    terminalBg: '#000000', terminalFg: '#00ff41', selection: '#0f4f0f', fontFamily: MONO,
    syntax: {
      keyword: '#7dff9a', string: '#00e07a', comment: '#0a8a2a', number: '#b8ff6b',
      type: '#3affc0', function: '#c8ffd0', variable: '#00ff41', operator: '#4ade80',
      punctuation: '#28a745', invalid: '#ffb000',
    },
  }),
  // Cyberpunk reference palette (009, FR-005): near-black base, crimson + deep
  // maroon structure, bright-yellow highlights, pale-teal accents.
  // Cyberpunk: bright yellow highlights and pale teal against crimson-on-black.
  Cyberpunk: () => makeTheme('Cyberpunk', {
    bg: '#000000', sidebar: '#000000', surface: '#1a0209', surfaceActive: '#2a0410',
    text: '#f3e9ec', textMuted: '#b78a93', accent: '#55ead4', danger: '#c5003c',
    success: '#55ead4', border: '#880425', statusBar: '#000000',
    terminalBg: '#000000', terminalFg: '#f3e9ec', editorBg: '#000000', editorFg: '#f3e9ec',
    selection: '#3a0212', unsavedDot: '#f3e600', fontFamily: MONO,
    syntax: {
      keyword: '#ff2e63', string: '#f3e600', comment: '#a06070', number: '#ff9f1c',
      type: '#55ead4', function: '#7df9ff', variable: '#f3e9ec', operator: '#d0a8b4',
      punctuation: '#b78a93', invalid: '#ff3860',
    },
  }),
  // Claude: warm terracotta on toasted brown — earthy, low-glare, no neon anywhere.
  Claude: () => makeTheme('Claude', {
    bg: '#1a1613', sidebar: '#14100d', surface: '#262019', surfaceActive: '#332a20',
    text: '#e8e0d5', textMuted: '#a89b8a', accent: '#d97757', danger: '#c15f3c',
    border: '#332a20', terminalBg: '#161210', terminalFg: '#e8e0d5', selection: '#3d3020',
    syntax: {
      keyword: '#d97757', string: '#a3b18a', comment: '#8c8074', number: '#e0b070',
      type: '#89b4b8', function: '#e8c07d', variable: '#e8e0d5', operator: '#bfb3a4',
      punctuation: '#a89b8a', invalid: '#e05c4a',
    },
  }),
  // Debian: its crimson-swirl red, with cool complements so code does not read as all-error.
  Debian: () => makeTheme('Debian', {
    bg: '#1a1a1a', sidebar: '#141414', surface: '#242424', surfaceActive: '#2f2020',
    text: '#cccccc', textMuted: '#888888', accent: '#ff5c8f', danger: '#d70a53',
    border: '#553a3a', terminalBg: '#1a1a1a', selection: '#4a1226',
    // 078 FR-005c: the accent is a lighter pink so its count pill stands off the dark panels (5.95:1, was 3.36:1),
    // with black text on it (7.18:1). The crimson stays the danger colour.
    onAccent: '#000000',
    syntax: {
      keyword: '#ee5396', string: '#a2c4a0', comment: '#7a7a7a', number: '#e8a05c',
      type: '#79b8ca', function: '#d8b4dd', variable: '#cccccc', operator: '#b0b0b0',
      punctuation: '#949494', invalid: '#ff5c5c',
    },
  }),
  // Ubuntu: the aubergine-and-orange house palette.
  Ubuntu: () => makeTheme('Ubuntu', {
    bg: '#2c001e', sidebar: '#24001a', surface: '#3d0a2c', surfaceActive: '#4d1339',
    text: '#eeeeec', textMuted: '#b8a0b0', accent: '#e95420', danger: '#e95420',
    border: '#4d1339', terminalBg: '#300a24', terminalFg: '#eeeeec', selection: '#5c1a44',
    syntax: {
      keyword: '#e95420', string: '#aed581', comment: '#a08090', number: '#f0c674',
      type: '#77c4d3', function: '#dfbde0', variable: '#eeeeec', operator: '#c8b0bc',
      punctuation: '#b8a0b0', invalid: '#ff6f5e',
    },
  }),
};

/**
 * A record whose every entry is derived on its first read and kept — the same object on every read after,
 * as an eagerly built record would give, so `DEFAULT_THEMES.Light === DEFAULT_THEMES.Light` still holds.
 *
 * Why not derive them at import: each theme's search and selection colours are searched for, not written
 * down (`searchHighlights`, `inactiveSelection` — thousands of ΔE00 measurements each), and all fourteen
 * cost ~65 ms at import on a fast Linux machine. `@throng/core` is imported by every renderer window before
 * its first paint, so every window paid that for themes it never shows — and the Resource Monitor's cold
 * open, which must show its loading state within 1 s of the click (055 SC-002), crossed the second on a
 * hosted macOS runner. Reading an entry, enumerating the record (`Object.entries`, a spread, `JSON.stringify`)
 * derives what it reads, so every caller that wants all of them still gets all of them.
 */
function derivedOnRead<T>(entries: readonly (readonly [string, () => T])[]): Record<string, T> {
  const record: Record<string, T> = {};
  for (const [name, derive] of entries) {
    let value: T | undefined;
    Object.defineProperty(record, name, { enumerable: true, get: () => (value ??= derive()) });
  }
  return record;
}

/**
 * The 14 bundled default themes, each derived on first read ({@link derivedOnRead}). `VI/VIM` is stored as
 * `VI-VIM` because a `/` is not a valid file-name segment (themes are one file per name).
 */
export const DEFAULT_THEMES: Record<string, Theme> = derivedOnRead(
  Object.entries(DEFAULT_THEME_DEFINITIONS).map(([name, derive]) => [name, () => withThemeTints(derive())] as const),
);

/** #750 — a bundled theme with its tints derived from its own colours, after every hand-tuned colour has landed. */
function withThemeTints(theme: Theme): Theme {
  const colours = theme.colours;
  return { ...theme, colours: { ...colours, ...deriveTintColours((token) => resolveSplitColour(theme, token)) } };
}

/** All installable default themes, including the built-in `throng` (restore source). */

/** Blend `a` into `b` by `t` (0 = all b, 1 = all a). Both are `#rrggbb`. */
function mix(a: string, b: string, t: number): string {
  const parse = (h: string): [number, number, number] => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const ch = (x: number, y: number): string =>
    Math.round(x * t + y * (1 - t))
      .toString(16)
      .padStart(2, '0');
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
}

/**
 * `preferred` if it reads on `surface`; otherwise white or black, whichever does.
 *
 * A theme's ordinary text colour usually works on a surface derived from its own background — but
 * "usually" is not a guarantee, and the one case it fails is the one where the user cannot read the
 * message telling them what went wrong.
 */
function readableOn(surface: string, preferred: string): string {
  const lum = (h: string): number => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
  };
  const ratio = (x: string, y: string): number => {
    const [a, b] = [lum(x), lum(y)].sort((m, n) => n - m) as [number, number];
    return (a + 0.05) / (b + 0.05);
  };
  if (ratio(surface, preferred) >= 4.5) return preferred;
  return ratio(surface, '#ffffff') >= ratio(surface, '#000000') ? '#ffffff' : '#000000';
}

export const ALL_DEFAULT_THEMES: Record<string, Theme> = derivedOnRead([
  ['throng', () => THRONG_THEME],
  ...Object.keys(DEFAULT_THEME_DEFINITIONS).map((name) => [name, () => DEFAULT_THEMES[name]!] as const),
]);
