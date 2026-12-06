/**
 * Dispatch scope (016, FR-017b0/FR-017c/FR-024).
 *
 * Without this, `cut-line` provably never fires: `resolveAction` returns the FIRST match in map
 * order, `file.*` precedes `editor.*`, and both want `Ctrl+X` — so inside an editor the Explorer's
 * `file.cut` wins and the headline binding of US3 is dead on arrival.
 *
 * A command's scope set is DECLARED and NON-EMPTY. There is no default: a command with no scope
 * would be live everywhere, which is how a text-editing chord ends up cutting a file.
 */
import { describe, expect, it } from 'vitest';
import {
  COMMAND_SCOPES,
  DEFAULT_KEYBINDINGS,
  resolveAction,
  scopeNames,
  type ActionId,
  type DispatchScope,
} from '../../src/config/keybindings.js';
import { KEYBINDINGS_METADATA } from '../../src/config/keybindings-metadata.js';

const CTRL_X = { key: 'x', ctrl: true } as const;
const ACTION_IDS = Object.keys(DEFAULT_KEYBINDINGS.bindings) as ActionId[];

describe('scope-aware resolveAction (FR-017b0)', () => {
  it('resolves Ctrl+X to the editor cut-line inside an EDITOR', () => {
    expect(resolveAction(DEFAULT_KEYBINDINGS, CTRL_X, 'editor')).toBe('editor.cutLine');
  });

  it('resolves the same Ctrl+X to file.cut inside the EXPLORER — the scopes are disjoint', () => {
    expect(resolveAction(DEFAULT_KEYBINDINGS, CTRL_X, 'explorer')).toBe('file.cut');
  });

  it('resolves neither in a TERMINAL — Ctrl+X belongs to the shell (FR-017d)', () => {
    expect(resolveAction(DEFAULT_KEYBINDINGS, CTRL_X, 'terminal')).toBeNull();
  });

  // Moved down from preferences-keybindings-tab.test.ts ("a rebinding changes what the chord RESOLVES to"):
  // "live dispatch with no reload" is the resolver reading the document the tab wrote.
  it('resolves a newly added chord from the rebound document, in a terminal too, with no reload', () => {
    const f9 = { key: 'F9' } as const;
    expect(resolveAction(DEFAULT_KEYBINDINGS, f9, 'terminal')).not.toBe('focus.projects');
    const rebound = {
      version: DEFAULT_KEYBINDINGS.version,
      bindings: {
        ...DEFAULT_KEYBINDINGS.bindings,
        'focus.projects': [...DEFAULT_KEYBINDINGS.bindings['focus.projects'], 'F9'],
      },
    };
    expect(resolveAction(rebound, f9, 'terminal')).toBe('focus.projects');
  });

  // RE-PINNED by 046 iterate round 1 (FR-102 *changes* row): focus.left moves from Ctrl+Alt+ArrowLeft
  // to the Ctrl+Shift+Alt navigation tier.
  it('keeps a window-level chord live in every scope', () => {
    for (const scope of ['editor', 'terminal', 'explorer'] as DispatchScope[]) {
      expect(
        resolveAction(DEFAULT_KEYBINDINGS, { key: 'ArrowLeft', ctrl: true, shift: true, alt: true }, scope),
      ).toBe('focus.left');
    }
  });

  it('resolves Quick Open from the TERMINAL scope — FR-003’s whole point (033 US1)', () => {
    // The headline claim of the story is that the chord answers the same from wherever you are, and
    // the terminal is the scope that would otherwise swallow it: `Ctrl+X` above resolves to NOTHING
    // in a terminal precisely because the shell owns it. Quick Open is declared EVERYWHERE, so it
    // must survive the same test that kills the editor's chords.
    const chord = { key: 't', ctrl: true, shift: true } as const;
    for (const scope of ['editor', 'terminal', 'explorer'] as DispatchScope[]) {
      expect(resolveAction(DEFAULT_KEYBINDINGS, chord, scope), scope).toBe('navigate.quickOpen');
    }
  });

  /**
   * 033 US2 (#219) — Go To Line is the MIRROR IMAGE of the case above, and the contrast is the point.
   *
   * Quick Open answers the same from anywhere, so it is EVERYWHERE. Go To Line acts inside one
   * editor's document, so it is EDITOR_ONLY — and that scope is not a preference. `Ctrl+G` is
   * readline's `abort`: a shell user presses it, and the only thing that keeps their copy of it is
   * that the chord is never resolved in a terminal scope at all. Nothing claims it, nothing
   * preventDefaults it, and xterm delivers `^G` (A3, SC-007).
   *
   * The `navigate.` namespace therefore holds two commands with two different scopes, deliberately.
   * Anything that reasons about scope by PREFIX would get one of them wrong.
   */
  it('resolves Go To Line in an EDITOR and NOWHERE else — Ctrl+G stays the shell’s (033 US2, FR-025)', () => {
    const chord = { key: 'g', ctrl: true } as const;
    expect(resolveAction(DEFAULT_KEYBINDINGS, chord, 'editor')).toBe('navigate.gotoLine');
    expect(
      resolveAction(DEFAULT_KEYBINDINGS, chord, 'terminal'),
      'Ctrl+G resolved in a terminal — readline’s abort has been taken from the shell',
    ).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, chord, 'explorer')).toBeNull();
    // …and the two `navigate.` commands really do differ, so a prefix rule would be wrong.
    expect([...COMMAND_SCOPES['navigate.gotoLine']]).toEqual(['editor']);
    // EVERYWHERE is the full set by definition: 043 R14 made that four scopes rather than three,
    // 044 R16 made it five with the preview panel's own scope, and 046 R3 six with the Projects pane.
    expect([...COMMAND_SCOPES['navigate.quickOpen']].sort()).toEqual([
      'editor',
      'explorer',
      'findInFiles',
      'preview',
      'projects',
      'terminal',
    ]);
  });

  it('does not fire an editor command while a terminal is active', () => {
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'Tab' }, 'terminal')).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'Tab' }, 'editor')).toBe('editor.indentLines');
  });
});

