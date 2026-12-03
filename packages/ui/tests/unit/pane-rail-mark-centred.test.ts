// Layer: unit — what is under test is the stylesheet rule that centres the collapsed rail's attention mark.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string => readFileSync(join(process.cwd(), rel), 'utf8');

/** The body of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has no rule`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('the collapsed Projects rail centres its attention mark under the label (#786)', () => {
  it('drops the row margin the mark carries beside a title', () => {
    // The mark's own rule gives it 6px on its left, for a header row; in the rail's centred column that sat it
    // 3px right of the label above it.
    expect(rule(read('packages/ui/src/renderer/theme.css'), '.throng-attention-mark')).toMatch(/margin-left:\s*6px/);
    expect(rule(read('packages/ui/src/renderer/panes/panes.css'), '.pane-rail__summary .throng-attention-mark')).toMatch(
      /margin-left:\s*0/,
    );
  });
});
