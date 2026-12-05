import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { PDF_RESOURCE_DIR, PDF_RESOURCE_FOLDERS } from './src/renderer/preview/pdf-resources.js';

/**
 * PDF.js's standard fonts and CMaps, copied from `pdfjs-dist` into the output under `PDF_RESOURCE_DIR`, where
 * `pdf-resources.ts` points every `getDocument` call. Without them PDF.js warns on every page that names a
 * non-embedded standard font and draws it with a fallback.
 */
export function shipPdfJsResources(): Plugin {
  const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return {
    name: 'throng:pdfjs-resources',
    apply: 'build',
    generateBundle() {
      for (const folder of PDF_RESOURCE_FOLDERS) {
        const from = join(pdfjsRoot, folder);
        const files = readdirSync(from, { withFileTypes: true }).filter((entry) => entry.isFile());
        if (files.length === 0) this.error(`pdfjs-dist ships no ${folder} at ${from}`);
        for (const file of files) {
          this.emitFile({ type: 'asset', fileName: `${PDF_RESOURCE_DIR}/${folder}/${file.name}`, source: readFileSync(join(from, file.name)) });
        }
      }
    },
  };
}

/** The module react-arborist's drag hook reaches `getEmptyImage` through, and the one that replaces it. */
const LIBRARY_EMPTY_IMAGE = { source: './getEmptyImage.js', importer: /[\\/]react-dnd-html5-backend[\\/]dist[\\/]index\.js$/ };
const EMPTY_DRAG_IMAGE = fileURLToPath(new URL('./src/renderer/explorer/empty-drag-image.ts', import.meta.url));

/**
 * `react-dnd-html5-backend`'s `getEmptyImage` loads a `data:image/gif` URI, which the renderer CSP's `img-src` blocks;
 * react-arborist calls it for every tree row. This resolves the library's own `./getEmptyImage.js` to
 * `explorer/empty-drag-image.ts`, the same transparent image from a `blob:` URL, rather than widening `img-src`.
 */
export function emptyDragImageFromBlob(): Plugin {
  return {
    name: 'throng:empty-drag-image',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source !== LIBRARY_EMPTY_IMAGE.source || importer === undefined) return null;
      return LIBRARY_EMPTY_IMAGE.importer.test(importer) ? EMPTY_DRAG_IMAGE : null;
    },
  };
}

/**
 * Vite's "Some chunks are larger than 500 kB" is only a WARNING, so it scrolled past on every build
 * while the app chunk grew through it (047 took it to 525 kB). This makes the same condition, at
 * Vite's default 500 kB, fail the build — and so the gate's build stage and every PR. The fix is a
 * chunk rule in `chunkFor` below, never a raised limit. The limit is this guard's own constant:
 * Vite's `chunkSizeWarningLimit` is set above the largest UNSPLITTABLE_LAZY_MODULES chunk only so
 * its reporter does not warn about the chunks this guard has already admitted.
 */
/**
 * 054 — the only chunks allowed over the limit: each is ONE pre-bundled third-party module, which no rule
 * in `chunkFor` can split, and each is reached only through Mermaid's own lazy `import()` (so
 * `failOnEagerPreview` holds it out of every eagerly loaded chunk). A chunk qualifies only when it holds
 * exactly one module and that module matches an entry here; anything else over the limit still fails.
 */
const UNSPLITTABLE_LAZY_MODULES: readonly { pattern: RegExp; why: string }[] = [
  {
    pattern: /\/node_modules\/@mermaid-js\/parser\/dist\/chunks\/mermaid-parser\.core\/chunk-[A-Z0-9]+\.mjs$/,
    why: "Mermaid's generated Langium grammar, shipped as one file and loaded with the first diagram",
  },
  { pattern: /\/node_modules\/elkjs\/lib\/elk\.bundled\.js$/, why: 'the ELK layout engine, one bundled file, loaded only for an elk-layout diagram' },
];

/** The chunk size limit, in kB. Vite's own default; see {@link failOnOversizedChunks}. */
const CHUNK_LIMIT_KB = 500;

