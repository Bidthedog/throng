import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Panel } from '@throng/core';
import { LinkTargetPopover } from '../../src/renderer/common/link-target-popover.js';
import { editorLinkTargetText, setEditorHoveredLink } from '../../src/renderer/editor/editor-hovered-link-store.js';
import { setTerminalLinkReadout } from '../../src/renderer/terminal/terminal-link-readout-store.js';
import { TerminalPanel } from '../../src/renderer/terminal/terminal-panel.js';
import type { EditorLinkAt } from '../../src/renderer/editor/link-decorations.js';
import { mountEditor, type EditorHarness } from './helpers/mount-editor.js';
import { listenToFrameLinkTargets } from '../../src/renderer/preview/providers/html/frame-fragments.js';

/**
 * #755 (maintainer, 2026-11-30) — the hovered or keyboard-focused link's target shows in a popup at the bottom-left
 * of its panel, above the status bar, and in no status bar. It fades in on hover and out on leave, stays while a link
 * holds keyboard focus, and has no setting.
 *
 * Layer: component — what the popup renders, its classes, its computed style from its own stylesheet, and that each
 * panel mounts and feeds it are all visible in jsdom. Layout (where it lands in pixels) is not, so placement is pinned
 * as the class and the rule that carry it. The preview's mounted wiring is `preview-link-readout.test.ts`'s.
 */

const PANEL = 'popover-panel';
const pop = (id = PANEL): HTMLElement => screen.getByTestId(`link-target-popover-${id}`);
const shown = (el: HTMLElement): boolean => el.classList.contains('link-target-popover--shown');

vi.mock('../../src/renderer/terminal/use-terminal.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTerminal: () => {},
}));

vi.mock('../../src/renderer/terminal/use-terminal-reconnect.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTerminalReconnect: () => {},
}));

describe('the link target popup', () => {
  const draw = (props: { hover: string | null; focus?: string | null; statusBar?: boolean }) =>
    createElement(LinkTargetPopover, { panelId: PANEL, statusBar: true, ...props });

  it('is mounted but not shown while no link is hovered or focused', () => {
    render(draw({ hover: null }));
    expect(shown(pop())).toBe(false);
    expect(pop()).toHaveTextContent('');
    expect(pop()).toHaveClass('throng-popup');
    expect(pop().getAttribute('aria-hidden')).toBe('true');
  });

  it('fades in with the hovered target, and fades out on leave keeping the text it fades', () => {
    const { rerender } = render(draw({ hover: null }));
    rerender(draw({ hover: 'https://example.com/a' }));
    expect(shown(pop())).toBe(true);
    expect(pop()).toHaveTextContent('https://example.com/a');
    expect(pop().dataset.source).toBe('hover');

    rerender(draw({ hover: null }));
    expect(shown(pop()), 'the shown class goes, so the opacity transition runs').toBe(false);
    expect(pop(), 'the last target stays as the text while it fades').toHaveTextContent('https://example.com/a');
    expect(pop().dataset.source).toBe('none');
  });

  it('stays shown while a link holds keyboard focus', () => {
    const { rerender } = render(draw({ hover: null, focus: 'docs/setup.md' }));
    expect(shown(pop())).toBe(true);
    expect(pop().dataset.source).toBe('focus');
    rerender(draw({ hover: null, focus: 'docs/setup.md' }));
    expect(shown(pop())).toBe(true);
    expect(pop()).toHaveTextContent('docs/setup.md');

    rerender(draw({ hover: null, focus: null }));
    expect(shown(pop())).toBe(false);
  });

  it('the hovered link wins, and the focused one shows again when the pointer leaves', () => {
    const { rerender } = render(draw({ hover: null, focus: 'docs/setup.md' }));
    rerender(draw({ hover: 'https://example.com/', focus: 'docs/setup.md' }));
    expect(pop()).toHaveTextContent('https://example.com/');
    expect(pop().dataset.source).toBe('hover');

    rerender(draw({ hover: null, focus: 'docs/setup.md' }));
    expect(shown(pop())).toBe(true);
    expect(pop()).toHaveTextContent('docs/setup.md');
    expect(pop().dataset.source).toBe('focus');
  });

  it('sits above the status bar while it shows, and at the panel edge while it is hidden', () => {
    const { rerender } = render(draw({ hover: 'x', statusBar: true }));
    expect(pop()).toHaveClass('link-target-popover--above-bar');
    expect(pop()).not.toHaveClass('link-target-popover--at-edge');
    rerender(draw({ hover: 'x', statusBar: false }));
    expect(pop()).toHaveClass('link-target-popover--at-edge');
    expect(pop()).not.toHaveClass('link-target-popover--above-bar');
  });
});

