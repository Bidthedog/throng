/**
 * 082 FR-001b, FR-005 — the consent prompt every kind shares: the external-link prompt's confirm dialog with a
 * title, an item, a confirm button named for the consequence, Cancel (focused) and Change in Preferences, which
 * reveals the setting that governs the kind.
 *
 * Main asks through `LinkPromptHost` (`throng:linkPrompt:ask` carries the kind and the item). A prompt the renderer
 * raises itself, such as the terminal's paste prompt, asks through `useAskConsent`, which draws the same dialog in
 * the same provider and answers in the renderer.
 */
import { useCallback, type ReactNode } from 'react';
import { useChoose, useConsentOpenFlag, type ConfirmOptions } from '../confirm-dialog.js';
import './link-prompt.css';

/** What a kind asks. Mirrors `ConsentKind` in `main/link-prompt.ts`, which is what rides the channel. */
export interface ConsentKindView {
  id: string;
  title: string;
  confirmLabel: string;
  /** The setting Change in Preferences reveals. */
  settingKey: string;
}

/** The dialog's values: the confirm is `open` on the wire, as it was for the external-link prompt. */
export type ConsentReply = 'open' | 'cancel' | 'preferences';

/** The options the common confirm dialog draws a consent prompt with. */
export function consentOptions(kind: ConsentKindView, item: ReactNode): ConfirmOptions {
  return {
    title: kind.title,
    message: (
      // 082 FR-012: the address is one left-to-right run, every character in the order main handed it over.
      <span className="link-prompt__url" data-testid="link-prompt-url" dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'bidi-override' }}>
        {item}
      </span>
    ),
    choices: [
      { label: 'Change in Preferences', value: 'preferences', testId: 'link-prompt-preferences' },
      { label: 'Cancel', value: 'cancel', testId: 'link-prompt-cancel' },
      { label: kind.confirmLabel, value: 'open', testId: 'link-prompt-open' },
    ],
    initialFocusValue: 'cancel',
    testIds: { overlay: 'link-prompt-overlay', dialog: 'link-prompt' },
  };
}

/** Draws the eye to the prompt that is already open (082 FR-044): a short outline blink, still under reduced motion. */
function flashOpenPrompt(): void {
  const dialog = document.querySelector<HTMLElement>('[data-testid="link-prompt"]');
  if (!dialog) return;
  dialog.classList.remove('consent-prompt--flash');
  void dialog.offsetWidth; // restart the animation when it is flashed twice in a row
  dialog.classList.add('consent-prompt--flash');
  setTimeout(() => dialog.classList.remove('consent-prompt--flash'), 900);
}

/**
 * Ask a consent the renderer raises itself. Resolves `'confirm'` or `'cancel'`; Change in Preferences opens the
 * kind's setting and answers `'cancel'`. One prompt at a time: while one is open, a second ask resolves `'busy'`
 * and brings the open prompt's Cancel forward, so the caller raises no second notice.
 */
export function useAskConsent(): (kind: ConsentKindView, item: ReactNode) => Promise<'confirm' | 'cancel' | 'busy'> {
  const choose = useChoose();
  const open = useConsentOpenFlag();
  return useCallback(
    async (kind, item) => {
      if (open.current) {
        document.querySelector<HTMLElement>('[data-testid="link-prompt-cancel"]')?.focus();
        flashOpenPrompt();
        return 'busy';
      }
      open.current = true;
      try {
        const value = await choose(consentOptions(kind, item));
        if (value === 'preferences') window.throng?.openPreferences?.('settings', kind.settingKey);
        return value === 'open' ? 'confirm' : 'cancel';
      } finally {
        open.current = false;
      }
    },
    [choose, open],
  );
}
