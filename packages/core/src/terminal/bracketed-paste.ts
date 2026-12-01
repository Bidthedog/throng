/**
 * Bracketed paste (DEC private mode 2004) as one write: the text between the start and end markers, with nothing in it that
 * could be read as a marker (082 FR-043, FR-050). Shared by the paste route and the drop route.
 */
const BRACKET_START = '\x1b[200~';
const BRACKET_END = '\x1b[201~';

/**
 * `text` as one bracketed paste. The escape character, and the eight-bit control characters that stand for one, are
 * removed from the content, so nothing in it can form the end marker: the shell receives the whole paste inside the one
 * bracket.
 */
export function bracketedPasteOf(text: string): string {
  // eslint-disable-next-line no-control-regex -- the point is to remove exactly these characters
  const safe = text.replace(/[\u001b\u0080-\u009f]/g, '');
  return `${BRACKET_START}${safe}${BRACKET_END}`;
}
