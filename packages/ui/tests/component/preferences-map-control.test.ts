/**
 * 016 / 019 — a keyed map is edited as a TABLE (FR-022, FR-022c).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/preferences-map-control.e2e.ts` (034 FR-045).
 *
 * The defect this control exists to prevent is not a crash. A `map` descriptor with no case in the
 * control dispatch falls through to the DEFAULT arm and renders as a TEXT FIELD showing
 * `[object Object]` — a valid descriptor, a valid control, and nonsense on screen. Nothing throws,
 * nothing fails a type check, and only looking at it reveals the problem. Which is exactly the kind
 * of thing a DOM can look at.
 *
 * WHAT STAYED AN E2E: that a removal reaches `settings.json` as `{}` rather than falling back to the
 * shipped value. FR-022c is a claim about the config layer's empty-versus-absent handling — a map
 * that fell back whenever it was empty could never be cleared, so the user deleted the row, saved,
 * and watched it come straight back. `onCommit({})` is what this control owes; what happens to that
 * `{}` afterwards is the write path's business.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SETTINGS_METADATA, type FieldDescriptor } from '@throng/core';
import { MapControl, validateKey } from '../../src/renderer/preferences/map-control.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';

/** The extension map: keys must LOOK like extensions, which is the interesting validation. */
const byExtension: FieldDescriptor = {
  key: 'editor.languageByExtension',
  label: 'Language by extension',
  control: 'map',
  type: 'object',
} as FieldDescriptor;

/**
 * A parent that holds the value, because MapControl is controlled — the same lesson the numeric
 * control taught: added and removed rows only appear if something re-renders with the new map.
 */
function renderMap(descriptor: FieldDescriptor, initial: Record<string, unknown>) {
  const onCommit = vi.fn();
  function Host() {
    const [value, setValue] = useState<unknown>(initial);
    return createElement(MapControl, {
      descriptor,
      value,
      onCommit: (v: unknown) => {
        onCommit(v);
        setValue(v);
      },
    });
  }
  // 077 FR-024 — under the provider, as in the Preferences window: a refused key is named in its toast.
  render(createElement(NotificationProvider, null, createElement(Host)));
  return { onCommit, user: userEvent.setup({ delay: null }) };
}

const id = (suffix: string): string => `${suffix}-${byExtension.key}`;

describe('a keyed map renders as a table (FR-022)', () => {
  it('renders its rows, not "[object Object]" in a text box', () => {
    renderMap(byExtension, { '.ts': 'typescript' });
    expect(screen.getByTestId(`control-${byExtension.key}`)).toBeVisible();
    expect(screen.getByTestId(`map-row-${byExtension.key}-.ts`)).toBeVisible();
    // The tell of the default-arm fallback, asserted directly rather than by its absence elsewhere.
    expect(screen.queryByDisplayValue('[object Object]')).toBeNull();
  });
});

