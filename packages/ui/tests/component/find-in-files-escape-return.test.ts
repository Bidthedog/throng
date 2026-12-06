/**
 * 083 FR-018, Phase 2a — Escape in Find in Files' inputs takes the caret back to the panel the user opened it from.
 *
 * Find in Files is a panel, and opening it makes it the active panel, so `focus.workspace` lands in Find in Files
 * itself. The way back is therefore Find in Files' own: `openFindInFiles` records the panel that was active before
 * it, and Escape in the search or replacement input asks the registered returner to go there.
 *
 * The returner is registered by `FindInFilesChrome`, which holds the workspace store; a spy stands in for it here,
 * the same seam `registerResultOpener` gives the result rows.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, type AppSettings, type Panel, type WorkspaceLayout } from '@throng/core';
import { __resetFindInFilesState } from '../../src/renderer/find-in-files/find-in-files-store.js';
import { openFindInFiles, type FindInFilesWorkspace } from '../../src/renderer/find-in-files/open-find-in-files.js';
import { __resetLastActiveFindInFiles } from '../../src/renderer/find-in-files/last-active-find-in-files.js';
import {
  __resetFindInFilesOrigins,
  openFindInFilesFromControl,
  registerFindInFilesReturner,
} from '../../src/renderer/find-in-files/find-in-files-origin.js';
import {
  PANEL_ID,
  PROJECT_ID,
  PROJECT_ROOT,
  findInFilesPanel,
  installFileSearchStub,
  removeFileSearchStub,
  renderFindInFilesPanel,
} from './helpers/find-in-files.js';

const config = vi.hoisted(() => ({ settings: null as unknown as AppSettings }));

vi.mock('../../src/renderer/config/config-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/renderer/config/config-store.js')>();
  return { ...actual, useAppSettings: () => config.settings };
});

const EDITOR_ID = 'ed-1';
const TAB_ID = 'tab-1';

function editorPanel(): Panel {
  return { type: 'panel', id: EDITOR_ID, originProjectId: PROJECT_ID, title: 'Panel 1', kind: 'editor' };
}

function layout(activePanelId: string): WorkspaceLayout {
  return {
    projectId: PROJECT_ID,
    schemaVersion: 3,
    tabs: [
      {
        id: TAB_ID,
        title: 'Tab 1',
        activePanelId,
        root: { type: 'split', orientation: 'row', children: [editorPanel(), findInFilesPanel()], sizes: [0.5, 0.5] },
      },
    ],
    activeTabId: TAB_ID,
  };
}

function open(activePanelId: string, replace = false): void {
  const ws: FindInFilesWorkspace = {
    layout: layout(activePanelId),
    addPanel: vi.fn(() => 'unused'),
    setPanelType: vi.fn(),
    setActivePanel: vi.fn(),
  };
  act(() => {
    openFindInFiles({
      ws,
      projectId: PROJECT_ID,
      projectRoot: PROJECT_ROOT,
      openTarget: 'lastActive',
      grouping: 'file',
      route: 'chord',
      replace,
    });
  });
}

const term = (): HTMLElement => screen.getByTestId(`fif-term-${PANEL_ID}`);
const replacement = (): HTMLElement => screen.getByTestId(`fif-replacement-${PANEL_ID}`);

let returner: ReturnType<typeof vi.fn<(tabId: string, panelId: string) => boolean>>;

beforeEach(() => {
  config.settings = DEFAULT_APP_SETTINGS;
  __resetFindInFilesState();
  __resetLastActiveFindInFiles();
  __resetFindInFilesOrigins();
  installFileSearchStub();
  returner = vi.fn<(tabId: string, panelId: string) => boolean>(() => true);
  registerFindInFilesReturner(returner);
});

afterEach(() => {
  registerFindInFilesReturner(null);
  __resetFindInFilesState();
  __resetLastActiveFindInFiles();
  __resetFindInFilesOrigins();
  removeFileSearchStub();
  vi.restoreAllMocks();
});

describe('Escape returns to the panel Find in Files was opened from (083 FR-018)', () => {
  it('from the search input', () => {
    renderFindInFilesPanel();
    open(EDITOR_ID);

    fireEvent.keyDown(term(), { key: 'Escape' });

    expect(returner).toHaveBeenCalledWith(TAB_ID, EDITOR_ID);
  });

  it('from the replacement input', () => {
    renderFindInFilesPanel();
    open(EDITOR_ID, true);

    fireEvent.keyDown(replacement(), { key: 'Escape' });

    expect(returner).toHaveBeenCalledWith(TAB_ID, EDITOR_ID);
  });

  it('keeps the first origin when the chord is pressed again from inside Find in Files', () => {
    renderFindInFilesPanel();
    open(EDITOR_ID);
    open(PANEL_ID);

    fireEvent.keyDown(term(), { key: 'Escape' });

    expect(returner).toHaveBeenCalledWith(TAB_ID, EDITOR_ID);
  });

  it('does nothing for a panel with no recorded origin', () => {
    renderFindInFilesPanel();

    const event = fireEvent.keyDown(term(), { key: 'Escape' });

    expect(returner).not.toHaveBeenCalled();
    expect(event).toBe(true); // not prevented: the key is left to whoever else wants it
  });

  it('leaves Escape with a modifier alone', () => {
    renderFindInFilesPanel();
    open(EDITOR_ID);

    fireEvent.keyDown(term(), { key: 'Escape', shiftKey: true });

    expect(returner).not.toHaveBeenCalled();
  });

  // From the File Explorer toolbar by keyboard: Escape gives focus straight back to the button, not to the panel that
  // was active, nor the File Explorer's list.
  it('returns to the control it was opened with from the keyboard', () => {
    renderFindInFilesPanel();
    const button = document.createElement('button');
    document.body.append(button);
    openFindInFilesFromControl(button, () => open(EDITOR_ID));

    fireEvent.keyDown(term(), { key: 'Escape' });

    expect(document.activeElement).toBe(button);
    expect(returner).not.toHaveBeenCalled();
    button.remove();
  });
});
