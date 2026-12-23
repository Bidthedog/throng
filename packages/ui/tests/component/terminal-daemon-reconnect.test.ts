/**
 * #860 — a terminal shown while the daemon cannot be reached is refused at once and shows its start failure. Once the
 * daemon answers it is attached again by itself; and a terminal whose shell ends while the link is still red goes back
 * to the type form, because its exit is told only once.
 *
 * Layer: component — the panel's own state over a stubbed terminal hook and a pushed link.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FailureCause, Panel } from '@throng/core';
import { resetDaemonLinkForTests, setDaemonLinkForTests } from '../../src/renderer/common/daemon-link.js';
import { TerminalPanel } from '../../src/renderer/terminal/terminal-panel.js';
import { mountEditor, type EditorHarness } from './helpers/mount-editor.js';

const captured = vi.hoisted(() => ({
  opts: null as null | { attempt?: number; onError: (message: string, cause?: FailureCause) => void },
}));
vi.mock('../../src/renderer/terminal/use-terminal.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTerminal: (opts: NonNullable<typeof captured.opts>) => {
    captured.opts = opts;
  },
}));

const ID = 'p-reconnect-term';
let harness: EditorHarness | undefined;

beforeEach(() => {
  resetDaemonLinkForTests();
  captured.opts = null;
});
afterEach(() => {
  harness?.unmount();
  harness = undefined;
  Reflect.deleteProperty(window, 'throng');
  document.body.replaceChildren();
});

async function failWith(cause: FailureCause): Promise<number> {
  const panel = { type: 'panel', id: ID, originProjectId: 'proj-editor', title: 'Terminal', kind: 'terminal', config: { flavourId: 'sh' } } as unknown as Panel;
  harness = mountEditor({
    doc: { text: 'unrelated\n', version: 1, absPath: '/proj/notes.txt' },
    projectRoot: '/proj',
    registerProject: true,
    throng: { terminal: {} },
    extras: [createElement(TerminalPanel, { key: 'term', panel, tabId: 't1', projectRoot: '/proj' })],
  });
  await waitFor(() => expect(captured.opts).not.toBeNull());
  act(() => setDaemonLinkForTests({ link: 'unreachable', hung: true }));
  act(() => captured.opts!.onError(cause.raw, cause));
  await screen.findByTestId(`panel-failure-${ID}`);
  return captured.opts!.attempt ?? 0;
}

describe('a terminal shown while the daemon cannot be reached', () => {
  it('is attached again once the daemon answers', async () => {
    const before = await failWith({ kind: 'daemon-stopped', subject: 'throng', raw: 'daemon-unreachable' });
    act(() => setDaemonLinkForTests({ link: 'connected', hung: false }));
    await waitFor(() => expect(captured.opts!.attempt).toBe(before + 1));
  });

  it('is left alone when something else stopped it', async () => {
    const before = await failWith({ kind: 'permission-denied', subject: 'the folder', raw: 'EACCES' });
    act(() => setDaemonLinkForTests({ link: 'connected', hung: false }));
    expect(captured.opts!.attempt ?? 0).toBe(before);
  });
});
