/**
 * The "Open In" target label in the File Explorer's file menu (006 FR-098/FR-082).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/editor-file-deleted.e2e.ts:40`
 * — `test('the Open-In target is labelled "Last Active Editor (<Panel name>)" (FR-098)')` (034 FR-045).
 *
 * ══ ANTI-VACUITY CONTROL (mandatory, 034) ══
 *
 * Delete the `globalThis.ResizeObserver = ImmediateResizeObserver` assignment in `beforeAll`.
 * `FileTree` gates `<Tree>` behind `useSize` and jsdom implements no `ResizeObserver` at all, so the
 * gate stays false and the tree NEVER mounts. **All THREE tests in this file fail**, each at
 * `await screen.findByRole('tree')` with "Unable to find role=tree". Nothing here can pass on an
 * empty DOM.
 *
 * ══ WHY THIS COMES DOWN FROM E2E ══
 *
 * The E2E launched Electron, started a daemon, made a real temp folder with a real `note.txt`,
 * created a real project, turned a panel into a real CodeMirror editor and renamed it through the
 * real inline rename — in order to read ONE STRING off a menu item. That string is composed in
 * `editor/open-in-targets.ts`, in `describeOpenInTargets`:
 *
 *     label: lastActiveEditorTitle ? `Last Active Editor (${lastActiveEditorTitle})` : 'Last Active Editor'
 *
 * It used to be composed inline in `file-tree.tsx`, and these comments used to cite it by LINE
 * NUMBER. 043 FR-087 moved it into a shared module so the Find in Files result menu could draw the
 * same three targets, and every one of those line citations went stale silently — nothing failed,
 * they simply began pointing at unrelated code. They are cited by module and function name now.
 *
 * composed from the layout the workspace store holds and the panel id the `last-active-editor`
 * module store holds. Neither is a filesystem fact, a watcher fact or a rendering fact, so none of
 * that apparatus was buying anything.
 *
 * ══ WHAT THIS ASSERTS THAT THE E2E DID NOT ══
 *
 * The E2E had exactly ONE panel in the tab, so `Last Active Editor (Scratch)` would have been drawn
 * identically by an implementation that named the tab's *active* panel, or its *first* panel, or any
 * panel at all. Two of the three tests below close that hole:
 *
 *   - the FALLBACK: with nothing in the last-active-editor store the label is the bare
 *     `Last Active Editor`, which proves the parenthetical is composed rather than constant;
 *   - the DISAMBIGUATION: two panels in one tab, with `activePanelId` deliberately pointing at the
 *     panel the store does NOT name, so an implementation reading the tab's active panel names the
 *     wrong one and reddens.
 *
 * ══ WHAT DID NOT MOVE ══
 *
 * Nothing else from that E2E file. The deletion-under-a-live-watcher test and the restart-recovery
 * test both stay: they need a real filesystem watcher and a real abnormal exit respectively.
 *
 * ══ CONTEXTS ══
 *
 * Modelled on `file-tree.test.ts`, which established that `FileTree` mounts in jsdom and that
 * `ContextMenuProvider` drives a real menu there (`file-tree.test.ts:509`). The one thing that file
 * does NOT do is give the workspace store a layout — it mounts with `activeProjectId: null` because
 * nothing under test read `ws.layout`. This test is entirely about `ws.layout`, so it passes a real
 * project id and answers `workspace.load` from the fake bridge with a layout built by core's own
 * `createDefaultLayout` / `addPanel` / `retitlePanel`. No production change was needed:
 * `WorkspaceProvider` is exported and takes its client as a prop.
 *
 * `restored: true` is returned deliberately — `workspace-store.tsx:261` schedules a SAVE when a
 * layout comes back unrestored, and a save is an RPC this test has no reason to answer.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addPanel,
  addTab,
  createDefaultLayout,
  retitlePanel,
  renameTab,
  type WorkspaceLayout,
} from '@throng/core';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { FileTree } from '../../src/renderer/explorer/file-tree.js';
import {
  forgetEditor,
  setLastActiveEditor,
} from '../../src/renderer/editor/last-active-editor.js';
// 035 T055 — the Open In target is disabled by what the TARGET PANEL already holds, which lives here.
import {
  removeEditorState,
  setEditorState,
} from '../../src/renderer/editor/editor-state.js';
import type { FileTreeEntry } from '../../src/renderer/global.js';
import { registerFileInNewTab } from '../../src/renderer/workspace/file-in-new-tab.js';

/* ────────────────────────────────────────────────────────────────────────── *
 * The stubbed viewport — the load-bearing global (see the control above)
 * ────────────────────────────────────────────────────────────────────────── */

