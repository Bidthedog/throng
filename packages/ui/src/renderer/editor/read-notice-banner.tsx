import type { ReactElement } from 'react';
import { codePageName, encodingLabel, isCodePageId } from '@throng/core';
import { PanelFailureBanner } from '../common/panel-failure-banner.js';
import { panelSubject, usePanelPlace } from '../common/panel-subject.js';
import { useReadNotice, type ReadNotice } from './read-notice-store.js';

/**
 * The ONE notice for how the document was read (059 FR-068, FR-069).
 *
 * After a Reopen with Encoding it says the reading lasts for this editor session only — nothing about it is
 * kept, so the file opens the old way next time — and how to fix the file. On an open that may have been read
 * in the wrong encoding it says so: a UTF-8 reading that looks like the fallback code page read as UTF-8, or a
 * code-page reading whose text looks like another code page. Inline, on the banner every panel type shares. It
 * offers no buttons and cannot be dismissed (#787): it says where the encoding commands are, and stands until the
 * file is read another way.
 */
/** A code page by its number and script; anything else by its status-bar name. */
function nameOf(encoding: ReadNotice['readAs']): string {
  return isCodePageId(encoding) ? codePageName(encoding) : encodingLabel(encoding, false);
}

export function readNoticeHeadline(n: ReadNotice): string {
  const readAs = encodingLabel(n.readAs, false);
  if (n.kind === 'reopened') {
    const lasts = `This file has been read as ${nameOf(n.readAs)} for this editor session only; the file is unchanged.`;
    // FR-071: name the remedies that make it open this way every time. A UTF-8 reopen keeps FR-068's wording.
    if (n.readAs === 'utf8') return `${lasts} To fix the file, change its encoding, verify, and save.`;
    return n.fallbackHelps
      ? `${lasts} To open it this way every time, convert it to UTF-8 and save, or make ${nameOf(n.readAs)} your fallback encoding in preferences.`
      : `${lasts} To open it this way every time, convert it to UTF-8 and save.`;
  }
  if (n.readAs === 'utf8') {
    return `This file may be ${encodingLabel(n.likely ?? 'windows1252', false)} text read as UTF-8: some words mix letters from different scripts.`;
  }
  return n.likely
    ? `This file was read as ${readAs}, but its text looks like ${codePageName(n.likely)}.`
    : `This file was read as ${readAs}, but its text may be in another encoding.`;
}

/**
 * #787 — where the user acts on a read notice. The banner offers no buttons of its own: the encoding commands live
 * on the status bar's encoding indicator and the panel title's Encoding menu, and the banner says so. It stands
 * until the file is read another way or the panel closes.
 */
export function readNoticeNote(n: ReadNotice): string {
  if (n.kind === 'reopened') {
    return n.readAs === 'utf8'
      ? 'Change the encoding from the encoding on the status bar, or Encoding on the panel title menu.'
      : 'Convert to UTF-8 from the encoding on the status bar, or Encoding on the panel title menu.';
  }
  return 'To read it another way, choose Reopen with Encoding… from the encoding on the status bar, or Encoding on the panel title menu.';
}

export function ReadNoticeBanner({ panelId }: { panelId: string }): ReactElement | null {
  const notice = useReadNotice(panelId);
  const place = usePanelPlace(panelId);
  if (notice === null) return null;
  return (
    <PanelFailureBanner
      panelId={panelId}
      headline={readNoticeHeadline(notice)}
      note={readNoticeNote(notice)}
      subject={panelSubject(place)}
      // News about how the file was read, not a failure: a reopen the user asked for is information, a suspect a warning.
      tone={notice.kind === 'reopened' ? 'info' : 'warning'}
      actions={[]}
      copyable
    />
  );
}
