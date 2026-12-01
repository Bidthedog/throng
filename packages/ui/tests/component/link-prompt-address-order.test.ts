/**
 * 082 FR-012, SC-005 — the consent prompt shows the address with its characters in the order throng hands them over,
 * and nothing in the address can reorder or hide part of what the prompt shows: the address is its own left-to-right
 * run with every character in logical order, so a right-to-left letter or a direction control inside it cannot move text
 * around it or be moved by it.
 *
 * Layer: component — the attributes the dialog's address element carries; a real bidi layout is the browser's.
 */
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { consentOptions, type ConsentKindView } from '../../src/renderer/link-prompt/consent-prompt.js';

const KIND: ConsentKindView = { id: 'externalLink', title: 'Open this link?', confirmLabel: 'Open', settingKey: 'confirmations.openExternalLink' };

describe('the address in the consent prompt (FR-012)', () => {
  it('is a left-to-right run shown in the order handed over, whatever it holds', () => {
    const address = 'https://example.com/שלום‮abc';
    render(createElement('div', null, consentOptions(KIND, address).message));
    const shown = screen.getByTestId('link-prompt-url');
    expect(shown.getAttribute('dir')).toBe('ltr');
    expect(shown.style.unicodeBidi).toBe('bidi-override');
    expect(shown.style.direction).toBe('ltr');
    // The text is the address, character for character: nothing is stripped, reordered or replaced.
    expect(shown.textContent).toBe(address);
  });
});
