import { describe, expect, it } from 'vitest';
import {
  SHIPPED_DEFAULTS_VERSION,
  V50_MOVED_COLOURS,
  buildShippedDefaults,
  planThemeValueUpgrade,
} from '../../src/config/shipped-defaults.js';
import type { Theme } from '../../src/config/theme.js';

/**
 * #827: Debian's border drew at 1:1 on its surface, so no list box, rule or field outline showed. Every earlier
 * version wrote the old value into `themes/Debian.json`, so it reaches an existing install only through the guarded
 * value rewrite against `V50_MOVED_COLOURS`.
 */
const shipped = buildShippedDefaults();

function v50Debian(): Theme {
  const theme = structuredClone(shipped.themes.Debian!);
  Object.assign(theme.colours, V50_MOVED_COLOURS.Debian);
  return theme;
}

describe('Debian’s border, moved by #827', () => {
  it('is shipped-defaults version 51', () => {
    expect(SHIPPED_DEFAULTS_VERSION).toBe(51);
  });

  it('records only Debian, frozen', () => {
    expect(Object.keys(V50_MOVED_COLOURS)).toEqual(['Debian']);
    expect(Object.isFrozen(V50_MOVED_COLOURS)).toBe(true);
  });

  it('moves every recorded token of a version-50 file to today’s value', () => {
    const [plan] = planThemeValueUpgrade({ shipped, present: { Debian: v50Debian() } });
    const moved = Object.fromEntries(plan!.leaves.map((l) => [l.path.replace('colours.', ''), l.value]));
    const today = shipped.themes.Debian!.colours as Record<string, string>;
    expect(Object.keys(moved).sort()).toEqual(Object.keys(V50_MOVED_COLOURS.Debian!).sort());
    for (const token of Object.keys(moved)) expect(moved[token], token).toBe(today[token]);
    expect(moved.border).toBe('#553a3a');
  });

  it('leaves a border the user changed', () => {
    const edited = v50Debian();
    edited.colours.border = '#123456';
    const [plan] = planThemeValueUpgrade({ shipped, present: { Debian: edited } });
    expect(plan!.leaves.map((l) => l.path)).not.toContain('colours.border');
  });

  it('plans nothing for a file already on today’s values', () => {
    expect(planThemeValueUpgrade({ shipped, present: { Debian: structuredClone(shipped.themes.Debian!) } })).toEqual([]);
  });
});
