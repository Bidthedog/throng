import { describe, expect, it } from 'vitest';
import { linkPromptDisabledByHarness } from '../../src/main/link-prompt-seam.js';

/**
 * 082 FR-001b, FR-005, FR-014b3 (T284) — the harness's switch turns the consent prompt off in a test build and nowhere else.
 */
describe('the link prompt harness switch', () => {
  it.each([
    ['off', false, true],
    ['OFF', false, true],
    ['off', true, false],
    ['on', false, false],
    ['', false, false],
    [undefined, false, false],
  ])('value %s, packaged %s gives %s', (value, packaged, expected) => {
    const env = value === undefined ? {} : { THRONG_E2E_LINK_PROMPT: value };
    expect(linkPromptDisabledByHarness(env, packaged)).toBe(expected);
  });
});
