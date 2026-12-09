import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, configDefaults } from 'vitest/config';

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

// Resolve @throng/* workspace imports to TypeScript source so tests run
// without a prior build (Red-Green-Refactor friendly).
const alias = {
  '@throng/core/testing': fileURLToPath(
    new URL('./packages/core/src/testing/index.ts', import.meta.url),
  ),
  // 073 FR-009 (T081) — the CSV subpath the renderer's lazy grid code imports.
  '@throng/core/csv': fileURLToPath(new URL('./packages/core/src/csv/index.ts', import.meta.url)),
  '@throng/core': pkg('core'),
  '@throng/ipc-contract': pkg('ipc-contract'),
  '@throng/platform-windows': pkg('platform-windows'),
  '@throng/platform-linux': pkg('platform-linux'),
  '@throng/platform-macos': pkg('platform-macos'),
  '@throng/platform-node': pkg('platform-node'),
  '@throng/platform': pkg('platform'),
  '@throng/persistence': pkg('persistence'),
};

// esbuild must honour legacy decorators for InversifyJS (@injectable/@inject).
//
// `jsx: react-jsx` is what lets a .tsx file be transformed at all here. Without it esbuild emits
// classic `React.createElement` calls against an import the renderer's sources do not make — the
// app builds fine because Vite is configured for the automatic runtime, so the gap only appears
// the first time a test renders a component, as `ReferenceError: React is not defined`.
const esbuild = {
  target: 'es2022',
  jsx: 'automatic',
  tsconfigRaw: {
    compilerOptions: {
      experimentalDecorators: true,
      useDefineForClassFields: false,
      jsx: 'react-jsx',
    },
  },
} as const;

// Shared config for the OS-heavy test layers (integration + contract). Both spawn
// real OS processes (node-pty shells, directory-lock holders) and mutate shared
// on-disk artifacts (e.g. daemon/dist/BUILD_ID in the build-id tests), so their
// files MUST run serially in ONE worker: concurrent files race that shared state
// and can hit the Windows "AttachConsole failed" limit under load.
//
// `maxWorkers: 1` is what forces that, and it is stated alongside
// `fileParallelism: false` deliberately rather than relying on either alone.
//
// This was `poolOptions: { forks: { singleFork: true } }` until Vitest 4 REMOVED
// `poolOptions` in favour of top-level options — which meant the serialization these
// layers depend on was being requested through an option the runner no longer read.
// It announced itself only as a deprecation line above every integration and contract
// run. Both suites still passed, because a race that needs load to appear does not
// appear every time; that is precisely what makes silently-dropped serialization
// worth fixing rather than living with.
//
// Do not split the OS-free files into a parallel project. Tried and measured on a hosted runner
// (2026-11-01, gate run 41325776233): 121 such files summed 343 s at four workers against 30 s
// serial, the SQLite-backed ones up to 100x slower, and their phase took longer than they cost
// serially, with a 100 ms service-bound test failing under the load.
const osSerial = {
  fileParallelism: false,
  pool: 'forks',
  maxWorkers: 1,
  /*
   * 60 s, RAISED from 30 (#359). Not the same fix as #355 below, and the difference is the whole
   * argument: that layer was INHERITING vitest's 5 s default, so stating a budget was itself the
   * correction. Here a budget was already stated deliberately, so raising it needs a reason.
   *
   * The reason is that THIS LAYER DOES NOT SCALE WITH CPU, and the 30 s was set as though it did.
   * These tests are dominated by real OS process work — a daemon started and stopped per test,
   * ConPTY spawns, and process-tree probing to decide whether a shell is busy. That is syscall-
   * and I/O-bound, so it degrades far harder on slow or virtualised hardware than compute does.
   *
   * Measured, same commit, `terminal-reattach.integration.test.ts`:
   *
   *   closeIdle/killAll test   4.7 s here          >30 s (timed out) on a slow Windows box
   *   whole file (2 tests)     6.0 s here          38.5 s there
   *
   * That is ~6.4x, against the 1.9-4.1x the compute-bound stages show on the same machine — and
   * it matches the gate's own numbers, where the integration stage ran 9m01s at 12% MEAN CPU. It
   * was waiting, not computing. So 30 s looked like a 6x margin and was really a 1x one.
   *
   * Do NOT buy headroom back by shortening `ping -n 30` in that test. The ping is not a cost the
   * test pays — it is killed by `killAll` long before its 30 seconds elapse, and it exists only
   * so the daemon has a genuinely multi-second child to classify as busy. Shortening it races the
   * classification poll it was sized to outlast, and trades the test's meaning for a runtime it
   * was not spending anyway.
   */
  testTimeout: 60_000,
  hookTimeout: 60_000,
} as const;

const TD_TAGS = ['critical-path', 'regression', 'benched', 'slow-ok', 'contract', 'integration', 'e2e'].map(
  (name) => ({ name }),
);

