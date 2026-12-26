/**
 * The chord-family guard (083 FR-001, SC-002; formerly 046 FR-101's tier guard).
 *
 * Constitution Principle IV gives every command one of four scopes, and each scope a chord family: the window
 * family (`Ctrl+Shift+Alt+<key>`) for the app and pane scopes, the panel family (`Ctrl+Alt+<key>`) for the panel
 * scope, the content family (one modifier or none) for the content scope. The register lives in
 * `packages/core/src/config/keybinding-scopes.ts`, beside the recorded exceptions, so the audit table
 * (083 FR-002) reads the same data this guard does.
 */
import { describe, expect, it } from 'vitest';
import {
  CHORD_FAMILY_EXCEPTIONS,
  CHORD_SCOPE,
  FAMILY_OF_SCOPE,
  fitsFamily,
  type ChordFamily,
} from '../../src/config/keybinding-scopes.js';
import {
  COMMAND_SCOPES,
  DEFAULT_KEYBINDINGS,
  SHIPPED_KEYBINDINGS_BY_PLATFORM,
  isTwoStrokeToken,
  normalizeToken,
  parseChordStrokes,
  type ActionId,
} from '../../src/config/keybindings.js';

const GESTURE_NAMES = new Set(['WheelUp', 'WheelDown', 'MiddleClick']);

function isGestureToken(token: string): boolean {
  return GESTURE_NAMES.has(token.split('+').pop() ?? '');
}

const EXCEPTED: ReadonlySet<string> = new Set(CHORD_FAMILY_EXCEPTIONS.map((e) => `${e.action}|${e.chord}`));

/** Every default on a Ctrl-primary platform that fits neither its scope's family nor a recorded exception. */
function familyViolations(platform: 'windows' | 'linux'): string[] {
  const table = SHIPPED_KEYBINDINGS_BY_PLATFORM[platform]?.bindings ?? {};
  const violations: string[] = [];
  for (const action of Object.keys(CHORD_SCOPE) as ActionId[]) {
    const family: ChordFamily = FAMILY_OF_SCOPE[CHORD_SCOPE[action]];
    for (const token of table[action] ?? []) {
      if (isGestureToken(token)) continue;
      // A multi-stroke chord is categorically outside the families; its first stroke is still judged by the
      // terminal tiers (the split test below, and the reserved-key guard).
      if (isTwoStrokeToken(token)) continue;
      const chord = normalizeToken(token);
      if (EXCEPTED.has(`${action}|${chord}`)) continue;
      if (!fitsFamily(family, chord)) violations.push(`${action}: ${chord} does not fit the ${family} family`);
    }
  }
  return violations;
}

