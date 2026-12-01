/**
 * Release notes and the release body (042 FR-001 to FR-010).
 *
 * Every throng release published so far carried an identical body — a hardcoded string naming the
 * version, the unsigned-installer warning, a one-row checksum table, and the source commit. Two
 * consecutive releases differed by a version number and a hash, so a user could not tell what had
 * changed or which release introduced a regression.
 *
 * The notes now come from `CHANGELOG.md`, which is compiled at release-preparation time and
 * committed BEFORE the tag. That choice is what makes FR-003 and FR-004 achievable at once: the
 * notes are reviewed as an ordinary diff, and publication adds no manual step.
 *
 * Two rules in here carry most of the weight:
 *
 *   1. **The parser never falls back.** No section for the version being published is a refusal —
 *      never the previous version's notes, never generated text. A fallback that produces a
 *      plausible body is exactly how an unreviewed release ships.
 *   2. **The footer is invariant and always last.** `docs/install-windows.md` tells users the notes
 *      carry the checksum, and 020 FR-043 makes the notes responsible for explaining the
 *      unrecognised-app warning. New content goes above it, never in place of it — including when
 *      the body has to be shortened to fit (FR-010), where the notes are the half with a fallback
 *      and the footer is the half without.
 *
 * Pure: no filesystem, no hashing. Digests arrive already computed, because 020 FR-042a requires
 * the checksum to be the LAST step that reads an artifact's bytes, and that step lives in
 * `scripts/checksum.mjs` at publish time.
 */

import { GUIDE_MAP, type GuideTask } from '../help/guide-map.js';
import { HELP_BASE_URL, parseHelpUrl } from '../help/help-urls.js';
import type { ReleaseArtifact } from './release-artifacts.js';
import type { UnprovenGap } from './verification-verdict.js';

/** The sections whose entries describe something a user can now do, or do differently (080 FR-019). */
const GUIDED_SECTIONS = new Set(['added', 'changed']);

/**
 * 080 FR-019 (research R11) — one refusal per `### Added` or `### Changed` entry that links no task of the user
 * guide, or links one the guide map does not have. Each names the entry by its first 60 characters. `### Fixed`,
 * `### Removed`, `### Known issues` and the no-change declaration are exempt. Empty means the notes may ship.
 */
export function guideLinkRefusals(notes: ReleaseNotes, map: readonly GuideTask[] = GUIDE_MAP): string[] {
  if (notes.isEmptyByDeclaration) return [];
  const refusals: string[] = [];
  for (const section of notes.sections) {
    if (!GUIDED_SECTIONS.has(section.heading.trim().toLowerCase())) continue;
    for (const entry of section.entries) {
      const name = entry.slice(0, 60);
      // A bare link to the guide's start page is prose, not a claim about a task: neither counted nor refused.
      const links = [...entry.matchAll(/https?:\/\/[^\s)<>\]]+/g)]
        .map((m) => m[0])
        .filter((u) => u.startsWith(HELP_BASE_URL) && u !== HELP_BASE_URL);
      if (links.length === 0) {
        refusals.push(`${section.heading}: "${name}" links no task of the user guide (${HELP_BASE_URL}<page>/#<task>)`);
        continue;
      }
      const unknown = links.filter((url) => {
        const target = parseHelpUrl(url);
        return target === null || !map.some((t) => t.page === target.page && t.anchor === target.anchor);
      });
      for (const url of unknown) refusals.push(`${section.heading}: "${name}" links ${url}, which is not a guide task`);
    }
  }
  return refusals;
}

/** The exact line that declares a release deliberately has nothing user-visible in it (FR-009). */
export const NO_USER_VISIBLE_CHANGES = 'No user-visible changes in this release.';

/** The maximum length of a GitHub release body. Beyond this the notes are shortened (FR-010). */
export const RELEASE_BODY_MAX_LENGTH = 125_000;

/** One grouped block of notes — Added, Fixed, Changed, Removed, Known issues, or anything else. */
export interface NotesSection {
  heading: string;
  entries: readonly string[];
}

/** The parsed notes for exactly one version. */
export interface ReleaseNotes {
  version: string;
  sections: readonly NotesSection[];
  /** True when the section exists and explicitly states there is nothing user-visible (FR-009). */
  isEmptyByDeclaration: boolean;
}

/**
 * What a lookup found, or which of the ways it failed — so a refusal can name the cause
 * (020 FR-031).
 */
export type NotesLookupResult =
  | { found: ReleaseNotes; cause: null }
  | { found: null; cause: 'no-section-for-version' }
  | { found: null; cause: 'section-empty' };

