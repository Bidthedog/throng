// Assembles the GitHub Pages site (064 FR-008): the static files from site/, and each channel's signed indexes from the
// bundles attached to releases. A deployment replaces the whole site, so every deployment brings the repositories, and
// needs no signing key to do it.
//
//   node scripts/site.mjs assemble --out <dir> [--version <tag>]
//                                                   what pages.yml deploys; needs `gh`, and fails on a missing bundle.
//                                                   With --version (080 FR-002b) it builds the user guide too.
//   node scripts/site.mjs latest-tag                the newest published release's tag: what pages.yml checks out
//   node scripts/site.mjs preview [--port <n>]      builds site/ and the guide into a temp dir and serves it,
//                                                   publishing nothing (FR-003); `npm run site:preview`
//
// Node built-ins only.
import { spawnSync } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { stampVersion } from './guide-template.mjs';
import { REPO_SLUG, compareSemver, selectBundles } from './package-repo.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KEY_FILE = 'throng-repo-key.asc';

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`${command}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited ${result.status}\n${result.stderr}`);
  return result.stdout;
}

const listReleasesFromGitHub = async () => {
  const pages = JSON.parse(run('gh', ['api', '--paginate', '--slurp', `repos/${REPO_SLUG}/releases?per_page=100`]));
  return pages.flat();
};

const fetchBundleFromGitHub = async ({ tag, asset }, dir) => {
  run('gh', ['release', 'download', tag, '--repo', REPO_SLUG, '--pattern', asset, '--dir', dir, '--clobber']);
  return join(dir, asset);
};

/** Copies one channel out of an extracted bundle. A bundle lacking the channel it was chosen for is a build fault. */
function layChannel(extracted, out, channel, version) {
  for (const [from, to] of [
    [join('apt', 'dists', channel), join('apt', 'dists', channel)],
    [join('rpm', channel), join('rpm', channel)],
  ]) {
    const source = join(extracted, from);
    if (!existsSync(source)) throw new Error(`the bundle for ${version} has no ${channel} channel at ${from}`);
    cpSync(source, join(out, to), { recursive: true });
  }
}

const VERSION_BODY = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?(?:\+[0-9A-Za-z.]+)?$/;

/**
 * 082 FR-079: whether `tag` is a complete, well-formed version with nothing after it, prereleases included. The one form
 * the site build accepts as its release.
 */
export function isReleaseTag(tag) {
  return typeof tag === 'string' && tag.startsWith('v') && VERSION_BODY.test(tag.slice(1));
}

/** What `preview` stamps in place of a release: a version the site build accepts, that no release has. */
export const PREVIEW_VERSION = '0.0.0-dev';

/**
 * 080 FR-002b — the tag every deployment builds from: the newest published release, prereleases included (every
 * release before 1.0.0 is one), whose tag {@link isReleaseTag} accepts. Never a fallback to master: with nothing
 * published the deployment fails and Pages keeps serving what it had.
 */
export function latestReleaseTag(releases) {
  const published = releases
    .filter((r) => !r.draft && isReleaseTag(r.tag_name))
    .sort((a, b) => compareSemver(b.tag_name.slice(1), a.tag_name.slice(1)));
  if (published.length === 0) throw new Error('no published release to build the site from');
  return published[0].tag_name;
}

/**
 * `version` (080 FR-002b) is stamped into the home page and every guide page; `guide` builds the user guide
 * and both references into /guide/ (FR-002). A release from before the guide passes neither.
 */