describe('the chord-family guard (083 FR-001)', () => {
  it('gives every registered command a scope', () => {
    const missing = (Object.keys(COMMAND_SCOPES) as ActionId[]).filter((a) => !CHORD_SCOPE[a]);
    expect(missing).toEqual([]);
  });

  it('holds no scope for a command that is not registered', () => {
    const stale = (Object.keys(CHORD_SCOPE) as ActionId[]).filter((a) => !(a in COMMAND_SCOPES));
    expect(stale).toEqual([]);
  });

  it('puts every Windows default in its scope family, or on the recorded exceptions', () => {
    expect(familyViolations('windows')).toEqual([]);
  });

  it('puts every Linux default in its scope family, or on the recorded exceptions', () => {
    expect(familyViolations('linux')).toEqual([]);
  });

  it('records no exception that ships nowhere, so the list cannot go stale', () => {
    const windows = SHIPPED_KEYBINDINGS_BY_PLATFORM.windows?.bindings ?? {};
    const vacuous = CHORD_FAMILY_EXCEPTIONS.filter(
      (e) => !(windows[e.action] ?? []).some((t) => normalizeToken(t) === e.chord),
    ).map((e) => `${e.action}|${e.chord}`);
    expect(vacuous).toEqual([]);
  });

  it('records no exception for a chord that already fits its family', () => {
    const redundant = CHORD_FAMILY_EXCEPTIONS.filter((e) =>
      fitsFamily(FAMILY_OF_SCOPE[CHORD_SCOPE[e.action]], e.chord),
    ).map((e) => `${e.action}|${e.chord}`);
    expect(redundant).toEqual([]);
  });

  it('puts close and split in the pane scope, since they change the pane layout (083 scope model)', () => {
    for (const action of ['panel.destroy', 'panel.splitDown', 'panel.splitUp', 'panel.splitLeft', 'panel.splitRight'] as const) {
      expect(CHORD_SCOPE[action], action).toBe('pane');
    }
  });

  /**
   * 048 FR-020 / Constitution IV — a multi-stroke chord's FIRST stroke is judged as though it were the
   * whole chord. The split commands are in the window family, so their first stroke must be exactly
   * Ctrl+Shift+Alt plus a key.
   */
  it('judges each split chord by its first stroke, which is in the window family (048 FR-020)', () => {
    const SPLITS: ActionId[] = ['panel.splitDown', 'panel.splitUp', 'panel.splitRight', 'panel.splitLeft'];
    for (const action of SPLITS) {
      const tokens = DEFAULT_KEYBINDINGS.bindings[action] ?? [];
      expect(tokens.length, action).toBe(1);
      const strokes = parseChordStrokes(tokens[0]);
      expect(strokes?.length, action).toBe(2);
      expect(fitsFamily('window', strokes?.[0] ?? ''), `${action} first stroke ${strokes?.[0]}`).toBe(true);
    }
  });

  /**
   * The one-chord rule's NAMED exceptions (Constitution IV): `menu.open` (the Menu key is not a second
   * chord), and — 046 iterate round 7, FR-127, maintainer-approved in bfe106d5 — `panel.zoomReset`,
   * which ALSO ships the main-row `Ctrl+Alt+0` beside `Ctrl+Alt+Numpad0`. Each is pinned to its EXACT
   * keyboard chords, so the exception can never widen into "this action may ship anything".
   */
  const MULTI_CHORD_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
    'menu.open': ['Shift+F10', 'ContextMenu'],
    'panel.zoomReset': ['Ctrl+Alt+Numpad0', 'Ctrl+Alt+0'],
    // 083 Phase 1 (decision 3): the window zoom reset gains the main-row 0 beside the keypad zero, as the panel's did.
    'zoom.reset': ['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0'],
    // 083 Phases 2b and 3 (decision 1): the panel moves take I, J, K and L first and keep the arrows as a second chord.
    'focus.left': ['Ctrl+Shift+Alt+J', 'Ctrl+Shift+Alt+ArrowLeft'],
    'focus.right': ['Ctrl+Shift+Alt+L', 'Ctrl+Shift+Alt+ArrowRight'],
    'focus.up': ['Ctrl+Shift+Alt+I', 'Ctrl+Shift+Alt+ArrowUp'],
    'focus.down': ['Ctrl+Shift+Alt+K', 'Ctrl+Shift+Alt+ArrowDown'],
  };

  it('ships at most one keyboard chord and one gesture per command (FR-105) — menu.open and panel.zoomReset excepted (FR-127)', () => {
    const violations: string[] = [];
    for (const [action, tokens] of Object.entries(DEFAULT_KEYBINDINGS.bindings)) {
      const chords = tokens.filter((t) => !isGestureToken(t));
      const gestures = tokens.filter(isGestureToken);
      const excepted = MULTI_CHORD_EXCEPTIONS[action];
      if (chords.length > 1 && !(excepted && chords.every((c, i) => c === excepted[i]) && chords.length === excepted.length)) {
        violations.push(`${action}: ${chords.length} keyboard chords`);
      }
      if (gestures.length > 1) violations.push(`${action}: ${gestures.length} gestures`);
    }
    expect(violations).toEqual([]);
  });

  it('each multi-chord exception is genuinely shipped as named — neither is vacuous (FR-127)', () => {
    for (const [action, chords] of Object.entries(MULTI_CHORD_EXCEPTIONS)) {
      expect(DEFAULT_KEYBINDINGS.bindings[action as ActionId].filter((t) => !isGestureToken(t)), action).toEqual(chords);
    }
  });

  /**
   * 046 iterate round 2 (FR-114) — the maintainer's own words, mid-build: "The 'Zoom Reset' key
   * bindings need to use the numpad zero, NOT the 0 key." `zoom.reset` and `panel.zoomReset` are
   * therefore a NAMED, exhaustive two-command exception to FR-105's "no shipped Numpad… token" rule
   * — every OTHER action's shipped chord must still carry none.
   */
  it('ships no Numpad… token, except zoom.reset / panel.zoomReset’s named Numpad0 (FR-105, FR-114)', () => {
    const NUMPAD_EXCEPTIONS: ReadonlySet<string> = new Set(['zoom.reset', 'panel.zoomReset']);
    const violations: string[] = [];
    for (const [action, tokens] of Object.entries(DEFAULT_KEYBINDINGS.bindings)) {
      if (NUMPAD_EXCEPTIONS.has(action)) continue;
      for (const token of tokens) {
        if (/Numpad/.test(token)) violations.push(`${action}: ${token}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('zoom.reset / panel.zoomReset genuinely DO ship Numpad0 — the exception above is not vacuous (FR-114)', () => {
    expect(DEFAULT_KEYBINDINGS.bindings['zoom.reset']).toContain('Ctrl+Shift+Alt+Numpad0');
    expect(DEFAULT_KEYBINDINGS.bindings['panel.zoomReset']).toContain('Ctrl+Alt+Numpad0');
  });

  /**
   * 046 iterate round 3 (FR-117) re-pins six rows of FR-102's table: B / N / M focus the three
   * surfaces left to right, J / K toggle the two side panes left to right, and the notice moves to V.
   * Every other row keeps its FR-102 / FR-114 value.
   */
  it('asserts FR-102s table as FR-117 amends it — every *changes* row holds its new value, every other row its value at 3b04ec33', () => {
    const EXPECTED: Record<ActionId, string[]> = {
      'zoom.in': ['Ctrl+Shift+Alt++'],
      'zoom.out': ['Ctrl+Shift+Alt+-'],
      'zoom.reset': ['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0'], // re-pinned for 083 Phase 1
      'panel.zoomIn': ['Ctrl+Alt++', 'Ctrl+WheelUp'],
      'panel.zoomOut': ['Ctrl+Alt+-', 'Ctrl+WheelDown'],
      'panel.zoomReset': ['Ctrl+Alt+Numpad0', 'Ctrl+Alt+0', 'Ctrl+MiddleClick'], // re-pinned for FR-127
      'focus.left': ['Ctrl+Shift+Alt+J', 'Ctrl+Shift+Alt+ArrowLeft'], // re-pinned for 083 Phases 2b and 3
      'focus.right': ['Ctrl+Shift+Alt+L', 'Ctrl+Shift+Alt+ArrowRight'],
      'focus.up': ['Ctrl+Shift+Alt+I', 'Ctrl+Shift+Alt+ArrowUp'],
      'focus.down': ['Ctrl+Shift+Alt+K', 'Ctrl+Shift+Alt+ArrowDown'],
      'focus.cycle': ['Ctrl+`'],
      'focus.cycleBack': ['Ctrl+Shift+`'],
      'focus.notice': ['Ctrl+Shift+Alt+V'],
      'view.fullscreen': ['F11'],
      'view.toggleProjects': ['Ctrl+Shift+Alt+U'], // re-pinned for 083 Phases 2b and 3
      'view.toggleExplorer': ['Ctrl+Shift+Alt+O'],
      'view.resourceMonitor': ['Ctrl+Shift+Alt+Y'], // 055, 062 FR-034a
      'help.open': ['F1'], // 080 FR-010
      'project.next': ['Ctrl+Shift+Alt+PageDown'],
      'project.previous': ['Ctrl+Shift+Alt+PageUp'],
      'focus.explorer': ['Ctrl+Shift+Alt+M'],
      'focus.projects': ['Ctrl+Shift+Alt+B'],
      'focus.workspace': ['Ctrl+Shift+Alt+N'],
      'focus.nextMarkedPanel': ['Ctrl+Shift+Alt+G'], // 057 (R15)
      'focus.nextSection': ['Ctrl+Shift+Alt+S'], // 083 FR-037
      'focus.previousSection': ['Ctrl+Shift+Alt+A'], // 083 FR-037
      'focus.panel': ['Ctrl+Shift+Alt+Z'], // 083 FR-068
      'menu.open': ['Shift+F10', 'ContextMenu'],
      'tabs.openPicker': ['Ctrl+Shift+Alt+T'],
      'tabs.rename': ['Ctrl+Shift+Alt+F2'],
      'tabs.next': ['Ctrl+Shift+PageDown'], // 083 Phases 2b and 3: a recorded exception, maintainer 2026-12-06
      'tabs.previous': ['Ctrl+Shift+PageUp'],
      'navigate.quickOpen': ['Ctrl+Shift+T'],
      'navigate.gotoLine': ['Ctrl+G'],
      'preview.open': [],
      'navigate.back': ['Alt+ArrowLeft'],
      'navigate.forward': ['Alt+ArrowRight'],
      'preview.followLink': ['Ctrl+Enter'],
      'preview.toggleSyncScroll': [],
      'file.rename': ['F2'],
      'file.cut': ['Ctrl+X'],
      'file.copy': ['Ctrl+C'],
      'file.paste': ['Ctrl+V'],
      'file.delete': ['Delete'],
      'file.newFolder': ['Ctrl+Shift+N'], // v1 review, 2026-11-28: added on a chord no command held
      'file.newFile': [], // 083 re-plan row 22: new, unbound as in VS Code
      'file.undo': ['Ctrl+Z'],
      'file.redo': ['Ctrl+Y'],
      'editor.save': ['Ctrl+S'],
      'editor.saveAll': ['Ctrl+Shift+S'],
      'editor.saveAs': ['Ctrl+Alt+S'],
      'search.find': ['Ctrl+F'],
      'search.findNext': ['F3'],
      'search.findPrevious': ['Shift+F3'],
      'search.close': ['Escape'],
      'search.toggleCaseSensitive': ['Alt+C'], // 083 re-plan row 19: new, VS Code's
      'search.toggleWholeWord': ['Alt+W'], // 083 re-plan row 19: new, VS Code's
      'search.replace': ['Ctrl+H'],
      'search.replaceCurrent': ['Alt+Enter'],
      'search.replaceAll': ['Ctrl+Alt+Enter'],
      'search.findInFiles': ['Ctrl+Shift+F'],
      'search.replaceInFiles': ['Ctrl+Shift+H'],
      'terminal.scrollLineUp': ['Ctrl+Shift+ArrowUp'],
      'terminal.scrollLineDown': ['Ctrl+Shift+ArrowDown'],
      'terminal.scrollPageUp': ['Shift+PageUp'],
      'terminal.scrollPageDown': ['Shift+PageDown'],
      // 083 re-plan row 14 supersedes Ctrl+Home / Ctrl+End: PSReadLine and cmd delete typed input on them.
      'terminal.scrollToTop': ['Ctrl+Shift+Home'],
      'terminal.scrollToBottom': ['Ctrl+Shift+End'],
      'terminal.pageUp': ['PageUp'], // 083 re-plan row 16: the pager keys, registered
      'terminal.pageDown': ['PageDown'],
      'terminal.paste': ['Ctrl+Shift+V'], // 083 re-plan D3: new; Ctrl+V reaches the shell
      'terminal.copy': ['Ctrl+Shift+C'], // 083 slice 1 row 12: new; taken only while text is selected
      'terminal.selectionMode': ['Ctrl+Shift+M'], // 083 slice 1 row 12: new, Windows Terminal's mark mode
      'terminal.redraw': ['Ctrl+F5'],
      'editor.cutLine': ['Ctrl+X'],
      'editor.indentLines': ['Tab'],
      'editor.outdentLines': ['Shift+Tab'],
      'editor.columnSelectUp': ['Shift+Alt+ArrowUp'],
      'editor.columnSelectDown': ['Shift+Alt+ArrowDown'],
      'editor.columnSelectLeft': ['Shift+Alt+ArrowLeft'],
      'editor.columnSelectRight': ['Shift+Alt+ArrowRight'],
      'editor.toggleWordWrap': ['Ctrl+E,W'], // re-pinned for FR-124 (Mods+K1,K2)
      // 048 FR-020 — the four split commands.
      'panel.splitDown': ['Ctrl+Shift+Alt+End,ArrowDown'],
      'panel.splitUp': ['Ctrl+Shift+Alt+End,ArrowUp'],
      'panel.splitRight': ['Ctrl+Shift+Alt+End,ArrowRight'],
      'panel.splitLeft': ['Ctrl+Shift+Alt+End,ArrowLeft'],
      // 048 FR-131 — Destroy Panel.
      'panel.destroy': ['Ctrl+Shift+Alt+F4'],
      // 054 FR-071a — Maximise / Restore Panel.
      'panel.toggleMaximise': ['Shift+Alt+Enter'],
      // v1 review (2026-11-28) — Flag or unflag.
      'panel.toggleFlag': ['Ctrl+Alt+F'], // 083 Phases 2b and 3, maintainer 2026-12-06
      // 047 (research R5, R7) — Markdown section folding and Go to Heading.
      'markdown.toggleSection': ['Ctrl+M,M'],
      'markdown.toggleAll': ['Ctrl+M,L'],
      'markdown.collapseSection': ['Ctrl+M,S'],
      // Unbound by review 2026-09-28; bound again by the v1 review (#732, 2026-11-28).
      'markdown.expandSection': ['Ctrl+M,E'],
      'markdown.collapseAll': ['Ctrl+M,A'],
      'markdown.expandAll': ['Ctrl+M,X'],
      // 054 FR-013 — shipped unbound; bound by the v1 review (#732, 2026-11-28).
      'markdown.collapseAllInside': ['Ctrl+M,Shift+S'],
      'markdown.expandAllInside': ['Ctrl+M,Shift+E'],
      'preview.goToHeading': ['Ctrl+G'],
      // 073 FR-038 — unbound.
      'grid.insertRowAbove': [],
      'grid.insertRowBelow': [],
      'grid.insertColumnLeft': [],
      'grid.insertColumnRight': [],
      'grid.insertRowsAbove': [],
      'grid.insertRowsBelow': [],
      'grid.insertColumnsLeft': [],
      'grid.insertColumnsRight': [],
      'grid.deleteRows': [],
      'grid.deleteColumns': [],
      // 075 FR-064 — new command, scoped to {preview}.
      'preview.print': ['Ctrl+P'],
      'preview.refresh': ['Ctrl+F5'], // #849: the terminal's Redraw chord, on the disjoint preview scope
      'preview.caretBrowsing': ['Ctrl+Shift+M'], // 083 slice 1 row 13 and MT-11: the terminal's Select Text chord
      // Print… for an editor's document — new command, scoped to {editor}.
      'editor.print': ['Ctrl+P'],
      // 059 FR-041 — unbound.
      'editor.reopenWithEncoding': [],
      'editor.changeEncoding': [],
      'editor.setLanguage': [], // 083 re-plan rows 18 and 20: new, unbound
      'editor.copyLineUp': [],
      'editor.copyLineDown': ['Ctrl+D'], // the maintainer, 2026-12-07
      'editor.convertLineEndingsToCr': [],
      'editor.insertLineBreakLf': [],
      'editor.insertLineBreakCr': [],
      'editor.insertLineBreakCrlf': [],
      'editor.toggleWhitespace': [],
      'editor.convertLineEndingsToLf': [],
      'editor.convertLineEndingsToCrlf': [],
      // Re-pinned for 083 Phase 1: VS Code's Ctrl+, (it was unbound here under 070 FR-027); macOS derives Cmd+,.
      'app.settings': ['Ctrl+,'],
      'app.installCommandLine': [],
      'app.uninstallCommandLine': [],
      // 076 FR-006 — unbound.
      'terminal.toggleRememberCommand': [],
      'terminal.toggleRememberDirectory': [],
      'terminal.toggleNotifications': [],
    };
    expect(DEFAULT_KEYBINDINGS.bindings).toEqual(EXPECTED);
  });

  it('Ctrl+Shift+Alt+F and Ctrl+Shift+Alt+P are bound to nothing — FR-117 gives neither an owner', () => {
    const UNBOUND = ['Ctrl+Shift+Alt+F', 'Ctrl+Shift+Alt+P'];
    const stillBound = Object.entries(DEFAULT_KEYBINDINGS.bindings).filter(([, tokens]) =>
      tokens.some((t) => UNBOUND.includes(normalizeToken(t))),
    );
    expect(stillBound).toEqual([]);
  });

  it('plain Ctrl++, Ctrl+-, Ctrl+=, Ctrl+0 and Ctrl+Shift+0 are bound to nothing', () => {
    const RETIRED = ['Ctrl++', 'Ctrl+-', 'Ctrl+=', 'Ctrl+0', 'Ctrl+Shift+0'];
    const stillBound = Object.entries(DEFAULT_KEYBINDINGS.bindings).filter(([, tokens]) =>
      tokens.some((t) => RETIRED.includes(normalizeToken(t))),
    );
    expect(stillBound).toEqual([]);
  });
});