/** Strip HTML comments, which is where the "reconstructed retrospectively" note lives. */
function withoutComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Find the lines belonging to one version's `##` section: everything after its heading and before
 * the next `##`. Returns `null` when there is no such heading.
 *
 * The version match is exact on the first whitespace-delimited token, so `## 1.2.3` does not
 * satisfy a publish of `1.2.30` — the same binding rule 020 FR-033 applies to the package, for
 * the same reason.
 */
function sectionLinesFor(text: string, version: string): string[] | null {
  const lines = withoutComments(text).split(/\r?\n/);
  const headingIndex = lines.findIndex(
    (line) => line.startsWith('## ') && line.slice(3).trim().split(/\s+/)[0] === version,
  );
  if (headingIndex === -1) return null;

  const rest = lines.slice(headingIndex + 1);
  const nextHeading = rest.findIndex((line) => line.startsWith('## '));
  return nextHeading === -1 ? rest : rest.slice(0, nextHeading);
}

/**
 * Group a section's lines into `### heading` blocks, keeping an unheaded preamble as its own block.
 *
 * **Entries wrap.** `CHANGELOG.md` is a file people read and edit, so its list items are wrapped to
 * the file's line length like every other line in the repository. A parser that reads only the
 * `- ` line drops the rest of the sentence, and the published release body then reads as though it
 * were cut off mid-thought — which is exactly what happened the first time a real changelog was
 * rendered through this. A continuation line is joined to its entry with a single space.
 */
function groupSections(lines: readonly string[]): NotesSection[] {
  const sections: NotesSection[] = [];
  let heading = '';
  let entries: string[] = [];

  const flush = (): void => {
    if (entries.length > 0 || heading !== '') sections.push({ heading, entries });
    entries = [];
  };

  for (const line of lines) {
    if (line.startsWith('### ')) {
      flush();
      // An unrecognised heading is passed through in place rather than dropped — losing content
      // silently is worse than rendering a heading nobody planned for.
      heading = line.slice(4).trim();
      continue;
    }

    const entry = /^\s*-\s+(.*)$/.exec(line);
    if (entry) {
      entries.push(entry[1].trim());
      continue;
    }

    // A non-empty line that is not a list item and not a heading continues the entry above it.
    const continuation = line.trim();
    if (continuation !== '' && entries.length > 0) {
      entries[entries.length - 1] = `${entries[entries.length - 1]} ${continuation}`;
    }
  }
  flush();

  return sections.filter((s) => s.entries.length > 0 || s.heading !== '');
}

/**
 * The notes for one version, or the reason there are none.
 *
 * A section that is present but carries no entries is `section-empty` — which is a REFUSAL, not an
 * empty release. The only way to publish a release with nothing listed is the explicit declaration
 * in {@link NO_USER_VISIBLE_CHANGES}: absence and a deliberate statement are different states, and
 * conflating them is what lets an unwritten changelog through.
 */
export function lookupReleaseNotes(changelog: string, version: string): NotesLookupResult {
  const lines = sectionLinesFor(changelog, version);
  if (lines === null) return { found: null, cause: 'no-section-for-version' };

  const sections = groupSections(lines);
  const allEntries = sections.flatMap((s) => s.entries);

  if (allEntries.length === 0) return { found: null, cause: 'section-empty' };

  const isEmptyByDeclaration = allEntries.length === 1 && allEntries[0] === NO_USER_VISIBLE_CHANGES;

  return { found: { version, sections, isEmptyByDeclaration }, cause: null };
}

export interface ComposeReleaseBodyInput {
  notes: ReleaseNotes;
  /** The declared set, each with its `sha256` filled from the published bytes (020 FR-042a). */
  artifacts: readonly ReleaseArtifact[];
  /** The exact source revision the artifacts were built from (020 FR-035). */
  commitSha: string;
  /** The Node.js version bundled into every artifact, named beside the revision (082 FR-077). */
  runtimeVersion?: string;
  /** Steps that could not be proven on the runner; each is listed by name above the table (058). */
  verificationGaps?: readonly UnprovenGap[];
  /** Overridable for tests; defaults to {@link RELEASE_BODY_MAX_LENGTH}. */
  maxLength?: number;
}

/**
 * What a macOS reader needs before downloading (070 FR-001, FR-003a, FR-006, FR-048, research R31). The supported
 * releases are a rule, never a list of versions: the body would otherwise go stale the day a new macOS ships (FR-037).
 */
