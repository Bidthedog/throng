/**
 * The editor's keyboard re-plan rows 17, 18 and 20: what `Mod-[` / `Mod-]` run, what Copy Line Up / Down do, and
 * where Set Language… goes.
 *
 * The subject is a real `EditorState` behind the two members a CodeMirror `Command` uses (`state`, `dispatch`), as in
 * `editor-command-semantics.test.ts`: no `EditorView`, because nothing here needs layout. `dispatch` takes a spec or a
 * finished `Transaction`, because CodeMirror's own commands (`copyLineUp`) hand it the latter.
 */
import { EditorSelection, EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import type { Command, EditorView } from '@codemirror/view';
import { indentLess, indentMore } from '@codemirror/commands';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IndentProfile } from '@throng/core';
import {
  copyLineDownCommand,
  copyLineUpCommand,
  indentExtensions,
  panelPickerCommands,
  throngDefaultKeymap,
} from '../../src/renderer/editor/commands.js';
import { editorFormatItems } from '../../src/renderer/editor/content-menu.js';
import {
  registerPickerOpener,
  registerPickerReveal,
  unregisterPickerOpener,
  unregisterPickerReveal,
} from '../../src/renderer/editor/picker-request.js';

const SPACES4: IndentProfile = { style: 'spaces', indentWidth: 4, tabWidth: 4 };

class FakeView {
  state: EditorState;

  constructor(doc: string) {
    this.state = EditorState.create({
      doc,
      extensions: [EditorState.allowMultipleSelections.of(true), indentExtensions(SPACES4)],
    });
  }

  dispatch(spec: TransactionSpec | Transaction): void {
    this.state = spec instanceof Transaction ? spec.state : this.state.update(spec).state;
  }

  get text(): string {
    return this.state.doc.toString();
  }

  caret(at: number): void {
    this.dispatch({ selection: EditorSelection.cursor(at) });
  }

  select(from: number, to: number): void {
    this.dispatch({ selection: EditorSelection.single(from, to) });
  }

  get view(): EditorView {
    return this as unknown as EditorView;
  }
}

const make = (doc: string): FakeView => new FakeView(doc);

const keymap = throngDefaultKeymap(() => SPACES4);
const run = (key: string): Command => {
  const binding = keymap.find((b) => b.key === key);
  if (!binding?.run) throw new Error(`no ${key} in the keymap`);
  return binding.run;
};

describe('Ctrl+[ and Ctrl+] run throng’s outdent and indent (re-plan row 17)', () => {
  it('keeps both keys, and no entry still runs CodeMirror’s indentMore or indentLess', () => {
    expect(keymap.map((b) => b.key)).toEqual(expect.arrayContaining(['Mod-[', 'Mod-]']));
    expect(keymap.some((b) => b.run === indentMore || b.run === indentLess)).toBe(false);
  });

  it('Mod-] at a bare caret inserts one indent AT the caret, as Tab does (indentMore indents the line start)', () => {
    const v = make('abc');
    v.caret(2);
    run('Mod-]')(v.view);
    expect(v.text).toBe('ab    c');
  });

  it('Mod-] over a selection leaves an empty line alone', () => {
    const v = make('a\n\nb');
    v.select(0, 4);
    run('Mod-]')(v.view);
    expect(v.text).toBe('    a\n\n    b');
  });

  it('Mod-[ removes one indent width of spaces, not down to the previous indent stop', () => {
    // Six spaces: throng's outdent removes four (two left); indentLess would stop at column 4.
    const v = make('      x');
    v.caret(7);
    run('Mod-[')(v.view);
    expect(v.text).toBe('  x');
  });
});

describe('Copy Line Up and Copy Line Down duplicate the line or selection (re-plan row 18)', () => {
  it('Copy Line Down puts a copy of the caret’s line below it, the caret on the copy', () => {
    const v = make('one\ntwo\nthree');
    v.caret(5);
    expect(copyLineDownCommand(v.view)).toBe(true);
    expect(v.text).toBe('one\ntwo\ntwo\nthree');
    expect(v.state.doc.lineAt(v.state.selection.main.head).number).toBe(3);
  });

  it('Copy Line Up copies every line a selection touches, above them, the caret staying on the upper copy', () => {
    const v = make('one\ntwo\nthree');
    v.select(1, 6);
    expect(copyLineUpCommand(v.view)).toBe(true);
    expect(v.text).toBe('one\ntwo\none\ntwo\nthree');
    expect(v.state.doc.lineAt(v.state.selection.main.head).number).toBe(2);
  });
});

describe('Set Language… opens the one language picker (re-plan row 20)', () => {
  afterEach(() => {
    unregisterPickerOpener('p1');
    unregisterPickerReveal('p1');
  });

  it('asks the panel’s status strip for its picker, as the title menu’s Set Language… does', () => {
    const open = vi.fn();
    registerPickerOpener('p1', open);
    const setLanguage = panelPickerCommands('p1')['editor.setLanguage'];
    expect(setLanguage?.(make('').view)).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('the title menu’s Set Language… shows the chord the command is bound to, and none while unbound', () => {
    const row = (languageChord?: string) =>
      editorFormatItems({ panelId: 'p1', ...(languageChord ? { languageChord } : {}) }).find(
        (m) => m.testId === 'menu-item-Set Language…',
      );
    expect(row('Ctrl+K,M')?.shortcut).toBe('Ctrl+K,M');
    expect(row()?.shortcut).toBeUndefined();
  });

  it('reveals a hidden strip with the picker open when the strip is not mounted', () => {
    const reveal = vi.fn();
    registerPickerReveal('p1', reveal);
    panelPickerCommands('p1')['editor.setLanguage']?.(make('').view);
    expect(reveal).toHaveBeenCalledWith({ kind: 'language' });
  });
});
