import { createElement as h } from 'react';
import { describe, expect, it } from 'vitest';

import {
  FILE_UNAVAILABLE,
  RAISED_AT,
  noticeParts,
  noticeToText,
  nodeText,
  panelFailureText,
  withRaisedAt,
} from '../../src/renderer/common/notice-text.js';
import type { AffectedPanel } from '@throng/core';

/**
 * 030 US5 (#238) — COPY THE WHOLE OF ANY ERROR.
 *
 * ══ THE DEFECT ══
 *
 * `noticeToText` was written as an ENUMERATION OF KNOWN FIELDS — `heading + message + details +
 * copyDetail`, over a `Pick<>` that named four of them. `Notice.body` was added later, carrying the
 * editor notice's structured file list, and the copy text silently stopped being the notice: the
 * user copied a heading and a sentence, and the list of files the notice was actually about stayed
 * on screen. Nothing failed. Nothing could fail — the field list agreed with itself.
 *
 * So FR-049 makes the rule structural: the copy text is derived from WHAT THE NOTICE RENDERS, in
 * the order it renders it. {@link noticeParts} is that order, and `notification.tsx` renders FROM
 * it — a part that is not in the list cannot appear on screen, and a part that is appears in both.
 *
 * ══ WHAT THIS FILE CAN AND CANNOT GUARD ══
 *
 * The E2E (`failure-copy.e2e.ts`) compares the copied text against the notice's rendered DOM, which
 * is what catches a part added to the card and forgotten here. It is structurally incapable of
 * seeing the two parts that are COPIED AND NEVER RENDERED — `copyDetail` (FR-034) and each affected
 * row's own `detail` (FR-048a) — because there is nothing in the DOM for them to be compared
 * against. Those two therefore have their own assertions below, and this is the one place in the
 * feature where the derive-from-rendered rule cannot protect itself.
 */

/** A row of the consolidated notice's list, in the shape `groupAffected` orders. */
function panel(over: Partial<AffectedPanel> & { panelId: string; panelName: string }): AffectedPanel {
  return {
    tabId: 't1',
    tabName: 'Main',
    tabOrder: 0,
    panelOrder: 0,
    ...over,
  };
}

describe('noticeToText — the one copied layout (#782)', () => {
  it('copies a File Explorer notice as the maintainer specified it', () => {
    const text = noticeToText({
      severity: 'error',
      action: 'list the contents of',
      subject: { kind: 'folder', name: 'test', dir: 'worktrees' },
      origin: { projectId: 'p1' },
      place: { project: 'UPPER TEST', panel: 'File Explorer' },
      message: 'It could not be found. It may have been moved, renamed or deleted.',
      copyDetail: "ENOENT: no such file or directory, realpath '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test'",
    });
    expect(withRaisedAt(text, Date.UTC(2026, 11, 3, 5, 52)).split('\n')).toEqual([
      `Timestamp: ${RAISED_AT.format(Date.UTC(2026, 11, 3, 5, 52))}`,
      "Component: 'UPPER TEST' > 'File Explorer'",
      "Message: Could not list the contents of 'worktrees — test/'. It could not be found. It may have been moved, renamed or deleted.",
      "Exception: ENOENT: no such file or directory, realpath '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test'",
    ]);
  });

  it('quotes every part of Component (#784)', () => {
    const text = noticeToText({
      severity: 'error',
      action: 'start',
      subject: { kind: 'panel', name: 'Docs', tab: 'Main', project: 'Consol', panelId: 'x' },
      message: 'The shell could not be found.',
    });
    expect(text.split('\n')[0]).toBe("Component: 'Consol' > 'Main' > 'Docs'");
  });

  it('follows Message with the notice’s body, the items it lists under Details, then the panels under Affected', () => {
    const text = noticeToText({
      severity: 'error',
      action: 'open',
      subject: { kind: 'project', name: 'Consol' },
      message: 'The file could not be opened.',
      body: h('ul', null, h('li', null, 'src/one.txt'), h('li', null, 'src/two.txt')),
      affected: [
        panel({ panelId: 'p1', panelName: 'Docs', detail: 'C:\\work\\one.txt (io)' }),
        panel({ panelId: 'p2', panelName: 'Shell', panelOrder: 1 }),
      ],
      details: ['first detail', 'second detail'],
      copyDetail: "ENOENT: no such file or directory, open 'C:\\gone\\one.txt'",
    });
    expect(text.split('\n')).toEqual([
      "Component: 'Consol'",
      "Message: Could not open 'Consol'. The file could not be opened.",
      "Exception: ENOENT: no such file or directory, open 'C:\\gone\\one.txt'",
      'src/one.txt',
      'src/two.txt',
      'Affected:',
      "  'Main' > 'Docs' — C:\\work\\one.txt (io)",
      "  'Main' > 'Shell'",
      'Details:',
      '  first detail',
      '  second detail',
    ]);
  });

  it('copies `body` — the part a field-list implementation once dropped (#238)', () => {
    const text = noticeToText({
      severity: 'warning',
      title: 'File changed on disk',
      subject: { kind: 'none' },
      message: 'Saving will overwrite those changes.',
      body: h('ul', null, h('li', null, h('span', null, h('span', null, 'src\\'), h('span', null, 'code.txt')))),
    });
    expect(text.split('\n')).toEqual([
      'Message: File changed on disk. Saving will overwrite those changes.',
      'src\\code.txt',
    ]);
  });

  it('copies a row with no panel after the grouped rows', () => {
    const text = noticeToText({
      severity: 'error',
      subject: { kind: 'none' },
      message: 'Those files could not be opened.',
      affected: [
        panel({ panelId: 'p1', panelName: 'Docs' }),
        { subject: 'todo.md', reason: 'missing', displayPath: 'notes\\todo.md', detail: 'C:\\work\\notes\\todo.md (missing)' },
      ],
    });
    expect(text.split('\n')).toEqual([
      'Message: Those files could not be opened.',
      'Affected:',
      "  'Main' > 'Docs'",
      "  'notes\\todo.md' — C:\\work\\notes\\todo.md (missing)",
    ]);
  });

  it('writes no line for what a notice does not have', () => {
    expect(noticeToText({ severity: 'info', subject: { kind: 'none' }, message: 'Saved.' })).toBe('Message: Saved.');
  });

  it('orders the PARTS the card renders from as before: the screen is unchanged', () => {
    const parts = noticeParts({
      severity: 'error',
      title: 'Heading',
      subject: { kind: 'none' },
      message: 'Message',
      body: h('p', null, 'Body'),
      affected: [panel({ panelId: 'p1', panelName: 'Docs' })],
      details: ['detail'],
    });
    expect(parts.map((p) => p.kind)).toEqual(['heading', 'message', 'body', 'affected', 'details']);
  });
});

