/**
 * The sanitiser every rendered Markdown document passes through (044, FR-081, FR-082, FR-084,
 * FR-090 – FR-094, contracts/security-policy.md Layer 2, research R2, R6, R7).
 *
 * ══ REACHED ONLY BY DYNAMIC IMPORT ══
 *
 * DOMPurify rides in the lazily loaded `preview` chunk (`vite.config.ts`); see `pipeline.ts`.
 *
 * ══ AN ALLOWLIST, RETURNED AS A FRAGMENT ══
 *
 * `PROFILE` is the contract's, verbatim (as amended in 61aa91ba and 4ca45e68). Everything not named is
 * dropped. Script, style, frames, objects, `svg` and `math` go with their content, and so does everything
 * on DOMPurify's own default list (`audio`, `video`, `noembed`, `noframes`, `xmp`, `title`, …) —
 * `ADD_FORBID_CONTENTS` adds to that list, where `FORBID_CONTENTS` would have replaced it and let a
 * `<video><img src="//host/y"></video>` keep its image. `mark` goes with its text kept. No
 * `id`, no `name`, no `class`, no `style`, no `on*`, no `aria-*` (DOMPurify admits `aria-*` ahead of the
 * allowlist unless `ALLOW_ARIA_ATTR` is false), and only the pipeline's four `data-*` attributes survive.
 *
 * Every attribute value that is not on DOMPurify's URI-safe list — `data-lang` included — is tested
 * against `ALLOWED_URI_REGEXP`, whose `[^:]*$` refuses a colon. The pipeline therefore never emits a
 * colon in a data attribute (see its fence rule).
 *
 * The result is a `DocumentFragment` for `replaceChildren`. Nothing downstream turns a sanitised string
 * back into markup through `innerHTML`, so there is no second parse for a mutation-XSS payload to use.
 *
 * ══ THE HOOKS — REGISTERED ONCE, PER INSTANCE ══
 *
 * `afterSanitizeAttributes`, in the contract's order, on this sanitiser's own DOMPurify instance (never
 * the shared default, so no other caller inherits them). They are added ONCE, when the sanitiser is
 * built; what differs between renders — the document, the project, the setting, the pipeline's slugs —
 * reaches them through `current`, set for the duration of one synchronous `sanitize` call. A hook added
 * per render would be a hook added per keystroke, each one running on every later document.
 *
 * Every attribute a hook SETS is set after DOMPurify's own checks on that element, which is what lets it
 * write a JSON classification, a URL title or a `throng-preview:` source the profile itself would refuse
 * — and why none of those can be supplied by the document: the profile already removed any it wrote.
 *
 * 1. **Any element** — a `src` beginning `data:` is removed. `ALLOWED_URI_REGEXP` alone does NOT do
 *    this: DOMPurify keeps a `data:` `src` on `img`, `audio`, `video`, `source` and `track` whatever the
 *    URI regexp says (its `DATA_URI_TAGS` exception). An `href` on anything but a link goes too.
 * 2. **`a`** — `classifyPreviewLink`, then the `href` is removed. A followable link carries its
 *    classification in `data-throng-link`, `tabindex=0`, `role=link`, a title naming the gesture and
 *    whether it stays in throng (#755), and its target in the held title the popup shows under the follow
 *    modifier and in `data-throng-target` for the link popup (FR-118). An inert link carries nothing, so it is not focusable and offers no
 *    link menu (FR-091, FR-095). Every element INSIDE a followable link loses its `title`, so no tooltip
 *    but the link's own can show over it (adversarial review I3).
 * 3. **`img`** — `resolvePreviewImage`: a project image is served by `throng-preview://asset/…`, a
 *    permitted `https:` image keeps its source, and everything else loses its `src` and is marked
 *    `data-throng-alt` for the body's alt-text fallback (FR-084, FR-092, FR-093). Outside a followable link
 *    its title becomes the source as written, then the document's own title (FR-120); inside one it has
 *    none.
 * 4. **`input`** — anything but a checkbox is removed. A task box the pipeline drew — this render's
 *    `data-task-nonce` and a digits-only `data-task-line` — stays enabled so the preview can toggle it
 *    (054 R4, FR-020); any other checkbox loses its line and is forced `disabled` (044 FR-020). The nonce
 *    is removed from every element, and a task line from everything but a checkbox.
 * 5. **`h1`–`h6`** — `data-heading-slug` is kept only where the element carries this render's
 *    `data-heading-nonce` AND the slug is the one the pipeline recorded for its `data-source-line`. The
 *    nonce is random per render and never reaches the DOM, so raw HTML — a `<h2 data-heading-slug="spoof">`,
 *    or one copying a real heading's line and slug — cannot plant or steal a fragment target (FR-090b,
 *    FR-090f). On any other element the slug is removed, and the nonce is removed from every element.
 *
 * ══ THE EXPORT PROFILE (FR-035a) ══
 *
 * A rich copy re-sanitises the copied selection with `EXPORT_PROFILE` on a second instance
 * (`createHtmlExporter`, below): stricter than the render profile, and with one hook of its own that puts
 * back an external link's address.
 */
