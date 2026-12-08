import { logExpected } from '@throng/core';

/**
 * Is `el` a control showing its list, or inside one: a drop-down list with its picker open, or a combobox (a history
 * field) with its suggestions shown? Esc there closes the list, and nothing behind the control may take that press: not
 * a step out of the keyboard mode, not Focus Mode's step back.
 *
 * throng's drop-downs are `appearance: base-select`, so the picker is the page's own DOM and focus moves onto its
 * options while it is open: the Esc that closes it is aimed at an `option`, not at the `select`. Chromium matches
 * `:open` on the `select` while its picker shows; a document that does not know the selector (jsdom) answers no.
 */
export function listOpen(el: Element | null): boolean {
  if (el === null) return false;
  if (el.getAttribute('role') === 'combobox' && el.getAttribute('aria-expanded') === 'true') return true;
  const select = el.closest('select');
  if (select === null) return false;
  try {
    return select.matches(':open');
  } catch (error) {
    logExpected('open-list: :open', 'an engine that does not know :open shows no base-select picker to protect', error);
    return false;
  }
}
