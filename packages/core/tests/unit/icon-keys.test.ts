import { describe, expect, it } from 'vitest';
import { ICON_KEYS, ICON_KEY_DESCRIPTIONS, containsAbbreviation, isIconKey } from '../../src/index.js';

/**
 * Spec 069 FR-010 to FR-012: the icon keys. The list is frozen here on purpose: adding, removing or
 * renaming a key is a change to every user icon set's file names, so it must be a deliberate edit
 * to this test as well as to the registry.
 */
const EXPECTED_KEYS = [
  'destroy', 'deleteFile', 'dismiss', 'cancel', 'collapse', 'expand', 'rename', 'send', 'tab', 'add', 'save',
  'saveAs', 'dismissAll', 'sortOrder', 'minimisePanel', 'restorePanel', 'noticeError',
  'noticeAttention', 'noticeInfo', 'noticeSuccess', 'detach', 'retry', 'restoreAll', 'revert',
  'editJson', 'editVisual', 'moveUp', 'moveDown', 'zoomIn', 'zoomOut', 'zoomReset', 'folder',
  'folderOpen', 'chevron', 'file', 'fileCode', 'fileJson', 'fileMarkdown', 'fileImage', 'fileText',
  'symlink', 'fileArchive', 'fileShell', 'fileConfig', 'fileSpreadsheet', 'fileDatabase', 'fileDiff', 'fileKey', 'fileAudio', 'fileVideo', 'fileFont', 'fileModel', 'filePackage', 'folderSymlink', 'folderGit', 'folderConfig', 'folderDependencies',
  'fileC', 'fileCpp', 'fileCsharp', 'fileJava', 'fileJavaScript', 'fileTypeScript', 'filePython', 'fileGo', 'fileRust', 'fileRuby', 'fileR', 'fileLua', 'fileDart', 'fileSwift', 'fileScala', 'fileKotlin', 'filePhp', 'fileSql', 'fileHtml', 'fileCss', 'fileSass', 'filePowerShell',
  'editorPanel', 'expandAll', 'collapseAll', 'newFolder', 'quickOpen', 'terminal',
  'search', 'findNext', 'findPrevious', 'findInFiles', 'searchScope', 'matchCase', 'wholeWord',
  'replace', 'replaceAll', 'settings', 'windowMinimise', 'windowMaximise', 'windowRestore',
  'windowClose', 'cut', 'copy', 'paste', 'selectAll', 'undo', 'redo', 'language', 'keybindings',
  'themes', 'about', 'hide', 'showHidden', 'resourceMonitor', 'resourceCpu', 'resourceMemory',
  'resourceGpu', 'resourceIo', 'resourceHideIdle', 'resourceKill', 'resourceKillBelow',
  'chevronLeft', 'chevronRight', 'chevronDown', 'preview',
  // 074 FR-103: each shipped preview type's own preview icon.
  'previewMarkdown', 'previewMermaid', 'previewImage', 'previewSvg', 'previewPdf', 'previewHtml',
  // 073 under 074 FR-103: the CSV and Spreadsheet preview icons.
  'previewCsv', 'previewSpreadsheet',
  'refresh', 'navigateBack',
  'navigateForward', 'openInBrowser', 'syncScroll', 'unload', 'category', 'foldSectionExpanded',
  'foldSectionCollapsed', 'foldPreviewExpanded', 'foldPreviewCollapsed', 'panelMaximise',
  'panelRestore', 'diagramFit', 'diagramZoomReset', 'diagramFullPane', 'pageLayoutSingle', 'pageLayoutTwo', 'pageLayoutWrap', 'warning', 'whitespace',
  'busy', 'groupFolderTree', 'projectSettings', 'searchExclusions', 'help', 'activate',
  'resourceHideEnded', 'resourceNetwork', 'dragHandle', 'menuChecked', 'overrideIcon',
  // 076 FR-002: the terminal status bar's three per-panel toggles.
  'rememberCommand', 'rememberDirectory', 'terminalNotifications',
  'cellDialog',
  'insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight', 'resetColumnWidth', 'goToRow', 'wrapCells', 'lockFirstRow', 'lockFirstColumn', 'readOnly', 'frontMatter',
  // 075 FR-024 — one per canonical callout type.
  'calloutNote', 'calloutAbstract', 'calloutInfo', 'calloutTodo', 'calloutTip', 'calloutSuccess', 'calloutQuestion',
  'calloutWarning', 'calloutFailure', 'calloutDanger', 'calloutBug', 'calloutExample', 'calloutQuote',
  // 075 — Print… and Print Preview's Print button, and FR-068a's Back and Forward through its pages.
  'print', 'pagePrevious', 'pageNext',
  // 078 FR-013 — the Themes picker's WCAG AA mark.
  'wcagConformant',
  // 081 FR-040 — the title-bar Open in OS Default Program and Find in File Explorer.
  'openInDefaultProgram', 'findInFileExplorer',
  // #732 — the Flag rows' icon, and Unflag's.
  'flag',
  'unflag',
  // #748 — the picture preview's backdrop button.
  'pictureBackdrop',
  // The shared colour picker's unset field and Pick from Screen.
  'colourPicker',
  'eyedropper',
  // #785 — a narrow panel's title-bar menu button.
  'panelActions',
  // #794 — the File Explorer toolbar's Follow the active file toggle.
  'followActiveFile',
  // #799 — PDF, word-processor and Mermaid file icons, and the badge on a file the OS opens.
  'filePdf',
  'fileDocument',
  'fileMermaid',
  'opensInDefaultProgram',
  // The tab menu's Move Left and Move Right, the keyboard's route to the order a drag sets.
  'moveLeft',
  'moveRight',
  // The diagram and picture view controls' Centre View, Home's button.
  'diagramCentre',
  'daemonStatus',
];