import DOMPurify, { type Config, type WindowLike } from 'dompurify';
import { classifyPreviewLink, linkFollowHint, resolvePreviewImage, type PreviewLink } from '@throng/core';
import {
  FRONT_MATTER_LINK_ATTRIBUTE,
  LINK_ATTRIBUTE,
  TARGET_ATTRIBUTE,
  decodeFrontMatterLink,
  linkOf,
  previewLinkDestination,
  serialiseLink,
  stripBidiControls,
} from '../../link-dom.js';
import { HELD_TITLE } from '../../../common/title-tooltips.js';
import { primaryModifierLabel } from '../../../config/host-modifiers.js';
import type { PipelineContext } from './pipeline.js';
import { WIKI_HREF_ATTRIBUTE, WIKI_SCHEME_PREFIX, wikiHrefDisplayText } from './wikilinks.js';
import { CALLOUT_ATTRIBUTES, sanitiseCalloutAttributes } from './callout-sanitise.js';
import { MATH_ATTRIBUTE, MATH_OPEN_ATTRIBUTE, sanitiseMathAttributes } from './math.js';
import { MATH_COPY_MARK } from '../../math-host.js';
import { DIAGRAM_IMAGE_ATTRIBUTE, DIAGRAM_PNG_DATA_URI } from '../../diagram/diagram-host.js';
import { logExpected } from '@throng/core';

type Profile = Config & { RETURN_DOM_FRAGMENT: true };

export const PROFILE = Object.freeze({
  ALLOWED_TAGS: [
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'strong', 'del', 's', 'ins', 'a', 'img',
    'ul', 'ol', 'li', 'input', 'blockquote', 'hr', 'br', 'pre', 'code', 'span', 'div',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'dl', 'dt', 'dd',
    'details', 'summary', 'kbd', 'sub', 'sup',
  ],
  ALLOWED_ATTR: [
    'href', 'src', 'alt', 'title', 'width', 'height', 'start', 'checked', 'disabled', 'type', 'open', 'colspan', 'rowspan',
    'data-source-line', 'data-lang', 'data-align', 'data-heading-slug',
    'data-heading-nonce',   // admitted only so the heading hook can verify it; the hook removes it from every element
    'data-task-line',       // 054 R4 — kept only on a checkbox carrying this render's nonce (the input hook)
    'data-task-nonce',      // admitted only so the input hook can verify it; removed from every element
    'data-throng-wiki-index', // 047 T061/T063 — onLink reads it to mark an unresolved wikilink (R12)
    'data-throng-wiki-href', // 047 T061 — a wikilink's href BODY, with no scheme in the value (wikilinks.ts)
    'data-throng-fm-link',  // 067 FR-132 — a front matter link the editor's grammar read; kept only with this render's nonce (the link hook)
    'data-throng-embed',    // 054 — a Mermaid embed's reference, URI-encoded with no scheme (embeds.ts)
    'data-throng-embed-wiki', // 068 FR-013 — the `![[ ]]` spelling of an embed (presence only); it falls back to the project root
    'data-diagram-height', // 054 FR-046m — a diagram's box height, whole pixels; parsed again where it is read
    'data-diagram-pending', // 054 FR-032 — a place a diagram is drawn into once its source is read; presence only
    // 075 FR-014 — a callout's markup (callouts.ts); the callout hook keeps them only on a pipeline callout.
    ...CALLOUT_ATTRIBUTES,
    // 075 FR-047 — a maths placeholder (math.ts); its rule keeps only the closed values.
    MATH_ATTRIBUTE,
    MATH_OPEN_ATTRIBUTE,
  ],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ADD_FORBID_CONTENTS: ['script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math'],
  RETURN_DOM_FRAGMENT: true,
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#|[^:]*$)/i,
} satisfies Profile);

