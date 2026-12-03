/**
 * 067 T034 (FR-015, FR-019, FR-021) — Open in OS Default Program on the File Explorer menu.
 *
 * It sits in the Open In submenu's OS section for one selected FILE (whether or not throng can preview
 * it), is absent on a folder and on a multi-selection, and is absent when the preference is off.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { createElement, createRef, type ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TreeApi } from 'react-arborist';
import type { LinkActionOutcome, LinkResolutionRequest } from '@throng/core';
import {
  DEFAULT_LISTING,
  fakeDaemon,
  fakeFileClipboard,
  fakeFiles,
  fakeTransfer,
  installResizeObserver,
  standardHost,
  uninstallResizeObserver,
} from './helpers/explorer-harness.js';
import {
  useExplorerData,
  type ExplorerApi,
  type TreeNodeData,
} from '../../src/renderer/explorer/use-explorer-data.js';
import { buildContextMenuItems, type ContextMenuOps } from '../../src/renderer/explorer/context-menu-items.js';
import type { MenuAction } from '../../src/renderer/workspace/context-menu.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { useOpenInOs } from '../../src/renderer/links/use-open-in-os.js';
import { linkFailureMessage, type LinkFailure } from '../../src/renderer/links/link-actions.js';

const LABEL = 'Open in OS Default Program';

function ops(open = vi.fn()): ContextMenuOps {
  const noop = vi.fn();
  return {
    beginRename: noop,
    cut: noop,
    copy: noop,
    paste: noop,
    remove: noop,
    reveal: noop,
    hide: noop,
    newFolder: noop,
    newFile: noop,
    undoFileOp: noop,
    redoFileOp: noop,
    expandChildren: noop,
    collapseChildren: noop,
    findInFiles: noop,
    openInDefaultProgram: open,
  };
}

function build(over: {
  kind: 'file' | 'folder';
  relPath?: string;
  selected?: string[];
  show?: boolean;
  open?: ReturnType<typeof vi.fn>;
}): MenuAction[] {
  const relPath = over.relPath ?? (over.kind === 'file' ? 'a.txt' : 'Docs');
  return buildContextMenuItems({
    node: { relPath, kind: over.kind },
    selectedRelPaths: over.selected ?? [relPath],
    clipboard: null,
    ops: ops(over.open),
    showOpenInDefaultProgram: over.show ?? true,
    projectRoot: 'C:/projects/demo',
  });
}

const openInSubmenu = (items: MenuAction[]): MenuAction[] =>
  items.find((i) => i.label === 'Open In')!.submenu!;

describe('Open in OS Default Program on the explorer menu (067 US2)', () => {
  it('is in the Open In OS section for a single file, right after OS File Explorer, and opens that file', () => {
    const open = vi.fn();
    const sub = openInSubmenu(build({ kind: 'file', open }));
    const labels = sub.map((i) => i.label);
    expect(labels.indexOf(LABEL)).toBe(labels.indexOf('OS File Explorer') + 1);
    const item = sub.find((i) => i.label === LABEL)!;
    expect(item.group).toBe('os');
    expect(item.section).toBe('navigate');
    item.onClick?.();
    expect(open).toHaveBeenCalledWith('a.txt');
  });

  it('is absent on a folder', () => {
    expect(openInSubmenu(build({ kind: 'folder' })).map((i) => i.label)).not.toContain(LABEL);
  });

  it('is absent on a multi-selection', () => {
    const sub = openInSubmenu(build({ kind: 'file', selected: ['a.txt', 'b.txt'] }));
    expect(sub.map((i) => i.label)).not.toContain(LABEL);
  });

  it('is offered for the right-clicked file when the selection is elsewhere', () => {
    const sub = openInSubmenu(build({ kind: 'file', selected: ['b.txt', 'c.txt'] }));
    expect(sub.map((i) => i.label)).toContain(LABEL);
  });

  it('is absent when the setting is off', () => {
    expect(openInSubmenu(build({ kind: 'file', show: false })).map((i) => i.label)).not.toContain(LABEL);
  });
});

/**
 * #792: the menu item takes the double-click's route. It sends one `throng:links:open` request for the exact path
 * on the explicit route (082 FR-001a), and a refusal raises the double-click's notice (`useOpenInOs`).
 */
describe('Open in OS Default Program sends the double-click request (#792)', () => {
  beforeAll(installResizeObserver);
  afterAll(uninstallResizeObserver);
  afterEach(() => Reflect.deleteProperty(window, 'throng'));

  // Made-up names: `. ` in the file name (#789) and ` & ` in the folder.
  const REL = 'Smith & Jones/A. B. Person - CV (x).docx';
  const ABS = `C:/projects/demo/${REL}`;

  async function mount(outcome: LinkActionOutcome) {
    const files = fakeFiles(DEFAULT_LISTING());
    const daemon = fakeDaemon();
    const open = vi.fn<(request: LinkResolutionRequest) => Promise<LinkActionOutcome>>(() => Promise.resolve(outcome));
    Reflect.set(window, 'throng', {
      osName: 'windows',
      files: files.files,
      fileClipboard: fakeFileClipboard().api,
      transfer: fakeTransfer().api,
      links: { open },
    });
    const holder: { api?: ExplorerApi; doubleClick?: ReturnType<typeof useOpenInOs> } = {};
    const treeRef = createRef<TreeApi<TreeNodeData>>();
    function Probe(): ReactElement | null {
      holder.api = useExplorerData('C:/projects/demo', 'project-a', treeRef, 'demo', []);
      holder.doubleClick = useOpenInOs();
      return null;
    }
    render(
      createElement(
        ProjectsProvider,
        { client: daemon.services.projects },
        standardHost({ services: daemon.services, children: createElement(Probe) }),
      ),
    );
    await waitFor(() => expect(holder.api?.ready).toBe(true));
    return { holder, open };
  }

  it('asks main to open the exact path on the explicit route, for this project', async () => {
    const { holder, open } = await mount({ ok: true });
    act(() => holder.api!.openInDefaultProgram(REL));
    await waitFor(() => expect(open).toHaveBeenCalledOnce());
    expect(open.mock.calls[0]![0]).toMatchObject({
      text: ABS,
      kind: 'exactPath',
      route: 'explicit',
      originProjectId: 'project-a',
    });
    expect(screen.queryByText(/could not be opened/)).toBeNull();
  });

  it('raises the notice a double-click raises when the OS refuses the file', async () => {
    const refused: LinkFailure = { ok: false, reason: 'refused', path: ABS, osReason: 'No program is set for this file type.' };
    const message = linkFailureMessage(refused);
    const { holder, open } = await mount(refused);
    await act(() => holder.doubleClick!(ABS, 'project-a'));
    expect(await screen.findAllByText(message, { exact: false })).toHaveLength(1);
    // The same condition from the menu is the same notice, so it flashes rather than stacking a second.
    act(() => holder.api!.openInDefaultProgram(REL));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText(message, { exact: false })).toHaveLength(1);
    expect(holder.api!.error).toBeNull();
  });
});

