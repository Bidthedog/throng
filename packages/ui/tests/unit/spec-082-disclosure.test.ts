import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Spec 082, Disclosure (Q4): what is tracked for the spec states guarantees only. The private review record sits outside
 * the tracked tree; when it is present its security finding titles become a denylist, and when it is absent (CI, a clean
 * clone) the test has nothing to compare against and skips.
 *
 * Layer: unit — it reads files and the git index only.
 */

const ROOT = process.cwd();
const RECORD = join(ROOT, '.claude', 'worktrees', 'I694-review-private', 'findings.json');
const GUARDED = ['specs/082-v1-review-fixes', 'docs/threat-model.md'];

interface Finding {
  title?: string;
  kind?: string;
}

function denylist(): string[] {
  const findings = JSON.parse(readFileSync(RECORD, 'utf8')) as Finding[];
  return findings
    .filter((finding) => finding.kind === 'security' && typeof finding.title === 'string' && finding.title.length >= 20)
    .map((finding) => (finding.title as string).toLowerCase());
}

function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', ...GUARDED], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter((file) => file.length > 0 && existsSync(join(ROOT, file)));
}

describe.skipIf(!existsSync(RECORD))('private review material stays out of tracked files (spec 082 Q4)', () => {
  it('carries no private finding title in the spec folder or the threat model', () => {
    const denied = denylist();
    const hits: string[] = [];
    for (const file of trackedFiles()) {
      const text = readFileSync(join(ROOT, file), 'utf8').toLowerCase();
      denied.forEach((phrase, index) => {
        if (text.includes(phrase)) hits.push(`${file} (finding #${index})`);
      });
    }
    expect(hits).toEqual([]);
  });
});