/** The attribute a blocked image is marked with, for the body to show its alternative text (FR-084). */
export const BLOCKED_IMAGE_ATTRIBUTE = 'data-throng-alt';

/*
 * #755 — a link's title says how to follow it, and its held title names its target.
 *
 * It was a fixed `FOLLOW_HINT` string here, then FR-168 made it `previewLinkHoverText`, then 045 FR-169a made
 * it the target alone. #755 supersedes FR-169a: every surface that draws a link titles it
 * `Ctrl+Click/Ctrl+Enter to follow (internal)` (or `(external)`) through `linkFollowHint`, and holding the
 * follow modifier swaps the popup to the target (`HELD_TITLE`, `common/title-tooltips.tsx`). The plain-click
 * hint keeps `previewLinkHoverText`'s wording.
 */

/** Sanitises markdown-it's HTML. Shaped to be the pipeline's injected `Sanitiser`. */
export type MarkdownSanitiser = (html: string, context?: PipelineContext) => DocumentFragment;

const HEADING = /^H[1-6]$/;

/**
 * A reference as a reader would recognise it: percent escapes decoded where they decode, and no bidi
 * control left to reorder it (`stripBidiControls`, shared with the link notice). Display only — the
 * classification is untouched.
 */
function displayTarget(raw: string): string {
  let shown: string;
  try {
    shown = decodeURI(raw.trim());
  } catch (error) {
    logExpected('sanitise: decode a link target for display', 'the document may carry a malformed percent-escape; the target is shown as written', error);
    shown = raw.trim();
  }
  return stripBidiControls(shown);
}

/**
 * `relPath` as a `throng-preview://asset/` URL: the panel id and every segment percent-encoded. #848 — a `revision`
 * above 0 rides on it as `?rev=`, so an image changed on disk, or a Refresh, gives the image a new URL to fetch.
 */
export function assetUrl(panelId: string, relPath: string, revision = 0): string {
  const path = relPath.split('/').map(encodeURIComponent).join('/');
  return `throng-preview://asset/${encodeURIComponent(panelId)}/${path}${revision > 0 ? `?rev=${revision}` : ''}`;
}

/** Per-render state the hooks read. `null` outside a `sanitize` call. */
interface RenderScope {
  context: PipelineContext | undefined;
}

/**
 * A sanitiser bound to `root` — the renderer's own window by default — with its own DOMPurify instance,
 * so the hooks registered here apply to preview documents and nothing else.
 */
