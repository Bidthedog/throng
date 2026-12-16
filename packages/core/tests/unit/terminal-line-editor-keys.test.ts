/**
 * A chord throng takes while a terminal is focused never reaches the shell, so no terminal-live default may land on a
 * key a hosted shell's own line editor binds by default, unless the loss is recorded here with its reason.
 *
 * The constitution's reserved and shadowable tiers (`terminal-reserved-keys.test.ts`) name the Ctrl-letter aliases.
 * They do not know the rest of each line editor's table, which is how `Ctrl+Home` / `Ctrl+End` shipped as scroll keys
 * while PSReadLine's Windows mode and cmd delete typed input on them (083 re-plan row 14). This states each hosted
 * flavour's default bindings beyond the tiers, and fails on a terminal-live default that takes one unrecorded.
 *
 * Sources: PSReadLine `Get-PSReadLineKeyHandler` in Windows and Emacs edit modes (Microsoft Learn,
 * about_PSReadLine_Functions); bash's readline `bind -p` in emacs mode; zsh's `bindkey -e`; fish's `bind`; cmd's
 * doskey line editing. Only chords with a modifier or a dedicated key are listed: plain letters always type.
 *
 * Layer: unit — over the shipped record, every platform.
 */
import { describe, expect, it } from 'vitest';
import {
  COMMAND_SCOPES,
  SHIPPED_KEYBINDINGS_BY_PLATFORM,
  normalizeToken,
  parseChordStrokes,
  type ActionId,
} from '../../src/config/keybindings.js';

/** Each hosted flavour's default line-editor bindings outside the constitution's tiers, as throng writes chords. */
const LINE_EDITOR_KEYS: Readonly<Record<string, readonly string[]>> = {
  'PSReadLine (Windows mode)': [
    'Ctrl+Home', // BackwardDeleteInput
    'Ctrl+End', // ForwardDeleteInput
    'Ctrl+Backspace', // BackwardKillWord
    'Ctrl+Delete', // KillWord
    'Ctrl+ArrowLeft', // BackwardWord
    'Ctrl+ArrowRight', // NextWord
    'Ctrl+Shift+ArrowLeft', // SelectBackwardWord
    'Ctrl+Shift+ArrowRight', // SelectNextWord
    'Shift+Home', // SelectBackwardsLine
    'Shift+End', // SelectLine
    'Ctrl+V', // Paste
    'Ctrl+Shift+C', // Copy
    'Ctrl+X', // Cut
    'Ctrl+Y', // Redo
    'Ctrl+Space', // MenuComplete
    'Ctrl+]', // GotoBrace
    'Ctrl+PageUp', // ScrollDisplayUpLine
    'Ctrl+PageDown', // ScrollDisplayDownLine
    'PageUp', // ScrollDisplayUp
    'PageDown', // ScrollDisplayDown
    'F8', // HistorySearchBackward
    'Shift+F8', // HistorySearchForward
    'Alt+.', // YankLastArg
    'Alt+?', // WhatIsKey
    'Shift+Enter', // AddLine
    'Ctrl+Enter', // InsertLineAbove
    'Ctrl+Shift+Enter', // InsertLineBelow
  ],
  'PSReadLine (Emacs mode)': ['Alt+B', 'Alt+F', 'Alt+D', 'Alt+Backspace', 'Alt+.', 'Alt+Y', 'Ctrl+Y', 'Ctrl+_', 'Ctrl+Space'],
  'bash and zsh (emacs mode)': [
    'Ctrl+V', // quoted-insert
    'Ctrl+T', // transpose-chars
    'Ctrl+Y', // yank
    'Ctrl+_', // undo
    'Ctrl+X', // the C-x prefix
    'Alt+B', // backward-word
    'Alt+F', // forward-word
    'Alt+D', // kill-word
    'Alt+C', // capitalize-word
    'Alt+U', // upcase-word
    'Alt+L', // downcase-word
    'Alt+T', // transpose-words
    'Alt+Y', // yank-pop
    'Alt+.', // yank-last-arg
    'Alt+Backspace', // backward-kill-word
    'Ctrl+Alt+B', // shell-backward-word
    'Ctrl+Alt+F', // shell-forward-word
    'Ctrl+Alt+E', // shell-expand-line
    'Ctrl+Alt+H', // backward-kill-word
    'Ctrl+Alt+Y', // yank-nth-arg
    'Ctrl+ArrowLeft', // backward-word (inputrc default on most distributions)
    'Ctrl+ArrowRight', // forward-word
  ],
  fish: [
    'Alt+ArrowLeft', // prevd-or-backward-word
    'Alt+ArrowRight', // nextd-or-forward-word
    'Alt+ArrowUp', // history-token-search-backward
    'Alt+ArrowDown', // history-token-search-forward
    'Alt+E', // edit_command_buffer
    'Alt+V', // edit_command_buffer
    'Alt+H', // __fish_man_page
    'Alt+W', // __fish_whatis_current_token
    'Alt+L', // __fish_list_current_token
    'Alt+P', // __fish_paginate
    'Alt+S', // prepend sudo
    'PageUp', // beginning-of-history
    'PageDown', // end-of-history
  ],
  cmd: [
    'Ctrl+Home', // delete to the start of the line
    'Ctrl+End', // delete to the end of the line
    'Ctrl+ArrowLeft',
    'Ctrl+ArrowRight',
    'PageUp', // oldest command in history
    'PageDown', // newest command in history
    'F3', // repeat the last command
    'F7', // history list
    'F8', // history search
  ],
};

