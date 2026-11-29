/**
 * 057 FR-093a, FR-094 — the mark's two opacities and no CSS animation; the highlighted project row's
 * colour dot is ringed so it reads against the fill. The stepping itself, its period and reduced motion are
 * `attention-mark-blink.test.ts`'s.
 *
 * jsdom applies no layout, so — as `split-mode-pulse-css.test.ts` does for 048 — the claims are asserted on
 * the stylesheet text, which is where they are made.
 *
 * ANTI-VACUITY CONTROL: give the mark an `animation` and the blink test fails; drop its dim rule and that
 * test fails; put the ring back to 1px and the ring test fails.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_DEFAULT_THEMES, TINT_RULES, resolveColour } from '@throng/core';

const css = readFileSync(resolve(__dirname, '../../src/renderer/theme.css'), 'utf8');

/** The body of the first rule or at-rule whose prelude is exactly `prelude`. */
function blockOf(source: string, prelude: string): string {
  const at = source.indexOf(`${prelude} {`);
  expect(at, `theme.css has no \`${prelude} {\``).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = at + prelude.length + 1; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(at + prelude.length + 2, i);
    }
  }
  throw new Error(`unbalanced block for ${prelude}`);
}

/** Seconds from an `animation` shorthand's first duration. */
function durationOf(rule: string): number {
  const m = /animation:\s*[\w-]+\s+([\d.]+)(m?s)/.exec(rule);
  expect(m, 'the rule declares an animation with a duration').not.toBeNull();
  return m![2] === 'ms' ? Number(m![1]) / 1000 : Number(m![1]);
}

describe('the attention mark blinks slowly, by stepping (FR-093, FR-093a)', () => {
  it('has no animation of its own: every frame of one presents the whole window', () => {
    expect(blockOf(css, '.throng-attention-mark')).not.toMatch(/animation/);
    expect(css).not.toContain('throng-attention-blink');
  });

  it('dims to a reduced opacity, and changes nothing else', () => {
    expect(blockOf(css, '.throng-attention-mark[data-blink-dim]').trim()).toBe('opacity: 0.35;');
  });

  it('is slower than the unsaved dot it may sit beside: its 2 s cycle against the dot’s pulse', () => {
    expect(durationOf(blockOf(css, '.throng-unsaved-dot'))).toBeLessThan(2);
  });
});