function failOnOversizedChunks(): Plugin {
  const limitKb = CHUNK_LIMIT_KB;
  return {
    name: 'throng:fail-on-oversized-chunks',
    apply: 'build',
    generateBundle(_options, bundle) {
      const oversized = Object.values(bundle)
        .filter((out) => out.type === 'chunk')
        .filter((chunk) => {
          const ids = chunk.moduleIds.map((m) => m.replace(/\\/g, '/'));
          return !(ids.length === 1 && UNSPLITTABLE_LAZY_MODULES.some((u) => u.pattern.test(ids[0] as string)));
        })
        .map((chunk) => ({ name: chunk.fileName, kb: Buffer.byteLength(chunk.code) / 1000 }))
        .filter((c) => c.kb > limitKb);
      if (oversized.length > 0) {
        this.error(
          `chunks over ${limitKb} kB — split them with a rule in chunkFor (vite.config.ts): ` +
            oversized.map((c) => `${c.name} ${c.kb.toFixed(2)} kB`).join(', '),
        );
      }
    },
  };
}

/**
 * The Markdown preview pipeline's libraries (R21): loaded by dynamic import on the first preview mount.
 * `chunkFor` routes them to the `preview` chunk and `failOnEagerPreview` proves that chunk stays lazy.
 */
// 075 — `markdown-it-obsidian-callouts`, the callout parser, rides with markdown-it.
const PREVIEW_VENDOR = /\/node_modules\/(markdown-it|markdown-it-obsidian-callouts|linkify-it|mdurl|uc\.micro|punycode\.js|entities|dompurify|yaml)\//;

/**
 * The Mermaid diagram renderer and the packages it pulls in (054 R5, FR-047): imported only by
 * `preview/diagram/mermaid-renderer.ts`'s dynamic `import('mermaid')`, so a preview without a diagram —
 * and the app's startup — never loads it. `dompurify` is shared with the preview pipeline and stays in
 * `preview`.
 */
const DIAGRAM_VENDOR =
  /\/node_modules\/(mermaid|@mermaid-js\/[^/]+|@braintree\/sanitize-url|@iconify\/[^/]+|@upsetjs\/venn\.js|chevrotain|@chevrotain\/[^/]+|langium|vscode-[a-z-]+|cose-base|cytoscape[a-z-]*|d3|d3-[a-z-]+|dagre-d3-es|dayjs|delaunator|elkjs|es-toolkit|hachure-fill|internmap|katex|khroma|layout-base|lodash-es|marked|path-data-parser|points-on-curve|points-on-path|robust-predicates|roughjs|rw|stylis|ts-dedent|uuid)\//;

/** 073 — the grid previews' libraries: the virtualiser (lazy, with the body) and SheetJS (worker-only). */
const GRID_VENDOR = /\/node_modules\/(@tanstack\/react-virtual|@tanstack\/virtual-core|xlsx)\//;

/**
 * 073 FR-009 (T081) — core's CSV parser, its minimal-change writer and the grid operations built on them. Only the grid
 * bodies (behind their views' dynamic imports) and the parse worker use them in the renderer, so they ride with the
 * grid rather than in `core`, which every window loads at startup. The cell-text helpers and the clipboard formats stay
 * in `core`: the preview chrome and the resource monitor read them eagerly. The renderer imports them from
 * `@throng/core/csv`: through the `@throng/core` barrel the bundler routes them via the eager `core` chunk whatever
 * chunk they are assigned.
 */
const CORE_CSV = /\/packages\/core\/(?:src|dist)\/csv\/(?:index|csv-model|csv-edit|grid-operation|record-lines)\.[jt]s$/;

/**
 * 074 R5 (FR-065), 075 FR-068a — PDF.js, imported only by `preview/pdf-library.ts`'s dynamic import, which the PDF
 * Preview and Print Preview share, so no window and no other preview loads it with the app. Its worker is a separate module file the renderer starts itself.
 */
const PDF_VENDOR = /\/node_modules\/pdfjs-dist\//;