/**
 * 043 R14 — the FOURTH scope, and why it is a defect fix rather than an addition.
 *
 * `DispatchScope` was a closed three-value union, and the renderer's `scopeFromKind` falls through
 * to `explorer` for a kind it does not know. So without this scope a Find in Files panel would sit
 * in the EXPLORER's scope: `file.delete`, `file.cut`, `file.copy`, `file.undo` and `file.rename`
 * all live, all acting on the file tree's selection, while the user is driving a results list with
 * the arrow keys. Pressing Delete in a results panel would delete a file.
 *
 * The scope declarations are the half of that guard which lives here; `scope.test.ts` in the
 * renderer asserts the mapping that feeds them.
 */
describe('the Find in Files scope (043 R14)', () => {
  it('is a value of DispatchScope, and the file-tree commands are not live in it', () => {
    for (const action of ['file.delete', 'file.cut', 'file.copy', 'file.undo', 'file.rename']) {
      expect(COMMAND_SCOPES[action as ActionId].has('findInFiles'), action).toBe(false);
    }
    // Delete and Ctrl+X resolve to nothing at all here — no command claims them in this scope.
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'Delete' }, 'findInFiles')).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'x', ctrl: true }, 'findInFiles')).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'z', ctrl: true }, 'findInFiles')).toBeNull();
  });

  it('keeps every window-level command live — the scope must not strand the user', () => {
    // `EVERYWHERE` is the full set BY DEFINITION (see its comment), so a fourth scope that is not in
    // it silently kills zoom, focus movement, the view toggles and Quick Open inside the new panel.
    for (const action of ['zoom.in', 'focus.left', 'view.fullscreen', 'navigate.quickOpen']) {
      expect(COMMAND_SCOPES[action as ActionId].has('findInFiles'), action).toBe(true);
    }
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'T', ctrl: true, shift: true }, 'findInFiles')).toBe(
      'navigate.quickOpen',
    );
  });

  it('F2 there renames nothing — never the FILE TREE’s selection (R14; 048 FR-030 removed panel.rename)', () => {
    // Before its own scope existed, F2 over a results panel fell through to `explorer` and renamed a
    // FILE. `editor.save*` and the `search.*` bar commands do not reach it either: they act on a
    // document or a find bar, and a results panel has neither.
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'F2' }, 'findInFiles')).toBeNull();
    expect(COMMAND_SCOPES['editor.save'].has('findInFiles')).toBe(false);
    expect(COMMAND_SCOPES['search.find'].has('findInFiles')).toBe(false);
  });

  it('reads as its own context in the Key Bindings editor, and "Everywhere" still collapses to one pill', () => {
    // `scopeNames` collapses to a single "Everywhere" pill only when the set holds EVERY scope. A
    // fourth scope missing from `EVERYWHERE` would quietly turn every window command's one pill into
    // three, which is how a type widening becomes a UI regression.
    expect(scopeNames(COMMAND_SCOPES['zoom.in'])).toEqual(['Everywhere']);
    expect(scopeNames(new Set<DispatchScope>(['editor', 'terminal', 'findInFiles']))).toEqual([
      'Editor',
      'Terminal',
      'Find in Files',
    ]);
  });
});

