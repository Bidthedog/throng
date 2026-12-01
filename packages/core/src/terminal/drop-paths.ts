import { bracketedPasteOf } from './bracketed-paste.js';

/**
 * Formatting for a path dropped from File Explorer onto a terminal (024 US2, #155). Pure. No OS/DOM.
 *
 * The rule (FR-005): wrap a path in double quotes ONLY when it contains whitespace — otherwise insert
 * it bare — and escape nothing else, so a `$` or `&` in a name passes through exactly as the Copy Path
 * default would render it. Several dragged items join with a single space, each quoted independently
 * (FR-004a), producing one atomic insert.
 */

/** Double-quote a path iff it contains whitespace; otherwise return it unchanged. */
export function quoteDropPath(path: string): string {
  return /\s/.test(path) ? `"${path}"` : path;
}

/** Join dropped item paths into the terminal insert text: space-separated, each quoted per FR-005. */
export function formatDroppedPaths(paths: readonly string[]): string {
  return paths.map(quoteDropPath).join(' ');
}

// ---------------------------------------------------------------------------------------------
// 082 FR-048 to FR-051 — a drop reaches the shell as one literal argument per item.
// ---------------------------------------------------------------------------------------------

/** The quoting a shell flavour takes. */
export type DropShell = 'posix' | 'powershell' | 'cmd';

/** The quoting family of a built-in or user flavour, from its id. Anything that is not PowerShell or cmd quotes as POSIX. */
export function dropShellOf(flavourId: string): DropShell {
  const id = flavourId.toLowerCase();
  if (id.includes('powershell') || id.includes('pwsh')) return 'powershell';
  if (id === 'cmd') return 'cmd';
  return 'posix';
}

/** Characters that make a bare name more than one literal argument, per family. Whitespace is handled separately. */
const BARE_BREAKERS: Readonly<Record<DropShell, RegExp>> = {
  posix: /["'\\$`;&|<>()*?[\]#~!{}^]/,
  powershell: /["'`$;&|<>(){},\u2018\u2019\u201a\u201b\u201c\u201d\u201e]/,
  cmd: /["&|<>^()%,;=]/,
};

/** Characters that still make a double-quoted name more than one literal argument, per family. */
const QUOTED_BREAKERS: Readonly<Record<DropShell, RegExp>> = {
  posix: /["\\$`!]/,
  powershell: /["`$\u201c\u201d\u201e]/,
  cmd: /["%]/,
};

// eslint-disable-next-line no-control-regex -- a control character in a name is what is being refused
const CONTROL = /[\u0000-\u001f\u007f]/;

/** The one literal argument for `name` in `shell`, or `null` when no form carries it. */
function dropArgument(name: string, shell: DropShell): string | null {
  // Typed into a terminal, a line break or an escape is not part of a name: it runs, or it steers the display.
  if (CONTROL.test(name)) return null;
  const whitespace = /\s/.test(name);
  if (!whitespace && !BARE_BREAKERS[shell].test(name)) return name; // 024 FR-005: bare
  if (whitespace && !BARE_BREAKERS[shell].test(name.replace(/\s/g, '')) && !QUOTED_BREAKERS[shell].test(name)) {
    return `"${name}"`; // 024 FR-005: double-quoted for whitespace
  }
  switch (shell) {
    case 'posix':
      return `'${name.replace(/'/g, "'\\''")}'`;
    case 'powershell':
      // Every character PowerShell reads as a single quote is doubled inside a single-quoted string.
      return `'${name.replace(/['\u2018\u2019\u201a\u201b]/g, (q) => q + q)}'`;
    case 'cmd':
      // Inside double quotes cmd reads nothing but `%` and the quote; both are refused above or here.
      return QUOTED_BREAKERS.cmd.test(name) ? null : `"${name}"`;
  }
}

export type DropText = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly name: string };

/**
 * The text a drop inserts: each name as one literal argument for `shell`, joined by a space. When any name has no such
 * form the whole drop is refused, naming the first, so nothing is inserted (FR-049).
 */
export function formatDroppedPathsFor(paths: readonly string[], shell: DropShell): DropText {
  const parts: string[] = [];
  for (const name of paths) {
    const argument = dropArgument(name, shell);
    if (argument === null) return { ok: false, name };
    parts.push(argument);
  }
  return { ok: true, text: parts.join(' ') };
}

/**
 * What goes to the shell for a drop (FR-050, 024 FR-004b): the text as one bracketed paste when the program has enabled
 * one, then a space and one step left, so the cursor sits before it. No items insert nothing.
 */
export function dropInsertion(paths: readonly string[], shell: DropShell, bracketed: boolean): DropText {
  if (paths.length === 0) return { ok: true, text: '' };
  const formatted = formatDroppedPathsFor(paths, shell);
  if (!formatted.ok) return formatted;
  return { ok: true, text: `${bracketed ? bracketedPasteOf(formatted.text) : formatted.text} \u001b[D` };
}
