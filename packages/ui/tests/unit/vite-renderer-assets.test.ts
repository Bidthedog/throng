/**
 * Two renderer build plugins in `vite.config.ts` that keep the renderer's console clean:
 *
 * - `emptyDragImageFromBlob` — react-arborist's drag hook calls `react-dnd-html5-backend`'s `getEmptyImage`, which
 *   loads a `data:image/gif` URI that the renderer CSP's `img-src` blocks. The plugin resolves the library's own
 *   `./getEmptyImage.js` to `explorer/empty-drag-image.ts`, which loads the same image from a `blob:` URL.
 * - `shipPdfJsResources` — PDF.js warns on every page that names a non-embedded standard font unless its
 *   `standard_fonts/` (and, for CJK text, `cmaps/`) are reachable. The plugin copies both into the output where
 *   `pdf-resources.ts` points `getDocument`.
 *
 * Unit: each answer is a resolution or an emitted file name, which the plugin hooks give without a build.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Plugin } from 'vite';
import { emptyDragImageFromBlob, shipPdfJsResources } from '../../vite.config.js';
import { PDF_RESOURCE_DIR, PDF_RESOURCE_FOLDERS } from '../../src/renderer/preview/pdf-resources.js';

const here = dirname(fileURLToPath(import.meta.url));
const SHIM = join(here, '../../src/renderer/explorer/empty-drag-image.ts');
const require = createRequire(import.meta.url);

type ResolveId = (source: string, importer: string | undefined) => string | null;

function resolveIdOf(plugin: Plugin): ResolveId {
  const hook = plugin.resolveId as unknown;
  return (typeof hook === 'function' ? hook : (hook as { handler: ResolveId }).handler) as ResolveId;
}

describe('emptyDragImageFromBlob', () => {
  const resolveId = resolveIdOf(emptyDragImageFromBlob());

  it("resolves the backend's own getEmptyImage to the blob-backed module", () => {
    expect(resolveId('./getEmptyImage.js', '/repo/node_modules/react-dnd-html5-backend/dist/index.js')).toBe(SHIM);
    expect(resolveId('./getEmptyImage.js', 'C:\\repo\\node_modules\\react-dnd-html5-backend\\dist\\index.js')).toBe(SHIM);
  });

  it('leaves every other import alone', () => {
    expect(resolveId('./getEmptyImage.js', '/repo/node_modules/some-other-lib/dist/index.js')).toBeNull();
    expect(resolveId('./HTML5BackendImpl.js', '/repo/node_modules/react-dnd-html5-backend/dist/index.js')).toBeNull();
    expect(resolveId('./getEmptyImage.js', undefined)).toBeNull();
  });

  it('replaces a data: URI the CSP blocks with one that carries none', () => {
    const library = readFileSync(join(dirname(require.resolve('react-dnd-html5-backend')), 'getEmptyImage.js'), 'utf8');
    // The redirect is only needed while the library still inlines its image; when it stops, drop the plugin.
    expect(library).toContain('data:image/gif');
    const shim = readFileSync(SHIM, 'utf8');
    expect(shim).not.toMatch(/['"]data:/);
    expect(shim).toContain('URL.createObjectURL');
  });
});

describe('shipPdfJsResources', () => {
  it("emits every file of pdfjs-dist's standard fonts and CMaps under the folder getDocument is pointed at", () => {
    const emitted: string[] = [];
    const context = {
      emitFile: (file: { fileName: string }) => {
        emitted.push(file.fileName);
        return file.fileName;
      },
      error: (message: string) => {
        throw new Error(message);
      },
    };
    const hook = shipPdfJsResources().generateBundle as unknown as (this: typeof context) => void;
    hook.call(context);

    expect(PDF_RESOURCE_FOLDERS).toEqual(['standard_fonts', 'cmaps']);
    expect(emitted).toContain(`${PDF_RESOURCE_DIR}/standard_fonts/LiberationSans-Regular.ttf`);
    expect(emitted).toContain(`${PDF_RESOURCE_DIR}/standard_fonts/FoxitSerif.pfb`);
    expect(emitted).toContain(`${PDF_RESOURCE_DIR}/cmaps/UniJIS-UCS2-H.bcmap`);
    // The font licences travel with the fonts.
    expect(emitted).toContain(`${PDF_RESOURCE_DIR}/standard_fonts/LICENSE_FOXIT`);
    expect(emitted).toContain(`${PDF_RESOURCE_DIR}/standard_fonts/LICENSE_LIBERATION`);
  });
});
