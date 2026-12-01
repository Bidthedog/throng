/**
 * 080 FR-063, FR-070; 082 FR-001b — the consent prompt main asks (the external-link prompt and every other kind),
 * drawn INLINE in the window the item was followed in, with the common confirm dialog every other throng dialog uses.
 *
 * Main asks the window on `throng:linkPrompt:ask` with a request id, the kind and the item; this host shows the
 * whole item with Change in Preferences, Cancel (focused) and the kind's confirm button, and answers with the id.
 * Esc is Cancel. The dialog covers and blocks only its own window; the rest of throng stays usable.
 *
 * It carries its own provider, so it mounts anywhere: every window kind renders one (`help-every-window.test.ts`).
 */
import { useEffect, type ReactElement } from 'react';
import { ConfirmProvider, useChoose } from '../confirm-dialog.js';
import { consentOptions, type ConsentKindView, type ConsentReply } from './consent-prompt.js';

/** What main sends (082 FR-001b): the kind it asks and the item the kind names. */
interface ConsentRequest {
  id: number;
  kind: ConsentKindView;
  item: string;
}

type OnAsk = (cb: (request: ConsentRequest) => void) => () => void;

function Asker(): null {
  const choose = useChoose();
  useEffect(
    () =>
      // The bridge types the request as `{ id, url }` until `global.d.ts` carries the kind.
      (window.throng?.linkPrompt?.onAsk as unknown as OnAsk | undefined)?.(({ id, kind, item }) => {
        void choose(consentOptions(kind, item)).then((value) => window.throng?.linkPrompt?.answer(id, (value ?? 'cancel') as ConsentReply));
      }),
    [choose],
  );
  return null;
}

export function LinkPromptHost(): ReactElement {
  return (
    <ConfirmProvider>
      <Asker />
    </ConfirmProvider>
  );
}
