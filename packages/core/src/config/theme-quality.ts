/**
 * Theme-quality guards (feature 009). Pure colour maths and the automated
 * distinctness + contrast assertions that keep bundled themes visually distinct
 * and legible. No OS/DOM — safe in @throng/core.
 *
 * - Distinctness: CIEDE2000 (ΔE00) mean token-pair distance across the colour
 *   tokens two themes share. (The OQ-1 answer specified the minimum, but minimum
 *   is degenerate on the real themes — every pair shares an identical token — so
 *   the robust mean is used; see themePairDistance and research.md R1.) Threshold
 *   calibrated to sit just below the closest legitimate bundled pair.
 * - Contrast: WCAG 2.1 relative-luminance ratio over an enumerated pairing list;
 *   AA thresholds (4.5:1 body, 3:1 large/UI). Hard failure for the in-scope
 *   themes only; out-of-scope shortfalls are reported, not thrown.
 */
import { THRONG_THEME, ignoredEntryOpacityOf, type Theme } from './theme.js';
import { parseHexAlpha, toHex } from './colour.js';
import { isTintToken } from './tint-colours.js';
import { channelToLinear, contrastRatio, hexToRgb, readableTextOn, relativeLuminance, type Rgb } from './colour-math.js';
import { FILE_ICON_CATEGORY_TOKENS, FILE_ICON_MIN_CONTRAST } from './file-icon-colours.js';

// The WCAG maths lives in colour-math.ts (a leaf, so theme.ts can use it too); re-exported unchanged.
export { contrastRatio, hexToRgb, readableTextOn, relativeLuminance, type Rgb };

export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** sRGB (0–255) → CIE XYZ (D65). */
function rgbToXyz(rgb: Rgb): { x: number; y: number; z: number } {
  const r = channelToLinear(rgb.r);
  const g = channelToLinear(rgb.g);
  const b = channelToLinear(rgb.b);
  return {
    x: r * 0.4124564 + g * 0.3575761 + b * 0.1804375,
    y: r * 0.2126729 + g * 0.7151522 + b * 0.072175,
    z: r * 0.0193339 + g * 0.119192 + b * 0.9503041,
  };
}

/** CIE XYZ (D65) → CIE L*a*b*. */
export function rgbToLab(rgb: Rgb): Lab {
  const { x, y, z } = rgbToXyz(rgb);
  // D65 reference white.
  const xn = 0.95047;
  const yn = 1.0;
  const zn = 1.08883;
  const f = (t: number): number =>
    t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27) * t / 116 + 16 / 116;
  const fx = f(x / xn);
  const fy = f(y / yn);
  const fz = f(z / zn);
  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

const deg2rad = (d: number): number => (d * Math.PI) / 180;
const rad2deg = (r: number): number => (r * 180) / Math.PI;

/** CIEDE2000 colour difference (ΔE00). Symmetric; 0 for identical colours. */
export function ciede2000(a: Lab, b: Lab): number {
  const kL = 1;
  const kC = 1;
  const kH = 1;

  const c1 = Math.hypot(a.a, a.b);
  const c2 = Math.hypot(b.a, b.b);
  const cBar = (c1 + c2) / 2;
  const cBar7 = cBar ** 7;
  const g = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)));

  const a1p = (1 + g) * a.a;
  const a2p = (1 + g) * b.a;
  const c1p = Math.hypot(a1p, a.b);
  const c2p = Math.hypot(a2p, b.b);

  const h1p = hpF(a.b, a1p);
  const h2p = hpF(b.b, a2p);

  const dLp = b.L - a.L;
  const dCp = c2p - c1p;
  const dhp = dhpF(c1p, c2p, h1p, h2p);
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin(deg2rad(dhp) / 2);

  const lBarP = (a.L + b.L) / 2;
  const cBarP = (c1p + c2p) / 2;
  const hBarP = aHpF(c1p, c2p, h1p, h2p);

  const t =
    1 -
    0.17 * Math.cos(deg2rad(hBarP - 30)) +
    0.24 * Math.cos(deg2rad(2 * hBarP)) +
    0.32 * Math.cos(deg2rad(3 * hBarP + 6)) -
    0.2 * Math.cos(deg2rad(4 * hBarP - 63));

  const dTheta = 30 * Math.exp(-(((hBarP - 275) / 25) ** 2));
  const cBarP7 = cBarP ** 7;
  const rc = 2 * Math.sqrt(cBarP7 / (cBarP7 + 25 ** 7));
  const sl = 1 + (0.015 * (lBarP - 50) ** 2) / Math.sqrt(20 + (lBarP - 50) ** 2);
  const sc = 1 + 0.045 * cBarP;
  const sh = 1 + 0.015 * cBarP * t;
  const rt = -Math.sin(deg2rad(2 * dTheta)) * rc;

  return Math.sqrt(
    (dLp / (kL * sl)) ** 2 +
      (dCp / (kC * sc)) ** 2 +
      (dHp / (kH * sh)) ** 2 +
      rt * (dCp / (kC * sc)) * (dHp / (kH * sh)),
  );
}

function hpF(x: number, y: number): number {
  if (x === 0 && y === 0) return 0;
  const h = rad2deg(Math.atan2(x, y));
  return h >= 0 ? h : h + 360;
}

function dhpF(c1p: number, c2p: number, h1p: number, h2p: number): number {
  if (c1p * c2p === 0) return 0;
  const diff = h2p - h1p;
  if (Math.abs(diff) <= 180) return diff;
  return diff > 180 ? diff - 360 : diff + 360;
}