class ImmediateResizeObserver implements ResizeObserver {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe(target: Element): void {
    const contentRect = {
      width: 320,
      height: 600,
      top: 0,
      left: 0,
      right: 320,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } satisfies DOMRectReadOnly;
    this.cb([{ target, contentRect } as ResizeObserverEntry], this);
  }
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(() => {
  globalThis.ResizeObserver = ImmediateResizeObserver;
});
afterAll(() => {
  Reflect.deleteProperty(globalThis, 'ResizeObserver');
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The fake project
 * ────────────────────────────────────────────────────────────────────────── */

const ROOT_FOLDER = 'C:/projects/demo';
const PROJECT_ID = 'proj-open-in';
const TAB_ID = 't1';

const entry = (name: string, kind: 'file' | 'folder'): FileTreeEntry => ({
  name,
  kind,
  isSymlink: false,
  hasChildren: kind === 'folder',
});

/** One file is all this needs: the menu under test is a FILE's menu (`onContextMenu` in `file-tree.tsx`). */
const LISTING: Record<string, FileTreeEntry[]> = {
  // #719 — `report.pdf` and `blob.dat` are the binary files of the last block.
  '': [entry('note.txt', 'file'), entry('report.pdf', 'file'), entry('blob.dat', 'file')],
};

/* ────────────────────────────────────────────────────────────────────────── *
 * Layouts
 * ────────────────────────────────────────────────────────────────────────── */

/** One tab, one panel with a chosen title (048: panels are no longer renamable, so the title is set by the layout itself). */
function oneNamedPanel(title: string): WorkspaceLayout {
  return retitlePanel(createDefaultLayout(PROJECT_ID, { tab: TAB_ID, panel: 'p1' }), 'p1', title);
}

/**
 * Two panels in one tab, with `activePanelId` LEFT ON `p1`.
 *
 * That mismatch is the whole point: the label must name the panel the last-active-editor store
 * holds, and this layout makes "the tab's active panel" and "the last active editor" two different
 * panels, so the two rules can no longer produce the same string.
 */
function twoNamedPanels(first: string, second: string): WorkspaceLayout {
  let layout = createDefaultLayout(PROJECT_ID, { tab: TAB_ID, panel: 'p1' });
  layout = addPanel(layout, TAB_ID, 'p2');
  layout = retitlePanel(layout, 'p1', first);
  layout = retitlePanel(layout, 'p2', second);
  return layout;
}

/* ────────────────────────────────────────────────────────────────────────── *
 * Mounting
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * A fake daemon at the BRIDGE, as `file-tree.test.ts` and `project-settings-dialog.test.ts` do:
 * the state clients are classes with private fields, so a structural stub is not assignable to
 * them, but their one dependency `ThrongBridge` is an interface with a single method.
 *
 * Anything unexpected is REJECTED by name rather than answered with undefined, so an RPC nobody
 * planned for reads as a message instead of as a destructure three frames away.
 */
function fakeServices(layout: WorkspaceLayout): { services: Services; loads: string[] } {
  const loads: string[] = [];
  const bridge: ThrongBridge = {
    invoke<TResult>(method: string, params?: unknown): Promise<TResult> {
      switch (method) {
        case 'workspace.load':
          loads.push((params as { projectId: string }).projectId);
          return Promise.resolve({ layout, restored: true } as TResult);
        case 'document.pruneMissing':
          return Promise.resolve({ pruned: 0 } as TResult);
        case 'fileopUndo.get':
          return Promise.resolve({ stackJson: null } as TResult);
        default:
          return Promise.reject(new Error(`unexpected RPC from the file tree: ${method}`));
      }
    },
  };
  return {
    services: {
      bridge,
      projects: new ProjectsClient(bridge),
      workspace: new WorkspaceClient(bridge),
      subWorkspaces: new SubWorkspacesClient(bridge),
      documents: new DocumentClient(bridge),
      fileOpUndo: new FileOpUndoClient(bridge),
      panelNames: new PanelNameClient(bridge),
    },
    loads,
  };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'throng');
  // The last-active-editor store is a plain module Map (`last-active-editor.ts:7`) and therefore
  // shared by every test in the process. Left behind, it would make the FALLBACK test below pass or
  // fail depending on which test ran before it.
  forgetEditor('p1');
  forgetEditor('p2');
});

async function mount(layout: WorkspaceLayout) {
  const user = userEvent.setup({ delay: null });
  const { services, loads } = fakeServices(layout);

  // `FileTree` reaches the preload bridge exclusively through optional chaining, so only what it
  // actually calls needs to exist. `editor.isOpen` is awaited in `onContextMenu` and handed to
  // `readOpenInFacts` as `alreadyOpen`, which decides whether the Open In targets are disabled;
  // false keeps every target enabled.
  Reflect.set(window, 'throng', {
    files: {
      setRoot: vi.fn(),
      list: vi.fn((relDir: string) => {
        const entries = LISTING[relDir];
        return Promise.resolve(
          entries ? { entries } : { error: `no such folder: ${relDir}`, cause: null },
        );
      }),
      onChange: vi.fn(() => () => {}),
      onWatchFailed: vi.fn(() => () => {}),
    },
    editor: { isOpen: () => Promise.resolve(false) },
  });

  const subject = createElement(FileTree, {
    rootFolder: ROOT_FOLDER,
    projectId: PROJECT_ID,
    hiddenPaths: [],
    onHide: vi.fn(),
  });

  const wrap = (children: ReactNode): ReactElement =>
    createElement(
      ServicesProvider,
      { services },
      createElement(
        WorkspaceProvider,
        { client: services.workspace, activeProjectId: PROJECT_ID },
        createElement(
          NotificationProvider,
          null,
          createElement(ConfirmProvider, null, createElement(ContextMenuProvider, null, children)),
        ),
      ),
    );

  render(wrap(subject));

  const tree = await screen.findByRole('tree');
  // The menu is built ONCE, at right-click, from `ws.layout` — so a right-click issued before the
  // load resolves would build a menu with no Open In group at all. Waiting for the load here is
  // what makes the failure below "the label is wrong" rather than "the menu was early".
  await waitFor(() => expect(loads).toEqual([PROJECT_ID]));
  return { user, tree };
}

/** Right-click the file row and open the Open In flyout. Returns the flyout. */
async function openInFlyout(
  user: ReturnType<typeof userEvent.setup>,
  tree: HTMLElement,
): Promise<HTMLElement> {
  await user.pointer({ keys: '[MouseRight]', target: within(tree).getByText('note.txt') });
  await user.click(await screen.findByTestId('menu-item-Open In'));
  return screen.findByTestId('submenu-Open In');
}

/* ────────────────────────────────────────────────────────────────────────── *
 * The label
 * ────────────────────────────────────────────────────────────────────────── */

describe('the Open In target names the tab’s last active editor (FR-098)', () => {
  // DELETED (pass 2): 'draws "Last Active Editor (<panel name>)" for the panel the store holds' — the
  // STORE’s-panel test below asserts "(Right)" present and "(Left)" absent, so the parenthetical is composed.

  it('drops the parenthetical entirely when the tab has no last active editor', async () => {
    // Nothing is registered for this tab, so `getLastActiveEditor` returns undefined and there is no
    // panel to name. Without this test a hard-coded "Last Active Editor (Scratch)" would pass the
    // one above, which is precisely the shape the single-panel E2E could not rule out.
    const { user, tree } = await mount(oneNamedPanel('Scratch'));

    const flyout = await openInFlyout(user, tree);

    expect(within(flyout).getByTestId('menu-item-Last Active Editor')).toBeVisible();
    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Scratch)')).toBeNull();
  });

  // MT-11 walk-through (2026-11-21): "Last Active Editor (Blank Panel 4)" for an editor whose header read "people".
  // The name is the one its header shows (048 FR-032), never the stored fallback title.
  it('names the editor as its header does, not by its stored fallback title', async () => {
    setLastActiveEditor(TAB_ID, 'p1');
    setEditorState('p1', { filePath: 'C:/projects/demo/other.txt' });
    const layout = oneNamedPanel('Blank Panel 4');
    const tab = layout.tabs[0]!;
    const asEditor = { ...layout, tabs: [{ ...tab, root: { ...(tab.root as object), kind: 'editor' } as typeof tab.root }] };
    const { user, tree } = await mount(asEditor);

    const flyout = await openInFlyout(user, tree);

    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Blank Panel 4)')).toBeNull();
    expect(within(flyout).getByTestId('menu-item-Last Active Editor (other)')).toBeVisible();
  });

