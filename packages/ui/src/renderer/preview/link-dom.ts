/**
 * Links and headings as they sit in a rendered preview's DOM (044, FR-090 – FR-096,
 * contracts/security-policy.md Layer 2 "Fragment lookup").
 *
 * The sanitiser's link hook classifies every `<a>` once, while the document is being sanitised, and
 * carries the answer on the element as `data-throng-link` — never an `href`, so a click, a middle-click
 * or a drag has nothing to navigate with (R6). Everything that later needs to know what a link IS — the
 * body's gestures, the chrome's menu and Ctrl+Enter, copy's export profile — reads it back through
 * {@link linkOf} rather than classifying the text a second time.
 *
 * The attribute cannot be planted by a document: the sanitiser profile admits no `data-*` it does not
 * name (`ALLOW_DATA_ATTR: false`), and the hook that sets this one runs after that check.
 *
 * Provider-neutral on purpose: the chrome imports this, and a later provider that draws links marks them
 * the same way.
 */
import {
  headingSlug,
  linkFollowHint,
  linkHoverText,
  logExpected,
  uriHoverDestination,
  type LinkHoverDestination,
  type PreviewLink,
} from '@throng/core';
import { logCaught } from '@throng/core';

/**
 * Bidirectional formatting controls: the Arabic letter mark (U+061C), embeddings and overrides
 * (U+202A–U+202E), isolates (U+2066–U+2069) and the marks U+200E/U+200F. In text naming a link's target they
 * can reorder what a reader sees, so `…/gnp.exe` reads as `…/exe.png`. Built from code points so no
 * invisible character sits in this file.
 */
const BIDI_CONTROLS = new RegExp(
  `[${[0x061c, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f]
    .map((c) => `\\u${c.toString(16).padStart(4, '0')}`)
    .join('')}]`,
  'g',
);

/**
 * `text` with every bidi control removed — for DISPLAYING a link target (a link's title, a link notice),
 * never for classifying or following one. The one place the set is defined (fix round 2).
 */
export function stripBidiControls(text: string): string {
  return text.replace(BIDI_CONTROLS, '');
}

/** A front matter link the editor's grammar recognised (067 FR-132). */
export type EditorPreviewLink = Extract<PreviewLink, { kind: 'editor' }>;

/**
 * The attribute the pipeline carries a front matter {@link EditorPreviewLink} in until the sanitiser's hook
 * turns it into `data-throng-link`. The value is `<this render's nonce>.<URI-encoded JSON>`: no colon, which
 * the sanitiser's URI test on data attributes would refuse, and the nonce is what a document cannot know, so
 * a raw `<a>` in the Markdown cannot plant a link of its own (the hook removes the attribute everywhere).
 */
export const FRONT_MATTER_LINK_ATTRIBUTE = 'data-throng-fm-link';

export function encodeFrontMatterLink(link: EditorPreviewLink, nonce: string): string {
  return `${nonce}.${encodeURIComponent(JSON.stringify(link))}`;
}

/** The link `raw` carries, or `null` when it is not this render's (wrong nonce) or does not read back. */
export function decodeFrontMatterLink(raw: string, nonce: string | undefined): EditorPreviewLink | null {
  if (nonce === undefined || !raw.startsWith(`${nonce}.`)) return null;
  try {
    const link = parseLink(decodeURIComponent(raw.slice(nonce.length + 1)));
    return link?.kind === 'editor' ? link : null;
  } catch (error) {
    logCaught('link-dom: read a front matter link attribute', error);
    return null;
  }
}

/** The attribute a followable link's classification is carried in. */
export const LINK_ATTRIBUTE = 'data-throng-link';

const LINK_SELECTOR = `[${LINK_ATTRIBUTE}]`;

/**
 * The attribute a followable link's target is carried in for DISPLAY (iteration 2026-09-15, FR-118): the text
 * its title names, without the gesture hint, bidi controls already stripped. The link popup shows it.
 * Like {@link LINK_ATTRIBUTE}, only the sanitiser's hook can set it.
 */
