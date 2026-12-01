import { describe, expect, it } from 'vitest';
import { createAnonymiser, type AffectedPanel, type NoticeLogRecord, type TransferResult } from '@throng/core';
import { hmacHash } from '@throng/platform-node';
import { noticeLogLines } from '../../src/main/notice-log.js';
import { recordOfNotice } from '../../src/renderer/common/notification.js';
import { pasteFailureNotice } from '../../src/renderer/explorer/paste-failure-notice.js';
import { PASTE_PROGRESS_LOG_MESSAGE } from '../../src/renderer/explorer/paste-progress-notice.js';
import { crashSubject } from '../../src/renderer/workspace/panel-error-boundary.js';
import { printLogError } from '../../src/renderer/print/print-failure.js';

/**
 * No tab, panel, file or folder name reaches the diagnostic log in clear, and one name gets one token in one file;
 * the notice on screen and its Copy keep the real names (082 FR-149 to FR-153, SC-058).
 *
 * Layer: unit — each record is built by the code that raises it and written through the real line writer and the
 * real anonymiser; nothing smaller can show a name surviving into a line.
 */
const NAMES = {
  tab: 'Quarterly layoffs',
  panel: 'Acme merger plan.md',
  tab2: 'Board notes',
  panel2: 'Salary review.pdf',
  file1: 'Budget 2027 FINAL.xlsx',
  file2: 'Payroll export.csv',
  folder: 'Phoenix reorganisation',
  printed: 'Offer letter draft.docx',
} as const;

const anon = createAnonymiser({ salt: 'test-salt', os: 'linux', hash: hmacHash });
anon.register('projectName', 'Project Nightingale', 'p-1');

/** Every line a record becomes, joined: what a reader of the file would see. */
const written = (record: NoticeLogRecord): string => noticeLogLines(record, anon).join('\n');

const absent = (text: string): void => {
  for (const name of Object.values(NAMES)) expect(text, name).not.toContain(name);
};

const casualty = (id: string, tabName: string, panelName: string): AffectedPanel => ({
  panelId: id,
  panelName,
  tabId: `tab-${id}`,
  tabName,
  tabOrder: 0,
  panelOrder: 0,
  detail: `ENOENT: no such file or directory, open '/work/${id}'`,
});

describe('names in the diagnostic log', () => {
  it('a consolidated notice that grows files one record naming each panel that joined by token', () => {
    const joined = [casualty('a', NAMES.tab, NAMES.panel), casualty('b', NAMES.tab2, NAMES.panel2)];
    const record = recordOfNotice(
      { severity: 'error', message: 'A folder is missing.', subject: { kind: 'none' } },
      { details: joined, joined, count: 2 },
    );
    const text = written(record);
    absent(text);
    expect(text).toContain('joined=');
    expect(text.match(/<name-[0-9a-f]{8}>/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('a paste that failed several items logs each reason with the item by token, and keeps the names on screen and in Copy', () => {
    const result = {
      outcome: 'completed',
      rollbackFailures: [],
      failures: [
        { name: NAMES.file1, dir: 'finance', message: 'in use', cause: { raw: `EBUSY: resource busy or locked, open '/work/x'` } },
        { name: NAMES.file2, dir: 'finance', message: 'locked' },
      ],
    } as unknown as Pick<TransferResult, 'failures' | 'rollbackFailures' | 'outcome'>;
    const notice = pasteFailureNotice(result, 5)!;
    const text = written(recordOfNotice({ ...notice, subject: notice.subject }));
    absent(text);
    expect(text).toContain('EBUSY');
    expect(notice.copyDetail).toContain(NAMES.file1);
    expect(notice.details?.join('\n')).toContain(NAMES.file1);
  });

  it('the paste progress record leaves the target folder out of its message', () => {
    const record = recordOfNotice({
      severity: 'info',
      message: `Pasting into ${NAMES.folder}`,
      logMessage: PASTE_PROGRESS_LOG_MESSAGE,
      subject: { kind: 'folder', name: NAMES.folder },
    });
    const text = written(record);
    absent(text);
    expect(text).toContain(`| ${PASTE_PROGRESS_LOG_MESSAGE}`);
  });

  it('a panel crash record names the project by id and the panel by its identifier', () => {
    const line = crashSubject(
      { kind: 'panel', name: NAMES.panel, tab: NAMES.tab, project: 'Project Nightingale', panelId: 'panel-7', projectId: 'p-1' },
      'panel-7',
    );
    expect(anon.apply(`${line} was torn down by a failure: boom`)).toBe('project <project:p-1> panel panel-7 was torn down by a failure: boom');
    absent(line);
    expect(line).not.toContain('Nightingale');
  });

  it('a debug record of a failed print carries the cause and not the document name', () => {
    const error = printLogError(NAMES.printed, 'It could not be made ready to print.');
    absent(anon.apply(error.message));
    expect(error.message).toContain('It could not be made ready to print.');
  });

  it('gives one name one token wherever it appears in one file', () => {
    const joined = [casualty('a', NAMES.tab, NAMES.panel), casualty('b', NAMES.tab, NAMES.panel2)];
    const text = written(
      recordOfNotice({ severity: 'error', message: 'A folder is missing.', subject: { kind: 'none' } }, { details: joined, joined, count: 2 }),
    );
    const tabToken = anon.token('name', NAMES.tab);
    expect(text.split(tabToken).length - 1).toBeGreaterThanOrEqual(2);
  });
});