const MACOS_FOOTER: readonly string[] = [
  '**macOS is supported at a best-endeavours level.** The macOS downloads are for Apple silicon Macs running the',
  'current or the previous macOS release. Older releases may work but are not supported,',
  'and Intel Macs are not supported. The macOS copies are checked only by automated tests on hosted Macs, with no',
  'manual test pass on a Mac.',
  '',
  '**The macOS copies are not signed with a developer identity or notarised**, so the first time you open throng macOS',
  'blocks it. Open **System Settings → Privacy & Security**, click **Open Anyway** beside the message about throng, and',
  'confirm. You need to do this once. Never turn off Gatekeeper to install. The exact steps for each supported release',
  'are in the [macOS install guide](https://github.com/Bidthedog/throng/blob/master/docs/install-macos.md).',
  '',
];

/** Render the notes half of the body. */
function renderNotes(notes: ReleaseNotes): string {
  return notes.sections
    .map((section) => {
      const body = section.entries.map((e) => `- ${e}`).join('\n');
      return section.heading === '' ? body : `### ${section.heading}\n\n${body}`;
    })
    .join('\n\n');
}

/**
 * Render the invariant footer: the warning, how to verify a download, one checksum row per
 * artifact, and the source revision. Never shortened, never reordered, always last.
 */
function renderFooter(
  artifacts: readonly ReleaseArtifact[],
  commitSha: string,
  runtimeVersion: string | undefined,
  gaps: readonly UnprovenGap[],
): string {
  // One row per FILE, whatever its scope count (058 FR-032), each saying who it is for (FR-033).
  const rows = artifacts
    .map((a) => `| ${a.label} | ${a.audience} | \`${a.filename}\` | \`${a.sha256 ?? ''}\` |`)
    .join('\n');

  // Reported on every run it applies to, never assumed covered (058 spec Assumptions).
  const gapLines =
    gaps.length === 0
      ? []
      : [
          '**Verification gaps.** These steps could not be exercised on the release runner, and were',
          'not assumed to pass:',
          '',
          ...gaps.map((g) => `- \`${g.combination}\`: \`${g.step}\` — ${g.reason}`),
          '',
        ];

  // 070 FR-001, FR-003a, FR-006, FR-048: wherever a macOS download is offered, what it is for and how to open it. A body
  // with no macOS download reads exactly as it did before 070.
  const offersMac = artifacts.some((a) => a.platform === 'darwin');
  const macLines = offersMac ? MACOS_FOOTER : [];
  const macChecksum = offersMac ? ', `shasum -a 256 <file>` on macOS' : '';

  return [
    '---',
    '',
    '**These downloads are not code-signed.** Windows will show an "unrecognised app" warning',
    '(SmartScreen) — click **More info → Run anyway**. Never disable a security feature to install.',
    '',
    ...macLines,
    ...gapLines,
    `Verify your download matches its checksum below (\`Get-FileHash <file> -Algorithm SHA256\` on Windows, \`sha256sum <file>\` on Linux${macChecksum}).`,
    '',
    '| Artifact | Who it is for | File | SHA-256 |',
    '|---|---|---|---|',
    rows,
    '',
    `Built from ${commitSha}.${runtimeVersion ? ` Bundled runtime: Node.js ${runtimeVersion}.` : ''}`,
  ].join('\n');
}

/**
 * Compose the complete release body: the notes, then the invariant footer.
 *
 * If the result would exceed `maxLength`, the NOTES are shortened at a section boundary and a line
 * pointing at `CHANGELOG.md` is appended — publication still succeeds (FR-010). The footer is never
 * touched, because it is the half other documents promise is there.
 */
export function composeReleaseBody(input: ComposeReleaseBodyInput): string {
  const { notes, artifacts, commitSha, maxLength = RELEASE_BODY_MAX_LENGTH } = input;

  const footer = renderFooter(artifacts, commitSha, input.runtimeVersion, input.verificationGaps ?? []);
  const full = `${renderNotes(notes)}\n\n${footer}`;
  if (full.length <= maxLength) return full;

  const pointer = '\n\n_These notes were shortened to fit. See `CHANGELOG.md` for the rest._';
  const budget = maxLength - footer.length - pointer.length - 2;

  // Drop whole sections from the end until what remains fits — a body cut mid-sentence reads as a
  // fault rather than as a deliberate summary.
  let kept = [...notes.sections];
  let rendered = renderNotes({ ...notes, sections: kept });
  while (kept.length > 1 && rendered.length > budget) {
    kept = kept.slice(0, -1);
    rendered = renderNotes({ ...notes, sections: kept });
  }

  // One enormous section can still overflow on its own; drop entries from the end of it.
  if (rendered.length > budget && kept.length === 1) {
    let entries = [...kept[0].entries];
    while (entries.length > 1 && rendered.length > budget) {
      entries = entries.slice(0, -1);
      rendered = renderNotes({ ...notes, sections: [{ ...kept[0], entries }] });
    }
  }

  return `${rendered.slice(0, Math.max(0, budget))}${pointer}\n\n${footer}`;
}
