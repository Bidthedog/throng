/**
 * 082 FR-064 — is a value read from a theme file a colour, and nothing else?
 *
 * A theme is a file the user, or a program, can write, and its colours reach every window as CSS. A value may therefore
 * be used only as a colour: a hex colour, a colour function over numbers, or a colour keyword. Anything else, including
 * any value that carries markup, a style rule, a quote, a comment or a reference, is not a colour, and the caller falls
 * back to the token's default. The check is on the whole value, so there is no partial colour to keep.
 */
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL = /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\(\s*[-+0-9a-z.%\s,/]*\)$/i;
const KEYWORD = /^[a-z]{3,24}$/i;
const MAX_LENGTH = 96;

export function isCssColour(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (text.length === 0 || text.length > MAX_LENGTH) return false;
  if (text.includes('/*')) return false;
  return HEX.test(text) || FUNCTIONAL.test(text) || KEYWORD.test(text);
}

/** `value` when it is a colour, else `fallback`. */
export function cssColourOr(value: unknown, fallback: string): string {
  return isCssColour(value) ? value.trim() : fallback;
}
