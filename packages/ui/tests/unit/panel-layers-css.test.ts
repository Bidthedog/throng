import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #732 (maintainer's v1 review, 2026-11-28) — the order of the layers inside a panel.
 *
 * "The panel Find / Replace dialog should sit above any other panel elements (such as the zoom amount and panel
 * controls) except the modals." A panel box is one stacking context (`.panel-box { isolation: isolate }`), so the
 * order is the z-index of each layer drawn in it: everything a panel's body draws (the zoom badge, the PDF and
 * diagram view controls, the grid's sticky headers, the status strip and its picker, the flash and split-mode
 * overlays) < the find bar < a panel modal. The active ring is the panel's own border, outside every one of them: the
 * panel clips its content to the padding box.
 *
 * Layer: unit — jsdom applies no stylesheet and computes no stacking, so the declared values are read from source
 * as `terminal-find-bar-layer-css.test.ts` reads its own.
 */
const RENDERER = new URL('../../src/renderer/', import.meta.url);
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, RENDERER)), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, ' ');

/** Every rule in `css` as its selector and its declared z-index, where it declares a number. */
function zIndexes(css: string): Array<{ selector: string; z: number }> {
  const out: Array<{ selector: string; z: number }> = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const z = /z-index:\s*(-?\d+)/.exec(m[2] ?? '');
    if (z) out.push({ selector: (m[1] ?? '').trim().replace(/\s+/g, ' '), z: Number(z[1]) });
  }
  return out;
}

function zOf(css: string, selector: string): number {
  const hit = zIndexes(css).find((r) => r.selector === selector);
  if (!hit) throw new Error(`no z-index for ${selector}`);
  return hit.z;
}

const theme = read('theme.css');
const findBar = zOf(read('search/find-bar.css'), '.find-bar');
const panelModal = zOf(read('common/modal.css'), '.throng-modal-overlay');

/** What a panel's body draws, file by file. A rule portaled out of the panel (fixed, to the body) is not in it. */
const IN_PANEL: Array<{ file: string; except?: RegExp; only?: RegExp }> = [
  { file: 'grid/grid.css' },
  { file: 'preview/providers/pdf/pdf.css' },
  { file: 'preview/diagram/diagram.css' },
  { file: 'preview/heading-outline.css' },
  // The whitespace marker's name is portaled to the body (`position: fixed`), above every panel.
  { file: 'editor/editor.css', except: /^\.cm-ws-hover-name/ },
  { file: 'terminal/terminal.css' },
  { file: 'theme.css', only: /^\.(zoom-indicator|panel-box__flash|panel-box__split-mode)\b/ },
];

describe('the layers inside a panel (#732)', () => {
  it('draws the find bar above everything else in the panel', () => {
    const below: string[] = [];
    let counted = 0;
    for (const { file, except, only } of IN_PANEL) {
      for (const { selector, z } of zIndexes(read(file))) {
        if (except?.test(selector) || (only && !only.test(selector))) continue;
        counted += 1;
        if (z >= findBar) below.push(`${file}: ${selector} (${z})`);
      }
    }
    // A guard that finds nothing passes for the wrong reason.
    expect(counted).toBeGreaterThan(10);
    expect(below, `these paint over the find bar (${findBar}):\n${below.join('\n')}`).toEqual([]);
  });

  it('keeps a panel modal above the find bar, and the active ring on the panel’s own border, which nothing inside covers', () => {
    expect(panelModal).toBeGreaterThan(findBar);
    const rule = (selector: string): string => {
      const at = theme.indexOf(`\n${selector} {`);
      expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
      return theme.slice(at, theme.indexOf('}', at));
    };
    expect(rule('.panel-box')).toMatch(/overflow:\s*hidden/);
    expect(rule('.panel-box--active')).toMatch(/border:\s*var\(--focus-ring-width\) solid var\(--panel-border-colour, var\(--throng-colour-activePanelBorder\)\)/);
    expect(theme).not.toMatch(/\.panel-box--active::after/);
  });
});
