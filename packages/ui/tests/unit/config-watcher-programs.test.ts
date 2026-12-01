import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@throng/core';
import { settingsToAdopt } from '../../src/main/config-watcher.js';

/**
 * 082 FR-014b, FR-014b2, FR-014c — the confirmed external programs outlive a settings file that cannot be read.
 *
 * The config watcher broadcasts the shipped defaults once a settings file stays unreadable (032 G7). The defaults confirm
 * no program, so adopting them whole made the first-start programs dialog open mid-session over the main window, which
 * went inert under it (config-write-failure.e2e.ts, on a slow macOS runner), and told the background component every
 * program was unset.
 */

const confirmed: AppSettings = {
  ...DEFAULT_APP_SETTINGS,
  externalPrograms: { ...DEFAULT_APP_SETTINGS.externalPrograms, paths: { git: '/usr/bin/git' } },
  editor: { ...DEFAULT_APP_SETTINGS.editor, autoSave: !DEFAULT_APP_SETTINGS.editor.autoSave },
};

describe('the settings UI main adopts from a watcher read', () => {
  it('keeps the confirmed programs when the file could not be read, and takes the rest of the defaults', () => {
    const adopted = settingsToAdopt(confirmed, DEFAULT_APP_SETTINGS, true);
    expect(adopted.externalPrograms).toBe(confirmed.externalPrograms);
    expect(adopted.editor.autoSave).toBe(DEFAULT_APP_SETTINGS.editor.autoSave);
  });

  it('takes the file as it is when it was read, programs included', () => {
    const cleared: AppSettings = { ...confirmed, externalPrograms: DEFAULT_APP_SETTINGS.externalPrograms };
    expect(settingsToAdopt(confirmed, cleared, false)).toBe(cleared);
  });
});
