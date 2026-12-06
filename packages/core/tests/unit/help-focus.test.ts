import { describe, expect, it } from 'vitest';
import {
  BLANK_PANEL_HELP,
  GUIDE_MAP,
  SIDE_PANEL_HELP,
  SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS,
  defaultPanelTypeRegistry,
  helpTargetForFocus,
  helpUrl,
  type HelpFocus,
  type HelpTarget,
} from '@throng/core';

/**
 * 082 FR-164 — F1 opens the guide at what has focus. One table: focus descriptor to guide section.
 *
 * Layer: unit — the pure resolver. Every target must be a guide-map task, and every panel type the registry holds and
 * every preview provider the app ships must have its own row, so a new one cannot fall back to the start page unseen.
 */
const at = (page: HelpTarget['page'], anchor?: string): HelpTarget => (anchor === undefined ? { page } : { page, anchor });

describe('which guide section F1 opens (FR-164)', () => {
  const rows: [string, HelpFocus, HelpTarget | undefined][] = [
    ['nothing focused', { kind: 'none' }, undefined],
    ['the Projects panel, at the top (082 FR-180)', { kind: 'sidePanel', panel: 'projects' }, at('projects')],
    ['the File Explorer panel, at the top', { kind: 'sidePanel', panel: 'explorer' }, at('files')],
    ['the Sub-workspaces panel, at the top', { kind: 'sidePanel', panel: 'subWorkspaces' }, at('sub-workspaces')],
    ['the Notifications panel, at the top', { kind: 'sidePanel', panel: 'notifications' }, at('notifications')],
    ['anything in a sub-workspace window (FR-171)', { kind: 'subWorkspaceWindow' }, at('sub-workspaces', 'tear-a-tab-or-panel-off-into-its-own-window')],
    ['the tab strip', { kind: 'windowPart', part: 'tabStrip' }, at('layout', 'use-the-tab-strip')],
    ['the workspace, in App Mode', { kind: 'windowPart', part: 'workspace' }, at('layout', 'understand-panes-tabs-and-panels')],
    ['the File Explorer toolbar', { kind: 'windowPart', part: 'explorerToolbar' }, at('files', 'use-the-file-explorer-toolbar')],
    ['the window status bar', { kind: 'windowPart', part: 'statusBar' }, at('layout', 'read-the-status-bar')],
    ['the title bar buttons', { kind: 'windowPart', part: 'windowControls' }, at('layout', 'use-the-title-bars-buttons')],
    ['a highlighted panel, in Workspace Mode', { kind: 'keyboardMode', mode: 'workspace' }, at('layout', 'move-between-panels-workspace-mode')],
    ['a panel’s title bar, body or status bar, in Panel Mode', { kind: 'keyboardMode', mode: 'panel' }, at('layout', 'work-with-one-panel-panel-mode')],
    ['a blank panel', { kind: 'panel' }, at('layout', 'choose-what-a-panel-shows')],
    ['a terminal panel, at the top (a terminal with focus keeps F1 for its program)', { kind: 'panel', panelType: 'terminal' }, at('terminals')],
    ['an editor panel', { kind: 'panel', panelType: 'editor' }, at('editing')],
    ['a Find in Files panel', { kind: 'panel', panelType: 'findInFiles' }, at('finding', 'search-the-whole-project')],
    ['a preview of unknown kind, at the top (FR-180)', { kind: 'panel', panelType: 'preview' }, at('previews')],
    ['a Markdown preview', { kind: 'panel', panelType: 'preview', provider: 'markdown' }, at('markdown')],
    ['a Mermaid preview', { kind: 'panel', panelType: 'preview', provider: 'mermaid' }, at('markdown')],
    ['a CSV preview', { kind: 'panel', panelType: 'preview', provider: 'csv' }, at('csv-and-spreadsheets')],
    ['a spreadsheet preview', { kind: 'panel', panelType: 'preview', provider: 'spreadsheet' }, at('csv-and-spreadsheets')],
    ['an image preview', { kind: 'panel', panelType: 'preview', provider: 'image' }, at('images-pdfs-svg-html')],
    ['a PDF preview', { kind: 'panel', panelType: 'preview', provider: 'pdf' }, at('images-pdfs-svg-html')],
    ['an SVG preview', { kind: 'panel', panelType: 'preview', provider: 'svg' }, at('images-pdfs-svg-html')],
    ['an HTML preview', { kind: 'panel', panelType: 'preview', provider: 'html' }, at('images-pdfs-svg-html')],
    ['a focused Mermaid diagram', { kind: 'inline', element: 'diagram' }, at('markdown', 'draw-diagrams-with-mermaid')],
    ['a focused image', { kind: 'inline', element: 'image' }, at('markdown', 'add-and-size-images')],
  ];

  it.each(rows)('%s', (_name, focus, target) => {
    expect(helpTargetForFocus(focus)).toEqual(target);
  });

  it('opens the generic panel section for a panel type it does not know, never the start page', () => {
    expect(helpTargetForFocus({ kind: 'panel', panelType: 'somethingNew' })).toEqual(BLANK_PANEL_HELP);
  });

  it('opens the generic preview section for a provider it does not know', () => {
    expect(helpTargetForFocus({ kind: 'panel', panelType: 'preview', provider: 'somethingNew' })).toEqual(
      at('previews'),
    );
  });

  it('has a row for every registered panel type', () => {
    for (const type of defaultPanelTypeRegistry.list()) {
      const target = helpTargetForFocus({ kind: 'panel', panelType: type.id });
      expect(target, `panel type ${type.id} falls back to the generic section`).not.toEqual(BLANK_PANEL_HELP);
    }
  });

  it('has a row for every shipped preview provider', () => {
    for (const provider of SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS) {
      const target = helpTargetForFocus({ kind: 'panel', panelType: 'preview', provider: provider.id });
      expect(target, `preview provider ${provider.id} falls back to the generic preview section`).not.toEqual(
        at('previews'),
      );
    }
  });

  it('only ever names a section the guide map holds, so helpUrl resolves every one', () => {
    const targets = [...Object.values(SIDE_PANEL_HELP), BLANK_PANEL_HELP, ...rows.flatMap(([, , target]) => (target ? [target] : []))];
    for (const target of targets) {
      expect(
        GUIDE_MAP.some((task) => task.page === target.page && (target.anchor === undefined || task.anchor === target.anchor)),
        `${target.page}#${target.anchor ?? ''}`,
      ).toBe(true);
      expect(() => helpUrl(target)).not.toThrow();
    }
  });
});
