// Resolves the newest released patch of the Node line throng bundles, once per pipeline run (082 FR-076). The packaging
// jobs install exactly this version and stage-runtime.mjs refuses to bundle any other, so every platform's artifacts
// carry the same runtime and a runner image with a stale cached Node cannot ship one.
//
//   node scripts/resolve-runtime.mjs [<major>]     prints the version, e.g. 24.11.2; exit 1 when it cannot be confirmed
//
// Node built-ins only.
import { fileURLToPath } from 'node:url';

const INDEX_URL = 'https://nodejs.org/dist/index.json';
const DEFAULT_MAJOR = 24;

/** The newest `<major>.x.y` release in a nodejs.org index, or undefined when there is none. */
export function newestPatch(index, major) {
  if (!Array.isArray(index)) return undefined;
  let best;
  for (const entry of index) {
    const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(String(entry?.version ?? ''));
    if (!match || Number(match[1]) !== major) continue;
    const parts = [Number(match[2]), Number(match[3])];
    if (!best || parts[0] > best.parts[0] || (parts[0] === best.parts[0] && parts[1] > best.parts[1])) {
      best = { parts, version: `${match[1]}.${match[2]}.${match[3]}` };
    }
  }
  return best?.version;
}

async function main(argv) {
  const major = argv[0] === undefined ? DEFAULT_MAJOR : Number(argv[0]);
  if (!Number.isInteger(major)) {
    console.error('[resolve-runtime] the major line must be an integer');
    return 1;
  }
  try {
    const response = await fetch(INDEX_URL, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const version = newestPatch(await response.json(), major);
    if (!version) throw new Error(`no ${major}.x release in the index`);
    console.log(version);
    return 0;
  } catch (error) {
    console.error(`[resolve-runtime] cannot confirm the newest ${major}.x release: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(await main(process.argv.slice(2)));
