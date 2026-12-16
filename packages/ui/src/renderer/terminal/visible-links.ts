import { logExpected } from '@throng/core';
import type { MarkedLink } from './link-marks.js';
import type { HoveredLink } from './hovered-link.js';

/** One row of the body menu's Links submenu: the link as the screen shows it, and what choosing it opens. */
export interface VisibleTerminalLink {
  readonly label: string;
  readonly link: HoveredLink;
}

/**
 * The links marked in view, top to bottom, one row per link: what the terminal body menu's Links submenu lists, so a
 * link can be followed without the pointer. `toLink` turns a mark into what a Ctrl+click on it would follow, or null
 * for a mark that is no link (an OSC 8 target the user cannot follow). With `view` (the buffer rows on screen, 1-based
 * and inclusive, as a mark's range), a mark with no row on screen is left out: a joined line crossing the top or
 * bottom of the view marks links the user cannot see.
 */
export function visibleLinksOf(
  marks: readonly MarkedLink[],
  toLink: (mark: MarkedLink) => HoveredLink | null,
  view?: { readonly top: number; readonly bottom: number },
): VisibleTerminalLink[] {
  const seen = new Set<string>();
  const out: VisibleTerminalLink[] = [];
  const ordered = [...marks].sort((a, b) => a.range.start.y - b.range.start.y || a.range.start.x - b.range.start.x);
  for (const mark of ordered) {
    if (view !== undefined && (mark.range.end.y < view.top || mark.range.start.y > view.bottom)) continue;
    const link = toLink(mark);
    if (link === null) continue;
    // #442: one row per place a link opens, the first mark of it naming the row.
    const key = targetKey(link);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: mark.text + (mark.positionText ?? ''), link });
  }
  return out;
}

/**
 * Where a link opens, spelled one way: the address of a web link; for a file, its path with `file://` taken off and
 * decoded, `\` as `/`, a leading `./` dropped, then the line and column. Main still resolves whichever text is chosen,
 * so two spellings that resolve alike only ever lose a duplicate row.
 */
function targetKey(link: HoveredLink): string {
  if (link.kind === 'web') return `web ${link.uri}`;
  let path = link.request.text;
  if (/^file:/i.test(path)) {
    try {
      path = decodeURIComponent(new URL(path).pathname);
    } catch (error) {
      logExpected('visible-links: read the path of a file link', 'not a URL after all; the link is compared as written', error);
    }
  }
  path = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  const position = link.position === undefined ? '' : `:${link.position.line}:${link.position.column ?? ''}`;
  return `file ${path}${position}`;
}