describe('nodeText — the text of arbitrary rendered content', () => {
  it('reads through nested elements, block by block', () => {
    expect(
      nodeText(
        h(
          'ul',
          null,
          h('li', null, h('span', null, 'src\\'), h('span', null, 'one.txt')),
          h('li', null, 'two.txt'),
        ),
      ),
    ).toBe('src\\one.txt\ntwo.txt');
  });

  it('is empty for the nodes React renders as nothing', () => {
    for (const empty of [null, undefined, false, true, '']) {
      expect(nodeText(empty)).toBe('');
    }
  });
});

/**
 * The BANNER's copy text (FR-052) — the same four facts, from a surface that has no notice.
 *
 * `contracts/panel-failure-banner.md` fixes the shape: headline, the subject in FULL
 * `Project — Tab — Panel` form (there is no surrounding context to elide from it), the path, and the
 * system error. It is the route that always works, which is why the banner's pointer sentence leads
 * with it.
 */
describe('panelFailureText — the banner, in the one copied layout (#782)', () => {
  it('copies a preview of a deleted file as the maintainer specified it', () => {
    const raisedAt = Date.UTC(2026, 11, 3, 5, 52);
    expect(
      panelFailureText({
        headline: FILE_UNAVAILABLE,
        subject: { kind: 'panel', name: 'table-rendering-tests.md - Markdown Preview', tab: 'Tab 1', project: 'UPPER TEST' },
        detail: { path: '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/table-rendering-tests.md' },
        raisedAt,
      }).split('\n'),
    ).toEqual([
      `Timestamp: ${RAISED_AT.format(raisedAt)}`,
      "Component: 'UPPER TEST' > 'Tab 1' > 'table-rendering-tests.md - Markdown Preview'",
      "Message: The file could not be read or does not exist: '/data/storage/git/throng_tests/UPPER TEST/.claude/worktrees/test/table-rendering-tests.md'.",
    ]);
  });

  it('copies the system error the banner never shows as Exception, and its note into Message', () => {
    expect(
      panelFailureText({
        headline: 'This terminal could not be opened',
        subject: { kind: 'panel', name: 'Shell', tab: 'Main', project: 'Ghost' },
        detail: { path: 'C:\\ghost', systemError: 'Cannot lock "C:\\ghost": the path does not exist' },
        note: 'Pick another folder',
      }).split('\n'),
    ).toEqual([
      "Component: 'Ghost' > 'Main' > 'Shell'",
      "Message: This terminal could not be opened: 'C:\\ghost'. Pick another folder.",
      'Exception: Cannot lock "C:\\ghost": the path does not exist',
    ]);
  });

  it('does not repeat a path the headline already names', () => {
    const text = panelFailureText({
      headline: 'This file moved to another project, at B\\new.txt.',
      subject: { kind: 'panel', name: 'Docs', tab: 'Main', project: 'A' },
      detail: { path: 'B\\new.txt' },
    });
    expect(text.split('\n')[1]).toBe('Message: This file moved to another project, at B\\new.txt.');
  });

  it('writes no Component or Exception line it has nothing for', () => {
    expect(panelFailureText({ headline: 'This file could not be read', subject: { kind: 'none' } })).toBe(
      'Message: This file could not be read.',
    );
  });
});
