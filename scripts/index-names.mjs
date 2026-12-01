// Checks the package file names the repository-signing job is handed (082 FR-074). The names come from a job that holds
// no secret, as data; this refuses any that is not a plain file name of the form the artifact set declares.
//
//   node scripts/index-names.mjs --deb <name> --rpm <name>
//
// Node built-ins only: the signing job runs it, and that job runs nothing else (FR-073).
import { fileURLToPath } from 'node:url';

const FORM = /^throng[-_][0-9A-Za-z._+~-]+\.(deb|rpm)$/;

/** True when `name` is a plain file name of the declared form for `kind`. */
export function isIndexedPackageName(name, kind) {
  if (typeof name !== 'string') return false;
  const match = FORM.exec(name);
  return match !== null && match[1] === kind && !name.includes('..');
}

function main(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 2) values[String(argv[i]).replace(/^--/, '')] = argv[i + 1];
  for (const kind of ['deb', 'rpm']) {
    if (!isIndexedPackageName(values[kind], kind)) {
      console.error(`[index-names] the ${kind} name is not a plain package file name of the declared form`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
