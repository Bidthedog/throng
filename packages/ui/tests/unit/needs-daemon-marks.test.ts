/**
 * #860 hand test — while throng cannot reach its daemon, the pointer over a control whose action needs the daemon is
 * the not-allowed cursor. Each such control carries `NEEDS_DAEMON` (`common/daemon-link.ts`); `theme.css` draws the
 * cursor while the root is marked down (`component/daemon-down.test.ts`).
 *
 * Layer: unit — which controls carry the mark is a fact of their source; mounting every panel, tab and sidebar row
 * to read one attribute would cost seconds for the same answer.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const RENDERER = resolve(process.cwd(), 'packages/ui/src/renderer');

/** File, and the test id of each control in it whose action needs the daemon. */
const CONTROLS: Array<[string, string[]]> = [
  ['workspace/tab-group.tsx', ['tabstrip-close-', 'tab-add']],
  ['workspace/panel-placeholder.tsx', ['panel-add-', 'panel-close-']],
  ['sidebar/projects-panel.tsx', ['project-new', 'category-header-', 'project-item-', 'project-edit-', 'project-delete-']],
  ['sidebar/subworkspaces-panel.tsx', ['subworkspace-new', 'subworkspace-open-', 'subworkspace-delete-', 'subworkspace-grip-', 'subworkspace-name-']],
  ['panel-type/panel-type-form.tsx', ['panel-type-confirm-']],
  ['terminal/dormant-terminal.tsx', ['terminal-dormant-reload']],
  ['preview/providers/html/blocked-notice.tsx', ['preview-html-blocked-allow-']],
];

describe('controls that need the daemon carry its mark', () => {
  for (const [file, ids] of CONTROLS) {
    const source = readFileSync(resolve(RENDERER, file), 'utf8').split('\n');
    for (const id of ids) {
      it(`${id} in ${file}`, () => {
        const lines = source.flatMap((line, i) => (new RegExp(`^\\s*(data-testid|testId)=\\{?["'\`]${id}`).test(line) ? [i] : []));
        expect(lines.length).toBeGreaterThan(0);
        for (const at of lines) {
          // A JSX prop, not a query string naming the control. The control's props: from its opening tag to the test id and a few lines past it.
          const around = source.slice(Math.max(0, at - 12), at + 25).join('\n');
          expect(around).toContain('NEEDS_DAEMON');
        }
      });
    }
  }

  it('the sub-workspace swatch', () => {
    const source = readFileSync(resolve(RENDERER, 'sidebar/subworkspaces-panel.tsx'), 'utf8');
    expect(source).toMatch(/className="subworkspace-item__swatch"\s*\{\.\.\.NEEDS_DAEMON\}/);
    // And its picker does not open while the daemon is down: the colour could not be saved.
    expect(source).toMatch(/beforeOpen=\{\(\) => !refuseWhileDaemonDown\(\)\}/);
  });
});