function aHpF(c1p: number, c2p: number, h1p: number, h2p: number): number {
  if (c1p * c2p === 0) return h1p + h2p;
  if (Math.abs(h1p - h2p) <= 180) return (h1p + h2p) / 2;
  if (h1p + h2p < 360) return (h1p + h2p + 360) / 2;
  return (h1p + h2p - 360) / 2;
}

/**
 * Distance between two theme palettes: the MEAN CIEDE2000 across the colour
 * tokens they share.
 *
 * NOTE (deviation from the literal OQ-1 answer — flagged for ratification): the
 * clarification specified the *minimum* token-pair distance. Measured against the
 * real bundled themes, minimum is degenerate — every pair shares at least one
 * identical token (pure-black backgrounds, and the shared `danger`/`success`/
 * `unsavedDot` defaults), so the minimum is 0.00 for ALL pairs and cannot
 * distinguish twins from distinct themes. The mean is the robust whole-palette
 * measure that actually separates near-clones (small mean) from distinct themes
 * (large mean), and — because it averages over ~28 tokens — a single differing
 * accent still cannot rescue an otherwise-cloned palette (the concern behind the
 * "not mean" instruction is quantitatively negligible over a full palette). See
 * research.md R1/R2 and the feature report.
 */
export function themePairDistance(a: Theme, b: Theme): number {
  let sum = 0;
  let n = 0;
  for (const token of Object.keys(a.colours)) {
    // #750 — a tint is a translucent copy of a colour this already measures; counting it would weigh that colour twice.
    if (isTintToken(token)) continue;
    const bv = b.colours[token];
    if (bv === undefined) continue;
    sum += ciede2000(rgbToLab(hexToRgb(a.colours[token])), rgbToLab(hexToRgb(bv)));
    n += 1;
  }
  return n === 0 ? 0 : sum / n;
}

export interface ClosestPair {
  a: string;
  b: string;
  delta: number;
}

/** The closest pair (smallest mean token-pair distance) among the themes. */
export function closestPair(themes: readonly Theme[]): ClosestPair {
  let best: ClosestPair = { a: '', b: '', delta: Infinity };
  for (let i = 0; i < themes.length; i += 1) {
    for (let j = i + 1; j < themes.length; j += 1) {
      const delta = themePairDistance(themes[i], themes[j]);
      if (delta < best.delta) best = { a: themes[i].name, b: themes[j].name, delta };
    }
  }
  return best;
}

/**
 * The measured mean-token-pair distance of the closest LEGITIMATE bundled pair,
 * recorded for audit. The distinctness threshold sits just below this so every
 * current legitimate pair passes while an exact/near duplicate (mean → 0) fails.
 * Value confirmed by the distinctness test.
 */
/**
 * Recalibrated when 024 added the `warning` token. Every shipped theme takes the same amber default
 * for it, and a token they all share lowers the MEAN pairwise difference by construction — the
 * themes are no more alike than they were, the average simply has one more identical term in it.
 * The threshold below is unchanged, which is the part that actually guards against twins.
 */