describe('the mark is one circle, the colour dot’s size (FR-092, FR-135, FR-137, FR-138)', () => {
  // The leading newline keeps `.project-item--active .project-item__dot {` from matching first.
  const dot = (): string => blockOf(css, '\n.project-item__dot');
  const slot = (): string => blockOf(css, '.project-item__switch > .throng-attention-mark');
  const mark = (): string => blockOf(css, '.throng-attention-mark');
  const px = (rule: string, prop: string): number | null => {
    const m = new RegExp(`(?:^|[\\s;])${prop}:\\s*(-?[\\d.]+)px`).exec(rule);
    return m ? Number(m[1]) : null;
  };

  it('the colour dot and the circle are both 14px, so marking a row never moves its name (FR-137)', () => {
    for (const rule of [dot(), mark(), slot()]) {
      expect(px(rule, 'width')).toBe(14);
      expect(px(rule, 'height')).toBe(14);
    }
  });

  it('carries no margin of its own on a row and does not shrink or grow in the flex row', () => {
    expect(slot()).toMatch(/margin:\s*0\s*;/);
    expect(slot()).toMatch(/flex:\s*0\s+0\s+auto/);
  });

  it('is a solid disc in the attention colour, its number in the colour derived for it (FR-135, FR-136)', () => {
    expect(mark()).toMatch(/border-radius:\s*50%/);
    expect(mark()).toMatch(/background:\s*var\(--throng-colour-attentionMark\)/);
    expect(mark()).toMatch(/color:\s*var\(--throng-attention-mark-text\b/);
  });

  it('has no kind variant and no glyph rule: one look everywhere (FR-135)', () => {
    expect(css).not.toMatch(/\.throng-attention-mark--(?:attention|failed)/);
    expect(css).not.toMatch(/\.throng-attention-mark[^{]*\.icon/);
    expect(css).not.toMatch(/attentionFailedMark/);
  });

  // FR-107 is superseded: the selected row's circle keeps the attention fill; like the colour dot there
  // (FR-094) it is ringed in the row's contrast colour, so it reads on a fill close to the attention colour.
  it('keeps its fill on the selected row, ringed in the row’s contrast colour as the dot is (FR-094, FR-135)', () => {
    const rule = blockOf(css, '.project-item--active .throng-attention-mark');
    // Not `currentColor`: the circle's own colour is its number's, not the row's (review, round 13).
    expect(rule).toMatch(/box-shadow:\s*0\s+0\s+0\s+2px\s+var\(--project-fill-text\b/);
    expect(rule).not.toMatch(/background|color:/);
  });

  it('is larger than the unsaved dot, which it may sit beside (FR-138)', () => {
    expect(px(mark(), 'width')!).toBeGreaterThan(px(blockOf(css, '.throng-unsaved-dot'), 'width')!);
  });

  it('shows a pointer over a mark that can be clicked (FR-105)', () => {
    expect(blockOf(css, ".throng-attention-mark[data-clickable='true']")).toMatch(/cursor:\s*pointer/);
  });
});

describe('the highlighted row’s colour dot (FR-094)', () => {
  it('is ringed at least 2px in the row’s contrast colour', () => {
    const rule = blockOf(css, '.project-item--active .project-item__dot');
    const ring = /box-shadow:\s*0\s+0\s+0\s+(\d+)px\s+currentColor/.exec(rule);
    expect(ring, 'a currentColor ring — the black or white 046 FR-072a picks for the row').not.toBeNull();
    expect(Number(ring![1])).toBeGreaterThanOrEqual(2);
  });
});

// FR-118 — the header of a marked panel is filled with its kind's colour, mixed into the header surface so
// the title stays legible; it outranks the active panel's header fill, since a marked panel can be active.
describe('a marked panel’s header (FR-118)', () => {
  const rule = (): string => blockOf(css, '.panel-box[data-attention] .panel-box__header');

  // FR-135: a failed panel's header is tinted exactly as any marked panel's.
  // #750: the fill is its own translucent theme colour, layered over the header surface.
  it('fills a marked panel’s header, of either kind, with the attention tint layered over the surface', () => {
    const r = rule();
    const tint = 'var(--throng-colour-panelAttentionHeader)';
    expect(r).toContain(`background: linear-gradient(${tint}, ${tint}), var(--bg-raised)`);
    const rule750 = TINT_RULES.panelAttentionHeader!;
    expect(rule750.from).toBe('attentionMark');
    expect(rule750.percent).toBeGreaterThanOrEqual(20); // obvious at a glance
    expect(rule750.percent).toBeLessThanOrEqual(40); // the title stays readable over it
  });

  it('comes after the active panel’s header fill, so a marked active panel still shows it', () => {
    expect(css.indexOf('.panel-box[data-attention] .panel-box__header')).toBeGreaterThan(
      css.indexOf('.panel-box--active .panel-box__header'),
    );
  });
});

// FR-119 — a popover entry puts its description on a line of its own, indented under the name; a rule
// separates entries (indented, as the entries are, within a project) and a full-width one separates projects.
describe('the attention popover’s layout (FR-119)', () => {
  it('stacks each entry: the head, then the description indented beneath it', () => {
    expect(blockOf(css, '.attention-popover__line')).toMatch(/flex-direction:\s*column/);
    expect(blockOf(css, '.attention-popover__reason')).toMatch(/padding-left:\s*\d+px/);
  });

  // FR-121 — a name that wraps keeps its icon beside its first line, not centred on the whole name.
  it('pins the icon to the top of its entry', () => {
    expect(blockOf(css, '.attention-popover__head')).toMatch(/align-items:\s*flex-start/);
    expect(blockOf(css, '.attention-popover__icon')).not.toMatch(/align-self:\s*center/);
  });

  it('rules between entries and between projects', () => {
    expect(blockOf(css, '.attention-popover__line + .attention-popover__line')).toMatch(/border-top:\s*1px solid var\(--border\)/);
    expect(blockOf(css, '.attention-popover__group + .attention-popover__group')).toMatch(/border-top:\s*1px solid var\(--border\)/);
  });
});

// FR-122 — a notice control (the toast’s go-to) is drawn exactly as Copy and Dismiss are.
describe('a notice’s own controls (FR-122)', () => {
  it('gives .notice__control the Copy and Dismiss treatment', () => {
    expect(css).toMatch(/\.notice__control,\s*\.notice__copy,\s*\.notice__dismiss\s*\{[^}]*background:\s*none/);
    expect(css).toMatch(/\.notice__control:hover,\s*\.notice__copy:hover/);
  });
});

/*
 * The stylesheet half of 057 round 12 (FR-130, FR-131, FR-133) — moved down from the component layer, where
 * it rendered nothing: jsdom applies no layout, so what a flag, a pill or a pale header does to the page is
 * asserted as the CSS rules that decide it. A real layout is E2E, and how legible the digits are at the
 * default UI scale is a judgement made by hand in MT-03.
 */
function cssRule(selector: string): Map<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
  const declarations = new Map<string, string>();
  for (const part of (match?.[1] ?? '').split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    declarations.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
  }
  return declarations;
}

/*
 * Round 13 (FR-135, FR-136): the flag is gone. MT-03 / MT-04 failed twice on the number — first invisible on
 * the solid flag, then "does not look good" on a backing laid over it — and the answer is a solid circle with
 * the number as its own text, in the black or white derived from its fill (`--throng-attention-mark-text`).
 */
describe('the number inside the circle (FR-131, FR-133, FR-136)', () => {
  it('is the circle’s own text, centred, in the colour derived for its fill, with no backing of its own', () => {
    const mark = cssRule('.throng-attention-mark');
    expect(mark.get('color')).toMatch(/^var\(--throng-attention-mark-text\b/);
    expect(mark.get('align-items')).toBe('center');
    expect(mark.get('justify-content')).toBe('center');
    const count = cssRule('.throng-attention-mark__count');
    expect(count.get('background')).toBeUndefined();
    expect(count.get('color')).toBeUndefined();
    expect(count.get('position')).toBeUndefined();
    expect(count.get('font-weight')).toBe('700');
    expect(count.get('font-size')).toMatch(/^\d+px$/);
  });

  /*
   * Hand-testing 83ad8368: "the number … should be centered — it is currently offset to the top right a
   * little". A line box keeps room for descenders digits never use (so they ride high), and negative
   * letter-spacing narrows the box on its right (so they spill right). Trim the box to the digits' cap
   * height and baseline, and spell them at their natural spacing, so the flex centring centres the ink.
   */
  it('centres the digits’ ink, not their line box: trimmed to cap height and baseline, no letter-spacing', () => {
    for (const selector of ['.throng-attention-mark__count', ".throng-attention-mark__count[data-wide='true']"]) {
      const count = cssRule(selector);
      expect(count.get('letter-spacing'), selector).toBeUndefined();
    }
    expect(cssRule('.throng-attention-mark__count').get('text-box')).toBe('trim-both cap alphabetic');
  });

  it('“9+” fits inside the circle: a smaller size for two characters (FR-136)', () => {
    const one = parseInt(cssRule('.throng-attention-mark__count').get('font-size') ?? '0', 10);
    const two = parseInt(cssRule(".throng-attention-mark__count[data-wide='true']").get('font-size') ?? '0', 10);
    expect(two).toBeGreaterThan(0);
    expect(two).toBeLessThan(one);
  });

  it('a project row slot is the 14px colour dot’s size whether or not a number is drawn (FR-133, FR-137)', () => {
    const slot = cssRule('.project-item__switch > .throng-attention-mark');
    expect(slot.get('width')).toBe('14px');
    expect(slot.get('height')).toBe('14px');
  });

  it('an empty flag slot keeps the flag’s size, hidden rather than removed (FR-133)', () => {
    const slot = cssRule('.throng-attention-slot');
    expect(slot.get('visibility')).toBe('hidden');
    expect(slot.get('width')).toBe('14px');
    expect(slot.get('margin-left')).toBe('6px');
  });
});

describe('the pill slots keep their size (FR-133)', () => {
  it('a tab chip pill has a fixed width and, when empty, hides rather than collapses', () => {
    expect(cssRule('.tab-chip__count').get('width')).toMatch(/^\d+px$/);
    const empty = cssRule('.tab-chip__count--empty');
    expect(empty.get('visibility')).toBe('hidden');
    expect(empty.get('display')).toBeUndefined();
  });

  it('the category pill has a fixed width', () => {
    expect(cssRule('.category-header__count').get('min-width')).toMatch(/^\d+px$/);
  });
});

describe('a minimised category header is paler (FR-130)', () => {
  // #750: its own translucent theme colour, shipped from the header surface, layered over the sidebar background.
  it('layers the minimised header tint over the sidebar background', () => {
    const bg = cssRule('.category-header--minimised').get('background') ?? '';
    expect(bg).toContain('--throng-colour-categoryHeaderMinimised');
    expect(bg).toContain('--throng-colour-sidebarBg');
    expect(TINT_RULES.categoryHeaderMinimised!.from).toBe('categoryHeaderBackground');
  });

  it('every bundled theme has a header surface distinct from its sidebar, so the mix shows', () => {
    for (const [name, theme] of Object.entries(ALL_DEFAULT_THEMES)) {
      expect(resolveColour(theme, 'categoryHeaderBackground').toLowerCase(), name).not.toBe(
        resolveColour(theme, 'sidebarBg').toLowerCase(),
      );
    }
  });
});
