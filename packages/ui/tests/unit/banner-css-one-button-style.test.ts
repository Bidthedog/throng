// Layer: unit — what is under test is the shared banner stylesheet, read as text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A Windows checkout gives the stylesheet CRLF endings; the rule patterns below expect LF.
const CSS = readFileSync(join(process.cwd(), 'packages/ui/src/renderer/common/panel-failure-banner.css'), 'utf8').replace(/\r\n/g, '\n');

describe('every banner control is drawn one way (#787)', () => {
  it('styles icon controls and labelled decisions in one rule', () => {
    const at = CSS.indexOf('.panel-failure__control,\n.panel-failure__action {');
    expect(at, 'the icon and labelled controls no longer share a rule').toBeGreaterThanOrEqual(0);
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    expect(rule).toMatch(/background:\s*none/);
    expect(rule).toMatch(/color:\s*inherit/);
  });

  it('fills no banner button with a button type’s colours', () => {
    expect(CSS).not.toMatch(/--throng-colour-(confirm|destroy|cancel)Button/);
  });
});