describe('icon keys (069 FR-010 to FR-012)', () => {
  // 069 FR-055 added `deleteFile`: the File Explorer's Delete as a rubbish bin, apart from `destroy`'s ✕.
  // 069 FR-056 added the sixteen file and folder kinds Lucide draws that the tree did not.
  // 069 FR-057 added a key per common programming language.
  // 074 FR-062c added a PDF preview's three page layouts: `pageLayoutSingle`, `pageLayoutTwo`, `pageLayoutWrap`.
  // 074 FR-103 added a preview icon per shipped preview type, beside `preview`.
  // 075 FR-024 added the thirteen callout icons, FR-063 `print`, and FR-068a `pagePrevious` and `pageNext`.
  // 078 FR-013 added `wcagConformant`, the Themes picker's mark for a theme that meets WCAG AA.
  // 081 FR-040 added `openInDefaultProgram` and `findInFileExplorer`, a panel's own-file buttons.
  // #732 added `flag`, the Flag rows' icon, and `unflag`, the crossed-out flag on Unflag.
  // #748 added `pictureBackdrop`, the picture preview's backdrop button, then `colourPicker` and `eyedropper` for the
  // shared colour picker.
  // #785 added `panelActions`, the menu button that stands in for a narrow panel's title-bar buttons.
  // #794 added `followActiveFile`, the File Explorer toolbar's Follow the active file toggle.
  // #799 added `filePdf`, `fileDocument`, `fileMermaid` and `opensInDefaultProgram`, the File Explorer's OS badge.
  it('is the 212 keys: the 110 of 068, without the dead `notifications`, plus forty-two from 069, three from 076, thirteen from 073 (the CSV cell dialog toggle, the grid menu icons, the CSV and Spreadsheet preview icons and the workbook Read-only marker), nine from 074, sixteen from 075, one from 078, one from 080 (Open in browser) two from 081 (the title-bar file buttons), two from the v1 review (Flag and Unflag), three from #748 (the picture backdrop, the unset colour field and Pick from Screen), one from #772 (Show front matter) one from #785 (a narrow panel’s menu button) one from #794 (Follow the active file) four from #799 (PDF, document and Mermaid files, and the OS badge) and three from the keyboard review (the tab menu’s Move Left and Move Right, and a diagram’s Centre View) and one from #860 (the daemon status)', () => {
    expect([...ICON_KEYS]).toEqual(EXPECTED_KEYS);
    expect(ICON_KEYS).toHaveLength(212);
    expect(ICON_KEYS).not.toContain('notifications');
  });

  it('names every key once, in camelCase, so it is a safe file name on every OS', () => {
    expect(new Set(ICON_KEYS).size).toBe(ICON_KEYS.length);
    for (const key of ICON_KEYS) expect(key).toMatch(/^[a-z][a-zA-Z0-9]*$/);
  });

  it('describes every key, and no other, in plain words about icons rather than glyphs (FR-012)', () => {
    expect(Object.keys(ICON_KEY_DESCRIPTIONS).sort()).toEqual([...ICON_KEYS].sort());
    for (const key of ICON_KEYS) {
      const text = ICON_KEY_DESCRIPTIONS[key];
      expect(text.trim().length, key).toBeGreaterThan(10);
      expect(text, key).toMatch(/\.$/);
      expect(text, key).not.toMatch(/\bglyphs?\b/i);
      expect(containsAbbreviation(text), key).toBe(false);
    }
  });

  it('tells a key from any other string', () => {
    expect(isIconKey('save')).toBe(true);
    expect(isIconKey('notifications')).toBe(false);
    expect(isIconKey('save.svg')).toBe(false);
  });
});
