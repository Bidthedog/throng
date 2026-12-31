[throng](../README.md) › [Docs](README.md) › Releasing

# Releasing

How a throng build becomes a versioned, verified, published release. For maintainers.

**To cut one, use the `throng-release` skill** —
[`.claude/skills/throng-release/SKILL.md`](../.claude/skills/throng-release/SKILL.md). It is the
procedure: the running order, the commands, and what every past failure turned out to be. Its
[`references/`](../.claude/skills/throng-release/references/) folder holds the detail behind each
stage. This page is the overview.

A release runs **unattended**: the maintainer asks for one, naming a version or taking the next on the
current prerelease track, and the next thing they see is a published release or a report of why there
is none. The skill has everything changed since the last release [reviewed](#code-and-security-reviews), sweeps the dependencies, writes the notes, checks that a full pipeline
run has proved the head of master green, fixes what breaks through its own pull requests, and pushes a `v*` tag on `master`.
[`release.yml`](../.github/workflows/release.yml) runs on that tag and nothing else: it runs the full
pipeline (every test on every platform, every artifact built and verified on a clean runner) in the
same run, and only then publishes the GitHub Release. Nobody approves it.

```
code and security reviews  →  dependencies  →  version  →  release notes  →  tag  →  full pipeline: every test, build & package, verify every artifact  →  publish
```

Nothing about a release is done by hand copying files around, and no step has an override. What
stands in for a person's review is that a release can only come from a commit already on `master`,
so it went through a pull request and its required checks, and that independent agents have reviewed the
whole range. They do not read `package-lock.json`: a test in every pull request checks where each package in it
comes from, and the dependency sweep checks the versions.

## Code and security reviews

Before a release is prepared, it has the full set of changes since the last published release reviewed twice:
once for bugs, and once for security against the [threat model](threat-model.md). Both reviews are adversarial, and
agents that know nothing of the release session run them, so the session that merged the code never judges it. They
only report. A separate agent then tries to disprove each finding and fixes the ones it can prove, which reach `master`
through a pull request of their own and are reviewed in turn. A serious finding is fixed before the tag. The reviews never stop a release to
ask a question: the final report says what they found and what was done. How it runs:
[the reviews](../.claude/skills/throng-release/references/release-reviews.md).

## A dependency no sweep updates

SheetJS CE (`xlsx`, the workbook reader behind the spreadsheet preview) is installed from its own CDN
tarball, not the npm registry, whose copy is abandoned with known vulnerabilities. Nothing that reads the
registry sees a new SheetJS release, so it is checked by hand at release time against
[cdn.sheetjs.com](https://cdn.sheetjs.com/): a newer version means changing the tarball URL in
`packages/ui/package.json` and reinstalling, which records its integrity in `package-lock.json`.

## Versions

There is one authoritative version: `version` in the root [`package.json`](../package.json). Every
workspace, the installer filename, the version the app reports and the tag all follow it, and they
must match exactly at publish time. Versions are SemVer; prereleases carry a suffix
(`1.0.0-alpha5`, `1.0.0-rc.2`) and publish as GitHub prereleases, never as the latest release.
Detail: [versioning](../.claude/skills/throng-release/references/versioning.md).

## The artifact set

A release is a **declared** set of artifacts, not whatever a build happens to produce. The
declaration is `packages/core/src/config/release-artifacts.ts`, and every step finds an artifact by
its role:

| Role | Filename | What it is |
|---|---|---|
| `setup` | `throng-setup-<version>.exe` | The installer wizard. Per-user (no administrator rights) or machine-wide (one prompt). |
| `msi` | `throng-<version>.msi` | The same two scopes as an MSI, for managed deployment; machine-wide by default when run elevated. |
| `portable` | `throng-portable-<version>.exe` | A single self-extracting executable. Unpacks to a temporary folder and runs; installs nothing. |
| `archive` | `throng-<version>.zip` | An ordinary archive, extracted and run from wherever the user puts it. |
| `deb` | `throng-<version>-amd64.deb` | The Linux package for Ubuntu, Debian and their relatives, for the whole machine. |
| `rpm` | `throng-<version>-x86_64.rpm` | The Linux package for Fedora and its relatives, for the whole machine. |
| `tarball` | `throng-<version>-linux-x64.tar.gz` | The Linux archive, extracted and run from wherever the user puts it. |
| `dmg` | `throng-<version>-mac-arm64.dmg` | The macOS disk image for Apple silicon: throng beside a link to Applications. |
| `macarchive` | `throng-<version>-mac-arm64.zip` | The same app as a zip, for unpacking into Applications by hand. |

All of them bundle their own Node.js runtime, so nothing else needs installing. The two Windows installers each
support two **install scopes**; the others have none. Which one a user should pick is covered in [Installation](installation.md).
Detail — how the set is declared and reconciled, and what ships inside:
[artifact set](../.claude/skills/throng-release/references/artifact-set.md).

## Release notes

The notes come from [`CHANGELOG.md`](../CHANGELOG.md). Entries collect under `## Unreleased` as work
merges; before the tag, that section is renamed to the version and committed, so the notes are
**reviewed as a diff** in the release PR. The pipeline composes the release body from that section
plus a fixed footer (the unrecognised-app warning, the macOS support level and its first-launch **Open Anyway** step,
one SHA-256 per artifact, the source revision and the Node.js version bundled into every artifact; the pipeline
resolves that version once per run as the newest patch of the supported line). It
never writes prose and never falls back to another version's notes. The exact body is rendered and
checked before anything is signed, so a release whose body cannot be composed stops there. Detail:
[release notes](../.claude/skills/throng-release/references/release-notes.md).

## Verification

Every **combination** of artifact and install scope — thirteen today: the setup and the MSI each per-user
and machine-wide, the portable build, the archive, the three Linux artifacts, and the two macOS copies on each of two
macOS releases — is installed (or extracted, or unpacked),
launched, checked for the right version, driven through a core journey — project, terminal, close,
reopen, reattach — checksummed, and removed again, each on its own fresh CI runner. Machine-wide
combinations also prove a second, standard account gets its own background service and terminals,
and that an upgrade in use by that account finishes at a restart without closing anything. A seventh
job installs every copy side by side and proves they coexist: one runs at a time, all open the same
data. Each combination, and the coexistence run, gets its own verdict. A missing verdict is a
failure, and a set of verdicts covering only some combinations is a refusal, not a partial pass. The
two gaps allowed — a second-account check a hosted runner cannot exercise, and macOS's first-launch **Open Anyway**
step, which a hosted Mac never shows — are named on every run. The macOS copies are built by `build-macos` and
verified by `verify-macos` on the current and previous macOS runners named in `.github/macos-runners.json`, and are
signed ad hoc rather than with a developer identity. When Apple ships a new macOS, move the supported range by changing
the two labels in that file; every macOS job reads them from there. The Linux
packages also prove an older copy left open survives the upgrade, and that an older package is refused; the `.rpm` is
verified in a Fedora container, because no hosted runner is rpm-based. Detail:
[verification](../.claude/skills/throng-release/references/verification.md).

## What fails a release

Publication is refused, with no override, unless all five hold:

1. **A real version** — the `0.0.0` placeholder is refused.
2. **The artifact set reconciles** — what was built is exactly what was declared, in both directions.
3. **Verification passed** — for every artifact-and-scope combination, and for the coexistence run;
   a refusal names the combination that did not.
4. **The release notes bind to this version** — not missing, not empty, not headed with another
   version.
5. **The tag is on `master`** — the tagged commit must already be on `master`. A tag anywhere else is
   refused before the signing key is read. `release.yml` cannot be dispatched, and `pipeline.yml`
   never publishes on any trigger.

The first four are checked when the body is rendered, before anything is signed. Detail:
[publishing](../.claude/skills/throng-release/references/publishing.md).

## When a release run fails

Nothing has been published, so the version is not spent.

- **An infrastructure fault** — a runner lost, a dependency download failed: re-run the failed jobs of the same run, on
  the same tag (`gh run rerun <run-id> --failed`).
- **A test or build failure**: run `node scripts/release-discard.mjs v<version>`, which deletes the tag and that
  attempt's installers and packages and keeps the test evidence (`--dry-run` shows the plan; it refuses a published
  release). Fix the failure through a pull request, then tag the same version again on the new master commit.

## Publishing

Publication runs in CI only. It computes each artifact's SHA-256 as the last step that reads its
bytes, creates the GitHub Release with every artifact and the composed notes, and refuses to
re-publish a version that already exists — a published release is immutable.

Releases are **not code-signed**; each one publishes a SHA-256 checksum instead, which proves
integrity but not identity. That is a deliberate choice, explained with the reproducibility claim in
[signing and reproducibility](../.claude/skills/throng-release/references/signing-and-reproducibility.md).
What the user sees is [Installing on Windows → the unrecognised-app warning](install-windows.md#the-unrecognised-app-warning).

## The package repositories

`throng-ide.com` is one GitHub Pages deployment: the static files from `site/`, and the
[apt and rpm repositories](install-linux.md#the-package-repository) at `/apt` and `/rpm`. No package file is on the site or
in the repository. Each index points at its release's assets.

- **A release updates them.** `index-build`, a job with no secret, builds the unsigned indexes and names the files
  they list. `sign-index` then signs them with the private key, the `REPO_SIGNING_KEY` secret on the `release`
  Environment, before `publish` runs. It installs nothing, runs only Node built-ins and `gpg`, and refuses a file name
  that is not a plain package name. The Environment accepts only `v*` tags, a repository ruleset limits creating,
  updating and deleting those tags to the admin role (`.github/rulesets/release-tags.json`, checked by the release
  preflight, as is master's own ruleset in `.github/rulesets/master.json`), and the job makes the same on-`master` check as `publish` before reading the key. `publish` attaches the signed bundle as
  `throng-repo-index-<version>.tar.gz` when it creates the release, because a published release is immutable. Once the
  release is out, `deploy-repositories` deploys the site. A full release updates both channels, and a prerelease updates
  only `prerelease`.
- **Every deployment builds from the newest published release's tag**, prereleases included, never from `master`: a
  change under `site/`, `site/guide/` or the references goes live with the next release. Dispatching `pages.yml` rebuilds
  that same tag, with no key, because each deployment reads the signed bundles back from the releases. Nothing deploys on
  a merge, and with no release published the deployment fails rather than build `master`.
- **The website** is `site/index.html`, at the site root, and the **user guide** is `site/guide/` with
  [`preferences.md`](preferences.md), [`key-bindings.md`](key-bindings.md) and [`theme-settings.md`](theme-settings.md) as its
  references (each `##` section a page of its own), built into `/guide/`,
  every page carrying the release's version, and indexed for search by Pagefind. `npm run site:preview` builds both into a
  temporary folder and serves it on `http://127.0.0.1:8080/`, with search when Pagefind is installed, and publishes
  nothing; the package indexes are absent from a preview. The deployment minifies the page's script and stylesheet;
  `site/` keeps them readable.
- **How the version reaches each page.** Nothing in the repository holds it. `pages.yml` asks `site.mjs latest-tag`
  for the newest published release's tag, checks that tag out, and runs `site.mjs assemble --version <tag>`. The
  assembler drops the leading `v` and writes `v<version>` into every empty `data-site-version` slot: the label in the
  header and the footer of `site/index.html`, which every guide page lifts. A preview
  stamps `vdev`.
- **The guide's screenshots** are generated, never captured by hand: `npm run build`, then `npm run guide:screenshots`
  drives the built app through the E2E harness (`packages/ui/tests/guide-screenshots/`) and rewrites `site/guide/images/`. It
  is not part of the E2E suite; re-run it whenever a page's screenshot no longer matches the app.
- **The home page's text and pictures** (`site/index.html`, `site/llms.txt`, `site/assets/shots/`) are checked against
  the app in each release, before the tag, and a picture that no longer matches is retaken. The `throng-release` skill
  has the procedure (step 6).
- **Each `### Added` and `### Changed` entry links the guide task that teaches it.** The release renders its notes with
  `--guide-links` and refuses an entry without one; a unit test holds `## Unreleased` to the same rule.

`verify-repositories` proves the route before publication: install, upgrade through a newer index, channel separation, and
refusal of tampered and unsigned indexes. `scripts/repo-signing-key.sh` creates the key, once. Replacing it means every
repository user adds the new one by hand. The packages themselves stay on the GitHub release; only the signed
indexes are on Pages. apt reaches the release assets through its `mirror+https` transport and checks each package
against the hash in the signed index; dnf checks signed repository metadata, which carries each package's digest, so
the packages need no signature of their own. The private key signs in a job of its own, behind the `release`
Environment, and the job that deploys never holds it.

---

**See also:** [Installation](installation.md) (the user's side of this) ·
[Testing](testing.md) · [Contributing](../CONTRIBUTING.md).