export function createSanitiser(root: WindowLike = window): MarkdownSanitiser {
  const purify = DOMPurify(root);
  let current: RenderScope | null = null;

  const classify = (href: string | null): PreviewLink => {
    if (href === null) return { kind: 'inert' };
    const env = current?.context?.environment;
    if (env) return classifyPreviewLink(href, { docPath: env.docPath, projectRoot: env.projectRoot });
    // No document to resolve against: only what needs no location is followable.
    const link = classifyPreviewLink(href, { docPath: '', projectRoot: '' });
    return link.kind === 'external' || link.kind === 'heading' ? link : { kind: 'inert' };
  };

  /**
   * #755 — a followable link's three display attributes, set after DOMPurify's checks so none is the document's. The
   * title says how to follow the link and whether that stays in throng; the held title is what the popup shows while
   * the follow modifier is down; `TARGET_ATTRIBUTE` feeds the link popup (FR-118).
   */
  const markFollowable = (node: Element, link: Exclude<PreviewLink, { kind: 'inert' }>, target: string): void => {
    const env = current?.context?.environment;
    node.setAttribute('title', linkFollowHint(previewLinkDestination(link, env?.linkWording), primaryModifierLabel(), env?.followKey));
    node.setAttribute(HELD_TITLE, target);
    node.setAttribute(TARGET_ATTRIBUTE, target);
  };

  const onLink = (node: Element): void => {
    // 047 T061 — a wikilink's href BODY travelled in this data attribute with no scheme on it at all
    // (`wikilinks.ts`'s `WIKI_HREF_ATTRIBUTE`): DOMPurify checks every allowed attribute's VALUE
    // against `ALLOWED_URI_REGEXP` below, not only attributes it recognises by name as URI-bearing, so
    // a bespoke `throng-wiki:` scheme written anywhere in markdown-it's OUTPUT would have been
    // stripped before this hook ever ran. The scheme is prepended back here, in code, never as HTML —
    // exactly where `classify` needs it and nowhere DOMPurify's own pass can see it.
    // 067 FR-132 — a front matter value the editor's grammar recognised, marked by the pipeline with this
    // render's nonce. Anything else carrying the attribute loses it and is classified as an ordinary link.
    const marked = node.getAttribute(FRONT_MATTER_LINK_ATTRIBUTE);
    node.removeAttribute(FRONT_MATTER_LINK_ATTRIBUTE);
    const frontMatterLink = marked === null ? null : decodeFrontMatterLink(marked, current?.context?.headingNonce);
    if (frontMatterLink !== null) {
      node.removeAttribute('href');
      node.removeAttribute('title');
      node.setAttribute(LINK_ATTRIBUTE, serialiseLink(frontMatterLink));
      node.setAttribute('tabindex', '0');
      node.setAttribute('role', 'link');
      // The value as the author wrote it (the anchor's own text), not the path with its position split off.
      markFollowable(node, frontMatterLink, displayTarget(node.textContent ?? frontMatterLink.text));
      return;
    }
    const wikiBody = node.getAttribute(WIKI_HREF_ATTRIBUTE);
    node.removeAttribute(WIKI_HREF_ATTRIBUTE);
    const href = wikiBody !== null ? `${WIKI_SCHEME_PREFIX}${wikiBody}` : node.getAttribute('href');
    node.removeAttribute('href');
    node.removeAttribute('title');
    const link = classify(href);
    if (link.kind === 'inert' || href === null) return;
    node.setAttribute(LINK_ATTRIBUTE, serialiseLink(link));
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'link');
    // 068 FR-004/FR-005 — a wikilink reads as the author wrote it, never `throng-wiki:a%2Fb`.
    const wikiShown = wikiBody === null ? null : wikiHrefDisplayText(wikiBody);
    const target =
      wikiShown !== null
        ? stripBidiControls(wikiShown)
        : displayTarget(link.kind === 'external' ? link.url : link.kind === 'outside' ? link.target : href);
    markFollowable(node, link, target);
  };

  /**
   * FR-120 — an image's tooltip: the source AS WRITTEN (`src` before the rewrite below), then the document's own
   * title, each in the link title's display form. Never the rewritten `throng-preview://asset/<panelId>/…`
   * address, which would expose the internal scheme and the panel id. Inside a followable link there is none:
   * the link's own title must show over it (I3), and the link popup names that link (FR-118).
   */
  const imageTitle = (node: Element, src: string | null, embedFileName: string | null = null): void => {
    const authored = node.getAttribute('title');
    node.removeAttribute('title');
    if (node.closest(`[${LINK_ATTRIBUTE}]`) !== null) return;
    const parts: string[] = [];
    // 068 FR-057 — the alt text first, when it has any; an embed whose alt text is only its file name (FR-010)
    // shows the source alone, which already names that file.
    const alt = stripBidiControls(node.getAttribute('alt') ?? '').trim();
    if (alt.length > 0 && alt !== embedFileName) parts.push(alt);
    if (src !== null && src.trim().length > 0) parts.push(displayTarget(src));
    const title = authored === null ? '' : stripBidiControls(authored).trim();
    if (title.length > 0) parts.push(title);
    if (parts.length > 0) node.setAttribute('title', parts.join('\n'));
  };

  const onImage = (node: Element): void => {
    // 068 FR-011 — an image EMBED (`![[pic.png]]`) is held with no `src`: which candidate holds the file is
    // main's answer, applied by `applyImageEmbedResolution` (`embeds.ts`) once it comes, through the same
    // containment and asset route a standard image takes. Whatever `src` the node carried is dropped, so a
    // raw `<img data-throng-wiki-href=…>` can name nothing but a project file main resolves.
    const embedBody = node.getAttribute(WIKI_HREF_ATTRIBUTE);
    node.removeAttribute(WIKI_HREF_ATTRIBUTE);
    // 068 FR-056 — an embed's size (`|200`, `|200x100`) rides as width/height, whole CSS pixels and nothing else;
    // a standard image's own are dropped as they always were. The preview's `max-width: 100%` keeps a wide one in the pane.
    // 068 FR-066 — a STANDARD image's size (from `![alt](path.png|200)` / `![alt|200](path.png)`) is kept only
    // when it carries this render's nonce, the pipeline's mark (the heading nonce, as the heading hook reads it).
    const nonce = node.getAttribute('data-heading-nonce');
    const context = current?.context;
    const sizeFromPipeline = context !== undefined && nonce !== null && nonce === context.headingNonce;
    for (const name of ['width', 'height']) {
      const value = node.getAttribute(name);
      if ((embedBody === null && !sizeFromPipeline) || value === null || !/^[1-9]\d{0,4}$/.test(value)) node.removeAttribute(name);
    }
    if (embedBody !== null) {
      const source = wikiHrefDisplayText(embedBody);
      imageTitle(node, source, source === null ? null : source.slice(source.lastIndexOf('/') + 1));
      node.removeAttribute('src');
      return;
    }
    const src = node.getAttribute('src');
    imageTitle(node, src);
    const env = current?.context?.environment;
    const image =
      src === null || env === undefined
        ? ({ kind: 'blocked' } as const)
        : resolvePreviewImage(src, { docPath: env.docPath, projectRoot: env.projectRoot, remoteImages: env.remoteImages });
    if (image.kind === 'project' && env !== undefined) {
      node.setAttribute('src', assetUrl(env.panelId, image.relPath, env.imageRevision));
    } else if (image.kind === 'remote') {
      node.setAttribute('src', image.url);
    } else {
      node.removeAttribute('src');
      node.setAttribute(BLOCKED_IMAGE_ATTRIBUTE, '');
    }
  };

  const onHeading = (node: Element, nonce: string | null): void => {
    const slug = node.getAttribute('data-heading-slug');
    if (slug === null) return;
    const context = current?.context;
    const lineText = node.getAttribute('data-source-line');
    const line = lineText !== null && /^\d+$/.test(lineText) ? Number(lineText) : NaN;
    const recorded = context?.headingSlugs.get(line);
    const emittedByPipeline = context !== undefined && nonce !== null && nonce === context.headingNonce;
    if (emittedByPipeline && recorded !== undefined && recorded === slug) return;
    node.removeAttribute('data-heading-slug');
  };

  /** A task box the PIPELINE drew: this render's nonce, and a line that is digits only (054 R4). */
  const isPipelineTaskBox = (node: Element, nonce: string | null): boolean => {
    const context = current?.context;
    const line = node.getAttribute('data-task-line');
    return context !== undefined && nonce !== null && nonce === context.headingNonce && line !== null && /^\d+$/.test(line);
  };

  purify.addHook('afterSanitizeAttributes', (node) => {
    if (/^data:/i.test((node.getAttribute('src') ?? '').trim())) node.removeAttribute('src');
    const tag = node.tagName.toUpperCase();

    if (tag === 'A') onLink(node);
    else {
      if (node.hasAttribute('href')) node.removeAttribute('href');
      node.removeAttribute(FRONT_MATTER_LINK_ATTRIBUTE);
    }

    // Inside a followable link, the link's own title is the only one: Chromium shows the INNERMOST title,
    // so an image's or a span's would name a target Ctrl+click does not follow (adversarial review I3).
    // DOMPurify walks in document order, so every ancestor link has already been through `onLink`.
    if (tag !== 'A' && node.hasAttribute('title') && node.closest(`[${LINK_ATTRIBUTE}]`) !== null) {
      node.removeAttribute('title');
    }

    if (tag === 'IMG') onImage(node);
    else {
      node.removeAttribute('width');
      node.removeAttribute('height');
    }

    const taskNonce = node.getAttribute('data-task-nonce');
    node.removeAttribute('data-task-nonce');
    if (tag === 'INPUT') {
      if ((node.getAttribute('type') ?? '').trim().toLowerCase() !== 'checkbox') {
        node.remove();
        return;
      }
      if (!isPipelineTaskBox(node, taskNonce)) {
        node.removeAttribute('data-task-line');
        node.setAttribute('disabled', '');
      }
    } else if (node.hasAttribute('data-task-line')) {
      node.removeAttribute('data-task-line');
    }

    const nonce = node.getAttribute('data-heading-nonce');
    // 075 FR-014 — callout attributes survive only on a callout this render's pipeline emitted.
    sanitiseCalloutAttributes(node, nonce !== null && nonce === current?.context?.headingNonce);
    sanitiseMathAttributes(node);
    node.removeAttribute('data-heading-nonce');
    if (HEADING.test(tag)) onHeading(node, nonce);
    else if (node.hasAttribute('data-heading-slug')) node.removeAttribute('data-heading-slug');
  });

  return (html, context) => {
    current = { context };
    try {
      return purify.sanitize(html, PROFILE);
    } finally {
      current = null;
    }
  };
}

