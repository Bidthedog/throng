import { runInSlices } from '@throng/core';
import { nextTurn } from '../../../common/next-turn.js';

/**
 * How many top-level blocks a new document may hold before it is laid out in pieces, and the least each piece holds (#922).
 * Laying out a piece costs the engine a walk over every block already in, so small pieces are dear: in pieces of 60, a
 * document of 12,000 blocks took over five seconds to appear, and one layout of it takes a third of one.
 */
export const BLOCKS_AT_ONCE = 1000;

/**
 * A piece holds at least this share of the blocks already in, so all the walks together stay in proportion to the document.
 * In pieces of one size they grew with its square: a 3 MB file, 50,000 blocks, took 9.6 s to appear, and takes 4.8 s so.
 */
const GROWTH = 1 / 8;

/**
 * Put `content`'s nodes in `body` some blocks at a time, each laid out before the next, with the body unseen throughout.
 * Resolves false when `cancelled` ended it, leaving the body empty.
 *
 * Unseen by opacity: `visibility` is inherited, so lifting it restyled every element of the document at once.
 */
export async function insertInPieces(body: HTMLElement, content: ParentNode, blocksAtOnce: number, cancelled: () => boolean): Promise<boolean> {
  const nodes = Array.from(content.childNodes);
  const pieces: ChildNode[][] = [];
  for (let at = 0; at < nodes.length; ) {
    const size = Math.max(blocksAtOnce, Math.floor(at * GROWTH));
    pieces.push(nodes.slice(at, at + size));
    at += size;
  }
  body.style.opacity = '0';
  body.replaceChildren();
  let finished = false;
  const turn = (): Promise<void> => new Promise((resolve) => nextTurn(resolve));
  try {
    await turn(); // apart from the dressing of the document just done, and the going of the one before it
    finished = await runInSlices(pieces, (piece) => {
      body.append(...piece);
      void body.offsetHeight; // laid out now, while it is only this much
    }, { defer: nextTurn, cancelled });
    // What the caller does with the whole document gets a turn of its own, apart from the last piece.
    if (finished) await turn();
    finished &&= !cancelled();
  } finally {
    if (!finished) body.replaceChildren();
    body.style.opacity = '';
  }
  return finished;
}