/**
 * 046 R3 (FR-015) — the SIXTH scope, for the reason 043 R14 and 044 R16 give one pane along.
 *
 * Before it existed the renderer's `currentScope` answered `explorer` for any pane that was not the
 * workspace, so with the Projects pane focused F2 renamed the File Explorer's selected FILE and Delete
 * deleted it. The scope is joined to EVERYWHERE and to no other set, so window commands stay live and
 * nothing that acts on a document or the file tree is.
 */
describe('the Projects scope (046 R3, FR-015)', () => {
  const PROJECTS: DispatchScope = 'projects';
  // Every scope, discovered from the declarations rather than listed here, so a seventh scope added
  // later is covered without editing this test.
  const ALL_SCOPES = new Set<DispatchScope>(ACTION_IDS.flatMap((a) => [...COMMAND_SCOPES[a]]));

  it('is a value of DispatchScope that some command is live in', () => {
    expect(ALL_SCOPES.has(PROJECTS)).toBe(true);
  });

  it('is a member of EVERYWHERE and of no narrower scope set', () => {
    // 080 FR-010 — the one narrower window-level set: Help is live everywhere a terminal is not, so F1
    // reaches a terminal's program. It acts on no document and no file tree, so it keeps 046 R3's intent.
    const allButTerminal = [...ALL_SCOPES].filter((s) => s !== 'terminal');
    for (const action of ACTION_IDS) {
      const scopes = COMMAND_SCOPES[action];
      if (!scopes.has(PROJECTS)) continue;
      const everywhere = [...ALL_SCOPES].every((s) => scopes.has(s));
      const windowLevelButTerminal = action === 'help.open' && allButTerminal.every((s) => scopes.has(s));
      expect(everywhere || windowLevelButTerminal, `"${action}" is live in projects without being EVERYWHERE`).toBe(
        true,
      );
    }
    // …and every EVERYWHERE command picks it up — zoom, focus movement, the view toggles, menu.open.
    for (const action of ['zoom.in', 'focus.left', 'view.toggleProjects', 'menu.open', 'navigate.quickOpen']) {
      expect(COMMAND_SCOPES[action as ActionId].has(PROJECTS), action).toBe(true);
    }
  });

  it('is named "Projects" in the Key Bindings editor and takes its place in the canonical order', () => {
    // `scopeNames` walks SCOPE_ORDER and reads SCOPE_NAMES, so a lone `projects` set reads as one
    // pill only if the scope is in both.
    expect(scopeNames(new Set<DispatchScope>([PROJECTS]))).toEqual(['Projects']);
    expect(scopeNames(new Set<DispatchScope>(['explorer', PROJECTS]))).toHaveLength(2);
  });

  it('still collapses an EVERYWHERE command to the single "Everywhere" pill', () => {
    expect(scopeNames(COMMAND_SCOPES['zoom.in'])).toEqual(['Everywhere']);
    // A set missing only `projects` is NOT everywhere, so SCOPE_ORDER's length counts the new scope.
    const allButProjects = new Set([...ALL_SCOPES].filter((s) => s !== PROJECTS));
    expect(scopeNames(allButProjects)).not.toEqual(['Everywhere']);
  });

  it('has no file-tree, editor or document-search command live in it', () => {
    for (const action of ACTION_IDS) {
      const scopes = COMMAND_SCOPES[action];
      if (!scopes.has(PROJECTS)) continue;
      expect(action.startsWith('file.'), action).toBe(false);
      expect(action.startsWith('editor.'), action).toBe(false);
      // The find-bar `search.*` commands act on a panel's content and are PANELS-scoped. The only
      // `search.*` commands allowed here are the project-wide ones, which are EVERYWHERE by 043 FR-028.
      if (action.startsWith('search.')) {
        expect([...ALL_SCOPES].every((s) => scopes.has(s)), action).toBe(true);
      }
    }
    expect(COMMAND_SCOPES['search.find'].has(PROJECTS)).toBe(false);
    // F2 and Delete are claimed by nothing here — the defect R3 exists to close.
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'F2' }, PROJECTS)).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'Delete' }, PROJECTS)).toBeNull();
    expect(resolveAction(DEFAULT_KEYBINDINGS, { key: 'x', ctrl: true }, PROJECTS)).toBeNull();
  });
});

