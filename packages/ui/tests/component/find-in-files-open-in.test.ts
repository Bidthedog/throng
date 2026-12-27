/**
 * 043 T228 (FR-087, FR-087c, FR-087d) — Open In on a result row.
 *
 * ══ WHAT THIS COVERS THAT `open-in-targets.test.ts` CANNOT ══
 *
 * The unit test owns the DECISION: which targets exist, what they are called, which are disabled.
 * Nothing here re-asserts any of that. What only a mounted panel can show is the WIRING — that the
 * menu asks about the row the user pointed at and no other, that a chosen target is sent back with
 * the row's own range attached, and that the parent is drawn disabled rather than vanishing when
 * the menu names no file.
 *
 * ══ THE PROPERTY THIS FILE EXISTS TO PROTECT ══
 *
 * `renderFindInFilesPanel` mounts the panel with NO WORKSPACE PROVIDER, and every test below passes
 * that way. That is not incidental: the panel deliberately holds no workspace store, which is why
 * the Open In targets arrive through a registration instead of being computed in the menu. A future
 * refactor that "simplified" this by calling `useWorkspace()` in the panel would fail every test in
 * this file with a missing-provider error — which is the failure worth having, because the cost it
 * would otherwise impose is a provider in all twenty-five of this panel's component suites.
 *
 * The stub registered below IS what the chrome does, narrowed to one call: `FindInFilesChrome`
 * registers `listResultOpenTargets` bound to the workspace store, and the panel only ever sees the
 * plain data that comes back.
 *
 * ANTI-VACUITY CONTROL, run rather than reasoned about: in `find-in-files-panel.tsx`, drop the
 * `openInRow ? … : []` guard so the targets are queried unconditionally. **All three of the
 * names-no-file tests fail** — over a group heading, over the toolbar, and over the status line.
 * The menu then offers live targets for a file the user did not point at, which is the exact defect
 * the reading-position clearing exists to prevent for the commit rows.
 *
 * The status-line case was not predicted and is the reason for running the control: the three
 * surfaces reach the handler by different routes, so they are three assertions rather than one
 * restated three times.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { __resetFindInFilesState } from '../../src/renderer/find-in-files/find-in-files-store.js';
import {
  registerResultOpener,
  registerResultOpenTargets,
  registerResultPreviewOpenIn,
  type ResultOpenRequest,
} from '../../src/renderer/find-in-files/result-open.js';
import type { PreviewOpenInFacts } from '../../src/renderer/preview/preview-open-in.js';
import { describeOpenInTargets, type OpenInTarget } from '../../src/renderer/editor/open-in-targets.js';
import {
  PANEL_ID,
  installFileSearchStub,
  removeFileSearchStub,
  renderFindInFilesPanel,
  resultRow,
  type FileSearchStub,
} from './helpers/find-in-files.js';

let stub: FileSearchStub;
let opened: ResultOpenRequest[];
let askedFor: string[];

/** Two matches in one file and one in another, so "which row" is a question with a wrong answer. */
const ROWS = [
  resultRow('src/a.ts', 1, 6),
  resultRow('src/a.ts', 4, 80),
  resultRow('src/b.ts', 2, 40),
];

/**
 * What the chrome would answer. Fixed rather than derived, because this file is not testing the
 * decision — it is testing that whatever the decision says arrives on the menu intact.
 */
const TARGETS: OpenInTarget[] = [
  { kind: 'lastActive', label: 'Last Active Editor (Scratch)', disabled: false },
  { kind: 'new', label: 'New Editor', disabled: true },
  { kind: 'newTab', label: 'New Tab', disabled: false },
  { kind: 'tab', tabId: 'tab-2', label: 'Docs', disabled: false },
];

beforeEach(() => {
  __resetFindInFilesState();
  stub = installFileSearchStub();
  opened = [];
  askedFor = [];
  registerResultOpener((request) => void opened.push(request));
  registerResultOpenTargets(async (relPath) => {
    askedFor.push(relPath);
    return TARGETS;
  });
});

afterEach(() => {
  registerResultOpener(null);
  registerResultOpenTargets(null);
  removeFileSearchStub();
  __resetFindInFilesState();
});

