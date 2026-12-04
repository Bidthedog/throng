import { describe, expect, it } from 'vitest';
import { ICON_KEYS, SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS, type IconKey } from '@throng/core';
import { fileIconToken, folderIconToken } from '../../src/renderer/explorer/tree-icons.js';

/**
 * 069 FR-056, FR-057 — which icon the tree draws for a file or folder, from its name alone. Every file and
 * folder kind the default set draws is reached from at least one name; the table is the representative
 * name of each.
 */
const FILES: ReadonlyArray<readonly [string, IconKey]> = [
  ['notes', 'file'],
  ['data.unknownext', 'file'],
  ['App.vue', 'fileCode'],
  ['package.json', 'fileJson'],
  ['README.md', 'fileMarkdown'],
  ['build.log', 'fileText'],
  ['logo.PNG', 'fileImage'],
  ['release.tar.gz', 'fileArchive'],
  ['deploy.sh', 'fileShell'],
  ['.bashrc', 'fileShell'],
  ['compose.yaml', 'fileConfig'],
  ['.gitignore', 'fileConfig'],
  ['.env.local', 'fileConfig'],
  ['report.csv', 'fileSpreadsheet'],
  ['app.sqlite', 'fileDatabase'],
  ['fix.patch', 'fileDiff'],
  ['id_ed25519.pub', 'fileKey'],
  ['theme.mp3', 'fileAudio'],
  ['demo.mp4', 'fileVideo'],
  ['Inter.woff2', 'fileFont'],
  ['part.stl', 'fileModel'],
  ['throng.deb', 'filePackage'],
  ['main.c', 'fileC'],
  ['vector.hpp', 'fileCpp'],
  ['Program.cs', 'fileCsharp'],
  ['Main.java', 'fileJava'],
  ['index.mjs', 'fileJavaScript'],
  ['app.tsx', 'fileTypeScript'],
  ['setup.py', 'filePython'],
  ['main.go', 'fileGo'],
  ['lib.rs', 'fileRust'],
  ['Gemfile', 'fileRuby'],
  ['analysis.R', 'fileR'],
  ['init.lua', 'fileLua'],
  ['main.dart', 'fileDart'],
  ['App.swift', 'fileSwift'],
  ['Build.scala', 'fileScala'],
  ['build.gradle.kts', 'fileKotlin'],
  ['index.php', 'filePhp'],
  ['schema.sql', 'fileSql'],
  ['index.html', 'fileHtml'],
  ['site.css', 'fileCss'],
  ['site.scss', 'fileSass'],
  ['Install.ps1', 'filePowerShell'],
  // #799 — PDFs, word-processor documents, Mermaid diagrams, and more image and spreadsheet formats.
  ['paper.PDF', 'filePdf'],
  ['letter.docx', 'fileDocument'],
  ['notes.odt', 'fileDocument'],
  ['memo.rtf', 'fileDocument'],
  ['flow.mmd', 'fileMermaid'],
  ['flow.mermaid', 'fileMermaid'],
];

/** #799 — the extensions the issue names, each with the icon it draws. */
const ISSUE_799: ReadonlyArray<readonly [string, IconKey]> = [
  ...['pdf'].map((e) => [e, 'filePdf'] as const),
  ...['doc', 'docx', 'rtf'].map((e) => [e, 'fileDocument'] as const),
  ...['tiff', 'tif', 'psd', 'qoi', 'tga', 'svgz'].map((e) => [e, 'fileImage'] as const),
  ...['mmd', 'mermaid'].map((e) => [e, 'fileMermaid'] as const),
  ...['dbf'].map((e) => [e, 'fileDatabase'] as const),
  ...['dif', 'wth', 'fods', 'prn', 'slk', 'xlsdb', 'xlsx', 'xls', 'ods', 'xlsm', 'xlsb', 'numbers', 'ots', 'eth'].map(
    (e) => [e, 'fileSpreadsheet'] as const,
  ),
];

describe('the tree’s file icons (069 FR-056, FR-057)', () => {
  it.each(FILES)('%s draws %s', (name, key) => {
    expect(fileIconToken(name)).toBe(key);
  });

  it('reaches every file kind in the icon set from some name', () => {
    const fileKinds = ICON_KEYS.filter((k) => /^file[A-Z]/.test(k) && k !== 'fileImage') as IconKey[];
    const reached = new Set(FILES.map(([, key]) => key));
    expect(fileKinds.filter((k) => !reached.has(k))).toEqual([]);
  });
});

describe('the tree draws each type #799 names with its own icon', () => {
  it.each(ISSUE_799)('.%s draws %s', (ext, key) => {
    expect(fileIconToken(`file.${ext}`)).toBe(key);
  });
});

// 074 (2026-11-19) — a file the Image or SVG preview opens shows as a picture in the tree, extension for extension.
describe('the tree draws every picture preview extension as an image', () => {
  const picture = SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS.filter((p) => p.id === 'image' || p.id === 'svg').flatMap((p) => p.extensions);

  it.each(picture)('%s', (ext) => {
    expect(picture.length).toBeGreaterThan(10);
    expect(fileIconToken(`picture${ext}`)).toBe('fileImage');
    expect(fileIconToken(`PICTURE${ext.toUpperCase()}`)).toBe('fileImage');
  });
});

describe('the tree’s folder icons (069 FR-056)', () => {
  it.each([
    ['.git', 'folderGit'],
    ['.vscode', 'folderConfig'],
    ['.github', 'folderConfig'],
    ['node_modules', 'folderDependencies'],
    ['.venv', 'folderDependencies'],
  ] as const)('%s draws %s, open or closed', (name, key) => {
    expect(folderIconToken(name, false)).toBe(key);
    expect(folderIconToken(name, true)).toBe(key);
  });

  it('draws any other folder open or closed', () => {
    expect(folderIconToken('src', false)).toBe('folder');
    expect(folderIconToken('src', true)).toBe('folderOpen');
  });
});
