/**
 * #799 — does throng hand this file to the OS default program rather than open it itself? The File Explorer badges
 * such a file's icon, so the row says where a double-click sends it before the click (067 FR-116).
 *
 * Decided by the name alone, since a tree row cannot read every file's bytes:
 *
 * | # | Condition                                                          | Answer |
 * |---|--------------------------------------------------------------------|--------|
 * | 1 | a preview provider claims the type and it is a binary provider      | `true` only while that provider is off |
 * | 2 | a text provider claims it (Markdown, Mermaid, CSV, HTML, SVG)       | `false`: the editor opens it either way |
 * | 3 | no provider claims it, and its extension is a binary format below   | `true` |
 * | 4 | otherwise                                                          | `false` |
 *
 * Row 1 follows 044 FR-073: a binary provider offers no editor, so a turned-off PDF or image preview leaves the OS.
 * Row 3's list holds only formats that are binary by definition. A text format (`.rtf`, `.fodt`, `.dif`, `.slk`,
 * `.prn`, `.obj`) opens in the editor and is left off; so is a type whose format varies (`.stl`). A file of an unlisted
 * type that turns out binary still goes to the OS on a double-click, by main's byte sniff (067 FR-117); it carries no
 * badge, because its name does not say so.
 *
 * Pure: no OS, no DOM.
 */
import type { PreviewProviderRegistry } from '../preview/provider.js';
import type { PreviewSettings } from '../preview/settings-types.js';

/** Binary formats no preview provider claims: throng cannot show them, so the OS opens them. */
export const OS_ONLY_EXTENSIONS: ReadonlySet<string> = new Set([
  // Word-processor documents and presentations.
  'doc', 'docx', 'docm', 'dot', 'dotx', 'dotm', 'odt', 'ott', 'pages', 'wpd', 'wps',
  'ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'odp', 'key',
  // Spreadsheet templates the spreadsheet preview does not read.
  'xlt', 'xltx', 'xltm', 'ots',
  // Images the image preview does not draw.
  'tif', 'tiff', 'psd', 'qoi', 'tga', 'svgz', 'heic', 'heif', 'xcf',
  // Archives and packages.
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', '7z', 'rar', 'jar', 'war',
  'deb', 'rpm', 'nupkg', 'vsix', 'appimage', 'msi', 'dmg', 'pkg', 'snap', 'flatpak', 'iso',
  // Programs and compiled code.
  'exe', 'dll', 'so', 'dylib', 'class', 'pyc', 'wasm',
  // Sound, video and fonts.
  'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus',
  'mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v',
  'ttf', 'otf', 'woff', 'woff2',
  // Binary 3D models, databases and key stores.
  'glb', 'fbx', '3mf',
  'db', 'sqlite', 'sqlite3', 'mdb', 'accdb', 'dbf',
  'p12', 'pfx',
]);

/** Whether a file called `name` opens in the OS default program rather than in throng. */
export function opensInDefaultProgram(
  name: string,
  registry: PreviewProviderRegistry,
  settings: PreviewSettings,
): boolean {
  const provider = registry.forPath(name);
  if (provider !== undefined) {
    return provider.kind === 'binary' && settings.providers[provider.id]?.enabled !== true;
  }
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return false;
  return OS_ONLY_EXTENSIONS.has(lower.slice(dot + 1));
}