/** Render, search, deliver rows. Replace is never disclosed here — Open In is not a commit. */
async function ready(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup({ delay: null });
  renderFindInFilesPanel();
  await user.type(screen.getByTestId(`fif-term-${PANEL_ID}`), 'needle');
  // The run control, not Enter: under the shipped as-you-type default an Enter this soon after typing
  // is ignored (#389), and this file needs a scan started NOW.
  await user.click(screen.getByTestId(`fif-run-${PANEL_ID}`));
  stub.emit({ panelId: PANEL_ID, generation: 1, status: 'complete', rows: ROWS, totalMatches: 3 });
  return user;
}

const rightClick = async (
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
): Promise<void> => {
  await user.pointer({ target: screen.getByTestId(testId), keys: '[MouseRight]' });
};

/** Open the flyout and hand back its container. */
const openFlyout = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
  await user.click(await screen.findByTestId('menu-item-Open In'));
  return screen.getByTestId('submenu-Open In');
};

describe('the menu asks about the row it was opened from (FR-087)', () => {
  it('lays the targets out exactly as the shared builder gives them, disabled states and all', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-6');
    const flyout = await openFlyout(user);

    // Order and labels are the unit test's business; what matters here is that NONE of it was
    // re-authored on the way through — the panel draws what it was handed.
    expect(within(flyout).getByTestId('menu-item-Last Active Editor (Scratch)')).toHaveAttribute(
      'aria-disabled',
      'false',
    );
    expect(within(flyout).getByTestId('menu-item-New Editor')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(flyout).getByTestId('menu-item-Tab')).toBeTruthy();

    // …and clicking the disabled one does nothing at all.
    await user.click(within(flyout).getByTestId('menu-item-New Editor'));
    expect(opened).toEqual([]);
  });

  it('offers the targets for the row it was opened from, asking again about the new row when reopened elsewhere', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-6');
    await user.keyboard('{Escape}');
    await rightClick(user, 'fif-row-src/b.ts-40');

    expect(await screen.findByTestId('menu-item-Open In')).toHaveAttribute('aria-disabled', 'false');
    // The second answer must be about b.ts. A menu that cached the first would offer targets
    // computed for a different file, and nothing on screen would say so.
    expect(askedFor).toEqual(['src/a.ts', 'src/b.ts']);
  });
});

describe('choosing a target sends the row, with its match (FR-087c)', () => {
  it('hands back the chosen target together with the row that was pointed at', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-80');
    const flyout = await openFlyout(user);
    await user.click(within(flyout).getByTestId('menu-item-Last Active Editor (Scratch)'));

    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      relPath: 'src/a.ts',
      // The RANGE goes with it. Without this the file opens and the user is left to find the match
      // themselves, which is the whole of FR-038 undone by a menu that only carried a path.
      from: 80,
      target: { kind: 'lastActive' },
    });
  });

  it('sends a tab target with its tab id, from inside the nested flyout', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/b.ts-40');
    const flyout = await openFlyout(user);
    await user.click(within(flyout).getByTestId('menu-item-Tab'));
    await user.click(within(screen.getByTestId('submenu-Tab')).getByTestId('menu-item-Docs'));

    expect(opened[0]).toMatchObject({ relPath: 'src/b.ts', target: { kind: 'tab', tabId: 'tab-2' } });
  });

  it('sends New Tab, with the row’s match, from the same flyout', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/b.ts-40');
    const flyout = await openFlyout(user);
    await user.click(within(flyout).getByTestId('menu-item-Tab'));
    await user.click(within(screen.getByTestId('submenu-Tab')).getByTestId('menu-item-New Tab'));

    expect(opened[0]).toMatchObject({ relPath: 'src/b.ts', from: 40, target: { kind: 'newTab' } });
  });

});

