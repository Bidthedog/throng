import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, parseAppSettings } from '../../src/config/app-settings.js';
import { SETTINGS_INTERNAL_KEYS, SETTINGS_METADATA } from '../../src/config/settings-metadata.js';
import { buildShippedDefaults } from '../../src/config/shipped-defaults.js';

const descriptor = (key: string) => SETTINGS_METADATA.find((d) => d.key === key);

describe('settings added by the v1 review fixes', () => {
  it.each(['confirmations.openFileInOs', 'confirmations.multiLinePaste'])('%s is a toggle in Confirmations, on by default', (key) => {
    expect(descriptor(key)).toMatchObject({ control: 'toggle', group: 'Confirmations' });
    expect(key === 'confirmations.openFileInOs' ? DEFAULT_APP_SETTINGS.confirmations.openFileInOs : DEFAULT_APP_SETTINGS.confirmations.multiLinePaste).toBe(true);
  });

  it('externalPrograms.paths has one descriptor, in its own group', () => {
    const matches = SETTINGS_METADATA.filter((d) => d.key === 'externalPrograms.paths');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ group: 'External programs', control: 'map' });
  });

  it('externalPrograms.autoEmpty is bookkeeping with no descriptor of its own', () => {
    expect(SETTINGS_INTERNAL_KEYS).toContain('externalPrograms.autoEmpty');
    expect(descriptor('externalPrograms.autoEmpty')).toBeUndefined();
  });

  it('ships no program path, so every program starts unconfirmed', () => {
    const shipped = buildShippedDefaults().settings;
    expect(shipped.externalPrograms.paths).toEqual({});
    expect(shipped.externalPrograms.autoEmpty).toEqual([]);
    expect(shipped.externalPrograms.denied).toEqual([]);
  });

  it('keeps a stored empty path and drops values that are not text', () => {
    const parsed = parseAppSettings({ externalPrograms: { paths: { git: '', reg: '/x/reg', stat: 4 }, autoEmpty: ['git', 7] } });
    expect(parsed.externalPrograms).toEqual({ paths: { git: '', reg: '/x/reg' }, autoEmpty: ['git'], denied: [] });
  });
});
