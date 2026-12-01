/**
 * 082 FR-162 — the (?) audit: every modal dialog and window with a guide section links it, every one without says so,
 * and a new modal cannot arrive unaudited.
 *
 * Layer: unit — the guide map and the renderer's source text.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GUIDE_MAP, HELP_APP_BASE_URL, helpUrl, parseHelpUrl, startPageUrl } from '@throng/core';
import { MAIN_WINDOW_HELP, MODAL_HELP, NO_GUIDE_SECTION, helpFor } from '../../src/renderer/help/modal-help-sections.js';

const renderer = fileURLToPath(new URL('../../src/renderer', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sources(full) : /\.tsx$/.test(name) ? [full] : [];
  });
}

/** Each file that draws the shared `<Modal`, and what it is audited as: a surface with a section, or none. */
const MODAL_FILES: Record<string, { surfaces: (keyof typeof MODAL_HELP)[] } | { none: keyof typeof NO_GUIDE_SECTION }> = {
  'confirm-dialog.tsx': { none: 'confirmation' },
  // 082 FR-170: About as a modal in the main window (native Wayland) has no section, as its window has none.
  'about/about-panel-host.tsx': { none: 'aboutWindow' },
  // The shared picker hands `help` on; its two callers name their sections (see the next describe).
  'common/picker.tsx': { surfaces: [] },
  'navigate/go-to-dialog.tsx': { none: 'goTo' },
  'preferences/list-editor.tsx': { surfaces: ['listEditor'] },
  'grid/grid-number-prompt.tsx': { surfaces: ['gridNumberPrompt'] },
  'preview/heading-outline.tsx': { surfaces: ['headingOutline'] },
  'grid/cell-dialog.tsx': { surfaces: ['cellDialog'] },
  'preferences/capture-modal.tsx': { surfaces: ['chordCapture'] },
  'preferences/name-dialog.tsx': { none: 'nameDialog' },
  'explorer/properties-dialog.tsx': { surfaces: ['properties'] },
  'project-settings/project-settings-dialog.tsx': { surfaces: ['projectSettings'] },
};

describe('the full-size (?) (FR-162)', () => {
  const css = readFileSync(join(renderer, 'theme.css'), 'utf8');

  it('is not caught by the small (?) rule of 080 FR-055, which keeps every other placement', () => {
    expect(css).toMatch(/button\.icon-button\.help-link \{/);
    expect(css).not.toContain('help-link--full');
  });

  it('is drawn full size by its two placements: the modal header and the title bar', () => {
    expect(readFileSync(join(renderer, 'common/modal.tsx'), 'utf8')).toMatch(/<HelpLink [^>]*\bfull\b/);
    expect(readFileSync(join(renderer, 'title-bar/title-bar.tsx'), 'utf8')).toMatch(/<HelpLink [^>]*\bfull\b/);
  });
});

describe('the guide sections the (?) opens', () => {
  it('are all in the guide map, so the link and F1 reach a real section', () => {
    for (const [surface, section] of Object.entries(MODAL_HELP)) {
      const anchor = 'anchor' in section ? section.anchor : undefined;
      expect(GUIDE_MAP.some((t) => t.page === section.page && (anchor === undefined || t.anchor === anchor)), surface).toBe(true);
    }
  });

  it('build the URL under the shipped guide, as F1 does', () => {
    const { url, label } = helpFor('programs', 'Program dialog');
    expect(label).toBe('Program dialog');
    expect(parseHelpUrl(url, 'throng-help://app/guide/')).toEqual({ page: 'preferences', anchor: 'confirm-the-programs-at-first-start' });
  });

  it('open the top of the Preferences and Resource Monitor pages from their title-bar (?) (T376)', () => {
    expect(helpFor('preferencesWindow', 'Preferences').url).toBe(helpUrl({ page: 'preferences' }, { base: 'throng-help://app/guide/' }));
    expect(helpFor('resourceMonitorWindow', 'the Resource Monitor').url).toBe(helpUrl({ page: 'resources' }, { base: 'throng-help://app/guide/' }));
  });
});

describe('every modal is audited', () => {
  it('lists each file that draws a <Modal, and no other', () => {
    const found = sources(renderer)
      .filter((f) => /<Modal[\s>]/.test(readFileSync(f, 'utf8')) && !f.endsWith('common/modal.tsx'))
      .map((f) => relative(renderer, f).split('\\').join('/'))
      .sort();
    expect(found).toEqual(Object.keys(MODAL_FILES).sort());
  });

  it('passes its section to the Modal in every file that has one', () => {
    for (const [file, audit] of Object.entries(MODAL_FILES)) {
      if (!('surfaces' in audit)) continue;
      const text = readFileSync(join(renderer, file), 'utf8');
      for (const surface of audit.surfaces) expect(text, `${file} → ${surface}`).toContain(`helpFor('${surface}'`);
    }
  });

  it('has the shared picker hand the section on, and each caller name its own', () => {
    expect(readFileSync(join(renderer, 'common/picker.tsx'), 'utf8')).toMatch(/\{\.\.\.\(help \? \{ help \} : \{\}\)\}/);
    expect(readFileSync(join(renderer, 'navigate/quick-open.tsx'), 'utf8')).toContain("helpFor('quickOpen'");
    expect(readFileSync(join(renderer, 'workspace/tab-picker.tsx'), 'utf8')).toContain("helpFor('tabPicker'");
  });

  it('draws none where the audit says there is no section', () => {
    for (const [file, audit] of Object.entries(MODAL_FILES)) {
      if (!('none' in audit)) continue;
      expect(readFileSync(join(renderer, file), 'utf8'), file).not.toContain('helpFor(');
    }
  });
});

describe('every window with a section draws the (?) and opens it on F1', () => {
  const windows: Record<string, string> = {
    'preferences/preferences-app.tsx': 'preferencesWindow',
    'resources/monitor-app.tsx': 'resourceMonitorWindow',
    'print-preview/print-preview-app.tsx': 'printPreviewWindow',
  };
  for (const [file, surface] of Object.entries(windows)) {
    it(`${file} → ${surface}`, () => {
      const text = readFileSync(join(renderer, file), 'utf8');
      expect(text).toContain(`helpFor('${surface}'`);
      expect(text).toMatch(/useHelpKey\([^)]+\)/);
    });
  }

  it('gives the main window one beside the cog, opening what F1 opens there', () => {
    expect(readFileSync(join(renderer, 'app.tsx'), 'utf8')).toMatch(/<TitleBar [^>]*showCog[^>]*help=\{MAIN_WINDOW_HELP\}/);
    expect(MAIN_WINDOW_HELP.url).toBe(startPageUrl(HELP_APP_BASE_URL));
  });

  it('leaves the About and Help windows without one', () => {
    for (const file of ['about/about-app.tsx', 'help/help-app.tsx']) {
      expect(readFileSync(join(renderer, file), 'utf8'), file).not.toContain('helpFor(');
    }
  });
});
