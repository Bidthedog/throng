/**
 * #923 — a blank editor given a file while its project loads does not hold the project's progress bar.
 *
 * Layer: component — the bar waits on what a real editor reports as its panel's file changes under it.
 */
import { act, cleanup, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { collectPanels, type Panel } from '@throng/core';
import { mountEditor } from './helpers/mount-editor.js';
import { useWorkspace } from '../../src/renderer/state/workspace-store.js';
import { __resetProjectLoads, beginProjectLoad, LOAD_SHOW_DELAY_MS, panelLoaded, useProjectsShowingLoad, waitForPart } from '../../src/renderer/state/project-load-store.js';
import { PanelBody } from '../../src/renderer/workspace/panel-body.js';

const PROJECT = 'proj-editor';
let showing: ReadonlySet<string> = new Set();

/** The panel as the layout holds it now, file and all. */
function Live(): ReactElement | null {
  const { layout } = useWorkspace();
  showing = useProjectsShowingLoad();
  const panel = layout?.tabs.flatMap((t) => collectPanels(t.root) as Panel[]).find((p) => p.id === 'p-ed');
  return panel ? createElement(PanelBody, { panel, tabId: 't1', onDestroy: () => undefined }) : null;
}

afterEach(() => {
  cleanup();
  __resetProjectLoads();
});

it('ends the load once everything else is loaded', async () => {
  beginProjectLoad(PROJECT);
  waitForPart(PROJECT, 'panel:terminal', 'terminal');
  const harness = mountEditor({
    doc: { text: '', version: 1 },
    registerProject: true,
    layoutPanel: { type: 'panel', id: 'p-ed', originProjectId: PROJECT, title: 'Panel 1', kind: 'editor' },
    extras: [createElement(Live, { key: 'live' })],
  });
  await waitFor(() => expect(document.querySelector('.cm-content')).not.toBeNull());
  await waitFor(() => expect(document.querySelector('[data-testid^="editor-skeleton"]')).toBeNull());
  await act(() => new Promise((r) => setTimeout(r, LOAD_SHOW_DELAY_MS + 50)));
  expect(showing.has(PROJECT), 'the load this is about was not under way').toBe(true);

  await act(() => harness.openFile({ text: 'x', version: 2, absPath: 'C:/proj/a.ts' }));
  await waitFor(() => expect(document.querySelector('.cm-content')!.textContent).toBe('x'));
  act(() => panelLoaded('terminal'));
  await waitFor(() => expect(showing.has(PROJECT)).toBe(false));
});
