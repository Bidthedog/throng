/**
 * td's `tag.list` for the vitest runners (scripts/td-vitest-tag-list.mjs). td joins a listed test to its recorded runs by
 * id, and takes a test's layer, and so its time cap, from a layer tag. Listed names that differ from the recorded ones
 * left every `regression` test counted in the smoke tier, and layers with no tag were judged by the unit cap.
 *
 * Layer: unit — pure transforms, and the adapter file read from disk; nothing runs vitest.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { idsFromList, layerTagOf } from '../../../../scripts/td-vitest-tag-list.mjs';

const adapters = JSON.parse(readFileSync(join(process.cwd(), '.test-discipline', 'adapters.json'), 'utf8')) as {
  runners: { id: string; tag: { list: string } }[];
};

describe('td vitest tag listing', () => {
  it('names each test as a recorded run does: the path from the repository root, then vitest\'s own full name', () => {
    const listed = [
      { name: 'reading > UTF-16 is within 2× of UTF-8', file: '/repo/packages/core/tests/unit/a.test.ts' },
      { name: 'opens', file: '/repo/packages/core/tests/unit/b.test.ts' },
    ];
    expect(idsFromList(listed, '/repo')).toEqual([
      'packages/core/tests/unit/a.test.ts::reading > UTF-16 is within 2× of UTF-8',
      'packages/core/tests/unit/b.test.ts::opens',
    ]);
  });

  it('gives every layer above unit the tag td reads its cap from', () => {
    expect(['unit', 'component', 'contract', 'integration', 'e2e'].map(layerTagOf)).toEqual([undefined, 'contract', 'contract', 'integration', 'e2e']);
  });

  it('is the lister every vitest runner uses, under its own id', () => {
    for (const { id, tag } of adapters.runners.filter((r) => r.id !== 'e2e')) {
      expect(tag.list, id).toBe(`node scripts/td-vitest-tag-list.mjs ${id} {tag}`);
    }
  });
});