describe('drawn and disabled where the menu names no file (FR-087d)', () => {
  /*
   * The three surfaces that reach the panel's handler without naming a row. Each is a separate test
   * rather than a loop, because they fail for different reasons if they fail at all: a heading has
   * no context-menu handler of its own, the toolbar is outside the list entirely, and the status
   * line sits below it.
   */
  /*
   * 060 FR-041 (supersedes this case of 043 FR-087d): a FILE heading names a file, so Open In is
   * offered over it and opens that file at its first line — the heading's file, never the row an
   * earlier click left the reading position on.
   */
  it('over a file heading: offered for THAT file, opening at its first line (060 FR-041)', async () => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-6');
    await user.keyboard('{Escape}');
    await rightClick(user, 'fif-group-header-src/b.ts');

    expect(await screen.findByTestId('menu-item-Open In')).toHaveAttribute('aria-disabled', 'false');
    expect(askedFor).toEqual(['src/a.ts', 'src/b.ts']);

    const flyout = await openFlyout(user);
    await user.click(within(flyout).getByTestId('menu-item-Last Active Editor (Scratch)'));
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      relPath: 'src/b.ts',
      from: 0,
      to: 0,
      line: 0,
      target: { kind: 'lastActive' },
    });
  });

  it('over a folder heading, which names no file', async () => {
    const user = await ready();
    fireEvent.click(screen.getByTestId(`fif-grouping-fileAndFolder-${PANEL_ID}`));
    await rightClick(user, 'fif-group-header-src');

    expect(await screen.findByTestId('menu-item-Open In')).toHaveAttribute('aria-disabled', 'true');
    expect(askedFor).toEqual([]);
  });

  it.each([
    ['the toolbar', 'fif-term'],
    ['the status line', 'fif-status'],
  ])('over %s — and nothing opens from the disabled parent', async (_surface, idPrefix) => {
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-6');
    await user.keyboard('{Escape}');
    await rightClick(user, `${idPrefix}-${PANEL_ID}`);

    expect(await screen.findByTestId('menu-item-Open In')).toHaveAttribute('aria-disabled', 'true');
    await user.click(await screen.findByTestId('menu-item-Open In'));
    expect(opened).toEqual([]);
  });

  it('is drawn, and disabled, when no chrome is mounted to answer', async () => {
    // A window mid-teardown. Not an error to report — the user right-clicked a panel that is going
    // away — so the row states what it always states: this cannot be done right now.
    registerResultOpenTargets(null);
    const user = await ready();
    await rightClick(user, 'fif-row-src/a.ts-6');

    expect(await screen.findByTestId('menu-item-Open In')).toHaveAttribute('aria-disabled', 'true');
  });
});

/*
 * 044 T105 (FR-054, FR-055) — a regression guard, passing by design: a Find in Files result always
 * opens an EDITOR, so its Open In never offers Preview. File Explorer gains Preview through its OWN
 * argument to `buildContextMenuItems` (contracts/menus-and-controls.md §5); the shared
 * `describeOpenInTargets` this row draws from is untouched. The lister below is the REAL shared builder
 * over a Markdown row's facts — a file a preview provider claims — so a Preview added to the shared
 * builder would appear here and redden this.
 */
/*
 * 060 FR-048 (supersedes the "never offers Preview" reading of 044 FR-054 below): a file a preview provider
 * claims gets the File Explorer's two preview rows, from the shared builder.
 */
