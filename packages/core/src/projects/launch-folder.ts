/**
 * The folder a launch asks to open, as an absolute path (067 FR-022, FR-023). OS-free, so the launching process
 * resolves a relative path against its own working directory before anything reaches a running instance.
 */
export function parseLaunchFolder(argv: readonly string[], cwd: string, packaged: boolean): string | null {
  // A development launch is `electron [switches] <app entry> [folder]`: the first positional is the entry.
  const positionals = argv.slice(1).filter((arg) => arg !== '' && !arg.startsWith('-'));
  const given = positionals[packaged ? 0 : 1];
  if (given === undefined) return null;
  const positional = repairFolderArgument(given);
  const windows = cwd.includes('\\') || /^[A-Za-z]:/.test(cwd);
  if (isAbsolute(positional, windows)) return positional;
  return join(cwd, positional, windows);
}

/**
 * The folder an argument names once the quoting the OS applied to its trailing separator is undone (082 FR-025). A path ending
 * in a backslash, inside quotes, reaches the program with the closing quote escaped: `"D:\"` arrives as `D:"`, followed by
 * whatever else was on the line. The file-manager entry appends a separator and a dot (`%V\.`) so that never happens, and
 * this reads both forms. A drive with no separator is its root.
 */
function repairFolderArgument(arg: string): string {
  const swallowed = /^([A-Za-z]):"/.exec(arg);
  if (swallowed) return `${swallowed[1]}:\\`;
  let path = arg.replace(/"+$/, '');
  if (/^([A-Za-z]:|\\\\)/.test(path)) path = path.replace(/[\\/]+\.$/, '');
  const drive = /^([A-Za-z]):[\\/]*$/.exec(path);
  return drive ? `${drive[1]}:\\` : path;
}

function isAbsolute(path: string, windows: boolean): boolean {
  return windows ? /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\') : path.startsWith('/');
}

function join(cwd: string, relative: string, windows: boolean): string {
  const separator = windows ? '\\' : '/';
  const parts = cwd.split(windows ? /[\\/]/ : '/').filter((part, index) => part !== '' || index === 0);
  for (const part of relative.split(windows ? /[\\/]/ : '/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length > 1) parts.pop();
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join(separator);
  return joined === '' ? separator : joined;
}