  it('names the STORE’s panel, not the tab’s active one, when the two differ', async () => {
    /*
     * `activePanelId` stays on `p1` (createDefaultLayout sets it and addPanel does not move it)
     * while the last-active-editor store points at `p2`. An implementation that read the tab's
     * active panel — an entirely plausible simplification, and one the E2E's single-panel tab could
     * never have distinguished — draws "(Left)" here.
     */
    setLastActiveEditor(TAB_ID, 'p2');
    const { user, tree } = await mount(twoNamedPanels('Left', 'Right'));

    const flyout = await openInFlyout(user, tree);

    expect(within(flyout).getByTestId('menu-item-Last Active Editor (Right)')).toBeVisible();
    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Left)')).toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * One buffer per file, enforced on the menu
 * (FR-011a/FR-072 — migrated from editor-feedback.e2e.ts:116, 035 T055)
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * ══ WHY THE ITEM IS DISABLED RATHER THAN ABSENT ══
 *
 * throng keeps ONE buffer per file, app-wide. "New Editor" would make a second, so it is refused
 * once the file is open — but it stays on the menu, greyed, because a row that vanishes teaches
 * nobody why. The user who wants a second view of a file needs to learn that the answer is no, not
 * that the command was never there.
 *
 * ══ WHAT MOVED, AND WHAT DID NOT ══
 *
 * The E2E asserted three things: the item is enabled while the file is closed, clicking it opens a
 * second editor panel holding the file, and re-opening the menu afterwards shows it disabled.
 *
 * The first and third are the RULE — `disabled: alreadyOpen || !activeTabId` in `file-tree.tsx`,
 * where `alreadyOpen` comes from `editor.isOpen` over the bridge. This harness already stubs that
 * bridge, so both states are reachable by answering it differently; the E2E reached the second state
 * by really opening a file in a real editor panel.
 *
 * The middle claim stays end-to-end: that clicking actually produces a second editor panel hosting
 * the file is the editor's, not the menu's.
 */
describe('New Editor is refused once the file is open (FR-011a)', () => {
  /** The same mount, with `editor.isOpen` answering as the caller chooses. */
  async function mountWithOpenState(alreadyOpen: boolean) {
    const mounted = await mount(oneNamedPanel('Scratch'));
    // Re-point only `editor.isOpen`; everything else the tree reaches stays as `mount` left it.
    const bridge = Reflect.get(window, 'throng') as { editor: { isOpen: () => Promise<boolean> } };
    bridge.editor.isOpen = () => Promise.resolve(alreadyOpen);
    return mounted;
  }

  const isDisabled = (el: HTMLElement): boolean =>
    el.className.includes('context-menu__item--disabled') ||
    el.getAttribute('aria-disabled') === 'true';

  // DELETED (pass 2): "is offered, and ENABLED, while the file is not open anywhere" — the
  // 'is ENABLED while that editor holds something else' test below now also asserts New Editor enabled.

  /*
   * 060 FR-045 (supersedes the disabled New Editor row 006 FR-072 / FR-011a drew for an open file):
   * once the file is open anywhere, New Editor and Last Active Editor give way to ONE live Current
   * Editor row — the one place the file can go.
   */
  it('gives way, with Last Active Editor, to one live Current Editor row once the file is open', async () => {
    setLastActiveEditor(TAB_ID, 'p1');
    const { user, tree } = await mountWithOpenState(true);

    const flyout = await openInFlyout(user, tree);

    expect(within(flyout).queryByTestId('menu-item-New Editor')).toBeNull();
    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Scratch)')).toBeNull();
    const current = within(flyout).getByTestId('menu-item-Current Editor');
    expect(current).toBeVisible();
    expect(isDisabled(current)).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * editor-feedback2.e2e.ts:82 — the target that already holds the file
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * "Last Active Editor" is disabled when that editor ALREADY holds this file (FR-082/FR-098).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/editor-feedback2.e2e.ts:82` (035 T055) — `test('"This editor"
 * is disabled when the file is already open in the target editor')`.
 *
 * ══ WHY THIS BELONGS BESIDE THE NEW EDITOR TESTS ══
 *
 * The two disabled flags above this block are independent, and the file already says so: `New
 * Editor` is disabled by `alreadyOpen`, which is APP-WIDE, while this target is disabled by
 * `lastActiveHoldsFile`, which asks whether THIS panel holds THIS file (`readOpenInFacts` in
 * `editor/open-in-perform.ts`, consumed by `describeOpenInTargets`).
 *
 * The existing test at "leaves the OTHER Open In targets alone in both states" proves one direction
 * — app-wide-open does not disable this target. Nothing proved the other: that when the panel really
 * does hold the file, the target goes quiet. A build that never computed `lastActiveHoldsFile` at
 * all would pass everything in this file up to here.
 *
 * ══ WHAT IT REPLACES ══
 *
 * The E2E created a project, opened an editor, right-clicked the file, opened the flyout, clicked
 * the target, waited for the document to load, then right-clicked and opened the flyout AGAIN to see
 * the row had gone quiet. The second half is this component's; the first is the click actually
 * loading the file, which `editor-feedback2.e2e.ts` keeps.
 */
describe('Last Active Editor goes quiet when that editor holds the file (FR-082)', () => {
  // The editor store is module state and outlives a render. Left behind, `p1`'s file would decide
  // the NEXT test's answer — which is the shape of leak that makes a suite order-dependent.
  afterEach(() => removeEditorState('p1'));

  const isDisabled = (el: HTMLElement): boolean =>
    el.className.includes('context-menu__item--disabled') ||
    el.getAttribute('aria-disabled') === 'true';

  const target = (flyout: HTMLElement): HTMLElement =>
    within(flyout).getByTestId('menu-item-Last Active Editor (Scratch)');

  it('is ENABLED while that editor holds something else', async () => {
    setLastActiveEditor(TAB_ID, 'p1');
    setEditorState('p1', { filePath: 'C:/projects/demo/other.txt' });
    const { user, tree } = await mount(oneNamedPanel('Scratch'));

    const flyout = await openInFlyout(user, tree);
    expect(isDisabled(target(flyout))).toBe(false);
    // Folded in from "New Editor is offered, and ENABLED, while the file is not open anywhere".
    const newEditor = within(flyout).getByTestId('menu-item-New Editor');
    expect(isDisabled(newEditor), 'a closed file must be openable in a new editor').toBe(false);
  });

  // 060 FR-045 — that editor holding THIS file is the file being open: Current Editor replaces the row.
  const current = (flyout: HTMLElement): HTMLElement => within(flyout).getByTestId('menu-item-Current Editor');

  it('gives way to Current Editor once that editor holds THIS file (060 FR-045)', async () => {
    setLastActiveEditor(TAB_ID, 'p1');
    setEditorState('p1', { filePath: 'C:/projects/demo/note.txt' });
    const { user, tree } = await mount(oneNamedPanel('Scratch'));

    const flyout = await openInFlyout(user, tree);
    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Scratch)')).toBeNull();
    expect(isDisabled(current(flyout))).toBe(false);
  });

  it('compares the PATHS, not the spellings — Windows calls those the same file', async () => {
    /*
     * `readOpenInFacts` normalises both sides before comparing, and it has to: the tree composes
     * its path from the project root while the editor store holds whatever spelling the file was
     * opened with. A raw comparison would offer Last Active Editor for a file this editor already
     * shows, as though it were somewhere else.
     */
    setLastActiveEditor(TAB_ID, 'p1');
    setEditorState('p1', { filePath: 'C:\\Projects\\Demo\\Note.txt' });
    const { user, tree } = await mount(oneNamedPanel('Scratch'));

    expect(current(await openInFlyout(user, tree))).toBeVisible();
  });

  it('is ENABLED when the editor holds NO file at all', async () => {
    // A never-saved scratch buffer. There is nothing for this file to already be, so the target is
    // exactly as available as it would be with no editor state at all.
    setLastActiveEditor(TAB_ID, 'p1');
    setEditorState('p1', { filePath: null });
    const { user, tree } = await mount(oneNamedPanel('Scratch'));

    expect(isDisabled(target(await openInFlyout(user, tree)))).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * Tab: New Tab, then the other tabs
 *
 * NOTHING COVERED THIS, AT ANY LAYER, UNTIL NOW. The sweep that went looking found the target's
 * only appearances outside spec prose were the line that built it and a comment in `tab-group.tsx`:
 * no component test, no unit test, no E2E. It shipped with 006 and has been drawn ever since on the
 * strength of nobody reporting it.
 *
 * An empty coverage result is a finding rather than a clean bill, and 043 FR-087 is what makes it
 * worth acting on now: the Find in Files result menu draws this same target from the same
 * description, so a defect here would appear on two surfaces instead of one.
 *
 * `describeOpenInTargets` is pinned in the unit tier — the list, the order, the ids and the
 * disabling are asserted there against object literals. What can only be shown HERE is that
 * `readOpenInFacts` reads a REAL layout correctly: that it filters the ACTIVE tab out, and that each
 * remaining entry carries that tab's own title.
 *
 * Maintainer, 2026-12-17: the flyout is "Tab", and it starts with New Tab, which opens the file in a new tab
 * through the tab strip's own route (the + drop), registered in `workspace/file-in-new-tab.ts`.
 * ────────────────────────────────────────────────────────────────────────── */

describe('Tab lists New Tab and the tabs a file could go to instead', () => {
  const isDisabled = (el: HTMLElement): boolean =>
    el.className.includes('context-menu__item--disabled') ||
    el.getAttribute('aria-disabled') === 'true';

  /**
   * Two tabs, with `t1` PUT BACK as the active one — so `t2` is the only "other".
   *
   * `activeTabId` is reset by hand because `addTab` makes the tab it adds active
   * (`operations.ts`, `activeTabId: ids.tab`), which is right for a user adding a tab and wrong for
   * a fixture. The first version of this test omitted it and failed with the flyout listing
   * `Tab 1` — which is the correct answer to the question the layout was actually asking, and the
   * reason the assertion names the expected tab rather than just counting the rows.
   *
   * It matters beyond neatness: the rest of this file pins the last-active editor and the panel
   * titles to `TAB_ID`, so a layout in which `t2` were active would quietly change what every other
   * assertion here is about.
   */
  function twoTabs(secondTitle: string): WorkspaceLayout {
    const layout = addTab(createDefaultLayout(PROJECT_ID, { tab: TAB_ID, panel: 'p1' }), {
      tab: 't2',
      panel: 'p2',
    });
    return { ...renameTab(layout, 't2', secondTitle), activeTabId: TAB_ID };
  }

  /** `mount`, with `editor.isOpen` re-pointed the way the New Editor block does it. */
  async function mountTabs(secondTitle: string, alreadyOpen: boolean) {
    const mounted = await mount(twoTabs(secondTitle));
    const bridge = Reflect.get(window, 'throng') as { editor: { isOpen: () => Promise<boolean> } };
    bridge.editor.isOpen = () => Promise.resolve(alreadyOpen);
    return mounted;
  }

  /** Step into the nested flyout. */
  async function otherTabs(
    user: ReturnType<typeof userEvent.setup>,
    tree: HTMLElement,
  ): Promise<HTMLElement> {
    const flyout = await openInFlyout(user, tree);
    await user.click(within(flyout).getByTestId('menu-item-Tab'));
    return screen.findByTestId('submenu-Tab');
  }

  afterEach(() => {
    registerFileInNewTab(null);
  });

  it('with one tab open, holds New Tab alone', async () => {
    const { user, tree } = await mount(oneNamedPanel('Scratch'));
    const tabs = await otherTabs(user, tree);

    expect(within(tabs).getByTestId('menu-item-New Tab')).toBeVisible();
    expect(within(tabs).queryByTestId('menu-item-Tab 1')).toBeNull();
  });

  it('New Tab opens the file in a new tab, as an editor, through the tab strip’s route', async () => {
    const opened = vi.fn();
    registerFileInNewTab(opened);
    const { user, tree } = await mount(oneNamedPanel('Scratch'));
    const tabs = await otherTabs(user, tree);

    await user.click(within(tabs).getByTestId('menu-item-New Tab'));

    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    expect(opened).toHaveBeenCalledWith(`${ROOT_FOLDER}/note.txt`, { view: 'editor', flash: true });
  });

  it('names the other tab, and only the other tab', async () => {
    const { user, tree } = await mountTabs('Docs', false);
    const tabs = await otherTabs(user, tree);

    // "Docs" and NOT "Tab 1": the active tab is filtered out, so the list never offers to send the
    // file where an ordinary open would already put it.
    expect(within(tabs).getByTestId('menu-item-Docs')).toBeVisible();
    expect(within(tabs).queryByTestId('menu-item-Tab 1')).toBeNull();
  });

  it('disables every entry once the file is open anywhere — one buffer, app-wide (006 FR-011a)', async () => {
    const { user, tree } = await mountTabs('Docs', true);
    const tabs = await otherTabs(user, tree);

    const docs = within(tabs).getByTestId('menu-item-Docs');
    expect(docs, 'the row stays on the menu — a vanished row teaches nobody why').toBeVisible();
    expect(isDisabled(docs)).toBe(true);
    expect(isDisabled(within(tabs).getByTestId('menu-item-New Tab'))).toBe(true);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * #719 — a binary file is never offered an editor
 * ────────────────────────────────────────────────────────────────────────── */

describe('a file the editor refuses as binary is offered no editor target (#719)', () => {
  /** `mount`, with main's open decision answering as the caller chooses (`editor.openInto`). */
  async function mountWithDecision(decision: unknown) {
    const mounted = await mount(oneNamedPanel('Scratch'));
    const bridge = Reflect.get(window, 'throng') as { editor: Record<string, unknown> };
    bridge.editor.openInto = () => Promise.resolve(decision);
    return mounted;
  }

  async function flyoutFor(user: ReturnType<typeof userEvent.setup>, tree: HTMLElement, name: string) {
    await user.pointer({ keys: '[MouseRight]', target: within(tree).getByText(name) });
    await user.click(await screen.findByTestId('menu-item-Open In'));
    return screen.findByTestId('submenu-Open In');
  }

  const EDITOR_ROWS = ['menu-item-New Editor', 'menu-item-Last Active Editor', 'menu-item-Current Editor', 'menu-item-Tab'];
  const BINARY = { action: 'refuse', reason: 'binary' };

  it.each(['report.pdf', 'blob.dat'])('%s: Open In lists no editor target', async (name) => {
    setLastActiveEditor(TAB_ID, 'p1');
    const { user, tree } = await mountWithDecision(BINARY);
    const flyout = await flyoutFor(user, tree, name);

    for (const id of EDITOR_ROWS) expect(within(flyout).queryByTestId(id), id).toBeNull();
    expect(within(flyout).queryByTestId('menu-item-Last Active Editor (Scratch)')).toBeNull();
    // The OS reveal stays, so the flyout still says where the file can go.
    expect(within(flyout).getByTestId('menu-item-OS File Explorer')).toBeVisible();
  });

  it('control: a text file keeps its editor targets', async () => {
    const { user, tree } = await mountWithDecision({ action: 'open' });
    const flyout = await flyoutFor(user, tree, 'note.txt');
    expect(within(flyout).getByTestId('menu-item-New Editor')).toBeVisible();
  });
});