/** Every lazily-loaded vendor set, as the eager guard below checks them. */
const LAZY_VENDOR = [
  { pattern: PREVIEW_VENDOR, what: 'the Markdown preview pipeline loads with the app (R21)' },
  { pattern: DIAGRAM_VENDOR, what: 'the Mermaid diagram renderer loads with the app (054 FR-047)' },
  // 073 FR-009 — the grid's virtualiser arrives with the first grid preview; SheetJS only inside its worker.
  { pattern: GRID_VENDOR, what: 'the data grid or the workbook reader loads with the app (073 FR-009)' },
  { pattern: CORE_CSV, what: 'the CSV parser and writer load with the app (073 FR-009)' },
  { pattern: PDF_VENDOR, what: 'the PDF renderer loads with the app (074 FR-065)' },
];

/**
 * A chunk rule cannot make code lazy, only a dynamic import can — and one chunk rule that swept the
 * lazily-imported Markdown body into an eagerly-loaded chunk turned every such import into a no-op,
 * loading the whole pipeline with the app (Rolldown said so only as an INEFFECTIVE_DYNAMIC_IMPORT
 * warning). This fails the build when any entry reaches a `PREVIEW_VENDOR` or `DIAGRAM_VENDOR` module
 * through static imports alone.
 */
function failOnEagerPreview(): Plugin {
  return {
    name: 'throng:fail-on-eager-preview',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.values(bundle)
          .filter((out) => out.type === 'chunk')
          .map((chunk) => [chunk.fileName, chunk]),
      );
      const eager = new Set<string>();
      const pending = [...chunks.values()].filter((c) => c.isEntry).map((c) => c.fileName);
      while (pending.length > 0) {
        const name = pending.pop()!;
        if (eager.has(name)) continue;
        eager.add(name);
        pending.push(...(chunks.get(name)?.imports ?? []));
      }
      for (const { pattern, what } of LAZY_VENDOR) {
        const offenders = [...eager].filter((name) =>
          chunks.get(name)!.moduleIds.some((id) => pattern.test(id.replace(/\\/g, '/'))),
        );
        if (offenders.length > 0) {
          this.error(
            `${what} — eager chunks holding it: ` +
              `${offenders.join(', ')}. Keep the modules behind its dynamic imports out of eager chunks in chunkFor.`,
          );
        }
      }
    },
  };
}

/**
 * What only the main window draws: its app and the libraries behind its panels. None of it may load in the
 * Resource Monitor window before that window's first paint — see {@link failOnHeavyMonitor}.
 *
 * CodeMirror is not on the list, though only the editor draws with it: `@throng/core`'s search models use
 * its `SearchQuery` and `Text`, and the package's one barrel re-exports them, so every window that uses
 * `@throng/core` loads CodeMirror (~0.4 MB with the lezer runtime). Taking that off the monitor needs core's
 * search models behind an entry of their own, which is a change to the package's surface, not to chunking.
 */
const MAIN_WINDOW_ONLY =
  /\/src\/renderer\/(composition-root\.tsx|app\.tsx|subworkspace-app\.tsx|terminal\/|editor\/|preview\/|explorer\/)|\/node_modules\/(@xterm|@dnd-kit|react-arborist)\//;

/**
 * 055 SC-002 — the monitor window is shown with its loading state within 1 s of the click. Its cold open is
 * almost all script loading and evaluation, so what its chunk statically imports IS the budget: a chunk rule
 * that puts one main-window module beside a monitor module makes the monitor load the whole workspace before
 * it paints (it did, through `use-estimates-reporter.ts` in `app-resources`, and through `@throng/core`
 * importing `picomatch` from a `vendor` chunk that also held CodeMirror and react-arborist). The source graph
 * is pinned in `monitor-window-first-paint.test.ts`; this pins the chunk graph, which only the build can see.
 */