describe('the popup stylesheet', () => {
  const CSS = 'packages/ui/src/renderer/common/link-target-popover.css';
  let sheet: HTMLStyleElement | undefined;

  beforeAll(() => {
    const path = resolve(process.cwd(), CSS);
    expect(existsSync(path), `stylesheet not found at ${path}`).toBe(true);
    sheet = document.createElement('style');
    sheet.textContent = readFileSync(path, 'utf8');
    document.head.appendChild(sheet);
  });

  afterAll(() => sheet?.remove());

  it('takes no pointer events, cuts a long target to one line, and is transparent until shown', () => {
    render(createElement(LinkTargetPopover, { panelId: PANEL, hover: null, statusBar: true }));
    const idle = window.getComputedStyle(pop());
    expect(idle.pointerEvents).toBe('none');
    expect(idle.whiteSpace).toBe('nowrap');
    expect(idle.textOverflow).toBe('ellipsis');
    expect(idle.overflow).toBe('hidden');
    expect(idle.position).toBe('absolute');
    expect(idle.opacity).toBe('0');
    expect(idle.bottom).toBe('4px');
  });

  it('is opaque once shown, and lower down with no status bar', () => {
    render(createElement(LinkTargetPopover, { panelId: PANEL, hover: 'x', statusBar: false }));
    const style = window.getComputedStyle(pop());
    expect(style.opacity).toBe('1');
    expect(style.bottom).toBe('6px');
  });

  it('fades by an opacity transition, and drops it under reduced motion', () => {
    const css = readFileSync(resolve(process.cwd(), CSS), 'utf8');
    expect(css).toMatch(/\.link-target-popover\s*\{[^}]*transition:\s*opacity var\(--throng-popup-fade-in\)/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.link-target-popover,\s*\.link-target-popover--shown\s*\{\s*transition:\s*none/,
    );
  });
});

describe('the editor’s link target text (045 FR-167a)', () => {
  const fileHit = (text: string, baseDirectory?: string): EditorLinkAt => ({
    kind: 'file',
    request: { text, kind: 'detectedPath', panelId: PANEL, ...(baseDirectory ? { baseDirectory } : {}) },
    from: 0,
    to: text.length,
  });

  it('a web link shows its own address', () => {
    expect(editorLinkTargetText({ kind: 'web', uri: 'https://example.com/a', from: 0, to: 5 }, null)).toBe('https://example.com/a');
  });

  it('a file link resolves against the project root when it has no base of its own', () => {
    expect(editorLinkTargetText(fileHit('src\\foo.ts'), 'D:\\proj')).toBe('D:\\proj\\src\\foo.ts');
  });

  it('the text as written when there is no base at all', () => {
    expect(editorLinkTargetText(fileHit('src\\foo.ts'), null)).toBe('src\\foo.ts');
  });

  it('a file link resolves against the hit’s OWN base directory, not the panel’s current file (round four, L1)', () => {
    expect(editorLinkTargetText(fileHit('src\\foo.ts', 'D:\\proj\\docs'), 'D:\\proj')).toBe('D:\\proj\\docs\\src\\foo.ts');
  });

  it('a Git Bash drive form shows as the drive it names (FR-176)', () => {
    expect(editorLinkTargetText(fileHit('/d/git/x.ts', 'D:\\proj\\docs'), 'D:\\proj')).toBe('D:\\git\\x.ts');
  });

  it('a rooted non-drive path shows as written (round five)', () => {
    expect(editorLinkTargetText(fileHit('/tmp', 'D:\\proj\\docs'), 'D:\\proj')).toBe('/tmp');
  });

  it('nothing for no hit', () => {
    expect(editorLinkTargetText(null, 'D:\\proj')).toBeNull();
  });
});

describe('each panel mounts the popup and feeds it', () => {
  const ROOT = 'C:/proj';
  const EDITOR = 'p-ed';
  const TERMINAL = 'p-term-popover';
  const TARGET = 'https://example.com/hovered';
  let harness: EditorHarness | undefined;

  afterEach(() => {
    setEditorHoveredLink(EDITOR, null);
    setTerminalLinkReadout(TERMINAL, null);
    harness?.unmount();
    harness = undefined;
    Reflect.deleteProperty(window, 'throng');
    document.body.replaceChildren();
  });

  async function mount(settings?: Record<string, unknown>): Promise<EditorHarness> {
    const terminal = {
      type: 'panel',
      id: TERMINAL,
      originProjectId: 'proj-editor',
      title: 'Terminal',
      kind: 'terminal',
      config: { flavourId: 'cmd', flavourLabel: 'Command Prompt' },
    } as unknown as Panel;
    const h = mountEditor({
      doc: { text: 'see https://example.com/hovered\n', version: 1, absPath: `${ROOT}/notes.txt` },
      projectRoot: ROOT,
      registerProject: true,
      settings,
      throng: { terminal: {} },
      extras: [createElement(TerminalPanel, { key: 'term', panel: terminal, tabId: 't1', projectRoot: ROOT })],
    });
    harness = h;
    await waitFor(() => expect(h.settingsLoaded(), 'the settings landed').toBe(true));
    await screen.findByTestId(`link-target-popover-${EDITOR}`);
    await screen.findByTestId(`link-target-popover-${TERMINAL}`);
    return h;
  }

  it('the editor: a hovered link shows in its popup, above the strip, and the strip names no target', async () => {
    await mount();
    act(() => setEditorHoveredLink(EDITOR, { kind: 'web', uri: TARGET, from: 4, to: 31 }));
    await waitFor(() => expect(pop(EDITOR)).toHaveTextContent(TARGET));
    expect(shown(pop(EDITOR))).toBe(true);
    expect(pop(EDITOR)).toHaveClass('link-target-popover--above-bar');
    const strip = screen.getByTestId(`editor-status-strip-${EDITOR}`);
    expect(strip.textContent).not.toContain(TARGET);
    // The anchor sits immediately before the strip, so the popup opens upward from the strip's top edge.
    expect(pop(EDITOR).parentElement!.nextElementSibling).toBe(strip);

    act(() => setEditorHoveredLink(EDITOR, null));
    await waitFor(() => expect(shown(pop(EDITOR))).toBe(false));
  });

  // #755 — the editor's keyboard link focus is the link its caret sits in (the one Ctrl+Enter follows, FR-044).
  it('the editor: a caret the keyboard moves into a link keeps the popup up; one the pointer placed does not', async () => {
    const h = await mount();
    const view = h.view();
    await waitFor(() => expect(view.state.doc.toString()).toContain(TARGET));
    act(() => view.focus());
    act(() => view.dispatch({ selection: { anchor: 10 }, userEvent: 'select' }));
    await waitFor(() => expect(pop(EDITOR)).toHaveTextContent(TARGET));
    expect(shown(pop(EDITOR))).toBe(true);
    expect(pop(EDITOR)).toHaveAttribute('data-source', 'focus');

    act(() => view.dispatch({ selection: { anchor: 0 }, userEvent: 'select' }));
    await waitFor(() => expect(shown(pop(EDITOR))).toBe(false));

    act(() => view.dispatch({ selection: { anchor: 12 }, userEvent: 'select.pointer' }));
    expect(shown(pop(EDITOR))).toBe(false);
  });

  it('the terminal: a hovered link shows in its popup, above the bar, and the bar names no target', async () => {
    await mount();
    act(() => setTerminalLinkReadout(TERMINAL, TARGET));
    await waitFor(() => expect(pop(TERMINAL)).toHaveTextContent(TARGET));
    expect(shown(pop(TERMINAL))).toBe(true);
    expect(pop(TERMINAL)).toHaveClass('link-target-popover--above-bar');
    const bar = screen.getByTestId(`terminal-status-bar-${TERMINAL}`);
    expect(bar.textContent).not.toContain(TARGET);
    expect(pop(TERMINAL).parentElement!.nextElementSibling).toBe(bar);
  });

  it('with both status bars hidden, each popup still shows, at the panel edge', async () => {
    await mount({ editor: { showStatusBar: false }, terminals: { showStatusBar: false } });
    act(() => {
      setEditorHoveredLink(EDITOR, { kind: 'web', uri: TARGET, from: 4, to: 31 });
      setTerminalLinkReadout(TERMINAL, TARGET);
    });
    for (const id of [EDITOR, TERMINAL]) {
      await waitFor(() => expect(pop(id)).toHaveTextContent(TARGET));
      expect(pop(id)).toHaveClass('link-target-popover--at-edge');
    }
    expect(screen.queryByTestId(`editor-status-strip-${EDITOR}`)).toBeNull();
    expect(screen.queryByTestId(`terminal-status-bar-${TERMINAL}`)).toBeNull();
  });
});

// #755 — the HTML preview's frame: a link a click focused is the pointer's, so the popup fades when it leaves.
describe('the HTML frame reports keyboard focus only', () => {
  it('reports no focus for a link a press focused, and reports it after a key', () => {
    const doc = document.implementation.createHTMLDocument('page');
    doc.body.innerHTML = '<a href="#" data-throng-target="https://example.com/a">a</a>';
    const link = doc.querySelector('a')!;
    const report = vi.fn();
    const targets = listenToFrameLinkTargets(doc, report);
    try {
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(report).not.toHaveBeenCalledWith('focus', 'https://example.com/a');
      doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(report).toHaveBeenLastCalledWith('focus', 'https://example.com/a');
    } finally {
      targets.stop();
    }
  });
});
