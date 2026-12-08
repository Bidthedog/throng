/**
 * 082 FR-132 to FR-134 — each theme's Revert baseline is that theme's own content, an edit applies to the theme
 * it was made on, and Revert All writes only to a theme the user changed.
 *
 * Layer: component — the Preferences window over a stub config bridge. The bug is an ordering between two
 * broadcasts (the new theme's name, then its content) that only a mounted window can show.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyConfigPatch, buildShippedDefaults, completeTheme, DEFAULT_APP_SETTINGS, DEFAULT_KEYBINDINGS, reservedThemeNames, THRONG_THEME, type Theme } from '@throng/core';
import { PreferencesApp } from '../../src/renderer/preferences/preferences-app.js';

vi.mock('../../src/renderer/editor/standalone-editor.js', async () => {
  const { createElement: h } = await import('react');
  return { StandaloneEditor: ({ testId }: { testId?: string }) => h('textarea', { 'data-testid': testId ?? 'json-editor' }) };
});

const A: Theme = { ...structuredClone(THRONG_THEME), name: 'Aaa' };
const B: Theme = {
  ...structuredClone(THRONG_THEME),
  name: 'Bee',
  colours: { ...structuredClone(THRONG_THEME).colours, iconColour: '#445566' },
};

beforeEach(() => {
  window.history.replaceState(null, '', '/?foldDefault=open');
});
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

/**
 * A disk of two themes. Activating one broadcasts the new NAME first, still carrying the previous theme's
 * content, and the new content only when the test releases it: the order a real config reload produces.
 */
function mountTwoThemes(bee: Theme = B) {
  const disk: Record<string, Theme> = { Aaa: A, Bee: bee };
  let settings: unknown = { ...DEFAULT_APP_SETTINGS, appearance: { ...DEFAULT_APP_SETTINGS.appearance, theme: 'Aaa' } };
  let shown: Theme = A;
  const written: Record<string, Theme[]> = { Aaa: [], Bee: [] };
  let push: (payload: unknown) => void = () => undefined;
  const broadcast = (): void => act(() => push({ settings, theme: shown, keybindings: DEFAULT_KEYBINDINGS }));
  const activeName = (): string => (settings as { appearance: { theme: string } }).appearance.theme;

  Reflect.set(window, 'throng', {
    config: {
      get: () => Promise.resolve({ settings, theme: shown, keybindings: DEFAULT_KEYBINDINGS }),
      onChange: (cb: (payload: unknown) => void) => {
        push = cb;
        return () => undefined;
      },
      write: (id: { kind?: string; name?: string }, json: string) => {
        if (id.kind === 'theme' && id.name) {
          const next = JSON.parse(json) as Theme;
          written[id.name]?.push(next);
          disk[id.name] = next;
          if (id.name === activeName()) shown = next;
        } else if (id.kind === 'settings') {
          settings = JSON.parse(json);
        }
        broadcast();
        return Promise.resolve({ ok: true });
      },
      writePatch: (_id: unknown, changes: unknown) => {
        const applied = applyConfigPatch(settings as never, changes as never);
        if (applied.ok) settings = applied.value;
        broadcast(); // the name changes first, with the previous theme's content
        return Promise.resolve({ ok: true });
      },
      readRaw: (id: { name?: string }) => Promise.resolve(JSON.stringify(disk[id.name ?? ''] ?? null)),
      listThemes: () => Promise.resolve(['Aaa', 'Bee']),
      listFonts: () => Promise.resolve([]),
    },
  });
  render(createElement(PreferencesApp, { initialTab: 'themes' as const }));
  return {
    written,
    /** The new theme's content reaches the window. */
    loadContent: (): void => {
      shown = disk[activeName()]!;
      broadcast();
    },
  };
}

async function switchTo(name: string): Promise<void> {
  const user = userEvent.setup({ delay: null });
  // The select renders before the theme list resolves, so wait for the option itself. The window's first mount takes
  // seconds on a loaded runner (the Linux component job missed the default second); the panel-help test allows 10.
  await waitFor(() => {
    const select = screen.getByTestId('theme-select');
    expect(within(select).getByRole('option', { name })).toBeInTheDocument();
  }, { timeout: 10_000 });
  await user.selectOptions(screen.getByTestId('theme-select'), name);
}

describe('a theme baseline is its own content', () => {
  it('leaves Revert disabled after switching to a theme and changing nothing', async () => {
    const { loadContent } = mountTwoThemes();
    await switchTo('Bee');
    await waitFor(() => expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('Bee'));
    loadContent();

    await waitFor(() => expect(screen.getByTestId('theme-revert')).toBeDisabled());
  });

  it('writes nothing to a theme that was activated but not edited when every editor is reverted', async () => {
    const user = userEvent.setup({ delay: null });
    const { written, loadContent } = mountTwoThemes();
    await switchTo('Bee');
    loadContent();
    await waitFor(() => expect(screen.getByTestId('theme-revert')).toBeDisabled());

    await user.click(screen.getByTestId('prefs-revert-all'));
    await user.click(screen.getByTestId('prefs-reset-confirm-yes'));

    await waitFor(() => expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('Aaa'));
    expect(written['Bee'], 'an unedited theme file was written').toEqual([]);
    expect(written['Aaa']?.every((t) => t.name === 'Aaa')).toBe(true);
  });
});

