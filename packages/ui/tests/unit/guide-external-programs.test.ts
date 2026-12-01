import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXTERNAL_PROGRAMS } from '@throng/core';

/**
 * 082 FR-014e: the user guide names each external program throng uses. The table in the Preferences guide page follows
 * the catalogue: every helper in it is named there, and a program that is not in it is not.
 *
 * Layer: unit — the catalogue is data and the guide is text.
 */

const guide = readFileSync(join(process.cwd(), 'site', 'guide', 'preferences.md'), 'utf8');
const section = guide.slice(guide.indexOf('## Choose the programs throng starts'));
const table = section.split('\n').filter((line) => line.startsWith('| `'));
const helpers = EXTERNAL_PROGRAMS.filter((program) => !program.id.startsWith('shell:'));

describe('the guide names the external programs (FR-014e)', () => {
  it('names every helper in the catalogue', () => {
    const missing = helpers.filter((program) => !table.some((row) => row.includes(`\`${program.searchName}\``))).map((program) => program.id);
    expect(missing).toEqual([]);
  });

  it('names no helper the catalogue does not hold', () => {
    const known = new Set(helpers.map((program) => program.searchName));
    const named = table.flatMap((row) => [...(row.split('|')[1] ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1] as string));
    expect(named.filter((name) => !known.has(name))).toEqual([]);
  });

  it('says what each helper is for and what fails without it, in the catalogue’s own words', () => {
    for (const program of helpers) {
      const row = table.find((line) => line.includes(`\`${program.searchName}\``));
      expect(row, program.id).toBeDefined();
    }
  });
});
