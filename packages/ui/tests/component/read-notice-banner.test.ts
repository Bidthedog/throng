/**
 * 059 FR-068 — the notice that tells the user how the document was read.
 *
 * After a Reopen with Encoding it says the reading lasts for this editor session only and how to fix the file. On
 * an open that may have been read in the wrong encoding it says so. Inline, never a toast, and the DOCUMENT's: main
 * owns it and relays it (`readNotice`) to every view, and a remount reads it from `getContent`.
 *
 * #787 — it is drawn like every other banner: no Dismiss and no buttons of its own, only Copy, and a note saying
 * where the encoding commands are (the status bar's encoding, the panel title's Encoding menu).
 */
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { removeEditorState } from '../../src/renderer/editor/editor-state.js';
import { removePanelLanguage } from '../../src/renderer/editor/editor-language.js';
import { __resetEncodingRefusals } from '../../src/renderer/editor/encoding-refusal-store.js';
import { __resetReadNotices } from '../../src/renderer/editor/read-notice-store.js';
import { mountEditor, type EditorDoc } from './helpers/mount-editor.js';

const PANEL = 'p-read';
const PATH = 'C:/proj/misread.txt';
const TEXT = 'one\ntwo\n';

const REOPENED = 'This file has been read as UTF-8 for this editor session only; the file is unchanged. To fix the file, change its encoding, verify, and save.';
const SUSPECT = 'This file may be Windows-1252 text read as UTF-8: some words mix letters from different scripts.';
const WHERE = /status bar.*panel title menu/;

afterEach(() => {
  removeEditorState(PANEL);
  removePanelLanguage(PANEL);
  __resetEncodingRefusals();
  __resetReadNotices();
  Reflect.deleteProperty(window, 'throng');
});

async function mount(doc: Partial<EditorDoc> = {}) {
  const h = mountEditor({ panelId: PANEL, doc: { text: TEXT, version: 1, absPath: PATH, ...doc } });
  await waitFor(() => expect(h.view().state.doc.toString()).toBe(TEXT));
  return h;
}

const notice = (): HTMLElement | null => screen.queryByTestId(`panel-failure-${PANEL}`);
/** Every control on the notice, by its name (an icon control's title, a text button's label). */
const controls = (): (string | null)[] =>
  [...(notice()?.querySelectorAll('button') ?? [])].map((b) => b.getAttribute('title') ?? b.textContent);

describe('the read notice (059 FR-068, #787)', () => {
  it('after a reopen in UTF-8: the session-only wording, where to change it, and Copy only', async () => {
    const h = await mount({ encoding: 'utf8' });
    act(() => h.pushSync({ readNotice: { kind: 'reopened', readAs: 'utf8' } }));
    await waitFor(() => expect(notice()).toHaveTextContent(REOPENED));
    expect(notice()!.querySelector('.panel-failure__note')?.textContent).toMatch(WHERE);
    expect(controls()).toEqual(['Copy details']);
    expect(notice()).toHaveClass('panel-failure--info');
  });

  it('on a suspect open: says it may be misread and where to reopen it, with no Dismiss', async () => {
    await mount({ readNotice: { kind: 'suspect', readAs: 'utf8', likely: 'windows1252' } });
    await waitFor(() => expect(notice()).toHaveTextContent(SUSPECT));
    expect(notice()!.querySelector('.panel-failure__note')?.textContent).toMatch(/Reopen with Encoding…/);
    expect(controls()).toEqual(['Copy details']);
    expect(notice()).toHaveClass('panel-failure--warning');
  });

  it('goes when main relays that the reading changed', async () => {
    const h = await mount({ readNotice: { kind: 'suspect', readAs: 'utf8', likely: 'windows1252' } });
    await waitFor(() => expect(notice()).not.toBeNull());
    act(() => h.pushSync({ readNotice: null }));
    await waitFor(() => expect(notice()).toBeNull());
  });

  it('a refused save outranks it: one notice, the refusal', async () => {
    const h = await mount({ readNotice: { kind: 'suspect', readAs: 'utf8', likely: 'windows1252' } });
    await waitFor(() => expect(notice()).toHaveTextContent(SUSPECT));
    act(() => h.pushSync({ saveRefused: { encoding: 'windows1252', char: '\u{1F600}', line: 1, column: 1 } }));
    await waitFor(() => expect(notice()).toHaveTextContent('so the file was not saved'));
    expect(document.querySelectorAll('[data-testid^="panel-failure-"]')).toHaveLength(1);
  });
});

describe('the read notice for a code page (059 FR-069)', () => {
  it('a UTF-8 suspect names the fallback code page it may be', async () => {
    await mount({ readNotice: { kind: 'suspect', readAs: 'utf8', likely: 'windows1251' } });
    await waitFor(() => expect(notice()).toHaveTextContent('This file may be Windows-1251 text read as UTF-8'));
  });

  it('names the likely code page', async () => {
    await mount({ encoding: 'windows1252', readNotice: { kind: 'suspect', readAs: 'windows1252', likely: 'windows1253' } });
    await waitFor(() =>
      expect(notice()).toHaveTextContent('This file was read as Windows-1252, but its text looks like Windows-1253 (Greek).'),
    );
  });

  it('with no better guess, says it may be in another encoding', async () => {
    await mount({ encoding: 'windows1252', readNotice: { kind: 'suspect', readAs: 'windows1252', likely: null } });
    await waitFor(() =>
      expect(notice()).toHaveTextContent('This file was read as Windows-1252, but its text may be in another encoding.'),
    );
  });
});

describe('after a reopen, the remedies that make it open this way every time (059 FR-071)', () => {
  const GREEK = 'This file has been read as Windows-1253 (Greek) for this editor session only; the file is unchanged. To open it this way every time, convert it to UTF-8 and save, or make Windows-1253 (Greek) your fallback encoding in preferences.';

  it('a code page the fallback would read: the sentence names preferences, and the note where to convert', async () => {
    const h = await mount({ encoding: 'windows1253' });
    act(() => h.pushSync({ readNotice: { kind: 'reopened', readAs: 'windows1253', fallbackHelps: true } }));
    await waitFor(() => expect(notice()).toHaveTextContent(GREEK));
    expect(notice()!.querySelector('.panel-failure__note')?.textContent).toMatch(/Convert to UTF-8/);
    expect(h.calls.changeEncoding).not.toHaveBeenCalled();
  });

  it('a file the fallback would not read this way (it is valid UTF-8)', async () => {
    const h = await mount({ encoding: 'windows1252' });
    act(() => h.pushSync({ readNotice: { kind: 'reopened', readAs: 'windows1252' } }));
    await waitFor(() =>
      expect(notice()).toHaveTextContent('read as Windows-1252 (Western European) for this editor session only; the file is unchanged. To open it this way every time, convert it to UTF-8 and save.'),
    );
  });

  it('a UTF-16 reopen', async () => {
    const h = await mount({ encoding: 'utf16le' });
    act(() => h.pushSync({ readNotice: { kind: 'reopened', readAs: 'utf16le' } }));
    await waitFor(() => expect(notice()).toHaveTextContent('read as UTF-16 LE for this editor session only'));
  });
});
