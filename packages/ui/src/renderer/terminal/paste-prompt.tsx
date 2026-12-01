/**
 * The multi-line paste prompt (082 FR-044, FR-045): the consent dialog the external-link prompt uses, over the text about to
 * be pasted. Cancel is focused; Esc, Cancel and closing send nothing; Change in Preferences reveals the setting that
 * governs it. A second paste while the prompt is open is dropped and the open prompt is brought forward.
 */
import { useCallback, type ReactElement } from 'react';
import { formatGrouped } from '@throng/core';
import { useAskConsent, type ConsentKindView } from '../link-prompt/consent-prompt.js';
import { pastePreview } from './send-paste.js';
import './paste-prompt.css';

export const PASTE_CONSENT_KIND: ConsentKindView = {
  id: 'multiLinePaste',
  title: 'Paste several lines?',
  confirmLabel: 'Paste',
  settingKey: 'confirmations.multiLinePaste',
};

/** What the prompt shows of the text: the first lines, and how many there are in all. */
export function PastePromptItem({ text }: { text: string }): ReactElement {
  const preview = pastePreview(text);
  return (
    <span className="paste-prompt" data-testid="paste-prompt-item">
      <pre className="paste-prompt__text" data-testid="paste-prompt-text">
        {preview.lines.join('\n')}
        {preview.truncated ? '\n…' : ''}
      </pre>
      <span className="paste-prompt__count" data-testid="paste-prompt-count">
        {formatGrouped(preview.total)} {preview.total === 1 ? 'line' : 'lines'}
      </span>
    </span>
  );
}

/** Asks whether to paste `text`: `'confirm'`, `'cancel'`, or `'busy'` when a prompt is already open. */
export function useAskPaste(): (text: string) => Promise<'confirm' | 'cancel' | 'busy'> {
  const ask = useAskConsent();
  return useCallback((text) => ask(PASTE_CONSENT_KIND, <PastePromptItem text={text} />), [ask]);
}
