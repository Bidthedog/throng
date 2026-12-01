/**
 * 082 FR-065 — a cheap identity for a document's text: its length and a hash of every character. The CSV grid names the
 * text it is showing with it, so main can refuse an edit that was made against a reading the document has since left,
 * and column widths can tell which edit's text a file has returned to.
 */
export function textFingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash}`;
}
