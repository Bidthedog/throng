/**
 * Whether raw HTML in a document has left an element open (#922).
 *
 * A long document is sanitised in pieces, each parsed on its own, while a browser parsing the whole of it carries an
 * open element from one block into the next. So a piece may end only where nothing is open. Wrong in one direction only:
 * markup this cannot follow counts as open, which costs a longer piece and never a different document.
 *
 * READ ONCE, LEFT TO RIGHT. This runs in one go over whatever a file holds, so its time must grow with the length alone.
 * One pattern for a whole tag took three seconds over 2 KB of `<div <a<a<a…`. Each pattern here starts where the last
 * one ended, and its repeats share no character with what follows them.
 */

const NAME = /<(\/?)([a-z][^\t\n\f\r />]*)/iy;
/** Blanks and slashes, then one attribute's name, and the `=` that says a value follows. */
const ATTRIBUTE = /[\t\n\f\r /]*(?:[^\t\n\f\r />][^\t\n\f\r />=]*(?:[\t\n\f\r ]*(=)[\t\n\f\r ]*)?)?/y;
const UNQUOTED = /[^\t\n\f\r >]*/y;
const COMMENT_END = /--!?>/g;

const NO_CONTENT: ReadonlySet<string> = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

/** Where `pattern` ends its match in `html` from `at`, or -1. */
function matchFrom(pattern: RegExp, html: string, at: number): { end: number; found: RegExpExecArray } | null {
  pattern.lastIndex = at;
  const found = pattern.exec(html);
  return found === null ? null : { end: pattern.lastIndex, found };
}

/** One past the `>` that ends the tag whose attributes start at `at`, or -1 when it never ends. */
function tagEnd(html: string, at: number): number {
  let here = at;
  while (here < html.length) {
    if (html[here] === '>') return here + 1;
    const attribute = matchFrom(ATTRIBUTE, html, here)!;
    here = attribute.end;
    if (attribute.found[1] === undefined) continue;
    const quote = html[here];
    if (quote === '"' || quote === "'") {
      here = html.indexOf(quote, here + 1) + 1;
      if (here === 0) return -1;
    } else {
      here = matchFrom(UNQUOTED, html, here)!.end;
    }
  }
  return -1;
}

/** One past the end of the comment whose `<!--` is at `at`, or -1. `<!-->` and `<!--->` end at once. */
function commentEnd(html: string, at: number): number {
  if (html.startsWith('>', at + 4)) return at + 5;
  if (html.startsWith('->', at + 4)) return at + 6;
  return matchFrom(COMMENT_END, html, at + 4)?.end ?? -1;
}

export class OpenHtml {
  private readonly open = new Map<string, number>();
  private lost = false;

  /** Read one run of raw HTML, in document order. */
  read(html: string): void {
    for (let at = html.indexOf('<'); at >= 0 && !this.lost; at = html.indexOf('<', at)) {
      const end = this.markup(html, at);
      if (end < 0) this.lost = true; // it never ends here
      at = end;
    }
  }

  /** Read what starts with the `<` at `at`. Answers where it ends, or -1 when it does not. */
  private markup(html: string, at: number): number {
    if (html.startsWith('<!--', at)) return commentEnd(html, at);
    const tag = matchFrom(NAME, html, at);
    if (tag === null) {
      // `<!…`, `<?…` and `</` before anything but a letter run to the next `>`; any other `<` is text.
      return /[!?/]/.test(html[at + 1] ?? '') ? html.indexOf('>', at) + 1 || -1 : at + 1;
    }
    const end = tagEnd(html, tag.end);
    if (end >= 0) this.count(tag.found[2]!.toLowerCase(), tag.found[1] === '/');
    return end;
  }

  private count(name: string, closing: boolean): void {
    if (NO_CONTENT.has(name)) return;
    const count = this.open.get(name) ?? 0;
    if (!closing) this.open.set(name, count + 1);
    else if (count > 1) this.open.set(name, count - 1);
    else this.open.delete(name); // closing what is not open does nothing
  }

  get any(): boolean {
    return this.lost || this.open.size > 0;
  }
}