export async function assembleSite({
  source = join(ROOT, 'site'),
  out,
  version,
  guide,
  listReleases = listReleasesFromGitHub,
  fetchBundle = fetchBundleFromGitHub,
}) {
  if (version !== undefined && !VERSION_BODY.test(String(version).replace(/^v/, ''))) {
    throw new Error('the version to stamp is not a complete, well-formed version');
  }
  if (!existsSync(join(source, KEY_FILE))) {
    throw new Error(`${KEY_FILE} is missing from the site, and every install instruction downloads it`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // site/guide/ is the guide's Markdown source: buildGuide renders it (and copies its images); never served raw.
  cpSync(source, out, { recursive: true, filter: (path) => path !== join(source, 'guide') });
  writeFileSync(join(out, '.nojekyll'), '');
  const home = readFileSync(join(source, 'index.html'), 'utf8');
  if (version !== undefined) writeFileSync(join(out, 'index.html'), stampVersion(home, version));
  if (guide !== undefined) {
    if (version === undefined) throw new Error('the guide needs the version it describes');
    // Loaded here, not at the top: pages.yml runs `latest-tag` before it installs anything, and the guide build
    // needs markdown-it (site-latest-tag-deps.test.ts).
    const { buildGuide } = await import('./guide-build.mjs');
    await buildGuide({ ...guide, siteIndexHtml: home, out, version });
  }

  const picked = selectBundles(await listReleases());
  const work = mkdtempSync(join(tmpdir(), 'throng-site-'));
  try {
    const extracted = new Map();
    for (const channel of ['stable', 'prerelease']) {
      const bundle = picked[channel];
      if (!bundle) continue;
      if (!extracted.has(bundle.asset)) {
        const dir = join(work, bundle.version);
        mkdirSync(dir, { recursive: true });
        run('tar', ['-xzf', await fetchBundle(bundle, dir), '-C', dir]);
        extracted.set(bundle.asset, dir);
      }
      layChannel(extracted.get(bundle.asset), out, channel, bundle.version);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'text/xml; charset=utf-8',
  '.asc': 'text/plain; charset=utf-8',
  '.list': 'text/plain; charset=utf-8',
  '.repo': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};

/** A static server over `dir`, as Pages is. Used by the repository route check. */
export function serveStatic(dir, port, host = '127.0.0.1') {
  const base = resolve(dir);
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    let path = normalize(join(base, pathname));
    if (path !== base && !path.startsWith(base + sep)) {
      response.writeHead(403).end();
      return;
    }
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html');
    if (!existsSync(path)) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
      'content-length': statSync(path).size,
      'cache-control': 'no-store',
    });
    createReadStream(path).pipe(response);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => done(server));
  });
}

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'latest-tag') {
    console.log(latestReleaseTag(await listReleasesFromGitHub()));
    return;
  }
  if (command === 'assemble') {
    const out = flag(rest, '--out');
    if (!out) throw new Error('assemble needs --out <dir>');
    // 080 FR-002b — pages.yml passes the release tag it checked out; the guide describes that release.
    const tag = flag(rest, '--version');
    const version = tag?.replace(/^v/, '');
    const guide =
      version !== undefined && existsSync(join(ROOT, 'site', 'guide'))
        ? { guideSource: join(ROOT, 'site', 'guide'), docsSource: join(ROOT, 'docs'), repoRoot: ROOT, tag }
        : undefined;
    await assembleSite({ out: resolve(out), version, guide });
    return;
  }
  if (command === 'preview') {
    const port = Number(flag(rest, '--port') ?? 8080);
    const dir = mkdtempSync(join(tmpdir(), 'throng-site-preview-'));
    await assembleSite({
      out: dir,
      version: PREVIEW_VERSION,
      guide: { guideSource: join(ROOT, 'site', 'guide'), docsSource: join(ROOT, 'docs'), repoRoot: ROOT, tag: 'master' },
      listReleases: async () => [],
    });
    // Search needs Pagefind's index; it is built only when Pagefind is already installed, never fetched here.
    const pagefind = spawnSync('npx', ['--no-install', 'pagefind', '--site', dir], { encoding: 'utf8' });
    const search = pagefind.status === 0 ? 'search built' : 'no search: Pagefind is not installed (npm i -g pagefind)';
    await serveStatic(dir, port);
    console.log(`[site] previewing site/ and the guide on http://127.0.0.1:${port}/ (${search}; no package indexes; Ctrl+C to stop)`);
    return;
  }
  throw new Error('usage: site.mjs assemble --out <dir> [--version <tag>] | site.mjs latest-tag | site.mjs preview [--port <n>]');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`[site] ${error.message}`);
    process.exit(1);
  });
}
