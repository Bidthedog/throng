/**
 * Specs are records, not canon (constitution, Governance; #804).
 *
 * A spec under `specs/NNN-*` is an immutable record that later work supersedes. The material that
 * describes throng as it is today must stand on its own, so none of it may cite one: no spec number,
 * no FR/SC/US/T id, no `specs/NNN…` path, no "spec NNN" mention. Covered:
 *
 * - the repo's own skills and every file inside them (the upstream `speckit-*` skills excluded:
 *   Spec Kit installs and overwrites those), hooks, agents and every `CLAUDE.md`;
 * - repo documentation that is not a spec: `README.md`, `CONTRIBUTING.md`, `SECURITY.md`,
 *   `CHANGELOG.md`, `docs/`;
 * - the website and user guide (`site/`, which in-app Help is built from), except its CSS and
 *   script files, whose comments are code comments;
 * - text throng shows the user: every string literal and JSX text in `packages/*\/src`. Comments
 *   there are out of scope.
 *
 * Layer: unit. It reads files from the checkout (`process.cwd()`, as docs-currency does) and parses
 * sources with the TypeScript compiler; no app or process is involved.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

/** Each shape a spec citation takes. A generic `specs/NNN-<slug>/` placeholder is not a citation. */
export const SPEC_REFERENCE = new RegExp(
  [
    String.raw`specs/\d{3}`, // a spec directory path
    String.raw`\b(?:FR|NFR|SC)-\d+`, // a requirement or success criterion
    String.raw`\bUS-?\d+\b`, // a user story
    String.raw`\bT\d{3}\b`, // a task id
    String.raw`\b[Ss]pecs? ?#?\d{3}\b`, // "spec 083", "Spec 072", "specs 073"
    String.raw`\b[Ss]pec-\d{3}\b`,
    String.raw`\b0\d{2}(?:'s)? (?:FR|SC|US|T\d|[Pp]hase|research|iterate|clarif|round|MT-)`, // "080 FR-067", "083 Phase 1"
    String.raw`\b(?:pre|post)-0\d{2}\b`, // "pre-034"
  ].join('|'),
);

/**
 * A bare spec number standing as a word: "agents until 046", "Feature 018", "072's". Prose only: in
 * source strings a zero-padded number is as likely to be data.
 */