function failOnHeavyMonitor(): Plugin {
  return {
    name: 'throng:fail-on-heavy-monitor',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.values(bundle)
          .filter((out) => out.type === 'chunk')
          .map((chunk) => [chunk.fileName, chunk]),
      );
      const holds = (name: string, pattern: RegExp): boolean =>
        chunks.get(name)!.moduleIds.some((id) => pattern.test(id.replace(/\\/g, '/')));
      const start = [...chunks.keys()].filter((name) => holds(name, /\/src\/renderer\/(main|resources\/monitor-app)\.tsx$/));
      if (start.length < 2) this.error(`the renderer entry or the monitor app is missing from the bundle (found ${start.join(', ')})`);
      // Breadth first, remembering who imported each chunk, so the error can name the path that leaked.
      const via = new Map<string, string | null>(start.map((name) => [name, null]));
      const queue = [...start];
      while (queue.length > 0) {
        const name = queue.shift()!;
        for (const next of chunks.get(name)?.imports ?? []) {
          if (via.has(next)) continue;
          via.set(next, name);
          queue.push(next);
        }
      }
      const path = (name: string): string => {
        const steps = [name];
        for (let at = via.get(name); at != null; at = via.get(at)) steps.unshift(at);
        return steps.join(' → ');
      };
      const offenders = [...via.keys()].filter((name) => holds(name, MAIN_WINDOW_ONLY));
      if (offenders.length > 0) {
        this.error(
          `the Resource Monitor window loads the main window's code before its first paint (055 SC-002): ` +
            `${offenders.map(path).join('; ')}. Keep main-window modules out of the chunks the monitor imports, in chunkFor.`,
        );
      }
    },
  };
}

/**
 * The `@lezer/*` packages that are the parser RUNTIME rather than a language: the LR engine, the
 * syntax-tree model and the highlight tags. Every grammar depends on them, so they stay in one
 * shared chunk; everything else under `@lezer/` is a language's parse tables and rides with it.
 */
const SHARED_LEZER = new Set(['common', 'lr', 'highlight']);

// Renderer build pipeline (research D2). The renderer is a React 19 app bundled
// by Vite; main and preload stay on `tsc`. Output goes to `dist/renderer` so the
// Electron main process can `loadFile` it. `base: './'` keeps asset URLs relative
// for `file://` loading inside Electron.
export default defineConfig({
  root: fileURLToPath(new URL('./src/renderer', import.meta.url)),
  base: './',
  plugins: [
    react(),
    emptyDragImageFromBlob(),
    shipPdfJsResources(),
    failOnOversizedChunks(),
    failOnEagerPreview(),
    failOnHeavyMonitor(),
  ],
  // Force a single React/ReactDOM instance regardless of how npm hoists the
  // workspace tree. Without this, a stale nested `react` in a package's
  // node_modules bundles a second React copy, leaving hook consumers (e.g.
  // @dnd-kit) with a null dispatcher — "Cannot read properties of null
  // (reading 'useMemo')" at render.
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/renderer', import.meta.url)),
    emptyOutDir: true,
    sourcemap: true,
    // Not the limit — `failOnOversizedChunks` enforces CHUNK_LIMIT_KB. This only quiets Vite's reporter
    // for the admitted unsplittable chunks (ELK is ~1.43 MB).
    chunkSizeWarningLimit: 2000,
    /*
     * Vite 8 bundles with Rolldown. Its `manualChunks` compatibility layer pulls every captured module's
     * dependencies into the same chunk, which put `@codemirror/view` in `core` and the shared lezer
     * runtime in whichever grammar came first — making that grammar eager. The native `codeSplitting`
     * groups with `includeDependenciesRecursively: false` keep each module where the rules below put it;
     * `strictExecutionOrder` and `preserveEntrySignatures: false` are what Rolldown requires alongside it
     * so the split chunks still run in import order.
     */
    rolldownOptions: {
      preserveEntrySignatures: false,
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [{ name: chunkFor, debugName: 'chunkFor' }],
        },
      },
    },
  },
});

/**
 * The chunk a module belongs to, or `null` for the app's own code (Rolldown's automatic chunking).
 *
 * Split the heavy third-party libs into their own chunks so the app chunk stays small (and each vendor is
 * cached independently). This also clears Vite's 500 kB single-chunk warning. Route by module path (not
 * package name) so shared deps land in exactly one chunk — no empty chunks. Ids are normalised to `/`
 * first: on Windows they can carry backslashes.
 */
