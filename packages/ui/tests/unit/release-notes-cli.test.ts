import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { declareArtifactSet, guideLinkRefusals, lookupReleaseNotes } from '@throng/core';

// @ts-expect-error — plain-JS build/CI script, imported for its pure command decision.
import { runReleaseNotes } from '../../../../scripts/release-notes.mjs';

/**
 * 042 FR-002/FR-005 — the CLI that renders the release body, and the standing check that this
 * repository's own `CHANGELOG.md` still satisfies the parser.
 *
 * Exit codes are the contract (contracts/release-notes.md): 0 rendered, 2 no section for the
 * version, 3 the section is empty, 4 a version mismatch.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const ARTIFACTS = [
  {
    role: 'setup',
    filename: 'throng-setup-1.2.3.exe',
    label: 'Installer (setup)',
    audience: 'Most people: installs for you, or for everyone on the machine',
    scopes: ['per-user', 'machine'],
    applicableSteps: [],
    sha256: 'a'.repeat(64),
  },
];

const CHANGELOG = `# Changelog

## 1.2.3

### Fixed
- A real fix.

## 1.2.2

### Fixed
`;

const BASE = { changelog: CHANGELOG, artifacts: ARTIFACTS, commitSha: 'c'.repeat(40), runtimeVersion: '24.11.2' };

describe('release-notes render (042 FR-002)', () => {
  it('exits 0 and writes a body carrying the notes and the footer', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...BASE });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('A real fix.');
    expect(r.stdout).toContain('SHA-256');
    expect(r.stdout).toContain('throng-setup-1.2.3.exe');
  });

  it('names the bundled runtime in the body, and refuses to render without one (082 FR-077)', () => {
    const named = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...BASE });
    expect(named.stdout).toContain('24.11.2');
    for (const runtimeVersion of [undefined, '']) {
      const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...BASE, runtimeVersion });
      expect(r.code).toBe(6);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('--runtime');
    }
  });

  it('exits 2 when there is no section for the version, naming the version it looked for', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '9.9.9'], ...BASE });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('9.9.9');
  });

  it('exits 3 when the section exists but declares nothing', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.2'], ...BASE });
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('1.2.2');
  });

  it('exits 2 when no version is given — it must never guess which release it is rendering', () => {
    const r = runReleaseNotes({ argv: ['render'], ...BASE });
    expect(r.code).toBe(2);
  });

  it('exits non-zero with a reason for an unknown subcommand', () => {
    const r = runReleaseNotes({ argv: ['invent'], ...BASE });
    expect(r.code).not.toBe(0);
    expect(r.stderr.trim()).not.toBe('');
  });

  it('never writes a body on a refusal — a partial body is how boilerplate creeps back in', () => {
    for (const version of ['9.9.9', '1.2.2']) {
      const r = runReleaseNotes({ argv: ['render', '--version', version], ...BASE });
      expect(r.stdout).toBe('');
    }
  });
});

describe('release-notes render — the MSI and the verification gaps (058 FR-032/FR-033)', () => {
  const FOUR = declareArtifactSet('1.2.3').artifacts.map((a, i) => ({ ...a, sha256: String(i + 1).repeat(64) }));
  const FOUR_BASE = { ...BASE, artifacts: FOUR };

  it('renders each artifact’s audience line and one SHA-256 row for each of the four artifacts', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...FOUR_BASE });
    expect(r.code).toBe(0);
    for (const artifact of FOUR) {
      expect(r.stdout).toContain(artifact.filename);
      expect(r.stdout).toContain(artifact.audience);
      expect(r.stdout).toContain(artifact.sha256);
    }
    expect(r.stdout).toContain('throng-1.2.3.msi');
  });

  it('lists every unproven step when given them, and nothing when given none', () => {
    const gaps = [{ combination: 'msi-machine', step: 'second-account', reason: 'no second desktop' }];
    const withGaps = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...FOUR_BASE, gaps });
    expect(withGaps.stdout).toMatch(/verification gaps/i);
    expect(withGaps.stdout).toContain('msi-machine');
    expect(withGaps.stdout).toContain('no second desktop');

    const without = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...FOUR_BASE });
    expect(without.stdout).not.toMatch(/verification gap/i);
  });
});

/** 080 FR-019 — the release being cut links each Added and Changed entry to a guide task. */
describe('release-notes render --guide-links (080 FR-019)', () => {
  const withAdded = `# Changelog\n\n## 1.2.3\n\n### Added\n- Something new with no guide link.\n\n### Fixed\n- A real fix.\n`;

  it('exits 5 naming the entry when an Added entry links no guide task', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3', '--guide-links'], ...BASE, changelog: withAdded });
    expect(r.code).toBe(5);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('Something new with no guide link.');
  });

  it('leaves the rule off without the flag, as the nightly preview of a published version renders', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3'], ...BASE, changelog: withAdded });
    expect(r.code).toBe(0);
  });

  it('passes notes with only Fixed entries', () => {
    const r = runReleaseNotes({ argv: ['render', '--version', '1.2.3', '--guide-links'], ...BASE });
    expect(r.code).toBe(0);
  });
});

describe("this repository's CHANGELOG.md (042 FR-003/FR-005)", () => {
  const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8');
  const version = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version;

  it('carries a section for the version in package.json, so a release of it would not be refused', () => {
    const r = lookupReleaseNotes(changelog, version);
    expect(r.cause).toBeNull();
    expect(r.found?.sections.length).toBeGreaterThan(0);
  });

  it('carries an Unreleased section for work to accumulate in', () => {
    expect(changelog).toMatch(/^## Unreleased/m);
  });

  it('keeps its own guidance in an HTML comment, so it can never reach a release body', () => {
    const r = lookupReleaseNotes(changelog, version);
    expect(JSON.stringify(r.found)).not.toMatch(/RECONSTRUCTED|HOW THIS FILE IS USED/);
  });

  // 080 FR-019 — caught when the entry is written, not when the release refuses it.
  it('links every Unreleased Added and Changed entry to a task of the user guide', () => {
    const r = lookupReleaseNotes(changelog.replace(/^## Unreleased/m, '## 0.0.0-unreleased'), '0.0.0-unreleased');
    if (r.found === null) return; // an empty Unreleased section has nothing to link
    expect(guideLinkRefusals(r.found)).toEqual([]);
  });
});