export const BARE_SPEC_NUMBER = /(?:^|[\s(])0\d{2}(?:'s)?(?=[\s).,;:]|$)/;

const tracked = (...pathspecs: string[]): string[] =>
  execFileSync('git', ['ls-files', '-z', '--', ...pathspecs], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);

const BINARY = /\.(?:png|jpe?g|gif|webp|ico|svg|woff2?|ttf|otf|pdf|zip)$/i;

/** Prose and config files, checked line by line in full. */
const proseFiles = (): string[] =>
  [
    ...tracked('.claude/skills', '.claude/hooks', '.claude/agents'),
    ...tracked(':(glob)**/CLAUDE.md'),
    ...tracked('README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'docs'),
    ...tracked('site'),
  ].filter(
    (f) =>
      !/^\.claude\/skills\/speckit-/.test(f) &&
      !f.startsWith('specs/') &&
      !BINARY.test(f) &&
      !(f.startsWith('site/') && /\.(?:css|m?js)$/.test(f)),
  );

export interface Hit {
  file: string;
  line: number;
  text: string;
}

const scanText = (file: string, text: string, firstLine = 1, patterns = [SPEC_REFERENCE]): Hit[] =>
  text.split('\n').flatMap((line, i) =>
    patterns.some((p) => p.test(line)) ? [{ file, line: firstLine + i, text: line.trim().slice(0, 160) }] : [],
  );

/** The string literals and JSX text in one source file: what the app can show. Comments are skipped. */
export const userVisibleText = (file: string, source: string): { line: number; text: string }[] => {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out: { line: number; text: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      out.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, text: node.text });
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return out;
};

/** `packages/*\/src/testing/` holds shared contract suites: test code, whose names no user sees. */
const sourceFiles = (): string[] =>
  tracked(':(glob)packages/*/src/**/*.ts', ':(glob)packages/*/src/**/*.tsx').filter(
    (f) => !f.endsWith('.d.ts') && !/^packages\/[^/]+\/src\/testing\//.test(f),
  );

/**
 * A string can carry code of its own (a stylesheet, an MSI table, a PowerShell script); the comments
 * inside it are code comments, out of scope like any other. Each is blanked, keeping its line breaks.
 */
export const withoutEmbeddedComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*#.*$/gm, '');

/** Spec Kit writes and rewrites the block between these markers in `CLAUDE.md`; it is upstream's, not ours. */
export const withoutSpecKitBlock = (text: string): string =>
  text.replace(/<!-- SPECKIT START -->[\s\S]*?<!-- SPECKIT END -->/g, (b) => b.replace(/[^\n]/g, ' '));

const proseHits = (): Hit[] =>
  proseFiles().flatMap((f) =>
    scanText(f, withoutSpecKitBlock(readFileSync(join(ROOT, f), 'utf8')), 1, [SPEC_REFERENCE, BARE_SPEC_NUMBER]),
  );

const sourceHits = (): Hit[] =>
  sourceFiles().flatMap((f) =>
    userVisibleText(f, readFileSync(join(ROOT, f), 'utf8')).flatMap(({ line, text }) =>
      scanText(f, withoutEmbeddedComments(text), line),
    ),
  );

const report = (hits: Hit[]): string => hits.map((h) => `${h.file}:${h.line}: ${h.text}`).join('\n');

describe('no spec references outside the specs', () => {
  it('recognises each citation shape, and leaves ordinary text alone', () => {
    for (const cited of [
      'see specs/072-ci-pipelines/spec.md',
      'as FR-012a requires',
      'SC-003 holds',
      '(024 US6)',
      'T049 adds a project',
      'spec 083',
      'Spec 072',
      '080 FR-067',
      '083 Phase 1',
      'the pre-034 baseline',
    ]) {
      expect(SPEC_REFERENCE.test(cited), cited).toBe(true);
    }
    for (const plain of [
      'specs/NNN-<slug>/ holds spec.md',
      'Spec Kit artifacts live under specs/',
      '2,000 ms as shipped',
      'colour #080808',
      'issue #804',
      'US layout',
      'Ctrl+Shift+T',
      'Windows 10 build 1903',
    ]) {
      expect(SPEC_REFERENCE.test(plain), plain).toBe(false);
    }
  });

  it('recognises a bare spec number in prose, and not a number that is data', () => {
    for (const cited of ['agents until 046, each', 'Feature 018 is the case', "072's research", '(spec 083)', 'in 046.']) {
      expect(BARE_SPEC_NUMBER.test(cited), cited).toBe(true);
    }
    for (const plain of ['0 – 1,500 ms', '0.050 s', 'colour #080808', 'v1.0.0', '1,024 bytes', 'build 1903', '2,000 ms']) {
      expect(BARE_SPEC_NUMBER.test(plain), plain).toBe(false);
    }
  });

  it('skips comments and keeps strings in source files', () => {
    const texts = userVisibleText(
      'x.tsx',
      "// FR-001\n/* 080 FR-002 */\nconst a = 'Shown (FR-003)';\nconst b = <p>{/* FR-004 */}Text FR-005</p>;\n",
    ).map((t) => t.text);
    expect(texts.join('|')).toContain('FR-003');
    expect(texts.join('|')).toContain('FR-005');
    expect(texts.join('|')).not.toMatch(/FR-00[124]/);
  });

  it('leaves the Spec Kit-managed block alone, and nothing around it', () => {
    const text = '<!-- SPECKIT START -->\nread specs/046-x/plan.md\n<!-- SPECKIT END -->\nspec 072';
    const left = withoutSpecKitBlock(text);
    expect(left).not.toContain('specs/046');
    expect(left).toContain('spec 072');
    expect(left.split('\n')).toHaveLength(4);
  });

  it('ignores comments inside a string that carries code, and keeps its other text', () => {
    const css = '/* FR-073: keep a heading */\nh1 { break-after: avoid; }\n<!-- 058 FR-010a -->\n  # 082 FR-088\nShown FR-009';
    const left = withoutEmbeddedComments(css);
    expect(left).not.toMatch(/FR-0(73|10a|88)/);
    expect(left).toContain('Shown FR-009');
    expect(left.split('\n')).toHaveLength(css.split('\n').length);
  });

  it('skills, hooks, agents, CLAUDE.md files, docs and the site cite no spec', () => {
    const hits = proseHits();
    expect(hits, `Spec references found; specs are records, not canon:\n${report(hits)}`).toEqual([]);
  });

  it('text the app shows cites no spec', () => {
    const hits = sourceHits();
    expect(hits, `Spec references in user-visible strings:\n${report(hits)}`).toEqual([]);
  });
});
