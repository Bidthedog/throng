/**
 * Open In's two tab flyouts for a file that has a preview: Open In (Editor) in the editor section and Open In
 * (Preview) in the preview section, each holding New Tab and then the other tabs (maintainer, 2026-12-27).
 *
 * Layer: unit. The rows are pure functions of plain facts.
 */
import { describe, expect, it, vi } from 'vitest';
import { SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS, type PreviewAffordance } from '@throng/core';
import { describeOpenInTargets, openInMenuActions } from '../../src/renderer/editor/open-in-targets.js';
import { previewOpenInRows, type PreviewOpenInFacts } from '../../src/renderer/preview/preview-open-in.js';
import type { MenuAction } from '../../src/renderer/workspace/context-menu.js';

const markdown = SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS.find((p) => p.id === 'markdown')!;
const TABS = [
  { id: 'tab-2', title: 'Docs' },
  { id: 'tab-3', title: 'Notes' },
];
const facts = (affordance: PreviewAffordance = { state: 'enabled', provider: markdown }): PreviewOpenInFacts => ({
  affordance,
  lastPreviewTitle: null,
  otherTabs: TABS,
});
const flyout = (rows: MenuAction[], label: string): MenuAction[] => rows.find((r) => r.label === label)!.submenu!;
const editorRows = (previewable: boolean): MenuAction[] =>
  openInMenuActions(
    describeOpenInTargets({
      activeTabId: 'tab-1',
      otherTabs: TABS,
      lastActiveEditorTitle: undefined,
      lastActiveHoldsFile: false,
      alreadyOpen: false,
    }),
    () => undefined,
    { previewable },
  );

describe('Open In (Preview)', () => {
  it('follows the two preview rows, in their group, with New Tab first and then the other tabs', () => {
    const rows = previewOpenInRows(facts(), () => undefined);
    expect(rows.map((r) => r.label)).toEqual(['Last Preview Panel', 'New Preview Panel', 'Open In (Preview)']);
    expect(new Set(rows.map((r) => r.group))).toEqual(new Set(['preview']));
    expect(flyout(rows, 'Open In (Preview)').map((r) => [r.label, r.disabled])).toEqual([
      ['New Tab', false],
      ['Docs', false],
      ['Notes', false],
    ]);
  });

  it('hands back the new tab, or the tab chosen', () => {
    const pick = vi.fn();
    const rows = flyout(previewOpenInRows(facts(), pick), 'Open In (Preview)');
    rows[0]!.onClick?.();
    expect(pick).toHaveBeenLastCalledWith({ kind: 'newTab' });
    rows[2]!.onClick?.();
    expect(pick).toHaveBeenLastCalledWith({ kind: 'tab', tabId: 'tab-3' });
  });

  it.each([
    ['the file already has its preview', 'preview-open', ['Current Preview', 'Open In (Preview)']],
    ['its preview type is switched off', 'provider-disabled', ['Last Preview Panel', 'New Preview Panel', 'Open In (Preview)']],
  ] as const)('is drawn with every row disabled when %s', (_when, reason, labels) => {
    const rows = previewOpenInRows(facts({ state: 'disabled', reason, provider: markdown }), () => undefined);
    expect(rows.map((r) => r.label)).toEqual(labels);
    expect(flyout(rows, 'Open In (Preview)').map((r) => r.disabled)).toEqual([true, true, true]);
  });

  it('is not drawn for a file that has no preview', () => {
    expect(previewOpenInRows(facts({ state: 'absent' }), () => undefined)).toEqual([]);
  });
});

describe('the editor section’s tab flyout', () => {
  it('is Open In (Editor) for a file that has a preview, with the same rows', () => {
    const rows = editorRows(true);
    expect(rows.map((r) => r.label)).toEqual(['Last Active Editor', 'New Editor', 'Open In (Editor)']);
    expect(flyout(rows, 'Open In (Editor)').map((r) => r.label)).toEqual(['New Tab', 'Docs', 'Notes']);
  });

  it('stays Tab for a file that opens only in an editor', () => {
    expect(editorRows(false).map((r) => r.label)).toEqual(['Last Active Editor', 'New Editor', 'Tab']);
  });
});