/*
 * Unit files that must keep a module registry of their own.
 *
 * The `unit` project shares one module registry per worker (`isolate: false`): a file no longer
 * re-imports the codebase it tests, and import was ~70% of the layer's wall-clock. That is only safe
 * for a file that leaves modules and globals as it found them. A file that mocks a module, stubs a
 * global or spies on an export changes what the NEXT file in the same worker imports — measured: a
 * `vi.mock('yaml')` leaked into another file's markdown render and failed it.
 *
 * So those files are found by reading them, here, on every run — not listed by hand — and run in
 * `unit-isolated` with the default per-file isolation. A new mocking file is routed automatically.
 */
const UNIT_GLOB_ROOTS = ['core', 'daemon', 'ipc-contract', 'persistence', 'platform', 'platform-linux', 'platform-macos', 'platform-node', 'platform-windows', 'ui'].map(
  (p) => `packages/${p}/tests/unit`,
);
const NEEDS_OWN_REGISTRY = /\bvi\.(mock|doMock|unmock|doUnmock|stubGlobal|stubEnv|resetModules|spyOn)\(/;
const isolatedUnitFiles = UNIT_GLOB_ROOTS.flatMap((dir) => {
  const abs = fileURLToPath(new URL(`./${dir}/`, import.meta.url));
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.test.ts'))
    .filter((f) => NEEDS_OWN_REGISTRY.test(readFileSync(join(abs, f), 'utf8')))
    .map((f) => `${dir}/${f.replace(/\\/g, '/')}`);
});

/**
 * 062 FR-042, 070 FR-038: each platform package's real-OS layers ARE one platform's classes (ConPTY, `/proc`, libproc),
 * so off that platform there is nothing to run. Each host runs only its own package's contract and integration tests;
 * named once here instead of a guard on every file. A macOS file still carries `skipUnlessMacos`, so a run that names
 * it directly elsewhere says why it skipped (070 T018).
 */
const PLATFORM_PACKAGE_BY_HOST: Readonly<Record<string, string>> = {
  win32: 'platform-windows',
  linux: 'platform-linux',
  darwin: 'platform-macos',
};
const offPlatformOsTests = Object.entries(PLATFORM_PACKAGE_BY_HOST)
  .filter(([host]) => host !== process.platform)
  .map(([, dir]) => `packages/${dir}/tests/{contract,integration}/**`);

export default defineConfig({
  resolve: { alias },
  esbuild,
  test: {
    // Consolidate all vitest scratch under one %TEMP%/throng_e2e_<runhash>/
    // folder (created here when a layer is run directly, or inherited from the
    // top-level wrapper). Runs once, before any worker is forked.
    globalSetup: ['./scripts/vitest-global-setup.mjs'],
    // The test-discipline tags `td` filters on (`.test-discipline/adapters.json`). Vitest refuses a
    // `--tags-filter` naming an undeclared tag, even when no test carries it yet.
    tags: TD_TAGS,
    projects: [
      {
        resolve: { alias },
        esbuild,
        test: {
          name: 'unit',
          setupFiles: ['./scripts/vitest-default-traits.setup.ts'],
          include: ['packages/**/tests/unit/**/*.test.ts'],
          exclude: [...isolatedUnitFiles, '**/node_modules/**'],
          environment: 'node',
          // One module registry per worker; see `isolatedUnitFiles` for what is excluded and why.
          // Threads rather than forks: measured faster here, and with forks three files that pass
          // isolated failed on state another file left behind.
          pool: 'threads',
          isolate: false,
          /*
           * 15 s, STATED rather than inherited — #355's fix, applied to the layer that never got it.
           *
           * The component project below says it in as many words: the 5 s it used to run on was
           * "vitest's default 5 s — not a value anyone chose", and "stating a budget was itself the
           * correction". This project was left on that same unchosen default, and it produces the
           * same false failure for the same class of reason.
           *
           * Measured, 043 round five, same commit, no code change between runs:
           *
           *   `no-os-imports.test.ts` "core/src imports no OS…"   79 ms run alone
           *   the same test, unit + component in one invocation  `Test timed out in 5000ms`, 2 of 3
           *
           * It is I/O-bound — a `readdir` per folder and a `readFile` per file across ~185 files of
           * core/src, roughly 215 awaits in series — and in a combined run it shares the worker pool
           * with jsdom files whose per-file setup dominates the machine. Its assertion never failed;
           * its clock did. This is the second instance on the branch: `test-files-parse.test.ts`
           * needed its own budget raised for the same shape of work in round two.
           *
           * 15 s rather than a per-test bump on this one file, because the defect is the LAYER's
           * inherited default and two source-scanning guards have now hit it; a per-test number would
           * leave the next one to be found the same way. 15 s rather than 60 s for #355's reason: a
           * hung test is hung, not three times slow, so tripling the ceiling costs the signal nothing.
           */
          testTimeout: 15_000,
        },
      },
      {
        resolve: { alias },
        esbuild,
        test: {
          // The unit files that mock modules or stub globals, each in its own registry as before.
          // No traits setup here: each file already has its own module registry, and the setup would load core ahead of a mock.
          name: 'unit-isolated',
          include: isolatedUnitFiles.length > 0 ? isolatedUnitFiles : ['no-isolated-unit-files'],
          environment: 'node',
          testTimeout: 15_000,
        },
      },
      {
        resolve: { alias },
        esbuild,
        test: {
          // The component layer: a renderer component rendered into a DOM and asked
          // what it produces — markup, computed style, focus movement inside it,
          // keyboard handling, accessibility attributes. No application, no window,
          // no daemon, no shell, so it runs in the default parallel pool and costs
          // milliseconds where the same assertion cost a ~2s Electron launch.
          //
          // It exists because it did not, and its absence was load-bearing: two unit
          // tests (icon-call-sites, panel-identity-key) are source-text guards that
          // say so in their own comments, and ~40% of the E2E suite asserted things
          // that had nowhere cheaper to live. jsdom over happy-dom because the
          // assertions moving here need getComputedStyle fidelity more than speed.
          //
          // What it CANNOT see, and what therefore stays at E2E (FR-049): compositing,
          // hardware rendering, and operating-system focus.
          name: 'component',
          include: ['packages/**/tests/component/**/*.test.ts'],
          environment: 'jsdom',
          // vmThreads reuses one jsdom-capable worker per thread and runs each file in a fresh VM
          // context, instead of building the environment per file: setting up jsdom was ~half of
          // this layer's time. Measured locally, same tree: 416 s on the default pool, 156 s here.
          pool: 'vmThreads',
          setupFiles: ['./packages/ui/tests/component/setup.ts'],
          /*
           * 15 s, STATED rather than inherited (#355).
           *
           * This was vitest's default 5 s — not a value anyone chose, sitting in the same file as
           * `osSerial`, whose author took the trouble to declare 30 s and say why. It was doing
           * real work: on a machine roughly 2.5-3x slower per core than a current desktop, the two
           * most expensive tests in this layer fail on it, and they fail with `Test timed out in
           * 5000ms` rather than on any assertion.
           *
           * They are expensive for a reason that is not going away. Per-file fixed costs here —
           * constructing a jsdom, importing React and a component tree — come to roughly DOUBLE the
           * assertion time across the layer. On top of that `preferences-themes-tab` mounts a row
           * per theme token (193 of them) and then types eight characters through `userEvent`,
           * reconciling that list on each one, before waiting out the filter's real 150 ms
           * debounce. All single-threaded JavaScript with no I/O to overlap, so it scales with
           * per-core speed and nothing else.
           *
           * Which is why the alternative does not work: capping workers reaches the same green,
           * because each test gets a larger share of a core, but costs 3.8x the wall clock (504 s
           * against 132 s) — six extra minutes on every run to avoid writing this line down.
           * Parallelism changes how many tests run at once, never how long one of them takes.
           *
           * 15 s and not 30 s: triple the old ceiling covers hardware several times slower, while
           * staying well short of letting a genuine hang sit unnoticed. A hung test is hung, not
           * three times slow, so tripling the budget costs the signal nothing — whereas the
           * inherited 5 s was already producing false failures on real hardware.
           *
           * 60 s on a hosted macOS runner. Measured there against here, same tests: a Preferences revert 0.8 s here and
           * past 15 s there, a 1,234-project list 2 s and past 15 s, a terminal replay 0.1 s and past 5 s. That is 12-18x,
           * not the 3x this layer's 15 s was sized for, and it varies by runner: the same commit's component job took
           * 846 s on one macOS runner and 1,375 s on the other. Raising one test at a time left the next to be found by a
           * failed release (pipeline 48154410020, release runs 48190120858 and 48195962292).
           */
          testTimeout: process.platform === 'darwin' && process.env.CI ? 60_000 : 15_000,
        },
      },
      {
        resolve: { alias },
        esbuild,
        test: {
          name: 'integration',
          setupFiles: ['./scripts/vitest-real-platform.setup.ts'],
          include: ['packages/**/tests/integration/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...offPlatformOsTests],
          environment: 'node',
          ...osSerial,
        },
      },
      {
        resolve: { alias },
        esbuild,
        test: {
          // Contract tests are a runner sub-suite of the integration layer
          // (FR-015), not a fourth conceptual test layer. Same OS-heavy
          // serialization as integration (see `osSerial`).
          name: 'contract',
          setupFiles: ['./scripts/vitest-real-platform.setup.ts'],
          include: ['packages/**/tests/contract/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...offPlatformOsTests],
          environment: 'node',
          ...osSerial,
        },
      },
    ],
  },
});