describe('adding a row', () => {
  it('REFUSES a key that does not look like an extension, and says why', async () => {
    // "Invalid" with no reason is a dead end for a user who cannot see what the rule is.
    const { user, onCommit } = renderMap(byExtension, {});
    await user.type(screen.getByTestId(id('map-new-key')), 'foo');
    await user.click(screen.getByTestId(id('map-add')));
    expect(screen.getByTestId(id('map-error'))).toHaveTextContent(/dot/i);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('accepts a valid key and commits the new map', async () => {
    const { user, onCommit } = renderMap(byExtension, {});
    await user.type(screen.getByTestId(id('map-new-key')), '.foo');
    await user.click(screen.getByTestId(id('map-add')));
    expect(screen.getByTestId(`map-row-${byExtension.key}-.foo`)).toBeVisible();
    expect(onCommit).toHaveBeenCalledWith(expect.objectContaining({ '.foo': expect.anything() }));
  });

  it('REFUSES a duplicate key — two rows claiming one extension have no defined winner', async () => {
    const { user, onCommit } = renderMap(byExtension, { '.foo': 'typescript' });
    await user.type(screen.getByTestId(id('map-new-key')), '.foo');
    await user.click(screen.getByTestId(id('map-add')));
    expect(screen.getByTestId(id('map-error'))).toHaveTextContent(/already mapped/i);
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('removing a row', () => {
  it('commits a map without the removed key, and stops rendering its row', async () => {
    const { user, onCommit } = renderMap(byExtension, { '.bar': 'typescript' });
    await user.click(screen.getByTestId(`map-remove-${byExtension.key}-.bar`));
    expect(onCommit).toHaveBeenCalledWith({});
    expect(screen.queryByTestId(`map-row-${byExtension.key}-.bar`)).toBeNull();
  });
});

describe('validateKey, directly (it is exported and pure)', () => {
  // The rules, without a render at all. Worth having beside the rendered cases: when one of these
  // fails and the rendered ones pass, the fault is in the control rather than in the rule.
  it('requires a key', () => {
    expect(validateKey('   ', [], byExtension)).toMatch(/is empty/i);
  });

  it('rejects a duplicate by name', () => {
    expect(validateKey('.foo', ['.foo'], byExtension)).toMatch(/already mapped/i);
  });

  it('requires an extension to start with a dot', () => {
    expect(validateKey('foo', [], byExtension)).toMatch(/dot/i);
    expect(validateKey('.foo', [], byExtension)).toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The LANGUAGE map: real names, and a picker rather than a text box
 * (FR-022 — migrated from preferences-map-control.e2e.ts:201, 035 T055)
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * ══ WHY THIS VARIANT NEEDED ITS OWN TESTS ══
 *
 * Everything above drives `editor.languageByExtension`, whose keys the user TYPES. The other map,
 * `editor.indentByLanguage`, is the same control with `keyKind: 'language'` — and that flag changes
 * three visible things at once: the key column's label, how a key is displayed, and whether a new
 * key is typed or CHOSEN. None of them were covered here, and the E2E that covered them opened a
 * preferences window to read a `<th>`.
 *
 * ══ THE DESCRIPTOR IS THE SHIPPED ONE, NOT A FIXTURE ══
 *
 * Taken from `SETTINGS_METADATA` rather than written by hand, so "the column says Language" is a
 * claim about what users see and not about a literal this file chose. A fixture would pass happily
 * after someone relabelled the real setting.
 */
describe('a language-keyed map (FR-022)', () => {
  /** The real `editor.indentByLanguage` descriptor, as shipped. */
  const byLanguage = SETTINGS_METADATA.find(
    (d) => d.key === 'editor.indentByLanguage',
  ) as FieldDescriptor;

  const langId = (suffix: string): string => `${suffix}-editor.indentByLanguage`;

  it('is a real shipped descriptor, keyed by language', () => {
    // Guards the three tests below against a rename that would otherwise make them vacuous.
    expect(byLanguage, 'editor.indentByLanguage is missing from SETTINGS_METADATA').toBeTruthy();
    expect((byLanguage as { keyKind?: string }).keyKind).toBe('language');
  });

  it('names the key column "Language", so a user knows what a row IS', () => {
    renderMap(byLanguage, { csharp: { style: 'spaces', indentWidth: 4, tabWidth: 4 } });

    const table = screen.getByTestId(langId('control'));
    expect(table.querySelector('th')?.textContent).toBe('Language');
  });

  it('shows the language the way it is SPELLED, never its internal id', () => {
    /*
     * `csharp` is not a name anybody writes. The row must read "C#", and — the half that matters —
     * must NOT also leak the id, because a table showing both is a table where the user cannot tell
     * which one to type elsewhere.
     */
    renderMap(byLanguage, {
      csharp: { style: 'spaces', indentWidth: 4, tabWidth: 4 },
      cpp: { style: 'spaces', indentWidth: 2, tabWidth: 2 },
    });

    const csharp = screen.getByTestId(langId('map-row') + '-csharp');
    expect(csharp).toHaveTextContent('C#');
    expect(csharp).not.toHaveTextContent('csharp');
    expect(screen.getByTestId(langId('map-row') + '-cpp')).toHaveTextContent('C++');
  });

  it('adds a row by CHOOSING, and offers only languages not already mapped', () => {
    /*
     * A `<select>` rather than a text box, and filtered — so a duplicate is PREVENTED rather than
     * refused after the fact. The extension map above refuses duplicates with a message, which is
     * the right answer when keys are typed and the wrong one when they are chosen from a list the
     * control itself controls.
     */
    renderMap(byLanguage, { sql: { style: 'spaces', indentWidth: 2, tabWidth: 2 } });

    const picker = screen.getByTestId(langId('map-new-key'));
    expect(picker.tagName).toBe('SELECT');

    const offered = [...picker.querySelectorAll('option')].map((o) => o.textContent ?? '');
    expect(offered.length, 'an empty picker would satisfy the exclusion below').toBeGreaterThan(5);
    expect(offered, 'SQL already has a row, so it must not be offered again').not.toContain('SQL');
    expect(offered).toContain('Ruby');
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The number cells: a declared step, and the typed-value check every number box has
 * (077 FR-008, FR-009, FR-012, FR-024 — T030)
 * ────────────────────────────────────────────────────────────────────────── */

describe('a number cell in the per-language indent table (077 FR-008, FR-009, FR-012, FR-024)', () => {
  const byLanguage = SETTINGS_METADATA.find((d) => d.key === 'editor.indentByLanguage') as FieldDescriptor;
  const cell = 'map-cell-editor.indentByLanguage-csharp-indentWidth';
  const seed = { csharp: { style: 'spaces', indentWidth: 4, tabWidth: 4 } };
  const lastWidth = (onCommit: ReturnType<typeof vi.fn>): unknown =>
    (onCommit.mock.calls.at(-1)?.[0] as Record<string, { indentWidth: number }> | undefined)?.csharp.indentWidth;

  it('declares a step of 1 on both number columns (FR-012)', () => {
    const numbers = (byLanguage.columns ?? []).filter((c) => c.control === 'number');
    expect(numbers.map((c) => c.label)).toEqual(['Width', 'Tab width']);
    for (const c of numbers) expect((c as { step?: number }).step, c.label).toBe(1);
  });

  it('names a value above the maximum in the Preferences toast as it is typed, and stores the maximum on Enter', async () => {
    const { user, onCommit } = renderMap(byLanguage, seed);
    const box = screen.getByTestId(cell);
    await user.clear(box);
    await user.type(box, '20');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId(`${cell}-invalid`)).toHaveTextContent('is out of range: enter a value between 1 and 16');
    await user.keyboard('{Enter}');
    expect(lastWidth(onCommit)).toBe(16);
    expect(screen.queryByTestId(`${cell}-invalid`)).toBeNull();
  });

  it('refuses a fraction: says it is not a whole number, stores nothing and keeps the entry', async () => {
    const { user, onCommit } = renderMap(byLanguage, seed);
    const box = screen.getByTestId(cell);
    await user.clear(box);
    await user.type(box, '2.5');
    await user.keyboard('{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(box).toHaveValue('2.5');
    expect(screen.getByTestId(`${cell}-invalid`)).toHaveTextContent('is not a whole number');
    // Escape puts the stored value back and clears the toast.
    await user.keyboard('{Escape}');
    expect(box).toHaveValue('4');
    expect(screen.queryByTestId(`${cell}-invalid`)).toBeNull();
  });

  it('stores a value within the bounds on Enter', async () => {
    const { user, onCommit } = renderMap(byLanguage, seed);
    const box = screen.getByTestId(cell);
    await user.clear(box);
    await user.type(box, '8{Enter}');
    expect(lastWidth(onCommit)).toBe(8);
  });
});