/**
 * Re-measured again by 043 FR-067, which moved `searchMatch` in all fifteen themes onto the neutral
 * axis: 6.198241990668451 → 6.181917223974843, a drop of 0.016. The mean is over ~48 shared tokens,
 * so one token moving in every theme moves it by construction — and this one moved TOWARDS the
 * neutral in every theme, which is a small pull together rather than any of the themes becoming
 * more alike in character. `DISTINCTNESS_THRESHOLD` is untouched at 4.3, with 1.87 of headroom.
 *
 * Re-measured by 045 FR-138, which added `linkUnderline` and `linkUnderlineHover` to every theme,
 * each equal to that theme's `accent`: 6.181917223974843 → 6.286824864632278. The mirror of 024's
 * case — two more terms that DIFFER between themes, because accents do, so the mean rises by
 * construction with no theme changing character. The threshold is untouched at 4.3.
 *
 * Re-measured by 045's round four (FR-165g), which added `linkHintBackground`, `linkHintText` and
 * `linkHintBorder` to every theme, each equal to that theme's `surfaceActive`/`text`/`border`
 * respectively: 6.286824864632278 → 6.173849811284115. `warning`'s case again rather than
 * `linkUnderline`'s: these three terms are carved-out roles that already sit close together within a
 * theme (a card surface, its body text, a hairline), so three more near-identical terms pull the mean
 * DOWN by construction, with no theme becoming more alike in character. The threshold is untouched at
 * 4.3, and the closest pair still clears it with 1.87 of headroom.
 *
 * Re-measured by 046 iterate round 1 (FR-072), which added `categoryHeaderBackground` to every
 * theme, equal to that theme's `surfaceActive` (review finding IMPORTANT 5 moved it off `sidebarBg`,
 * which had failed to read as a visibly distinct header strip): 6.173849811284115 →
 * 6.169180177612861. `warning`'s case again: `linkHintBackground` already follows `surfaceActive`
 * too, so this is a FOURTH near-identical term alongside it, pulling the mean DOWN by construction,
 * with no theme becoming more alike in character. The threshold is untouched at 4.3, and the
 * closest pair still clears it with comfortable headroom.
 *
 * Re-measured by 047 FR-074, which added `searchMatchBorder` — the ordinary find match's outline, a
 * neutral tint of each theme's editor text — to every theme: 6.169180177612861 → 6.155814166374773.
 * `warning`'s case once more: a neutral grey sits close to its counterparts across themes, so the
 * mean drops by construction with no theme becoming more alike in character. The threshold is
 * untouched at 4.3.
 *
 * Re-measured by 049 (FR-018a, FR-025), which added `searchMatchOccurrence` (equal to `searchMatch`),
 * `searchMatchOccurrenceInactive` (a quieter neutral tint) and `editorSelectionInactive` (the selection
 * pulled toward the page) to every theme: 6.155814166374773 → 6.093435722242142. `warning`'s case:
 * three more terms that sit near the page and near counterparts every theme already has, so the mean
 * drops by construction with no theme becoming more alike in character. The threshold is untouched at
 * 4.3.
 *
 * Re-measured by 057 (R11), which added `attentionMark` (each theme's accent) and `attentionFailedMark`
 * (its danger colour, or the shared red where that equals the accent) to every theme: 6.093435722242142
 * → 6.061137717854353. Both are copies of colours the theme already carries, so the mean drops by
 * construction with no theme becoming more alike in character. The threshold is untouched at 4.3.
 *
 * Re-measured by 057 round 13 (FR-139), which retired `attentionFailedMark`: 6.061137717854353 →
 * 6.137860980105675. One shared token fewer, so the mean moves back up by construction; no hue changed.
 *
 * Re-measured by 069 FR-061, which added the seven file icon category colours to every theme:
 * 6.137860980105675 → 5.88067402240191. Each category keeps one hue in every theme and only its
 * lightness follows the theme, so seven near-alike tokens join the mean and pull it down by construction;
 * no existing colour changed. The threshold is untouched at 4.3, and the closest pair clears it with 1.58
 * of headroom.
 *
 * Re-measured by 069 FR-064, which added `fileIconOther`, the unknown file's grey: 5.88067402240191 →
 * 5.848699684485654. One more token that is grey in every theme, so the mean moves down by construction; no
 * existing colour changed, and the closest pair still clears the untouched 4.3.
 *
 * Re-measured by 075 FR-022, which added the seven callout colour roles to every theme: 5.848699684485654 →
 * 5.53090129134425. Like the file icon colours, each role keeps one hue in every theme and only its lightness
 * follows the theme's editor background, so seven near-alike tokens pull the mean down by construction; no
 * existing colour changed. The threshold is untouched at 4.3, with 1.23 of headroom.
 *
 * Re-measured by #105, which walked seven bundled themes' editor selection (and with it their inactive selection)
 * toward the editor body until the code on it reads: 5.53090129134425 → 5.570747641805847. The closest pair moves
 * apart; the threshold is untouched at 4.3.
 *
 * Re-measured by 078 FR-005, which set VSCode's text on its accent fill to white (it was the background colour):
 * 5.570747641805847 → 5.656250952178967. The closest pair is Windows Terminal and VSCode, and it moves apart; the
 * threshold is untouched at 4.3.
 *
 * Re-measured by #750, which made `linkUnderline` a translucent tint and so left it out of the mean (a tint repeats a
 * colour the mean already counts): 5.656250952178967 → 5.628548438111352. Same pair, threshold untouched.
 *
 * Re-measured by #799, which added `fileIconPdf`, the PDF icon's red, to every theme: 5.628548438111352 →
 * 5.568670263237827. One more token that keeps its hue in every theme, so the mean moves down by construction; no
 * existing colour changed, and the threshold is untouched at 4.3.
 */
export const CLOSEST_LEGITIMATE_PAIR_DELTA = 5.568670263237827;

/**
 * Hard distinctness gate: no two bundled themes may be closer than this mean ΔE00. A
 * duplicated/near-cloned theme (mean → 0) fails; every current legitimate pair passes; the
 * recoloured Bash sits ~20 from Matrix. See research.md R2.
 *
 * This constant is a MEASUREMENT, and it has now been re-derived four times — by 013, by 018, by
 * 016, and again here where 016 and 018 met. The reason it keeps moving is worth stating plainly,
 * because every move looks like a regression and none of them is: the metric is a MEAN over the
 * colour tokens two themes SHARE, so *any* change to the token set moves it, including one that
 * adds a token whose value is identical everywhere — the denominator changes even when no hue does.
 *
 * The two features enlarged the palette independently and neither's measurement survives the merge:
 *   - 016 measured 7.186 (throng vs Windows Terminal) with its 13 syntax/status-strip tokens, but
 *     without 018's.
 *   - 018 measured 4.403 (Windows Terminal vs VSCode) with its split roles, scrollbar trio,
 *     `accentText` and the error pair, but without 016's.
 * Taking either number on faith would have shipped a gate calibrated against a palette that no
 * longer exists. Re-measured against the MERGED token set — the only palette the application
 * actually has — the closest legitimate pair is 6.925.
 *
 * It lands BETWEEN the two, and that is the expected shape rather than a coincidence: 016's syntax
 * hues are drawn from each theme's own character and push the palettes apart, while 018's error pair
 * is DERIVED from every theme's existing `danger` and `bg`, so it adds real separation but less of
 * it — pulling the mean back down from 7.186 without approaching 018's pre-016 4.403.
 *
 * The gate itself is unchanged at 4.3, with 2.63 of headroom. It has never been loosened to
 * accommodate a measurement, and it was not loosened here: it still sits below the closest
 * legitimate pair, while a near-clone (mean → 0) fails it by a mile. The constant follows the
 * measurement, never the other way round.
 */
export const DISTINCTNESS_THRESHOLD = 4.3;