export const TARGET_ATTRIBUTE = 'data-throng-target';

/** The display target of the followable link `target` is, or is inside; `null` for anything else. */
export function linkTargetOf(target: EventTarget | Element | null): string | null {
  return linkElementOf(target)?.getAttribute(TARGET_ATTRIBUTE) ?? null;
}

/** A link's classification, as the attribute holds it. */
export function serialiseLink(link: PreviewLink): string {
  return JSON.stringify(link);
}

/**
 * FR-168's note — the preview's tooltip is worded by the SAME `linkHoverText` the terminal and the
 * editor use, so no surface can word one link differently (FR-104, FR-166). Unlike theirs, the
 * destination is not judged by name: the preview keeps 044's own follow (S6), so what it words is
 * exactly what THAT gesture does — an in-project file or a same-document heading opens in the
 * preview; a link 044 FR-090e stops at the current file with a notice; `http(s)` leaves for the
 * system browser; an allowlisted `mailto:` leaves for its own handler (044 FR-091, S6 addendum).
 */
export interface PreviewLinkWording {
  /**
   * Review round four (editor M2) — whether the preview would actually SHOW this target.
   *
   * `classifyPreviewLink` answers `kind: 'file'` for every in-project reference whatever its
   * extension, and 044 FR-090d / `preview-service.ts` open one with no enabled provider in an
   * EDITOR. Without this the tooltip promised "open in throng preview" for `[the entry
   * point](src/main.ts)`, whose Ctrl+click opens an editor panel — FR-168's note requires the
   * preview's wording to name what THAT surface's Ctrl+click does.
   *
   * Absent means the old reading, "every file link previews": a caller that cannot see the provider
   * registry is not made to guess.
   */
  readonly previewable?: (absPath: string) => boolean;
  /**
   * 074 FR-018a — whether a followed link to this file goes to the OS default program (its type's **Open <files> in**
   * is Default OS Program, 074 FR-018). Absent: never.
   */
  readonly opensInOs?: (absPath: string) => boolean;
  /** 023 FR-025 / FR-026 — which editor an `openedInEditor` follow lands in. Absent: `lastActive`. */
  readonly openTarget?: 'lastActive' | 'new';
}

export function previewLinkDestination(
  link: Exclude<PreviewLink, { kind: 'inert' }>,
  wording: PreviewLinkWording = {},
): LinkHoverDestination {
  switch (link.kind) {
    case 'file':
      if (wording.opensInOs?.(link.absPath) === true) return { kind: 'osDefaultProgram' };
      return wording.previewable?.(link.absPath) === false
        ? { kind: 'editor', openTarget: wording.openTarget ?? 'lastActive' }
        : { kind: 'preview' };
    case 'heading':
      return { kind: 'heading' };
    case 'outside':
      return { kind: 'stays' };
    // 067 FR-132 — followed by the editor's route; its hover is the editor's for the same text.
    case 'editor':
      return link.protocol === true ? uriHoverDestination(link.text) : { kind: 'editor', openTarget: wording.openTarget ?? 'lastActive' };
    // FR-168 / §9.4 — worded by its scheme, through the one function the editor and the terminal
    // now ask as well, so `tel:` and `slack:` are not silently "system browser" here either.
    case 'external':
      return uriHoverDestination(link.url);
  }
}

/**
 * The gesture hint half of a link's title (FR-168's note). `chord` defaults to `Ctrl` — the preview
 * never varies it by platform today, matching what it replaces (`FOLLOW_HINT`).
 *
 * Takes the FULL `PreviewLink` — including `inert`, which `linkOf()`'s return type admits even
 * though `parseLink` never produces one — so a caller that has only checked "not null" (`linkOf`'s
 * ordinary reading) never has to re-narrow. An inert link is never followable and never hinted: `''`,
 * which every caller here already treats as "show nothing".
 */
export function previewLinkHoverText(link: PreviewLink, chord = 'Ctrl', wording: PreviewLinkWording = {}): string {
  return link.kind === 'inert' ? '' : linkHoverText(previewLinkDestination(link, wording), chord);
}