function chunkFor(rawId: string): string | null {
  const id = rawId.replace(/\\/g, '/');
  // `@throng/core` — the domain layer every window kind shares, most of it the settings and theme
  // metadata. Its own chunk, like a vendor, so no window's app chunk carries it (044: the workspace
  // chunk passed 500 kB).
  if (CORE_CSV.test(id)) return 'app-preview-grid';
  if (/\/packages\/core\//.test(id)) return 'core';
  // The preview panel and its providers — the app's own code, but its largest self-contained area.
  // Its own chunk keeps the app chunk under 500 kB (047 took it to 525 kB).
  // The Markdown provider's body sits behind `view.ts`'s dynamic imports (R21), so it gets a chunk of
  // its own: in `app-preview`, which the app loads eagerly, those imports would load nothing new.
  // 075 FR-046 — the maths typesetter imports KaTeX and its stylesheet; the body reaches it by `import()` only when
  // a document holds maths, so it is a chunk of its own, never part of the Markdown body's.
  if (/\/src\/renderer\/preview\/providers\/markdown\/math-typeset\.ts$/.test(id)) return 'app-preview-math';
  // 054 FR-042 and 074 FR-065 — every provider's body sits behind its view's dynamic import for the same
  // reason, so each provider folder gets a chunk of its own. The HTML provider's sanitiser imports DOMPurify,
  // which in `app-preview` would load the whole `preview` vendor chunk with the app.
  const provider = /\/src\/renderer\/preview\/providers\/([a-z]+)\/(?!view\.ts$)/.exec(id);
  if (provider) return `app-preview-${provider[1]}`;
  // 054 FR-047 — the two diagram modules that import a lazy vendor (mermaid; DOMPurify for the SVG profile)
  // are reached only by the block registry's `import()`, so they get a chunk of their own. The diagram's
  // React components and the rasteriser import neither and ride with whatever imports them.
  if (/\/src\/renderer\/preview\/diagram\/(mermaid-renderer|svg-sanitise)\.ts$/.test(id)) return 'app-preview-diagram';
  // 073 FR-009 — the two grid providers' bodies and the shared grid, behind their views' dynamic imports. The
  // grid's command registry is the one grid module the window imports eagerly (the key handler), so it stays out.
  if (/\/src\/renderer\/preview\/providers\/(csv|spreadsheet)\/(?!view\.ts$)/.test(id)) return 'app-preview-grid';
  if (/\/src\/renderer\/grid\/(?!grid-commands\.ts$)/.test(id)) return 'app-preview-grid';
  if (/\/src\/renderer\/preview\//.test(id)) return 'app-preview';
  // The terminal panel and its stores — the next largest self-contained area, split for the same
  // reason (053's title templates took the app chunk to 501 kB).
  if (/\/src\/renderer\/terminal\//.test(id)) return 'app-terminal';
  // The editor panel — split for the same reason again (059's encoding menus and View Whitespace took
  // the app chunk to 502 kB).
  if (/\/src\/renderer\/editor\//.test(id)) return 'app-editor';
  // The Resource Monitor's renderer — its window, and the status bar figures and popover it shares them
  // with. Split for the same reason (055 on top of 060 and 059 took the app chunk to 501 kB).
  // …except the main window's half of it: the reporters that read the workspace to tell UI main each
  // panel's share. They import the workspace stores, so in `app-resources` they made the monitor window —
  // which loads that chunk — load the whole main-window app before its first paint (055 SC-002,
  // `failOnHeavyMonitor`). They ride with the app that mounts them.
  if (/\/src\/renderer\/resources\/(use-estimates-reporter|estimates-sources)\.ts$/.test(id)) return null;
  if (/\/src\/renderer\/resources\//.test(id)) return 'app-resources';
  // The drag backend's empty image stands in for a module of `react-dnd-html5-backend`, so it rides with it.
  if (/\/src\/renderer\/explorer\/empty-drag-image\.ts$/.test(id)) return 'arborist';
  if (!id.includes('node_modules')) return null;
  if (id.includes('@xterm')) return 'xterm';
  if (/\/(react|react-dom|scheduler)\//.test(id)) return 'react';
  if (id.includes('@dnd-kit')) return 'dnd';
  // The explorer tree and its drag-and-drop stack. Its own chunk, out of `vendor`: `@throng/core` imports
  // `picomatch` from `vendor`, so whatever else `vendor` holds loads in EVERY window, the monitor included
  // (055 SC-002, `failOnHeavyMonitor`).
  if (/\/node_modules\/(react-arborist|react-dnd|react-dnd-html5-backend|dnd-core|@react-dnd\/[^/]+|redux|react-window|memoize-one|fast-deep-equal)\//.test(id)) return 'arborist';
  if (id.includes('@tanstack/')) return 'app-preview-grid';
  // One chunk per language grammar (016, FR-008). The grammars are imported
  // lazily by id, so a document only ever pays for the language it is in —
  // but only if each stays a separately-fetchable chunk. Folded into
  // `vendor` they would all load with the app and blow the 200 ms budget.
  const grammar = /\/node_modules\/@codemirror\/(lang-[a-z]+)\//.exec(id);
  if (grammar) return `grammar-${grammar[1]}`;
  if (id.includes('@codemirror/legacy-modes')) return 'grammar-legacy';
  // The editor's runtime — out of `vendor` for the reason given for `arborist` above.
  if (/\/node_modules\/(@codemirror\/[^/]+|style-mod|w3c-keyname|@marijn\/find-cluster-break|crelt)\//.test(id)) return 'codemirror';
  /*
   * A LANGUAGE'S PARSER BELONGS WITH ITS LANGUAGE.
   *
   * `@codemirror/lang-x` is a thin wrapper; the actual parse tables live in `@lezer/x`, and
   * they are the bulk of a grammar by an order of magnitude (the `lang-python` wrapper is
   * 7 kB, `@lezer/python` is 160 kB of source). Sweeping every `@lezer/*` into one chunk
   * therefore put FOURTEEN parsers — cpp, markdown, php, javascript, rust, java, python,
   * sass, html, go, yaml, css, xml, json — into a single 624 kB bundle, which the shared
   * runtime below pulls in EAGERLY. So the split above was cosmetic: the wrappers were
   * lazy, and every parser behind them loaded at startup anyway, which is precisely what
   * the comment above says must not happen.
   *
   * Routed to the SAME chunk name as its wrapper, so a language is one file. Parsers shared
   * between languages (html and javascript are used by php and vue too) land in the chunk
   * of the language they are named for, and the others import it — one copy, fetched by
   * whichever arrives first.
   */
  const lezerLang = /\/node_modules\/@lezer\/([a-z0-9-]+)\//.exec(id);
  if (lezerLang && !SHARED_LEZER.has(lezerLang[1])) return `grammar-lang-${lezerLang[1]}`;
  // The shared parser RUNTIME — the LR engine, the tree model, the highlight tags. Small,
  // and genuinely needed before any document is open, so this one is eager by design.
  if (id.includes('@lezer/')) return 'lezer';
  // The Markdown preview pipeline (R21): loaded by dynamic import on the first preview
  // mount, so it must not ride in the eagerly-loaded `vendor` chunk. `@lezer/highlight`
  // stays in the shared `lezer` chunk above — the editor already pays for it eagerly.
  if (PREVIEW_VENDOR.test(id))
    return 'preview';
  // 074 FR-065 — PDF.js, behind `pdf-library.ts`'s dynamic import, never `vendor`.
  if (PDF_VENDOR.test(id)) return 'pdf';
  // The Mermaid renderer (054 FR-047): behind `mermaid-renderer.ts`'s dynamic import, never `vendor`. NOT one
  // named group: Mermaid loads each diagram type through its own `import()`, and grouping them all made one
  // 5 MB chunk. Ungrouped, Rolldown splits them along those imports, and `failOnEagerPreview` still refuses
  // the build if any of them lands in an eagerly loaded chunk.
  if (DIAGRAM_VENDOR.test(id)) {
    // The heavy libraries several diagram types share get a lazy chunk each, so the chunk Mermaid's
    // types have in common stays under the limit.
    const shared = /\/node_modules\/(katex|cytoscape[a-z-]*|lodash-es|roughjs|elkjs|d3-[a-z-]+|d3)\//.exec(id);
    if (shared) return `diagram-${shared[1].startsWith('d3') ? 'd3' : shared[1]}`;
    return null;
  }
  return 'vendor'; // react-arborist (+ its react-dnd deps), inversify, …
}
