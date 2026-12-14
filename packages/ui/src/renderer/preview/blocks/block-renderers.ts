/**
 * The block-renderer seam (054 FR-043, research R5): a fenced block whose language has a renderer here is
 * drawn by that renderer instead of being highlighted as code.
 *
 * Nothing in this module names a diagram language but the one registration at the bottom: a later
 * diagram language is one more `registerBlockRenderer` call and one more renderer module, with no change
 * to the Markdown body, the pipeline or the sanitisers.
 *
 * ══ WHAT A RENDERER IS HANDED ══
 *
 * The SANITISED document's `<pre><code data-lang>` — the pipeline's one code-block shape — never markdown-it's
 * HTML. The block's source is the code element's text, which the document sanitiser has already passed;
 * the renderer's own output goes through its own profile (`diagram/svg-sanitise.ts`) before it is drawn.
 *
 * ══ LOADED ON FIRST USE ══
 *
 * `load()` is a dynamic import, so a renderer — and the library behind it — is fetched only when a preview
 * first shows a block it claims (FR-047). A failed load is not cached by the registry: each caller retries.
 */
import type { DiagramTheme } from '../diagram/diagram-theme.js';
import { DIAGRAM_HEIGHT_ATTRIBUTE, parseDiagramHeight } from '../diagram/diagram-host.js';
import { svgBlockEntry } from './picture.js';

export interface BlockRenderOptions {
  readonly theme: DiagramTheme;
}

export interface BlockRenderer {
  /** Draw `source`. Rejects with an `Error` whose message names what is wrong with it. */
  render(source: string, options: BlockRenderOptions): Promise<SVGSVGElement>;
}

export interface BlockRendererEntry {
  /** The fence language, as `data-lang` carries it. */
  readonly lang: string;
  /** 074 — what the renderer draws, for its notices ("This picture could not be drawn"). Absent reads "diagram". */
  readonly noun?: string;
  /**
   * #848 — a failed draw drops the last good render instead of dimming it. A picture that no longer loads is gone or
   * broken on disk, so its old pixels would show a file that is not there; a diagram mid-edit keeps its last good draw.
   */
  readonly dropsLastGood?: boolean;
  load(): Promise<BlockRenderer>;
}

/** A block the body hands to a renderer, in document order. */
export interface ClaimedBlock {
  readonly pre: HTMLElement;
  readonly lang: string;
  readonly source: string;
  /** The block's `data-source-line`, or `null` when it carries none. */
  readonly line: number | null;
  readonly entry: BlockRendererEntry;
  /** FR-046m — the box height the document gives it (`height=300`), or `null` for its own fitted height. */
  readonly height: number | null;
}

const registry = new Map<string, BlockRendererEntry>();

/**
 * Register `entry` for its language. Returns the call that removes it again — putting back whatever it
 * replaced, so a test that stands a fake in for a shipped renderer leaves the shipped one behind it.
 */
export function registerBlockRenderer(entry: BlockRendererEntry): () => void {
  const previous = registry.get(entry.lang);
  registry.set(entry.lang, entry);
  return () => {
    if (registry.get(entry.lang) !== entry) return;
    if (previous === undefined) registry.delete(entry.lang);
    else registry.set(entry.lang, previous);
  };
}

export function blockRendererFor(lang: string): BlockRendererEntry | null {
  return registry.get(lang) ?? null;
}

/**
 * Every `pre > code[data-lang]` under `root` whose language has a renderer and that `enabled` admits (a
 * provider setting can switch a language off — Render Mermaid diagrams, FR-041), in document order. The
 * blocks are only found here; replacing them is the caller's.
 */
export function claimRenderedBlocks(root: ParentNode, enabled: (lang: string) => boolean): ClaimedBlock[] {
  const claimed: ClaimedBlock[] = [];
  for (const code of root.querySelectorAll<HTMLElement>('pre > code[data-lang]')) {
    const lang = code.getAttribute('data-lang') ?? '';
    const entry = registry.get(lang);
    if (entry === undefined || !enabled(lang)) continue;
    const pre = code.parentElement as HTMLElement;
    const lineText = pre.getAttribute('data-source-line');
    const line = lineText !== null && /^\d+$/.test(lineText) ? Number(lineText) : null;
    claimed.push({ pre, lang, source: code.textContent ?? '', line, entry, height: parseDiagramHeight(code.getAttribute(DIAGRAM_HEIGHT_ATTRIBUTE)) });
  }
  return claimed;
}

registerBlockRenderer({
  lang: 'mermaid',
  load: () => import('../diagram/mermaid-renderer.js').then((m) => m.mermaidBlockRenderer),
});

// 074 FR-054 (Q4) — a ```svg fence is drawn as an isolated picture (`picture.ts`, research R3), in the same frame.
// Imported statically: the Markdown and Image previews already load `picture.ts` eagerly, so a lazy import here moved
// nothing out of the bundle and only drew Rolldown's INEFFECTIVE_DYNAMIC_IMPORT warning.
registerBlockRenderer({
  lang: 'svg',
  noun: 'SVG',
  load: () => svgBlockEntry().load(),
});
