// Layer: unit — what is under test is the shared banner stylesheet's rules, read as text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(join(process.cwd(), 'packages/ui/src/renderer/common/panel-failure-banner.css'), 'utf8');

/** The body of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const at = CSS.indexOf(`${selector} {`);
  expect(at, `${selector} has no rule`).toBeGreaterThanOrEqual(0);
  return CSS.slice(at, CSS.indexOf('}', at));
}

describe('a panel banner’s text is not selectable (#784)', () => {
  it('turns selection off on the banner itself', () => {
    expect(rule('.panel-failure')).toMatch(/user-select:\s*none/);
  });

  it('turns it back on for no part of it', () => {
    expect(CSS).not.toMatch(/user-select:\s*(text|all|auto)/);
  });
});