describe('scope completeness (FR-017b0 — there is no default)', () => {
  it('declares a NON-EMPTY scope set for every registered command', () => {
    for (const action of ACTION_IDS) {
      const scopes = COMMAND_SCOPES[action as ActionId];
      expect(scopes, `no scope declared for "${action}"`).toBeDefined();
      expect(scopes.size, `empty scope set for "${action}"`).toBeGreaterThan(0);
    }
  });

  it('declares a scope for nothing that is not a registered command', () => {
    expect(Object.keys(COMMAND_SCOPES).sort()).toEqual([...ACTION_IDS].sort());
  });

  it('surfaces the scope in the Key Bindings editor metadata, so a user can see WHY Ctrl+X appears twice', () => {
    for (const d of KEYBINDINGS_METADATA) {
      expect(d.scope, `no scope on the descriptor for "${d.key}"`).toBeDefined();
      expect(d.scope?.length, d.key).toBeGreaterThan(0);
    }
  });
});

describe('048 split commands (FR-020, FR-024)', () => {
  const SPLITS: ActionId[] = ['panel.splitDown', 'panel.splitUp', 'panel.splitRight', 'panel.splitLeft'];

  it('registers exactly the four panel.split* commands', () => {
    expect(ACTION_IDS.filter((a) => a.startsWith('panel.split')).sort()).toEqual([...SPLITS].sort());
  });

  it('scopes each to every DispatchScope — a window command, live over any panel and any pane', () => {
    for (const action of SPLITS) {
      expect(scopeNames(COMMAND_SCOPES[action]), action).toEqual(scopeNames(COMMAND_SCOPES['focus.left']));
    }
  });

  it('the first stroke alone resolves nothing in any scope — it only starts the chord', () => {
    const firstStroke = { key: 'End', ctrl: true, shift: true, alt: true };
    for (const scope of ['editor', 'terminal', 'explorer', 'findInFiles', 'preview', 'projects'] as const) {
      expect(resolveAction(DEFAULT_KEYBINDINGS, firstStroke, scope), scope).toBeNull();
    }
  });
});

describe('registered commands (FR-017c — the absence is the requirement)', () => {
  const NEW_COMMANDS = [
    'editor.cutLine',
    'editor.indentLines',
    'editor.outdentLines',
    'editor.columnSelectUp',
    'editor.columnSelectDown',
    'editor.columnSelectLeft',
    'editor.columnSelectRight',
    // 024 US1 (#152): a genuine new editor command — NOT one of the banned clipboard/undo commands
    // FR-017c guards against (those still keep their native OS bindings; see the ABSENCE test below).
    'editor.toggleWordWrap',
    // 059 FR-041 (#517, #71): the document's own format, read again, written in another, or converted.
    'editor.reopenWithEncoding',
    'editor.changeEncoding',
    'editor.convertLineEndingsToCr',
    'editor.insertLineBreakLf',
    'editor.insertLineBreakCr',
    'editor.insertLineBreakCrlf',
    'editor.toggleWhitespace',
    'editor.convertLineEndingsToLf',
    'editor.convertLineEndingsToCrlf',
    // Print… for the editor's document: opens Print Preview, never a terminal's Ctrl+P.
    'editor.print',
    // 083 re-plan rows 18 and 20: Set Language and the duplicate-line pair, which column select's chord shadows.
    'editor.setLanguage',
    'editor.copyLineUp',
    'editor.copyLineDown',
  ];

  it('registers EXACTLY the expected editor commands (016, word-wrap, 059’s four), no more', () => {
    const editorCommands = ACTION_IDS.filter(
      // The save commands are counted elsewhere — but by name, not by prefix, now that
      // `editor.changeEncoding` (059) is one of the commands this list exists to pin.
      (a) => a.startsWith('editor.') && !['editor.save', 'editor.saveAs', 'editor.saveAll'].includes(a),
    );
    expect(editorCommands.sort()).toEqual([...NEW_COMMANDS].sort());
  });

  it('scopes each editor-only command to the editor alone', () => {
    for (const action of NEW_COMMANDS) {
      expect([...COMMAND_SCOPES[action as ActionId]], action).toEqual(['editor']);
    }
  });

  it('does NOT register Cut, Copy, Paste, Select All, Undo or Redo — they keep their native OS bindings', () => {
    // This is an assertion of ABSENCE, and it is the point of FR-017c: registering them would take
    // them out of the OS's hands and break interoperability with everything outside throng. They must
    // not exist as commands, and must not appear in the Key Bindings editor.
    const banned = [
      'editor.cut',
      'editor.copy',
      'editor.paste',
      'editor.selectAll',
      'editor.undo',
      'editor.redo',
    ];
    for (const id of banned) {
      expect(ACTION_IDS, `"${id}" must NOT be a registered command`).not.toContain(id);
      expect(
        KEYBINDINGS_METADATA.map((d) => d.key),
        `"${id}" must NOT appear in the Key Bindings editor`,
      ).not.toContain(id);
    }
  });
});
