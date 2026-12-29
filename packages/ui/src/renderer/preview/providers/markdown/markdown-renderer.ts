/**
 * The production Markdown renderer: the pipeline bound to the real sanitiser (044, FR-081,
 * contracts/security-policy.md Layers 1 and 2).
 *
 * `createMarkdownPipeline` is generic over what its sanitiser returns, which is what lets a node test
 * inject a spy. That same freedom would let a caller wire a sanitiser returning a STRING — and a string
 * reaches the DOM only through `innerHTML`, the second parse Layer 2 exists to rule out. This factory is
 * the one the panel uses: its type admits nothing but a `DocumentFragment`.
 *
 * Reached only by dynamic import, like the two modules it binds (`vite.config.ts`, `preview` chunk).
 */
import type { WindowLike } from 'dompurify';
import { runInSlices } from '@throng/core';
import { nextTurn } from '../../../common/next-turn.js';
import { createMarkdownPipeline, PIECE_LENGTH, type MarkdownPipeline, type MarkdownRenderResult, type RenderEnvironment } from './pipeline.js';
import { createSanitiser } from './sanitise.js';

export interface MarkdownRenderer extends MarkdownPipeline<DocumentFragment> {
  /**
   * `render`, giving the window a turn between pieces (#922): sanitising is most of a long document's cost. Null when
   * `cancelled` ended it. Reading a long document cannot be split, so it has a turn to itself. A document short enough
   * to be one piece of work is ready by the next microtask.
   */
  renderInPieces(
    text: string,
    environment: RenderEnvironment,
    cancelled: () => boolean,
  ): Promise<MarkdownRenderResult<DocumentFragment> | null>;
}

const turn = (): Promise<void> => new Promise((resolve) => nextTurn(resolve));

export function createMarkdownRenderer(root: WindowLike = window): MarkdownRenderer {
  const sanitise = createSanitiser(root);
  const pipeline = createMarkdownPipeline(sanitise);
  return {
    ...pipeline,
    async renderInPieces(text, environment, cancelled) {
      const long = text.length > PIECE_LENGTH;
      if (long) await turn();
      if (cancelled()) return null;
      const { pieces, context, headings, wikiTargets } = pipeline.prepare(text, environment);
      if (long) await turn();
      let fragment: DocumentFragment | null = null;
      const finished = await runInSlices(pieces, (html) => {
        const clean = sanitise(html, context);
        if (fragment === null) fragment = clean;
        else fragment.append(clean);
      }, { defer: nextTurn, cancelled });
      return finished ? { fragment: fragment ?? sanitise('', context), headings, wikiTargets } : null;
    },
  };
}
