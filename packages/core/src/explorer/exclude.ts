/**
 * Exclude-glob matching for the file tree (004, FR-005a, research D12). Hides
 * entries whose root-relative path matches the active glob list. The default
 * list is the VS Code `files.exclude` defaults. Pure (picomatch is pure JS).
 */
import picomatch from 'picomatch';
import { searchExcludeGlobs } from '../search/search-exclude.js';

/**
 * Default exclude globs — the VS Code `files.exclude` defaults, plus `**\/node_modules` (FR-070).
 *
 * The first six are the VS Code list verbatim, in its canonical order, and they are what this
 * constant shipped as up to and including shipped-defaults version 4.
 *
 * The seventh is throng's own, added by 033 FR-070 and NOT part of the VS Code list. It changes the
 * File Explorer tree for every project on the shipped default, which is the intent rather than a
 * side effect: FR-006's whole claim is that there is one answer to "is this file hidden?", and a
 * dependency tree the user never edits was the loudest place that answer was the wrong one.
 *
 * Adding an entry here reaches FRESH installs only. First-run `seed()` materialises the whole
 * settings document, so an existing install holds the previous array literally and `parseAppSettings`
 * honours it — reaching those users needs the `SHIPPED_DEFAULTS_VERSION` bump and the guarded
 * settings migration in `shipped-defaults.ts` as well (FR-070a). See `V4_EXCLUDE_GLOBS` there.
 */
export const DEFAULT_EXCLUDE_GLOBS: readonly string[] = [
  // The VS Code `files.exclude` defaults.
  '**/.git',
  '**/.svn',
  '**/.hg',
  '**/CVS',
  '**/.DS_Store',
  '**/Thumbs.db',
  // throng's own (033, FR-070).
  '**/node_modules',
];

/**
 * Compile a glob list ONCE into the predicate the tree and the file index both ask
 * (033, contracts/file-index.md §1).
 *
 * Compiling is the expensive half and it depends only on the LIST, so a walk over 50,000 paths
 * compiles once rather than 50,000 times. `dot: true` so dotted names (`.git`, `.DS_Store`) match.
 * An empty glob list excludes nothing and compiles nothing at all.
 */
export function compileExcluder(globs: readonly string[]): (relPath: string) => boolean {
  if (globs.length === 0) return () => false;
  const isMatch = picomatch(globs as string[], { dot: true, noextglob: true });
  // The root itself has no relative path, and the project is never excluded from itself.
  return (relPath: string) => relPath.length > 0 && isMatch(relPath);
}

/**
 * Turn a project's hidden list ("Hide in this project", **Hidden in File Explorer**) into globs for
 * {@link compileExcluder}.
 *
 * Each entry is a glob in the same syntax as the project's Find in Files list (#827): the two lists
 * share {@link searchExcludeGlobs}, so an entry means the same in either. A path chosen from a menu is
 * stored escaped (`pathToSearchGlob`), so `a[1].ts` still hides that file and not `a1.ts`.
 *
 * Each entry also yields `entry/**`: the tree hides a folder by removing its node, but the file
 * index is flat and would otherwise go on listing the files beneath a hidden folder. Its output is
 * appended to the glob list and compiled by the same `compileExcluder`, so there is one predicate and
 * one answer to "is this file hidden?".
 */
export function hiddenPathGlobs(paths: readonly string[]): string[] {
  return searchExcludeGlobs({ global: [], useGlobal: false, project: paths, extra: [] });
}

/**
 * True when `relPath` (root-relative, POSIX) matches any of `globs`.
 *
 * One call, one compile. Over a set of paths, compile once with `compileExcluder` and reuse it.
 */
export function isExcluded(relPath: string, globs: readonly string[]): boolean {
  return compileExcluder(globs)(relPath);
}