describe('Revert All and a theme file that lacks a token the window fills in (FR-133)', () => {
  it('compares like with like, so an unedited theme is still not written', async () => {
    const user = userEvent.setup({ delay: null });
    const colours = { ...structuredClone(B).colours } as Record<string, string>;
    delete colours.confirmButtonBg; // the window derives it from the accent; the file on disk does not hold it
    const { written, loadContent } = mountTwoThemes({ ...B, colours } as Theme);
    await switchTo('Bee');
    loadContent();
    await waitFor(() => expect(screen.getByTestId('theme-revert')).toBeDisabled());

    await user.click(screen.getByTestId('prefs-revert-all'));
    await user.click(screen.getByTestId('prefs-reset-confirm-yes'));

    await waitFor(() => expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('Aaa'));
    expect(written['Bee'], 'an unedited theme file was written').toEqual([]);
  });
});

describe('a theme whose own name differs from its file name (a rename keeps the document’s name)', () => {
  it('takes an edit at once, on that theme’s file, and keeps its baseline', async () => {
    const user = userEvent.setup({ delay: null });
    const written: Theme[] = [];
    // File `Renamed.json` still says `name: 'Aaa'` inside: renaming a theme renames the file only.
    const content: Theme = { ...structuredClone(A), name: 'Aaa' };
    const settings = { ...DEFAULT_APP_SETTINGS, appearance: { ...DEFAULT_APP_SETTINGS.appearance, theme: 'Renamed' } };
    Reflect.set(window, 'throng', {
      config: {
        get: () => Promise.resolve({ settings, theme: content, keybindings: DEFAULT_KEYBINDINGS }),
        onChange: () => () => undefined,
        write: (id: { kind?: string; name?: string }, json: string) => {
          if (id.kind === 'theme' && id.name === 'Renamed') written.push(JSON.parse(json) as Theme);
          return Promise.resolve({ ok: true });
        },
        writePatch: () => Promise.resolve({ ok: true }),
        readRaw: () => Promise.resolve(JSON.stringify(content)),
        listThemes: () => Promise.resolve(['Renamed']),
        listFonts: () => Promise.resolve([]),
      },
    });
    render(createElement(PreferencesApp, { initialTab: 'themes' as const }));
    await waitFor(() => expect(screen.getByTestId('theme-select')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('theme-revert')).toBeDisabled());

    await user.click(screen.getByTestId('control-colours.iconColour'));
    const hex = screen.getByTestId('control-colours.iconColour-hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, '#112233');
    await user.tab();

    await waitFor(() => expect(written.at(-1)?.colours.iconColour).toBe('#112233'));
    await waitFor(() => expect(screen.getByTestId('theme-revert')).not.toBeDisabled());
  });
});

describe('two themes whose documents carry the same name field (FR-132 to FR-134)', () => {
  it('does not take an edit made before the new theme’s content arrives as an edit to the previous one', async () => {
    const user = userEvent.setup({ delay: null });
    const bee: Theme = { ...structuredClone(B), name: 'Aaa', colours: { ...structuredClone(B).colours, accent: '#abcdef' } } as Theme;
    const { written, loadContent } = mountTwoThemes(bee);
    await switchTo('Bee');
    await waitFor(() => expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('Bee'));

    // Bee's content (name field 'Aaa', like Aaa's) has not reached the window: it still holds Aaa's.
    await user.click(screen.getByTestId('control-colours.iconColour'));
    const hex = screen.getByTestId('control-colours.iconColour-hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, '#112233');
    await user.tab();
    loadContent();

    await waitFor(() => expect(written['Bee']?.at(-1)?.colours.iconColour).toBe('#112233'));
    expect(written['Bee']?.every((t) => t.colours.accent === '#abcdef'), 'Aaa’s content was written to Bee').toBe(true);
    expect(written['Aaa']).toEqual([]);
  });
});

describe('a built-in theme whose file lacks a token main fills from its own shipped record', () => {
  it('counts as loaded, so an edit is written at once', async () => {
    const user = userEvent.setup({ delay: null });
    const shipped = buildShippedDefaults();
    const name = reservedThemeNames(shipped).find((n) => n !== 'throng')!;
    const own = shipped.themes[name]!;
    // A token this theme ships with a value other than throng's: filling it from throng would be the wrong theme's value.
    const token = Object.keys(own.colours).find(
      (k) => k !== 'iconColour' && (own.colours as Record<string, string>)[k] !== (THRONG_THEME.colours as Record<string, string>)[k],
    )!;
    const colours = { ...own.colours } as Record<string, string>;
    delete colours[token];
    const file = { ...structuredClone(own), colours } as Theme;
    // What the config watcher broadcasts: the file completed from the theme's own record, over throng's.
    const shown = { ...THRONG_THEME, ...completeTheme(name, file, shipped) } as Theme;
    const settings = { ...DEFAULT_APP_SETTINGS, appearance: { ...DEFAULT_APP_SETTINGS.appearance, theme: name } };
    const written: Theme[] = [];
    Reflect.set(window, 'throng', {
      config: {
        get: () => Promise.resolve({ settings, theme: shown, keybindings: DEFAULT_KEYBINDINGS }),
        onChange: () => () => undefined,
        write: (id: { kind?: string; name?: string }, json: string) => {
          if (id.kind === 'theme' && id.name === name) written.push(JSON.parse(json) as Theme);
          return Promise.resolve({ ok: true });
        },
        writePatch: () => Promise.resolve({ ok: true }),
        readRaw: () => Promise.resolve(JSON.stringify(file)),
        listThemes: () => Promise.resolve([name]),
        listFonts: () => Promise.resolve([]),
      },
    });
    render(createElement(PreferencesApp, { initialTab: 'themes' as const }));
    await waitFor(() => expect(screen.getByTestId('theme-select')).toBeInTheDocument());

    await user.click(screen.getByTestId('control-colours.iconColour'));
    const hex = screen.getByTestId('control-colours.iconColour-hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, '#112233');
    await user.tab();

    await waitFor(() => expect(written.at(-1)?.colours.iconColour).toBe('#112233'));
  });
});

describe('the active theme’s own name field is edited by hand while the window is open', () => {
  it('still takes an edit once the reloaded document arrives', async () => {
    const user = userEvent.setup({ delay: null });
    const written: Theme[] = [];
    let content: Theme = { ...structuredClone(A), name: 'Aaa' };
    const settings = { ...DEFAULT_APP_SETTINGS, appearance: { ...DEFAULT_APP_SETTINGS.appearance, theme: 'Aaa' } };
    let push: (payload: unknown) => void = () => undefined;
    Reflect.set(window, 'throng', {
      config: {
        get: () => Promise.resolve({ settings, theme: content, keybindings: DEFAULT_KEYBINDINGS }),
        onChange: (cb: (payload: unknown) => void) => {
          push = cb;
          return () => undefined;
        },
        write: (id: { kind?: string; name?: string }, json: string) => {
          if (id.kind === 'theme' && id.name === 'Aaa') written.push(JSON.parse(json) as Theme);
          return Promise.resolve({ ok: true });
        },
        writePatch: () => Promise.resolve({ ok: true }),
        readRaw: () => Promise.resolve(JSON.stringify(content)),
        listThemes: () => Promise.resolve(['Aaa']),
        listFonts: () => Promise.resolve([]),
      },
    });
    render(createElement(PreferencesApp, { initialTab: 'themes' as const }));
    await waitFor(() => expect(screen.getByTestId('theme-select')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('theme-revert')).toBeDisabled());

    // The file is edited by hand: its own `name` field changes, and the watcher reloads it into the window.
    content = { ...content, name: 'Edited by hand' };
    act(() => push({ settings, theme: content, keybindings: DEFAULT_KEYBINDINGS }));

    await user.click(screen.getByTestId('control-colours.iconColour'));
    const hex = screen.getByTestId('control-colours.iconColour-hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, '#112233');
    await user.tab();

    await waitFor(() => expect(written.at(-1)?.colours.iconColour).toBe('#112233'));
  });
});

describe('an edit made at once after switching', () => {
  it('lands on the theme it was made on, and Revert then restores that theme’s own entry content', async () => {
    const user = userEvent.setup({ delay: null });
    const { written, loadContent } = mountTwoThemes();
    await switchTo('Bee');
    await waitFor(() => expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('Bee'));

    // The new theme's content has not reached the window yet.
    await user.click(screen.getByTestId('control-colours.iconColour'));
    const hex = screen.getByTestId('control-colours.iconColour-hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, '#112233');
    await user.tab();
    loadContent();

    await waitFor(() => expect(written['Bee']?.at(-1)?.colours.iconColour).toBe('#112233'));
    expect(written['Bee']?.every((t) => t.name === 'Bee'), 'another theme’s content was written to Bee').toBe(true);
    expect(written['Aaa'], 'the previous theme was written').toEqual([]);

    await waitFor(() => expect(screen.getByTestId('theme-revert')).not.toBeDisabled());
    await user.click(screen.getByTestId('theme-revert'));
    await user.click(screen.getByTestId('theme-confirm-yes'));

    await waitFor(() => expect(written['Bee']?.at(-1)?.colours.iconColour).toBe('#445566'));
    expect(written['Bee']?.at(-1)?.name).toBe('Bee');
  });
});