/* ── The export profile (FR-035a, contracts/security-policy.md "Export profile") ──────────────────── */

/**
 * What a rich copy puts on the clipboard: the same tags a preview draws, and of the attributes only those
 * that mean something to a mail composer or a word processor. No `class` (a highlight span's theme class
 * names nothing outside throng), no `data-*` (link classifications, source lines, a blocked image's mark),
 * no `id`, no `role`, no `tabindex`, and no `src` — a `throng-preview:` address resolves nowhere else.
 *
 * `span` is left OUT of the tag list, which is what unwraps highlight spans to their text: DOMPurify keeps a
 * disallowed element's content (`KEEP_CONTENT`, on by default). Once `class` is gone a span says nothing,
 * so unwrapping every span — the alternative-text span included — loses nothing.
 *
 * A document image never travels (amended 2026-09-15, US3 review). Its `throng-preview:` or remote address
 * means nothing outside the app, so the exporter replaces each image with its alt text before sanitising
 * (`createHtmlExporter`). 054 FR-049a re-admits `img` and `src` for exactly one shape — the PNG data URI a
 * copy draws in a diagram's place, marked by the copy — and the exporter's hook removes any other image
 * that reaches DOMPurify, so that pass still has a backstop.
 */
/**
 * 075 FR-050 — the MathML a copied equation carries in a rich copy: what KaTeX's `htmlAndMathml` output holds
 * beside its drawing. Admitted for ONE shape only, a `<math>` the copy marked (`MATH_COPY_MARK`); the
 * exporter's hook removes any other `<math>` before DOMPurify reads it, and the render profile still drops
 * MathML a document writes.
 */