/**
 * #755 — a preview link's hover popup text, `Ctrl+Click/Ctrl+Enter to follow (internal)`, for the destination
 * {@link previewLinkDestination} gives it. `enterKey` is the whole label of the key that follows it from the keyboard;
 * `null` names the click alone. An inert link answers `''`, as {@link previewLinkHoverText} does.
 */
export function previewLinkFollowHint(
  link: PreviewLink,
  chord: string,
  enterKey: string | null,
  wording: PreviewLinkWording = {},
): string {
  return link.kind === 'inert' ? '' : linkFollowHint(previewLinkDestination(link, wording), chord, enterKey);
}

/**
 * A link's target as a reader would recognise it, for the held popup and the link popup (#755, FR-118):
 * percent escapes decoded where they decode, and no bidi control left to reorder it. Display only.
 */
export function linkDisplayTarget(raw: string): string {
  let shown: string;
  try {
    shown = decodeURI(raw.trim());
  } catch (error) {
    logExpected('link-dom: decode a link target for display', 'a document may carry a malformed percent escape; the target is shown as written', error);
    shown = raw.trim();
  }
  return stripBidiControls(shown);
}

function parseLink(raw: string): PreviewLink | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    // The attribute is written by the preview's own pipeline as JSON, so one that does not parse is a surprise.
    logCaught('link-dom: parse a preview link attribute', error);
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const str = (key: string): boolean => typeof v[key] === 'string';
  switch (v.kind) {
    case 'external':
      return str('url') ? { kind: 'external', url: v.url as string } : null;
    case 'file':
      if (!str('absPath')) return null;
      return str('fragment')
        ? { kind: 'file', absPath: v.absPath as string, fragment: v.fragment as string }
        : { kind: 'file', absPath: v.absPath as string };
    case 'heading':
      return str('fragment') ? { kind: 'heading', fragment: v.fragment as string } : null;
    case 'outside':
      return str('target') ? { kind: 'outside', target: v.target as string } : null;
    case 'editor': {
      if (!str('text')) return null;
      const position = v.position;
      const at =
        typeof position === 'object' && position !== null && typeof (position as { line?: unknown }).line === 'number'
          ? {
              line: (position as { line: number }).line,
              ...(typeof (position as { column?: unknown }).column === 'number'
                ? { column: (position as { column: number }).column }
                : {}),
            }
          : undefined;
      return {
        kind: 'editor',
        text: v.text as string,
        ...(at === undefined ? {} : { position: at }),
        ...(v.protocol === true ? { protocol: true as const } : {}),
      };
    }
    default:
      return null;
  }
}

/** The followable link element `target` is, or is inside; `null` for anything else. */
export function linkElementOf(target: EventTarget | Element | null): HTMLElement | null {
  if (target === null || typeof (target as Element).closest !== 'function') return null;
  return (target as Element).closest<HTMLElement>(LINK_SELECTOR);
}

/** The classification of the followable link `target` is, or is inside; `null` for anything else. */
export function linkOf(target: EventTarget | Element | null): PreviewLink | null {
  const el = linkElementOf(target);
  const raw = el?.getAttribute(LINK_ATTRIBUTE);
  return raw ? parseLink(raw) : null;
}

/**
 * The heading a `#fragment` names in a rendered preview, or `null` (FR-090b, FR-090f).
 *
 * The fragment is slugged with the same `headingSlug` the pipeline gave each heading, so `#Install` and
 * `#install` both find `## Install`, and `#install-1` the second one. Compared attribute by attribute
 * rather than through a selector built from the fragment, so no fragment can be a selector.
 */
export function findHeading(root: ParentNode, fragment: string): HTMLElement | null {
  const slug = headingSlug(fragment, new Set());
  if (slug.length === 0) return null;
  for (const heading of root.querySelectorAll<HTMLElement>('[data-heading-slug]')) {
    if (heading.getAttribute('data-heading-slug') === slug) return heading;
  }
  return null;
}
