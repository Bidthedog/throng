// The daemon's entry (`dist/main.js`: what is spawned, probed and matched by name). It is small on purpose: ESM links
// every static import before any module body runs, so the guard is installed here and the daemon is loaded after it
// with `import()`. A module that cannot be found then fails inside `runEntry`, which writes through the guard
// (082 FR-154, US23-AC1). `early-output-imports.test.ts` pins that this file and the guard import only `node:` modules.
import { earlyOutputGuard } from './early-output-guard.js';
import { runEntry } from './early-output.js';

// Referenced so the guard module is evaluated first, whatever a bundler or an optimiser does with an unused import.
void earlyOutputGuard;

void runEntry(() => import('./daemon-main.js'), process);
