/**
 * 082 FR-141 to FR-143, SC-055 — a replace commit writes each match only at the occurrence its row names. A row whose
 * scanned position no longer holds a match is followed only through the panel's own earlier commits; any other shift
 * refuses it, and every row asked for is reported once, as written or refused.
 *
 * Layer: unit — the verification is pure over a text and a list of rows.
 */
import { describe, expect, it } from 'vitest';
import { NO_MODES, verifyEdits, type Match, type OwnCommit } from '../../../src/index.js';

const TERM = 'foo';

/** The scan of `foo` over `lead + ' foo'`, a file where the user's edit has put `lead` before the match. */
describe('a row shifted by something other than the panel’s own commits (FR-141)', () => {
  for (const grow of [1, 2, 3, 4, 5]) {
    it(`is refused when only another occurrence could explain a shift of ${grow}`, () => {
      // Scanned: `foo` at 0..3 and `foo` at 3+grow+1.. . The user then edited the first away and inserted text so the
      // first row's position plus ${grow} lands on the second match.
      const second = 1 + grow;
      const text = `${'-'.repeat(grow)}${'x'.repeat(0)}foo`; // one `foo`, `grow` characters in
      const rowOne: Match = { from: 0, to: 3 };
      const checked = verifyEdits(text, TERM, NO_MODES, [rowOne], 'x'.repeat(3 + grow));
      expect(checked.applicable, `a write at ${second}`).toEqual([]);
      expect(checked.gone).toEqual([rowOne]);
    });
  }

  it('writes nothing for a refused row at the position of another row’s match (FR-142)', () => {
    // Rows 1 and 2 scanned at 0 and 8. The file now holds only the later `foo`, at 5, from a user edit.
    const rows: Match[] = [
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ];
    const checked = verifyEdits('abcd foo', TERM, NO_MODES, rows, 'bazqux');
    expect(checked.applicable).toEqual([]);
    expect(checked.gone).toEqual(rows);
  });
});

describe('a row shifted by the panel’s own commits (FR-141)', () => {
  const own = (grow: number): OwnCommit[] => [{ from: 0, delta: grow }];

  for (const grow of [1, 2, 3, 4, 5]) {
    it(`resolves a row moved by one own commit that lengthened the text by ${grow}`, () => {
      const replacement = 'f'.repeat(3 + grow);
      const text = `${replacement} bar foo`;
      const checked = verifyEdits(text, TERM, NO_MODES, [{ from: 8, to: 11 }], replacement, own(grow));
      expect(checked.applicable).toEqual([{ from: 8 + grow, to: 11 + grow }]);
      expect(checked.applied).toEqual([{ from: 8, to: 11 }]);
      expect(checked.gone).toEqual([]);
    });
  }

  it('follows several own commits before the row and none after it', () => {
    const ledger: OwnCommit[] = [
      { from: 0, delta: 3 },
      { from: 4, delta: 3 },
      { from: 20, delta: 3 },
    ];
    // `foo foo ..... foo`: two writes before the third match, one after it.
    const text = 'bazqux bazqux ... foo';
    const checked = verifyEdits(text, TERM, NO_MODES, [{ from: 12, to: 15 }], 'bazqux', ledger);
    expect(checked.applicable).toEqual([{ from: 18, to: 21 }]);
  });

  it('still refuses a row the ledger moves to a position that holds no match', () => {
    const checked = verifyEdits('bazqux bar xyz', TERM, NO_MODES, [{ from: 8, to: 11 }], 'bazqux', own(3));
    expect(checked.applicable).toEqual([]);
    expect(checked.gone).toEqual([{ from: 8, to: 11 }]);
  });
});

describe('every row is reported once (FR-143)', () => {
  it('reports a row that resolves onto a match another row took as refused, never dropped', () => {
    // Rows at 8 and 11 with a ledger that moves 8 by +3 onto 11..14 while 11 holds a match itself.
    const text = 'bazqux bar foofoo';
    const rows: Match[] = [
      { from: 8, to: 11 },
      { from: 11, to: 14 },
    ];
    const checked = verifyEdits(text, TERM, NO_MODES, rows, 'bazqux', [{ from: 0, delta: 3 }]);
    expect(checked.applicable.length + checked.gone.length).toBe(rows.length);
    expect(new Set([...checked.applied, ...checked.gone].map((m) => `${m.from}:${m.to}`)).size).toBe(rows.length);
  });

  it('writes a row once however many times it is named', () => {
    const row: Match = { from: 0, to: 3 };
    const checked = verifyEdits('foo', TERM, NO_MODES, [row, row]);
    expect(checked.applicable).toEqual([row]);
    expect(checked.applied).toEqual([row]);
    expect(checked.gone).toEqual([]);
  });
});