/** Throw if any two themes are closer than DISTINCTNESS_THRESHOLD (names the pair). */
export function assertDistinct(themes: readonly Theme[]): void {
  const offenders: string[] = [];
  for (let i = 0; i < themes.length; i += 1) {
    for (let j = i + 1; j < themes.length; j += 1) {
      const delta = themePairDistance(themes[i], themes[j]);
      if (delta < DISTINCTNESS_THRESHOLD) {
        offenders.push(`${themes[i].name} vs ${themes[j].name} (meanΔE00=${delta.toFixed(3)})`);
      }
    }
  }
  if (offenders.length) {
    throw new Error(
      `themes too close (< ${DISTINCTNESS_THRESHOLD} mean ΔE00): ${offenders.join('; ')}`,
    );
  }
}

/**
 * The three pairs that must be mutually distinguishable inside ONE theme (043, FR-067 / R24).
 *
 * ══ WHY THESE THREE AND NOT A CONTRAST RATIO ══
 *
 * Everything else in this file measures a FOREGROUND on a BACKGROUND and asks whether the text
 * survives. `SYNTAX_ON_MATCH` does exactly that for these two fills, and it is the whole of what
 * governed them before FR-067: ten hues on two surfaces at 4.5:1. Nothing asked whether the two
 * surfaces differ FROM EACH OTHER, so a theme could paint hard-select and soft-select the same
 * colour and pass the build — which is what the derivation did on the dark themes.
 *
 * The instrument is CIEDE2000, not a WCAG ratio, and the choice is not stylistic. A contrast ratio
 * is a LUMINANCE ratio designed for text legibility: two fills differing mainly in hue or chroma can
 * be obvious at a glance and still score near 1:1, and a ratio gate would also fight the readability
 * walk that constrains these surfaces in the first place — that walk IS a luminance constraint, so
 * gating the same axis leaves the derivation nowhere to go. ΔE00 is the machinery this file already
 * carries for "are these two colours different enough", used for exactly that question across theme
 * pairs (`themePairDistance`); FR-067 asks it of three token pairs inside one theme instead.
 */
export const MATCH_SURFACE_PAIRS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['searchMatch', 'searchMatchCurrent'] as const),
  Object.freeze(['searchMatch', 'editorBg'] as const),
  Object.freeze(['searchMatchCurrent', 'editorBg'] as const),
]);

/**
 * The measured SMALLEST of the three gaps across every theme in `ALL_DEFAULT_THEMES`, recorded for
 * audit exactly as `CLOSEST_LEGITIMATE_PAIR_DELTA` is. Confirmed by `theme-match-distinctness.test.ts`.
 *
 * Measured 2026-09-09, after the two-axis re-derivation and `throng`'s hand-set literals, over all
 * fifteen: the smallest gap is **Snake's `searchMatch` ↔ `editorBg` at 3.766**, its second-smallest
 * is Snake's `searchMatch` ↔ `searchMatchCurrent` at 3.932, and no other theme falls below English
 * Garden's 5.458. Before the re-derivation the same measurement was **2.85** — below the floor,
 * which is the shipped defect FR-067 names.
 *
 * The binding theme is **Snake**, and it is worth naming why it binds rather than treating the
 * number as arbitrary. Snake's accent (`#8a9a5b`) and its editor foreground (`#c8d0b0`) are the same
 * olive family, so the accent ray and the neutral ray point in nearly the same direction and the two
 * axes buy less separation there than anywhere else; its current match sits only ΔE00 6.80 off its
 * own page to begin with, because that is as far as the readability walk will tint it. Snake is the
 * theme to re-measure first if this constant ever has to move.
 *
 * Re-measured 2026-10-02 for 049 FR-009a, which holds the two fills ΔE00 9.0 apart: on Snake, VI-VIM and English
 * Garden the ordinary fill moved off the neutral ray to reach that, and toward the page — never nearer it than the
 * floor plus 0.6 (`separatedMatch`), so the headroom this measurement must keep is kept rather than spent. The
 * smallest gap is now **VI-VIM's `searchMatch` ↔ `editorBg` at 3.636** (Snake 3.81, English Garden 3.83). The 3.0
 * floor was not moved; the ordinary match also carries its own outline (047 FR-074).
 */
export const CLOSEST_MATCH_SURFACE_DELTA = 3.636323864275396;

/**
 * The floor a theme's three match-surface gaps must clear (043, FR-067).
 *
 * A MEASUREMENT, and it is calibrated from both ends, which is what stops it being a ratchet:
 *
 *   - from ABOVE by the re-derivation — `CLOSEST_MATCH_SURFACE_DELTA` above is the smallest of the
 *     three gaps across all fifteen bundled themes, taken AFTER the two-axis derivation landed
 *     (043 M1), never before. The constant follows the measurement, never the other way round;
 *   - from BELOW by the metric itself — ΔE00 ≈ 2.3 is the standard just-noticeable difference for
 *     surface colours, so a floor beneath that would permit a pair that is, by the instrument's own
 *     definition, one colour. That half of the calibration does not come from the themes at all,
 *     and it is the half that makes this a rule rather than a record of what the themes manage.
 *
 * 3.0 sits **0.766 below the measured 3.766** (20% headroom, the same shape as
 * `DISTINCTNESS_THRESHOLD`'s 4.3 against 6.198) and 0.7 above the just-noticeable difference. It has
 * never been lowered to accommodate a theme. On the derivation as shipped before 043, Snake failed
 * it outright at 2.85, and four more themes sat within two units of it — English Garden 4.50,
 * Bash 4.49, VI-VIM 4.57, Cyberpunk 4.98 — where they now measure 5.458, 6.150, 5.678 and 7.154.
 */