describe('the preview rows, for a file a provider claims (060 FR-048)', () => {
  const FACTS: PreviewOpenInFacts = { affordance: { state: 'enabled' }, lastPreviewTitle: 'notes.md', otherTabs: [{ id: 'tab-2', title: 'Docs' }] };

  async function markdownRow(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup({ delay: null });
    renderFindInFilesPanel();
    await user.type(screen.getByTestId(`fif-term-${PANEL_ID}`), 'needle');
    await user.click(screen.getByTestId(`fif-run-${PANEL_ID}`));
    stub.emit({
      panelId: PANEL_ID,
      generation: 1,
      status: 'complete',
      rows: [resultRow('docs/guide.md', 3, 12)],
      totalMatches: 1,
    });
    return user;
  }

  afterEach(() => registerResultPreviewOpenIn(null));

  it('a row offers Last Preview Panel and New Preview Panel, and each opens a preview at its match', async () => {
    registerResultPreviewOpenIn(async () => FACTS);
    const user = await markdownRow();
    await rightClick(user, 'fif-row-docs/guide.md-12');
    const flyout = await openFlyout(user);

    expect(within(flyout).getByTestId('menu-item-Last Preview Panel (notes.md)')).toBeTruthy();
    await user.click(within(flyout).getByTestId('menu-item-New Preview Panel'));

    expect(opened).toEqual([
      expect.objectContaining({ relPath: 'docs/guide.md', from: 12, previewTarget: { kind: 'new' }, text: expect.any(String) }),
    ]);
    expect(opened[0]?.target).toBeUndefined();
  });

  it('Open In (Preview) sends the tab chosen with the row’s match, beside Open In (Editor)', async () => {
    registerResultPreviewOpenIn(async () => FACTS);
    const user = await markdownRow();
    await rightClick(user, 'fif-row-docs/guide.md-12');
    const flyout = await openFlyout(user);
    expect(within(flyout).getByTestId('menu-item-Open In (Editor)')).toBeTruthy();
    expect(within(flyout).queryByTestId('menu-item-Tab')).toBeNull();

    await user.click(within(flyout).getByTestId('menu-item-Open In (Preview)'));
    await user.click(within(screen.getByTestId('submenu-Open In (Preview)')).getByTestId('menu-item-Docs'));
    expect(opened).toEqual([
      expect.objectContaining({ relPath: 'docs/guide.md', from: 12, previewTarget: { kind: 'tab', tabId: 'tab-2' } }),
    ]);
  });

  it('a file heading offers them too, opening the preview at its top', async () => {
    registerResultPreviewOpenIn(async () => FACTS);
    const user = await markdownRow();
    await rightClick(user, 'fif-group-header-docs/guide.md');
    const flyout = await openFlyout(user);
    await user.click(within(flyout).getByTestId('menu-item-Last Preview Panel (notes.md)'));

    expect(opened).toEqual([expect.objectContaining({ relPath: 'docs/guide.md', previewTarget: { kind: 'lastActive' } })]);
    expect(opened[0]?.text).toBeUndefined();
  });

  // 060 FR-049 — the file's one preview is open: one Current Preview row, which reveals the match there.
  it('offers one Current Preview row in their place when the file already has its preview', async () => {
    registerResultPreviewOpenIn(async () => ({
      affordance: { state: 'disabled', reason: 'preview-open', provider: {} as never },
      lastPreviewTitle: 'notes.md',
      otherTabs: [],
    }));
    const user = await markdownRow();
    await rightClick(user, 'fif-row-docs/guide.md-12');
    const flyout = await openFlyout(user);

    expect(within(flyout).queryByText(/Preview Panel/)).toBeNull();
    const row = within(flyout).getByTestId('menu-item-Current Preview');
    expect(row).toHaveAttribute('aria-disabled', 'false');
    await user.click(row);
    expect(opened).toEqual([expect.objectContaining({ relPath: 'docs/guide.md', from: 12, previewTarget: { kind: 'lastActive' } })]);
  });

  it('draws none for a file no provider claims', async () => {
    registerResultPreviewOpenIn(async () => ({ affordance: { state: 'absent' }, lastPreviewTitle: null, otherTabs: [] }));
    const user = await markdownRow();
    await rightClick(user, 'fif-row-docs/guide.md-12');
    const flyout = await openFlyout(user);
    expect(within(flyout).queryByText(/Preview Panel/)).toBeNull();
  });
});

describe('044 — Open In’s editor targets are unchanged (FR-055)', () => {
  it('Open In on a Markdown row still lists the editor targets, from the real shared builder', async () => {
    registerResultOpenTargets(async (relPath) => {
      askedFor.push(relPath);
      return describeOpenInTargets({
        activeTabId: 'tab-1',
        otherTabs: [{ id: 'tab-2', title: 'Docs' }],
        lastActiveEditorTitle: 'Scratch',
        lastActiveHoldsFile: false,
        alreadyOpen: false,
      });
    });
    const user = userEvent.setup({ delay: null });
    renderFindInFilesPanel();
    await user.type(screen.getByTestId(`fif-term-${PANEL_ID}`), 'needle');

    // The run control: an Enter this soon after typing is ignored under as-you-type (#389).

    await user.click(screen.getByTestId(`fif-run-${PANEL_ID}`));
    stub.emit({
      panelId: PANEL_ID,
      generation: 1,
      status: 'complete',
      rows: [resultRow('docs/guide.md', 3, 12)],
      totalMatches: 1,
    });
    await rightClick(user, 'fif-row-docs/guide.md-12');
    const flyout = await openFlyout(user);

    expect(askedFor).toEqual(['docs/guide.md']);
    expect(within(flyout).getByTestId('menu-item-New Editor')).toBeTruthy();
    expect(within(flyout).queryByTestId('menu-item-Preview')).toBeNull();
    expect(within(flyout).queryByText(/preview/i)).toBeNull();
  });
});
