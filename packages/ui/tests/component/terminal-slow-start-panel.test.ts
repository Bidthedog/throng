import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Panel } from '@throng/core';
import { mountEditor, type EditorHarness } from './helpers/mount-editor.js';
import { TerminalPanel } from '../../src/renderer/terminal/terminal-panel.js';

/**
 * The terminal's two non-failure notices, drawn through the shared panel banner (#779).
 *
 * 008 FR-005 / SC-006 (moved down from terminal-slow-start.e2e.ts): a terminal whose attach outlived its
 * budget shows a non-fatal "still starting" state with a retry; it does not present a hard error or an
 * exit, and the retry re-runs the attach and clears the state. 029 FR-005b: a terminal that started at the
 * project root because its remembered folder is gone says so, names the folder, and can be dismissed.
 *
 * #779 moves both onto `PanelFailureBanner` in its `info` and `warning` tones: a row at the top of the
 * terminal's column that pushes the xterm host down. They used to float over the terminal's top-right
 * corner and hide its output.
 *
 * Layer: component — what the panel renders for `onStillStarting` and `onAttached(cwdFallback)` is
 * `TerminalPanel`'s own state; the real panel in jsdom with `useTerminal` stubbed (so the test calls the
 * callbacks the hook would) shows it, and the real stylesheets injected into jsdom show the layout rules
 * that apply to it. The hook's reading of the attach answer is terminal-slow-start-attach.test.ts.
 */

const ROOT = 'C:/proj';

type Opts = { attempt?: number; onStillStarting: () => void; onAttached: (cwdFallback?: string) => void };
const captured = vi.hoisted(() => ({ opts: null as null | Opts }));

vi.mock('../../src/renderer/terminal/use-terminal.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTerminal: (opts: Opts) => {
    captured.opts = opts;
  },
}));

vi.mock('../../src/renderer/terminal/use-terminal-reconnect.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTerminalReconnect: () => {},
}));

let harness: EditorHarness | undefined;
const PANEL_ID = 'p-term-slow';

// The terminal column's rules and the shared banner's, so `getComputedStyle` reads what the app draws.
const SHEETS = [
  'packages/ui/src/renderer/terminal/terminal.css',
  'packages/ui/src/renderer/common/panel-failure-banner.css',
];
const sheets: HTMLStyleElement[] = [];

beforeAll(() => {
  for (const file of SHEETS) {
    const sheet = document.createElement('style');
    sheet.textContent = readFileSync(resolve(process.cwd(), file), 'utf8');
    document.head.appendChild(sheet);
    sheets.push(sheet);
  }
});

afterAll(() => {
  for (const sheet of sheets) sheet.remove();
});

beforeEach(() => {
  captured.opts = null;
});

afterEach(() => {
  harness?.unmount();
  harness = undefined;
  Reflect.deleteProperty(window, 'throng');
  document.body.replaceChildren();
});

async function mountPanel(): Promise<void> {
  const panel = {
    type: 'panel',
    id: PANEL_ID,
    originProjectId: 'proj-editor',
    title: 'Terminal',
    kind: 'terminal',
    config: { flavourId: 'cmd' },
  } as unknown as Panel;
  harness = mountEditor({
    doc: { text: 'unrelated\n', version: 1, absPath: `${ROOT}/notes.txt` },
    projectRoot: ROOT,
    registerProject: true,
    throng: { terminal: {} },
    extras: [createElement(TerminalPanel, { key: 'term', panel, tabId: 't1', projectRoot: ROOT })],
  });
  await waitFor(() => expect(captured.opts, 'the TerminalPanel rendered').not.toBeNull());
}

const q = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/**
 * The banner sits IN the terminal's column, ahead of the xterm host: a sibling of the host inside
 * `.terminal-panel-wrap`, ordered first, in normal flow. The host is the element the panel's ResizeObserver
 * watches (use-terminal.ts), and it flexes to the space left, so a banner arriving or leaving resizes it and
 * the observer re-fits the grid.
 */
function expectInColumnAboveTerminal(banner: HTMLElement): void {
  const host = q(`terminal-${PANEL_ID}`)!;
  expect(banner.parentElement, 'a row of the terminal column').toBe(host.parentElement);
  expect(banner.parentElement?.classList.contains('terminal-panel-wrap')).toBe(true);
  const style = window.getComputedStyle(banner);
  expect(style.position, 'not floated over the terminal').not.toBe('absolute');
  expect(style.order, 'drawn first in the column').toBe('-1');
  const hostStyle = window.getComputedStyle(host);
  expect(hostStyle.flexGrow, 'the xterm host takes the space left').toBe('1');
  expect(hostStyle.minHeight, 'and may shrink below its content').toBe('0px');
}

describe('008 FR-005 — a terminal still starting past the attach budget', () => {
  it('shows the "still starting" state with a retry, no exit or type form; retry re-attaches and clears it', async () => {
    await mountPanel();
    const firstAttempt = captured.opts!.attempt ?? 0;
    expect(q(`terminal-starting-${PANEL_ID}`), 'nothing is shown before the overrun').toBeNull();

    act(() => captured.opts!.onStillStarting());
    const banner = q(`terminal-starting-${PANEL_ID}`);
    expect(banner, 'the non-fatal state appears').not.toBeNull();
    expect(banner!.classList.contains('panel-failure'), 'drawn by the shared banner').toBe(true);
    expect(banner!.classList.contains('panel-failure--info'), 'in the info tone, not as a failure').toBe(true);
    expect(banner).toHaveTextContent('Terminal is still starting…');
    expectInColumnAboveTerminal(banner!);
    expect(q(`panel-failure-${PANEL_ID}`), 'not the start-failure banner').toBeNull();
    expect(q(`panel-type-form-${PANEL_ID}`), 'the panel did not revert to the type form').toBeNull();
    expect(q(`panel-exit-${PANEL_ID}`), 'no hard exit error').toBeNull();

    fireEvent.click(within(banner!).getByRole('button', { name: 'Try again', exact: true }));
    expect(captured.opts!.attempt, 'retry bumps the attempt, which re-runs the attach').toBe(firstAttempt + 1);
    expect(q(`terminal-starting-${PANEL_ID}`), 'the state clears').toBeNull();

    act(() => captured.opts!.onAttached());
    expect(q(`terminal-starting-${PANEL_ID}`), 'and stays clear once the session attaches').toBeNull();
  });
});

describe('029 FR-005b — a terminal that fell back to the project root', () => {
  it('names the vanished folder in a dismissable warning banner above the terminal', async () => {
    await mountPanel();
    act(() => captured.opts!.onAttached(`${ROOT}/src/Deep`));

    const banner = q(`terminal-cwd-fallback-${PANEL_ID}`);
    expect(banner, 'the fallback is reported').not.toBeNull();
    expect(banner!.classList.contains('panel-failure'), 'drawn by the shared banner').toBe(true);
    expect(banner!.classList.contains('panel-failure--warning'), 'in the warning tone, not as a failure').toBe(true);
    expect(banner).toHaveTextContent('Started in the project root — "Deep" no longer exists.');
    expectInColumnAboveTerminal(banner!);
    expect(q(`panel-failure-${PANEL_ID}`), 'not the start-failure banner').toBeNull();

    fireEvent.click(within(banner!).getByRole('button', { name: 'Dismiss', exact: true }));
    expect(q(`terminal-cwd-fallback-${PANEL_ID}`), 'dismissed').toBeNull();
  });
});