const EXPORT_MATHML_TAGS = [
  'math', 'semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace', 'msup', 'msub', 'msubsup',
  'mfrac', 'msqrt', 'mroot', 'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'mpadded', 'mphantom',
  'menclose', 'mstyle',
];
const EXPORT_MATHML_ATTR = [
  'xmlns', 'display', 'encoding', 'mathvariant', 'stretchy', 'fence', 'separator', 'lspace', 'rspace', 'accent',
  'accentunder', 'columnalign', 'rowspacing', 'columnspacing', 'displaystyle', 'scriptlevel', 'linethickness',
  'minsize', 'maxsize', 'movablelimits', 'symmetric', 'notation',
];

export const EXPORT_PROFILE = Object.freeze({
  // 054 FR-049a — `img` and `src` are back for ONE shape only: the PNG data URI a copy draws in a diagram's
  // place. The exporter's hook removes every other image before DOMPurify reads its attributes.
  ALLOWED_TAGS: [...PROFILE.ALLOWED_TAGS.filter((tag) => tag !== 'span'), ...EXPORT_MATHML_TAGS],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'start', 'checked', 'disabled', 'type', 'open', 'colspan', 'rowspan', ...EXPORT_MATHML_ATTR],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ADD_FORBID_CONTENTS: PROFILE.ADD_FORBID_CONTENTS.filter((tag) => tag !== 'math'),
  ALLOWED_URI_REGEXP: PROFILE.ALLOWED_URI_REGEXP,
} satisfies Config);