/**
 * The line-editor keys throng takes, each with what makes the loss acceptable. Adding one is a deliberate act: name
 * what the shell loses and why no free chord serves.
 */
const ACCEPTED: Readonly<Record<string, string>> = {
  PageUp:
    'terminal.pageUp scrolls only while no program reads input (PSReadLine repaints over the screen on it, measured); fish and cmd lose history paging at an idle prompt, which Up/Down and Alt+Up still give',
  PageDown: 'terminal.pageDown, as PageUp',
  'Ctrl+Shift+C':
    'terminal.copy takes it only while throng holds a selection in the terminal; with none it reaches PSReadLine, whose Copy acts on its own line',
  'Alt+C':
    'search.toggleCaseSensitive is handled only while focus is in a find bar, where no shell is reading keys',
  'Alt+W':
    'search.toggleWholeWord is handled only while focus is in a find bar, where no shell is reading keys',
  F3: 'search.findNext is live in a terminal only while its find bar is open; cmd keeps F3 otherwise',
  'Ctrl+Alt+F':
    'panel.toggleFlag, the panel family on Windows and Linux; bash loses shell-forward-word, which Alt+F (forward-word) nearly matches',
};

/** Every (platform, action, chord) live in a terminal, multi-stroke chords judged by their first stroke. */
function terminalLiveChords(): { platform: string; action: string; chord: string }[] {
  const out: { platform: string; action: string; chord: string }[] = [];
  for (const [platform, set] of Object.entries(SHIPPED_KEYBINDINGS_BY_PLATFORM)) {
    for (const [action, tokens] of Object.entries(set?.bindings ?? {})) {
      if (!COMMAND_SCOPES[action as ActionId]?.has('terminal')) continue;
      for (const token of tokens) {
        const first = parseChordStrokes(normalizeToken(token))?.[0] ?? normalizeToken(token);
        out.push({ platform, action, chord: first });
      }
    }
  }
  return out;
}

const ALL_LINE_EDITOR_KEYS = new Set(Object.values(LINE_EDITOR_KEYS).flat().map(normalizeToken));

describe('terminal-live defaults leave the shells their own keys', () => {
  it('has terminal-live defaults and line-editor tables to compare', () => {
    expect(terminalLiveChords().length).toBeGreaterThan(0);
    expect(ALL_LINE_EDITOR_KEYS.size).toBeGreaterThan(20);
  });

  it('takes no default line-editor key from any hosted shell, except the recorded ones', () => {
    const taken = terminalLiveChords()
      .filter((c) => ALL_LINE_EDITOR_KEYS.has(c.chord) && !(c.chord in ACCEPTED))
      .map((c) => `${c.platform}:${c.action}=${c.chord} (${Object.keys(LINE_EDITOR_KEYS).filter((f) => LINE_EDITOR_KEYS[f]!.map(normalizeToken).includes(c.chord)).join(', ')})`);
    expect(taken).toEqual([]);
  });

  it('records no acceptance that no default takes any more, so the list cannot go stale', () => {
    const live = new Set(terminalLiveChords().map((c) => c.chord));
    const stale = Object.keys(ACCEPTED).filter((chord) => !live.has(normalizeToken(chord)));
    expect(stale).toEqual([]);
  });

  it('the scroll keys stay off Ctrl+Home and Ctrl+End on Windows and Linux (re-plan row 14)', () => {
    for (const platform of ['windows', 'linux'] as const) {
      const b = SHIPPED_KEYBINDINGS_BY_PLATFORM[platform]?.bindings ?? {};
      expect(b['terminal.scrollToTop']?.map(normalizeToken), platform).not.toContain('Ctrl+Home');
      expect(b['terminal.scrollToBottom']?.map(normalizeToken), platform).not.toContain('Ctrl+End');
    }
  });
});
