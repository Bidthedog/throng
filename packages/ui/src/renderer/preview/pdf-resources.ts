/**
 * Where PDF.js finds the data files it ships beside its code: the standard 14 fonts it draws a PDF's non-embedded
 * fonts with, and the CMaps that map a CJK font's character codes. Without them PDF.js warns on every page that
 * names one ("Ensure that the standardFontDataUrl API parameter is provided") and draws a fallback.
 *
 * `vite.config.ts` copies each folder in {@link PDF_RESOURCE_FOLDERS} from `pdfjs-dist` into the renderer's output
 * under {@link PDF_RESOURCE_DIR}, beside `index.html`. Every `getDocument` call spreads {@link pdfResourceParams}.
 *
 * The renderer runs from `file://`, which PDF.js does not fetch from its worker, so it reads these files on the
 * main thread with an XMLHttpRequest: same-origin, so the CSP's `default-src 'self'` covers it.
 */

/** The folder under the renderer's output that holds the copies. */
export const PDF_RESOURCE_DIR = 'pdfjs';

/** The `pdfjs-dist` folders copied into {@link PDF_RESOURCE_DIR}, each under its own name. */
export const PDF_RESOURCE_FOLDERS = ['standard_fonts', 'cmaps'] as const;

/** The `getDocument` parameters naming the copies. PDF.js needs each URL absolute, ending in `/`. */
export interface PdfResourceParams {
  standardFontDataUrl: string;
  cMapUrl: string;
  cMapPacked: true;
}

/** {@link PdfResourceParams} resolved against `base`: the document's own URL, the folder `index.html` is in. */
export function pdfResourceParams(base: string = document.baseURI): PdfResourceParams {
  return {
    standardFontDataUrl: new URL(`${PDF_RESOURCE_DIR}/standard_fonts/`, base).href,
    cMapUrl: new URL(`${PDF_RESOURCE_DIR}/cmaps/`, base).href,
    cMapPacked: true,
  };
}
