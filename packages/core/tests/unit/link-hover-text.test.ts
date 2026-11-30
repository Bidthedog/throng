import { describe, expect, it } from 'vitest';
import {
  linkFollowHint,
  linkFollowScope,
  linkHoverText,
  type LinkHoverDestination,
} from '../../src/links/hover-text.js';

/**
 * 045 FR-168 — `contracts/menus-and-gestures.md` §9.4, §9.7. One function, shared by the terminal's
 * `hoveredLinkTipText`, the editor's link tooltip, the link hint and the Markdown preview's tooltip,
 * so no surface can word the same link differently (FR-104, FR-166).
 *
 * The destination is the CALLER's to derive (research R30: editors and terminals derive it by name;
 * the preview from 044's own follow, S6) — this file only turns a destination into words.
 *
 * Signature: `linkHoverText(destination, chord)`. `Cmd` replaces `Ctrl` on macOS — the caller passes
 * the chord, as it always did.
 */

describe('linkHoverText — FR-168’s table', () => {
  it('an editor destination names which editor, from the open-target preference', () => {
    const active: LinkHoverDestination = { kind: 'editor', openTarget: 'lastActive' };
    const fresh: LinkHoverDestination = { kind: 'editor', openTarget: 'new' };
    expect(linkHoverText(active, 'Ctrl')).toBe('Ctrl+Click to open in throng active editor');
    expect(linkHoverText(fresh, 'Ctrl')).toBe('Ctrl+Click to open in throng new editor');
  });

  it('a preview destination says so', () => {
    expect(linkHoverText({ kind: 'preview' }, 'Ctrl')).toBe('Ctrl+Click to open in throng preview');
  });

  it('everything revealed says OS Explorer, with no mention of throng', () => {
    const text = linkHoverText({ kind: 'osExplorer' }, 'Ctrl');
    expect(text).toBe('Ctrl+Click to show in OS Explorer');
    expect(text).not.toContain('throng');
  });

  it('web and loopback keep 024’s wording byte for byte', () => {
    expect(linkHoverText({ kind: 'systemBrowser' }, 'Ctrl')).toBe('Ctrl+Click to open in system browser');
  });

  it('a protocol link names its own scheme’s handler', () => {
    expect(linkHoverText({ kind: 'protocol', scheme: 'mailto' }, 'Ctrl')).toBe(
      'Ctrl+Click to open with the mailto handler',
    );
    expect(linkHoverText({ kind: 'protocol', scheme: 'slack' }, 'Ctrl')).toBe(
      'Ctrl+Click to open with the slack handler',
    );
  });

  it('the preview’s in-document heading link says it goes to the heading', () => {
    expect(linkHoverText({ kind: 'heading' }, 'Ctrl')).toBe('Ctrl+Click to go to the heading');
  });

  it('the preview’s FR-090e link, which stays on the current file, says it follows', () => {
    expect(linkHoverText({ kind: 'stays' }, 'Ctrl')).toBe('Ctrl+Click to follow');
  });

  it('a file whose type opens in the OS default program says so (074 FR-018a)', () => {
    expect(linkHoverText({ kind: 'osDefaultProgram' }, 'Ctrl')).toBe('Ctrl+Click to open in OS default program');
  });

  it('never promises a browser for a file destination', () => {
    for (const destination of [
      { kind: 'editor', openTarget: 'lastActive' },
      { kind: 'editor', openTarget: 'new' },
      { kind: 'preview' },
      { kind: 'osExplorer' },
      { kind: 'osDefaultProgram' },
    ] as const) {
      expect(linkHoverText(destination, 'Ctrl'), destination.kind).not.toContain('browser');
    }
  });
});

describe('linkHoverText — the chord is the caller’s, so macOS says Cmd', () => {
  it('every wording names Cmd when given Cmd', () => {
    expect(linkHoverText({ kind: 'editor', openTarget: 'lastActive' }, 'Cmd')).toBe(
      'Cmd+Click to open in throng active editor',
    );
    expect(linkHoverText({ kind: 'preview' }, 'Cmd')).toBe('Cmd+Click to open in throng preview');
    expect(linkHoverText({ kind: 'osExplorer' }, 'Cmd')).toBe('Cmd+Click to show in OS Explorer');
    expect(linkHoverText({ kind: 'systemBrowser' }, 'Cmd')).toBe('Cmd+Click to open in system browser');
    expect(linkHoverText({ kind: 'protocol', scheme: 'mailto' }, 'Cmd')).toBe(
      'Cmd+Click to open with the mailto handler',
    );
    expect(linkHoverText({ kind: 'heading' }, 'Cmd')).toBe('Cmd+Click to go to the heading');
    expect(linkHoverText({ kind: 'stays' }, 'Cmd')).toBe('Cmd+Click to follow');
  });
});

/** #755 — the hover popup's text: how to follow the link, and whether it leaves throng. */
describe('linkFollowScope — internal when throng opens it, external when the OS does', () => {
  it('editor, preview, heading and the stays-on-this-file link are internal', () => {
    for (const destination of [
      { kind: 'editor', openTarget: 'lastActive' },
      { kind: 'editor', openTarget: 'new' },
      { kind: 'preview' },
      { kind: 'heading' },
      { kind: 'stays' },
    ] as const) {
      expect(linkFollowScope(destination), destination.kind).toBe('internal');
    }
  });

  it('browser, OS Explorer, OS default program and a protocol handler are external', () => {
    for (const destination of [
      { kind: 'systemBrowser' },
      { kind: 'osExplorer' },
      { kind: 'osDefaultProgram' },
      { kind: 'protocol', scheme: 'mailto' },
    ] as const) {
      expect(linkFollowScope(destination), destination.kind).toBe('external');
    }
  });
});

describe('linkFollowHint — the click and the bound key, then the scope', () => {
  it('names the click and the keyboard follow key', () => {
    expect(linkFollowHint({ kind: 'preview' }, 'Ctrl', 'Ctrl+Enter')).toBe(
      'Ctrl+Click/Ctrl+Enter to follow (internal)',
    );
    expect(linkFollowHint({ kind: 'systemBrowser' }, 'Ctrl', 'Ctrl+Enter')).toBe(
      'Ctrl+Click/Ctrl+Enter to follow (external)',
    );
  });

  it('names the key the user bound, and Cmd on macOS', () => {
    expect(linkFollowHint({ kind: 'heading' }, 'Cmd', 'Cmd+Enter')).toBe('Cmd+Click/Cmd+Enter to follow (internal)');
    expect(linkFollowHint({ kind: 'osExplorer' }, 'Ctrl', 'Alt+O')).toBe('Ctrl+Click/Alt+O to follow (external)');
  });

  it('a surface with no keyboard follow names the click alone', () => {
    expect(linkFollowHint({ kind: 'systemBrowser' }, 'Ctrl', null)).toBe('Ctrl+Click to follow (external)');
    expect(linkFollowHint({ kind: 'editor', openTarget: 'new' }, 'Cmd')).toBe('Cmd+Click to follow (internal)');
  });
});
