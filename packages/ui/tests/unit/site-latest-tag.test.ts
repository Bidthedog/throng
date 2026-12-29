import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PREVIEW_VERSION, assembleSite, isReleaseTag, latestReleaseTag } from '../../../../scripts/site.mjs';

/**
 * 082 FR-079: the site build accepts as its release only a tag that is a complete, well-formed version with nothing
 * after it, prereleases included, and refuses any other.
 *
 * Layer: unit — pure selection over a list of releases.
 */

const release = (tag: string) => ({ tag_name: tag, draft: false, assets: [] });

describe('which tags the site build accepts (FR-079)', () => {
  it('accepts a full version and a prerelease, with or without build metadata', () => {
    for (const tag of ['v1.0.0', 'v1.0.0-beta2', 'v1.0.0-rc.1', 'v2.10.3-alpha.4+build.7', 'v1.0.0+exp.sha.5114f85']) {
      expect(isReleaseTag(tag), tag).toBe(true);
    }
  });

  it('refuses anything after a well-formed version, and anything that is not a version', () => {
    for (const tag of ['v1.0.0$(x)', 'v1.0.0 extra', 'v1.0.0;x', 'v1.0.0`x`', 'v1.0.0\n', 'v1.0', 'v1.0.0-', 'v1.0.0-beta_2', '1.0.0', 'nightly', '', 'v1.0.0/../x']) {
      expect(isReleaseTag(tag), JSON.stringify(tag)).toBe(false);
    }
  });

  it('accepts the version the local preview stamps, or `npm run site:preview` serves nothing', () => {
    expect(isReleaseTag(`v${PREVIEW_VERSION}`)).toBe(true);
  });

  it('never selects a release whose tag it refuses, even when that release is the newest', () => {
    expect(latestReleaseTag([release('v1.0.0-beta2'), release('v9.9.9$(x)')])).toBe('v1.0.0-beta2');
    expect(() => latestReleaseTag([release('v9.9.9;x')])).toThrow(/no published release/);
  });

  it('refuses to stamp a version that is not a tag it would accept', async () => {
    const out = mkdtempSync(join(tmpdir(), 'throng-site-tag-'));
    try {
      await expect(assembleSite({ out, version: 'v1.0.0$(x)' })).rejects.toThrow(/version/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
