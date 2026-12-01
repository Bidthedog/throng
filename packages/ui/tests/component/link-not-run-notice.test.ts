import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkFollowOutcome, LinkResolutionRequest, ResolvedLink } from '@throng/core';
import {
  followLink,
  linkFailureMessage,
  linkFailureReport,
  performLinkTarget,
  type LinkFailure,
} from '../../src/renderer/links/link-actions.js';

/**
 * 082 FR-001, FR-002, SC-002 — a followed link to an executable is shown in the file manager and never run: one notice
 * names it and says throng did not run it, with no Run button; a repeat raises the identical notice, which the notice
 * system flashes; Open Program, chosen by name, still runs it. Any other file the editor refuses is handed over only
 * on the implicit route, which main asks about.
 *
 * Layer: component — the renderer's link router against the `window.throng.links` bridge; the notice's drawing is the
 * shared failure notice's, covered where that is.
 */
const REQUEST: LinkResolutionRequest = { text: '/opt/tool', kind: 'detectedPath', panelId: 'p1', originProjectId: 'proj-1' };
const LINK: ResolvedLink = { path: '/proj/bin/tool', kind: 'file', inProject: true, executable: true, preview: 'none' };

let follow: ReturnType<typeof vi.fn>;
let reveal: ReturnType<typeof vi.fn>;
let open: ReturnType<typeof vi.fn>;

beforeEach(() => {
  follow = vi.fn();
  reveal = vi.fn(async () => ({ ok: true }));
  open = vi.fn(async () => ({ ok: true }));
  Reflect.set(window, 'throng', { links: { follow, reveal, open } });
});
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

function deps(over: { refused?: boolean } = {}) {
  const reportFailure = vi.fn<(f: LinkFailure) => void>();
  const openInEditor = vi.fn(async () => undefined);
  return {
    reportFailure,
    openInEditor,
    deps: {
      openInEditor,
      openInPreview: vi.fn(async () => undefined),
      reportFailure,
      // The editor refuses the file as binary; `ignoreSetting` asks the question without the setting.
      opensInOs: vi.fn(async (_link: ResolvedLink, options?: { ignoreSetting?: boolean }) => over.refused === true && (options?.ignoreSetting === true || over.refused)),
    },
  };
}

describe('the not-run notice (FR-002)', () => {
  it('raises one notice naming the item when main revealed it and did not run it', async () => {
    follow.mockResolvedValue({ kind: 'revealed-not-run', path: '/opt/tool' } satisfies LinkFollowOutcome);
    const { deps: d, reportFailure } = deps();
    await followLink({ request: REQUEST, deps: d });
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: 'notRun', path: '/opt/tool' });
    const message = linkFailureMessage(reportFailure.mock.calls[0]![0]);
    expect(message).toContain('tool');
    expect(message).toContain('did not run');
    expect(message).not.toMatch(/\brun it\b|Run now|Open anyway/i);
  });

  it('raises the identical notice for a repeat, so the notice system flashes it instead of stacking another', async () => {
    follow.mockResolvedValue({ kind: 'revealed-not-run', path: '/opt/tool' } satisfies LinkFollowOutcome);
    const { deps: d, reportFailure } = deps();
    await followLink({ request: REQUEST, deps: d });
    await followLink({ request: REQUEST, deps: d });
    const [first, second] = reportFailure.mock.calls.map(([f]) => linkFailureReport(f, { osName: 'linux' }));
    expect(second).toEqual(first);
  });

  it.each(['editor', 'terminal', 'preview'])('shows an in-project executable the editor refuses, from a %s link, and does not hand it to the OS', async () => {
    follow.mockResolvedValue({ kind: 'openInThrong', link: LINK } satisfies LinkFollowOutcome);
    const { deps: d, reportFailure } = deps({ refused: true });
    await followLink({ request: REQUEST, deps: d });
    expect(reveal).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: 'notRun', path: LINK.path });
  });

  it('opens an executable the editor can show as its text', async () => {
    follow.mockResolvedValue({ kind: 'openInThrong', link: LINK } satisfies LinkFollowOutcome);
    const { deps: d, reportFailure, openInEditor } = deps({ refused: false });
    await followLink({ request: REQUEST, deps: d });
    expect(openInEditor).toHaveBeenCalledOnce();
    expect(reveal).not.toHaveBeenCalled();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('reports the file manager’s own failure instead when the reveal fails', async () => {
    follow.mockResolvedValue({ kind: 'openInThrong', link: LINK } satisfies LinkFollowOutcome);
    reveal.mockResolvedValue({ ok: false, reason: 'refused', path: LINK.path });
    const { deps: d, reportFailure } = deps({ refused: true });
    await followLink({ request: REQUEST, deps: d });
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: 'refused', path: LINK.path });
  });
});

describe('the OS default program (FR-001a, FR-001b)', () => {
  it('hands a refused non-executable file over on the implicit route, which main asks about', async () => {
    follow.mockResolvedValue({ kind: 'openInThrong', link: { ...LINK, executable: false } } satisfies LinkFollowOutcome);
    const { deps: d } = deps({ refused: true });
    await followLink({ request: REQUEST, deps: d });
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ route: 'implicit' }));
  });

  it('Open Program, chosen by name, still runs an executable, on the explicit route', async () => {
    const { deps: d } = deps();
    await performLinkTarget({
      target: 'osDefaultProgram',
      link: LINK,
      request: REQUEST,
      deps: { ...d, revealInOsExplorer: reveal, openInOsDefaultProgram: open },
    });
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ route: 'explicit' }));
  });
});