/** Serialises a copied selection under the export profile. */
export type PreviewHtmlExporter = (selection: DocumentFragment) => string;

/**
 * An exporter bound to `root`, on its own DOMPurify instance so its hook never runs for a render.
 *
 * The input is a clone of the preview's own DOM — already sanitised once — but it is sanitised AGAIN rather
 * than stripped by hand: the body adds nodes after the render sanitiser has run (highlighting, alternative
 * text), and an allowlist is the one rule that holds whatever a later change adds there.
 *
 * One hook, before DOMPurify reads the attributes: a link's `href` was removed when it was drawn, and is
 * restored from its classification for an EXTERNAL link only. A project file, a heading or an outside path
 * means nothing to whoever receives the copy, so those links keep their text and no address. Every link's
 * title is throng's own follow hint (the document's was removed at render), so it does not travel.
 *
 * Before sanitising, every image in the selection is replaced by a text node of its alt text — or removed,
 * when it has none. The selection is the caller's own clone, so rewriting it touches nothing on screen.
 */
/**
 * 075 (edge case "Copy") — a callout in a rich copy keeps its markup as the form every editor pastes: a quotation
 * headed by its title in bold, then its body. Not the `[!type]` marker, which no other application reads, and not
 * the icon or fold control (both `aria-hidden`), which are throng's furniture. Innermost first, so a nested callout
 * becomes a nested quotation. The export profile would otherwise reduce it to bare `div`s, losing the title's role.
 */
function calloutsAsQuotations(selection: ParentNode): void {
  for (const callout of [...selection.querySelectorAll('[data-callout]')].reverse()) {
    const doc = callout.ownerDocument;
    const quote = doc.createElement('blockquote');
    const title = [...callout.children].find((el) => el.hasAttribute('data-callout-title'));
    if (title !== undefined) {
      for (const hidden of [...title.querySelectorAll('[aria-hidden="true"]')]) hidden.remove();
      if ((title.textContent ?? '').trim().length > 0) {
        const heading = doc.createElement('p');
        const strong = doc.createElement('strong');
        strong.append(...title.childNodes);
        heading.append(strong);
        quote.append(heading);
      }
    }
    const body = [...callout.children].find((el) => el.hasAttribute('data-callout-body'));
    if (body !== undefined) quote.append(...body.childNodes);
    callout.replaceWith(quote);
  }
}

export function createHtmlExporter(root: WindowLike = window): PreviewHtmlExporter {
  const purify = DOMPurify(root);
  purify.addHook('beforeSanitizeAttributes', (node) => {
    // 075 FR-050 — MathML survives only as a copied equation: a `<math>` the copy marked, and what is inside it.
    if (node.tagName?.toUpperCase() === 'MATH') {
      if (!node.hasAttribute(MATH_COPY_MARK)) {
        node.remove();
        return;
      }
      node.removeAttribute(MATH_COPY_MARK);
      return;
    }
    // 054 FR-049a — an image survives only as a copied diagram: marked by the copy, a PNG data URI, nothing else.
    if (node.tagName?.toUpperCase() === 'IMG') {
      const diagram = node.hasAttribute(DIAGRAM_IMAGE_ATTRIBUTE) && DIAGRAM_PNG_DATA_URI.test(node.getAttribute('src') ?? '');
      if (!diagram) {
        node.remove();
        return;
      }
      for (const attr of [...node.attributes]) if (attr.name !== 'src' && attr.name !== 'alt') node.removeAttribute(attr.name);
      return;
    }
    if (node.tagName?.toUpperCase() !== 'A') return;
    node.removeAttribute('title');
    node.removeAttribute('href');
    const link = linkOf(node);
    if (link?.kind === 'external') node.setAttribute('href', link.url);
  });
  return (selection) => {
    calloutsAsQuotations(selection);
    for (const img of [...selection.querySelectorAll(`img:not([${DIAGRAM_IMAGE_ATTRIBUTE}])`)]) {
      const alt = img.getAttribute('alt') ?? '';
      if (alt.length > 0) img.replaceWith(img.ownerDocument.createTextNode(alt));
      else img.remove();
    }
    return purify.sanitize(selection, EXPORT_PROFILE);
  };
}