export const MATCH_DISTINCTNESS_THRESHOLD = 3.0;

/**
 * 049 FR-009a / SC-003a — the floor between the ordinary-match and current-match FILLS, raised from
 * {@link MATCH_DISTINCTNESS_THRESHOLD} for that one pair. Calibrated by hand-testing, not by the themes: the
 * maintainer judged the current match hard to pick out on Snake (3.93), English Garden (5.46) and VI-VIM (7.49)
 * and easy on Claude (9.47), VSCode (12.17), Cyberpunk (13.24) and Debian (22.88). 9.0 sits under the weakest
 * theme judged good. (Matrix was judged poor at 10.66, green on green; FR-009b's 2 px outline answers it.)
 */
export const CURRENT_MATCH_SEPARATION = 9.0;

/**
 * 049 FR-025a / SC-003a — how far the inactive selection must sit from the page. The maintainer found some
 * themes' inactive selection hard to see (the lowest then: English Garden 5.94, Bash 6.61, Windows Terminal
 * 6.69); the floor is the same 9.0 accepted for the current match.
 */
export const INACTIVE_SELECTION_FROM_PAGE = 9.0;

export interface MatchDistinctnessResult {
  /** the first token of the pair. */
  a: string;
  /** the second token of the pair. */
  b: string;
  /** measured CIEDE2000 between the two resolved colours. */
  delta: number;
  /** the floor the pair must clear. */
  min: number;
  pass: boolean;
}

/** Measure all three FR-067 pairs for one theme (colours resolve within the theme). */
export function measureMatchDistinctness(theme: Theme): MatchDistinctnessResult[] {
  return MATCH_SURFACE_PAIRS.map(([a, b]) => {
    const ca = theme.colours[a];
    const cb = theme.colours[b];
    const delta = ca && cb ? ciede2000(rgbToLab(hexToRgb(ca)), rgbToLab(hexToRgb(cb))) : 0;
    return { a, b, delta, min: MATCH_DISTINCTNESS_THRESHOLD, pass: delta >= MATCH_DISTINCTNESS_THRESHOLD };
  });
}

/** The FR-067 pairs a theme fails (empty if all three clear the floor). */
export function matchDistinctnessFailures(theme: Theme): MatchDistinctnessResult[] {
  return measureMatchDistinctness(theme).filter((r) => !r.pass);
}

export interface ClosestMatchSurfacePair {
  theme: string;
  a: string;
  b: string;
  delta: number;
}

/** The smallest of the three gaps across the given themes — the measurement M1 records. */
export function closestMatchSurfacePair(themes: readonly Theme[]): ClosestMatchSurfacePair {
  let best: ClosestMatchSurfacePair = { theme: '', a: '', b: '', delta: Infinity };
  for (const theme of themes) {
    for (const r of measureMatchDistinctness(theme)) {
      if (r.delta < best.delta) best = { theme: theme.name, a: r.a, b: r.b, delta: r.delta };
    }
  }
  return best;
}

/**
 * Hard gate for FR-067: throw if any theme renders an ordinary match and the current match
 * indistinguishably from each other, or either indistinguishably from the surface behind them.
 *
 * Build-blocking, and scoped to whatever it is handed — which callers MUST make
 * `ALL_DEFAULT_THEMES` and never `DEFAULT_THEMES` (plan D5). Fourteen bundled themes are derived by
 * `makeTheme` and are maintained by the derivation; `throng` is hand-authored and is not, so a gate
 * over the derived set would go on passing while the one theme every user sees first drifted.
 */
export function assertMatchDistinctness(themes: readonly Theme[]): void {
  const problems: string[] = [];
  for (const theme of themes) {
    for (const f of matchDistinctnessFailures(theme)) {
      problems.push(`${theme.name}: ${f.a} vs ${f.b} = ΔE00 ${f.delta.toFixed(2)} (needs ${f.min})`);
    }
  }
  if (problems.length) {
    throw new Error(
      `search-match surfaces are not mutually distinguishable (< ${MATCH_DISTINCTNESS_THRESHOLD} ΔE00): ${problems.join('; ')}`,
    );
  }
}

/** WCAG 2.1 AA thresholds. */
export const WCAG_AA_BODY = 4.5;
export const WCAG_AA_LARGE_UI = 3.0;

export interface ContrastPairing {
  /** foreground colour token. */
  fg: string;
  /** background colour token. */
  bg: string;
  /** required minimum WCAG ratio. */
  min: number;
  /** human label for diagnostics. */
  label: string;
  /**
   * 081 FR-071 — the foreground is drawn faded: `ignoredEntry` blends it over the background at the theme's
   * `sizes.ignoredEntryOpacity` before it is measured.
   */
  fade?: 'ignoredEntry';
  /** A wash drawn over `bg` first: a translucent tint token (#750), composited at its own alpha. */
  wash?: string;
}

