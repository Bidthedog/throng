import { describe, expect, it, vi } from 'vitest';
import { terminalContentMenu, type TerminalContentMenuActions } from '../../src/renderer/terminal/terminal-content-menu.js';

/**
 * The terminal body menu's Caret Selection Mode row. A right-click keeps Select Text on (the maintainer, on MT-11:
 * "right-click should keep the mode and selection"), so the menu can open in the mode: its row then leaves it as Esc
 * does, Copy copies the marked text and leaves as the mode's own copy keys do, and every other row leaves the mode,
 * keeping the selection, before it acts.
 */
function actions(): { [K in keyof Required<TerminalContentMenuActions>]: ReturnType<typeof vi.fn> } {
  return {
    copySelection: vi.fn(),
    paste: vi.fn(),
    find: vi.fn(),
    selectText: vi.fn(),
    leaveSelectText: vi.fn(),
    openLink: vi.fn(),
  };
}

const row = (items: ReturnType<typeof terminalContentMenu>, label: string) => items.find((i) => i.label === label);

describe('the terminal body menu in Select Text', () => {
  it('offers Enter Caret Selection Mode while the mode is off', () => {
    const a = actions();
    const items = terminalContentMenu({ selection: '', selectTextOn: false, actions: a });
    expect(row(items, 'Leave Caret Selection Mode')).toBeUndefined();
    row(items, 'Enter Caret Selection Mode')!.onClick!();
    expect(a.selectText).toHaveBeenCalledTimes(1);
  });

  it('reads Leave Caret Selection Mode while the mode is on, and leaves it as Esc does', () => {
    const a = actions();
    const items = terminalContentMenu({ selection: 'marked', selectTextOn: true, selectChord: 'Ctrl+Shift+M', actions: a });
    expect(row(items, 'Enter Caret Selection Mode')).toBeUndefined();
    const leave = row(items, 'Leave Caret Selection Mode')!;
    expect(leave.shortcut).toBe('Ctrl+Shift+M');
    leave.onClick!();
    expect(a.leaveSelectText).toHaveBeenCalledWith(true);
    expect(a.selectText).not.toHaveBeenCalled();
  });

  it('Copy copies the marked text and leaves, as the mode’s copy keys do', () => {
    const a = actions();
    row(terminalContentMenu({ selection: 'marked', selectTextOn: true, actions: a }), 'Copy')!.onClick!();
    expect(a.copySelection).toHaveBeenCalledTimes(1);
    expect(a.leaveSelectText).toHaveBeenCalledWith(true);
    expect(a.copySelection.mock.invocationCallOrder[0]).toBeLessThan(a.leaveSelectText.mock.invocationCallOrder[0]!);
  });

  it('every other row leaves the mode, keeping the selection, before it acts', () => {
    for (const label of ['Paste', 'Find']) {
      const a = actions();
      row(terminalContentMenu({ selection: 'marked', selectTextOn: true, actions: a }), label)!.onClick!();
      expect(a.leaveSelectText, label).toHaveBeenCalledWith(false);
      const acted = label === 'Paste' ? a.paste : a.find;
      expect(acted).toHaveBeenCalledTimes(1);
      expect(a.leaveSelectText.mock.invocationCallOrder[0]).toBeLessThan(acted.mock.invocationCallOrder[0]!);
    }
    const a = actions();
    const links = row(terminalContentMenu({ selection: 'marked', selectTextOn: true, links: ['https://example.com'], actions: a }), 'Links')!;
    links.submenu![0]!.onClick!();
    expect(a.leaveSelectText).toHaveBeenCalledWith(false);
    expect(a.openLink).toHaveBeenCalledWith(0);
  });

  it('out of the mode no row touches it', () => {
    const a = actions();
    const items = terminalContentMenu({ selection: 'text', selectTextOn: false, actions: a });
    for (const label of ['Copy', 'Paste', 'Find']) row(items, label)!.onClick!();
    expect(a.leaveSelectText).not.toHaveBeenCalled();
  });
});
