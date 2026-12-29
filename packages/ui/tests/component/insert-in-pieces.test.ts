/**
 * #922 — a long document is laid out in pieces, at a cost that keeps step with its length.
 *
 * Each layout walks every block already in, so pieces of one size cost the square of the document's length: a 10 MB file took
 * seven minutes to appear on the Windows runner, against twenty seconds laid out whole.
 *
 * Layer: component — the function over a real element. jsdom lays nothing out, so the blocks each layout would walk are counted.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { insertInPieces } from '../../src/renderer/preview/providers/markdown/insert-in-pieces.js';

const AT_ONCE = 10;

afterEach(() => vi.restoreAllMocks());

/** Insert `blocks` of them and report how many were in at each layout. */
async function layouts(blocks: number): Promise<{ walked: number[]; body: HTMLElement }> {
  const body = document.createElement('div');
  const walked: number[] = [];
  Object.defineProperty(body, 'offsetHeight', { get: () => walked.push(body.childNodes.length) });
  const content = document.createElement('div');
  for (let i = 0; i < blocks; i += 1) content.append(document.createElement('p'));
  expect(await insertInPieces(body, content, AT_ONCE, () => false)).toBe(true);
  return { walked, body };
}

const sum = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);

describe('laying a long document out in pieces', () => {
  it('walks a number of blocks in proportion to its length', async () => {
    const short = sum((await layouts(1_000)).walked) / 1_000;
    const long = sum((await layouts(8_000)).walked) / 8_000;
    expect(long).toBeLessThan(short * 1.5);
  });

  it('starts with pieces of the size asked for, and puts every block in', async () => {
    const { walked, body } = await layouts(205);
    expect(walked.slice(0, 3)).toEqual([10, 20, 30]);
    expect(walked.at(-1)).toBe(205);
    expect(body.childNodes).toHaveLength(205);
  });
});