/** `fg` drawn at `alpha` (0–1) over the opaque `bg`, composited per sRGB channel as the browser does. */
export function blendOver(fg: string, bg: string, alpha: number): string {
  const a = hexToRgb(fg);
  const b = hexToRgb(bg);
  const mix = (x: number, y: number): string =>
    Math.round(x * alpha + y * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(a.r, b.r)}${mix(a.g, b.g)}${mix(a.b, b.b)}`;
}

/**
 * 081 FR-071 — tree text on an entry git ignores, faded, on each background a tree row is drawn on: the pane, a
 * hovered row, a selected row, the active file's wash and a drop target's (explorer.css). At 3:1: the fade marks the
 * entry as secondary, and secondary text is held to the muted-text floor.
 */
const FADED_TREE_TEXT: readonly ContrastPairing[] = [
  { fg: 'text', bg: 'sidebarBg', min: WCAG_AA_LARGE_UI, fade: 'ignoredEntry', label: 'faded ignored text on the tree' },
  { fg: 'text', bg: 'hoverSurface', min: WCAG_AA_LARGE_UI, fade: 'ignoredEntry', label: 'faded ignored text on a hovered row' },
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_LARGE_UI, fade: 'ignoredEntry', label: 'faded ignored text on a selected row' },
  {
    fg: 'text',
    bg: 'sidebarBg',
    min: WCAG_AA_LARGE_UI,
    fade: 'ignoredEntry',
    wash: 'explorerActiveFile',
    label: 'faded ignored text on the active file',
  },
  {
    fg: 'text',
    bg: 'sidebarBg',
    min: WCAG_AA_LARGE_UI,
    fade: 'ignoredEntry',
    wash: 'explorerDropTarget',
    label: 'faded ignored text on a drop target',
  },
  // #750 — a Notifications panel row is its tint layered over the panel's raised surface.
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_BODY, wash: 'notificationErrorTint', label: 'text on a error row in the Notifications panel' },
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_BODY, wash: 'notificationWarningTint', label: 'text on a warning row in the Notifications panel' },
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_BODY, wash: 'notificationAttentionTint', label: 'text on an attention row in the Notifications panel' },
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_BODY, wash: 'notificationInfoTint', label: 'text on an info row in the Notifications panel' },
  { fg: 'text', bg: 'surfaceActive', min: WCAG_AA_BODY, wash: 'notificationSuccessTint', label: 'text on a success row in the Notifications panel' },
];

/** Every `syntax*` token a theme paints code with, sorted for a stable pairing order. */
function syntaxTokensOf(theme: Theme): string[] {
  return Object.keys(theme.colours)
    .filter((token) => token.startsWith('syntax'))
    .sort();
}

/**
 * The tokens code is painted with (016, FR-006), DERIVED from the canonical registry (019, FR-026).
 *
 * This was a hand-list of ten names, and the hand-list IS the bug #83 reports: 016 added these
 * tokens and nobody added the matching pairings, because nothing forced them to. Restating the
 * names here would leave the same escape hatch one level down — a future `syntaxDecorator` added to
 * the themes and forgotten here would be invisible to every guard below. `THRONG_THEME` is the
 * right source: it is the always-complete theme every other theme falls back to, and the one theme
 * that bypasses `makeTheme`'s legibility lift.
 */
export const SYNTAX_TOKENS: readonly string[] = syntaxTokensOf(THRONG_THEME);

/**
 * The floor for a syntax hue on the editor body (019, C3/FR-025).
 *
 * WCAG AA body text (`WCAG_AA_BODY`, 4.5:1) is the FLOOR, not the gate. `makeTheme` already lifts
 * every syntax seed to 6:1 against `editorBg` (`default-themes/index.ts`, `syntaxAndSearch`),
 * because a search-match surface can only be tinted as far as the WEAKEST syntax hue still reads on
 * it: a comment authored at exactly 4.5:1 on the body leaves NO budget and collapses the search
 * highlight to invisibility. So a 4.5 gate here would be WEAKER than the derivation it exists to
 * protect — it would admit exactly the theme the lift is written to prevent, and report nothing.
 * 6.0 is throng's house standard for code on the editor body, and it is what the shipped themes
 * already meet: all ten tokens across all fifteen bundled themes measure ≥6.01:1.
 */
export const SYNTAX_BODY_MIN = 6.0;

/**
 * Every syntax colour, measured on BOTH search-match surfaces (016, FR-007a).
 *
 * This is the pairing set that makes FR-007a mean something. A search match is drawn as a
 * BACKGROUND beneath the code, so highlighted code keeps its colours rather than flattening into
 * a solid block — which means every one of the ten syntax hues must stay legible on top of both
 * match surfaces, not merely on the editor body. Generated from the token list rather than typed
 * out twenty times, so a new syntax token cannot be added without being measured.
 */
const SYNTAX_ON_MATCH: readonly ContrastPairing[] = SYNTAX_TOKENS.flatMap((fg) => [
  { fg, bg: 'searchMatch', min: WCAG_AA_BODY, label: `${fg} on a search match` },
  { fg, bg: 'searchMatchCurrent', min: WCAG_AA_BODY, label: `${fg} on the current search match` },
]);

/** A syntax hue measured on the editor body — the background it is painted on nearly always. */
const syntaxOnBodyPairing = (fg: string): ContrastPairing => ({
  fg,
  bg: 'editorBg',
  min: SYNTAX_BODY_MIN,
  label: `${fg} on the editor background`,
});

/**
 * The floor for a syntax hue on the editor SELECTION (#105): WCAG AA body text.
 *
 * Not the body's 6:1. That headroom pays for the search tint drawn over the body; nothing is drawn over a
 * selection, so it is measured as the search-match surfaces are (`SYNTAX_ON_MATCH`), the other backgrounds code is
 * painted on. `makeTheme` derives each bundled theme's selection to clear it (`readableSelection`).
 */
export const SYNTAX_SELECTION_MIN = WCAG_AA_BODY;

/** A syntax hue measured on the editor selection — the background selected code is painted on (#105). */
const syntaxOnSelectionPairing = (fg: string): ContrastPairing => ({
  fg,
  bg: 'editorSelection',
  min: SYNTAX_SELECTION_MIN,
  label: `${fg} on the editor selection`,
});

/**
 * Every syntax colour, measured on the EDITOR SELECTION (#105).
 *
 * 019 derived the body pairings and stopped there, yet a selected line paints every token in it on the selection.
 * DERIVED from `SYNTAX_TOKENS` as the body pairings are, so a token added later is measured on both backgrounds.
 */
const SYNTAX_ON_SELECTION: readonly ContrastPairing[] = SYNTAX_TOKENS.map(syntaxOnSelectionPairing);

/**
 * Every syntax colour, measured on the EDITOR BODY (019, FR-025/#83).
 *
 * The existing pairings measure the syntax hues against the two SEARCH-MATCH surfaces only — the
 * background beneath a handful of characters, occasionally — while `editorBg` is the background for
 * the overwhelming majority of a source file and was never measured at all. DERIVED from
 * `SYNTAX_TOKENS` (FR-026), so a token added later is measured without anyone editing a list.
 */
const SYNTAX_ON_BODY: readonly ContrastPairing[] = SYNTAX_TOKENS.map(syntaxOnBodyPairing);

/**
 * The enumerated foreground-on-background pairings measured for every theme
 * (FR-016). Body text at 4.5:1; muted text, gutter, and UI/button components at
 * 3:1 (accents are UI components — this is what lets SUBNET keep its neons).
 */
export const CONTRAST_PAIRINGS: readonly ContrastPairing[] = [
  { fg: 'text', bg: 'appBg', min: WCAG_AA_BODY, label: 'body text on app background' },
  { fg: 'textMuted', bg: 'appBg', min: WCAG_AA_LARGE_UI, label: 'muted text on app background' },
  // 078 FR-004 (#716): small text on an accent fill — the Notifications count pill, selected rows,
  // primary buttons. Body-text threshold, because the pill's text is 11px.
  { fg: 'accentText', bg: 'accent', min: WCAG_AA_BODY, label: 'accent text on accent fill' },
  // 078 FR-004a: the button text pairs 009 FR-016 required and nothing measured, at 009's UI-component
  // threshold, plus the danger text on the danger colour (the same pair as Destroy's).
  { fg: 'confirmButtonText', bg: 'confirmButtonBg', min: WCAG_AA_LARGE_UI, label: 'Confirm button text' },
  { fg: 'confirmButtonHoverText', bg: 'confirmButtonHoverBg', min: WCAG_AA_LARGE_UI, label: 'Confirm button text on hover' },
  { fg: 'cancelButtonText', bg: 'cancelButtonBg', min: WCAG_AA_LARGE_UI, label: 'Cancel button text' },
  { fg: 'cancelButtonHoverText', bg: 'cancelButtonHoverBg', min: WCAG_AA_LARGE_UI, label: 'Cancel button text on hover' },
  { fg: 'destroyButtonText', bg: 'destroyButtonBg', min: WCAG_AA_LARGE_UI, label: 'Destroy button text' },
  { fg: 'destroyButtonHoverText', bg: 'destroyButtonHoverBg', min: WCAG_AA_LARGE_UI, label: 'Destroy button text on hover' },
  { fg: 'dangerText', bg: 'danger', min: WCAG_AA_LARGE_UI, label: 'danger text on danger fill' },
  { fg: 'terminalFg', bg: 'terminalBg', min: WCAG_AA_BODY, label: 'terminal text on terminal background' },
  { fg: 'editorFg', bg: 'editorBg', min: WCAG_AA_BODY, label: 'editor text on editor background' },
  { fg: 'editorGutterFg', bg: 'editorGutterBg', min: WCAG_AA_LARGE_UI, label: 'gutter line numbers on gutter background' },
  // The panel status bar (016, FR-010c). SC-007 promises the language indicator is READABLE on
  // every bundled theme — a promise that was asserted and never measured until this pairing existed.
  {
    fg: 'editorStatusStripFg',
    bg: 'editorStatusStripBg',
    min: WCAG_AA_BODY,
    label: 'panel status bar text on its background',
  },
  ...SYNTAX_ON_MATCH,
  ...SYNTAX_ON_BODY,
  ...SYNTAX_ON_SELECTION,
  ...FADED_TREE_TEXT,
];

/**
 * The pairings measured for a GIVEN theme: the enumerated set, plus an `editorBg` pairing for any
 * `syntax*` token the theme carries that the registry does not (FR-026, FR-029).
 *
 * The second half is what makes the derivation real rather than merely tidy. `CONTRAST_PAIRINGS` is
 * derived from `THRONG_THEME` at module load, so a theme that paints code with a token throng has
 * never heard of would otherwise slip through the same crack #83 reports — the list would simply not
 * know about it. Derived per theme, it cannot: whatever a theme SHIPS is what gets measured.
 */
export function contrastPairingsFor(theme: Theme): readonly ContrastPairing[] {
  const extra = [
    ...syntaxTokensOf(theme)
      .filter((token) => !SYNTAX_TOKENS.includes(token))
      .flatMap((token) => [syntaxOnBodyPairing(token), syntaxOnSelectionPairing(token)]),
    ...fileIconPairingsFor(theme),
  ];
  return extra.length === 0 ? CONTRAST_PAIRINGS : [...CONTRAST_PAIRINGS, ...extra];
}

/** The backgrounds a file icon is drawn on: the tree's pane, a hovered row, a selected row, the app. */
const FILE_ICON_BACKGROUNDS = ['sidebarBg', 'hoverSurface', 'surfaceActive', 'appBg'] as const;

/**
 * 069 FR-061 — each file icon category colour a theme SETS, against each of those backgrounds the theme
 * defines, at the text floor (a label icon is an image of text). An unset category takes the Icon Colour
 * and is not a pairing of its own, so a theme without them is measured exactly as before.
 */
function fileIconPairingsFor(theme: Theme): ContrastPairing[] {
  const out: ContrastPairing[] = [];
  for (const fg of Object.values(FILE_ICON_CATEGORY_TOKENS)) {
    if (!theme.colours[fg]) continue;
    for (const bg of FILE_ICON_BACKGROUNDS) {
      if (!theme.colours[bg]) continue;
      out.push({ fg, bg, min: FILE_ICON_MIN_CONTRAST, label: `${fg} file icons on ${bg}` });
    }
  }
  return out;
}

export interface ContrastResult {
  label: string;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  pass: boolean;
}

/** The two colours a pairing is drawn in, after any wash and fade (081 FR-071); undefined where a token is unset. */
function drawnColours(theme: Theme, p: ContrastPairing): [string | undefined, string | undefined] {
  let bg: string | undefined = theme.colours[p.bg];
  let fg: string | undefined = theme.colours[p.fg];
  if (bg && p.wash) {
    const wash = parseHexAlpha(theme.colours[p.wash] ?? '');
    bg = wash ? blendOver(toHex(wash), bg, wash.a) : undefined;
  }
  if (fg && bg && p.fade === 'ignoredEntry') fg = blendOver(fg, bg, ignoredEntryOpacityOf(theme.sizes));
  return [fg, bg];
}

/** Measure every enumerated pairing for a theme (colours resolve within the theme). */
export function measureContrast(theme: Theme): ContrastResult[] {
  return contrastPairingsFor(theme).map((p) => {
    const [fg, bg] = drawnColours(theme, p);
    const ratio = fg && bg ? contrastRatio(fg, bg) : 0;
    return { label: p.label, fg: p.fg, bg: p.bg, ratio, min: p.min, pass: ratio >= p.min };
  });
}

/** The failing pairings of a theme (empty if all pass). */
export function contrastFailures(theme: Theme): ContrastResult[] {
  return measureContrast(theme).filter((r) => !r.pass);
}

/**
 * True when every pairing measured for `theme` clears its threshold (078 FR-007): the one definition
 * of "meets WCAG AA" that the gate, the Themes picker's label and its mark all read. Never stored.
 */
export function meetsWcagAa(theme: Theme): boolean {
  return contrastFailures(theme).length === 0;
}

/**
 * Hard contrast gate (078 FR-001, superseding 009 FR-017/FR-018 and 019 FR-028): throw if ANY theme given has a
 * measured pairing below its WCAG 2.1 AA threshold. There is no exemption list: every bundled theme is gated.
 */
export function assertInScopeContrast(themes: readonly Theme[]): void {
  const problems: string[] = [];
  for (const theme of themes) {
    for (const f of contrastFailures(theme)) {
      problems.push(`${theme.name}: ${f.label} = ${f.ratio.toFixed(2)}:1 (needs ${f.min}:1)`);
    }
  }
  if (problems.length) {
    throw new Error(`theme contrast below WCAG 2.1 AA: ${problems.join('; ')}`);
  }
}

/**
 * Hard gate for the syntax-on-editor-body pairings across EVERY bundled theme (019 FR-027; 078 FR-001 removed
 * 019 FR-028's carve-out): throw if any syntax hue falls below `SYNTAX_BODY_MIN` on the editor
 * background it is painted on, naming theme, token and measured ratio.
 *
 * Deliberately a THROW and deliberately its own gate, for two separate reasons:
 *   - a report nobody reads is what #83 objects to; a theme that fails this fails the build;
 *   - its floor (`SYNTAX_BODY_MIN`, 6:1) is stricter than the enumerated pairings' thresholds, so it stays a
 *     gate of its own even though both now cover every theme.
 */
export function assertSyntaxBodyContrast(themes: readonly Theme[]): void {
  const problems: string[] = [];
  for (const theme of themes) {
    for (const r of measureContrast(theme)) {
      if (r.bg !== 'editorBg' || !r.fg.startsWith('syntax') || r.pass) continue;
      problems.push(
        `${theme.name}: ${r.fg} on editorBg = ${r.ratio.toFixed(2)}:1 (needs ${r.min}:1)`,
      );
    }
  }
  if (problems.length) {
    throw new Error(
      `syntax colours illegible on the editor body (< ${SYNTAX_BODY_MIN}:1): ${problems.join('; ')}`,
    );
  }
}

/**
 * Hard gate for the syntax-on-selection pairings (#105), with the body gate's scope: every bundled theme. Throws naming theme, token and measured ratio, for the body gate's reason — a report nobody
 * reads is the defect.
 */
export function assertSyntaxSelectionContrast(themes: readonly Theme[]): void {
  const problems: string[] = [];
  for (const theme of themes) {
    for (const r of measureContrast(theme)) {
      if (r.bg !== 'editorSelection' || !r.fg.startsWith('syntax') || r.pass) continue;
      problems.push(`${theme.name}: ${r.fg} on editorSelection = ${r.ratio.toFixed(2)}:1 (needs ${r.min}:1)`);
    }
  }
  if (problems.length) {
    throw new Error(`syntax colours illegible on the editor selection (< ${SYNTAX_SELECTION_MIN}:1): ${problems.join('; ')}`);
  }
}

