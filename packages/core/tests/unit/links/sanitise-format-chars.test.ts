/**
 * 082 FR-011, SC-005 — a link target that carries a character which changes how text displays without being visible is
 * not a link, whether the character is written or percent-encoded, and whether the target is a path, a web address or an
 * allowlisted protocol link. Ordinary text in any script is untouched.
 *
 * Layer: unit — pure validation. The prompt's own display of the address is
 * `packages/ui/tests/component/link-prompt-address-order.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { sanitiseLinkTarget } from '../../../src/links/sanitise.js';
import { detectProtocolSpans, protocolAllowlistSet } from '../../../src/links/protocol-uri.js';

const INVISIBLE: Record<string, string> = {
  'a right-to-left override': '\u202E',
  'a left-to-right override': '\u202D',
  'a right-to-left embedding': '\u202B',
  'a pop of direction formatting': '\u202C',
  'a right-to-left isolate': '\u2067',
  'a first-strong isolate': '\u2068',
  'a pop of an isolate': '\u2069',
  'a left-to-right mark': '\u200E',
  'a right-to-left mark': '\u200F',
  'an Arabic letter mark': '\u061C',
  'a zero-width space': '\u200B',
  'a word joiner': '\u2060',
  'a byte order mark': '\uFEFF',
  'a soft hyphen': '\u00AD',
};

describe('a target with an invisible formatting character is not a link (FR-011)', () => {
  for (const [name, char] of Object.entries(INVISIBLE)) {
    it(`refuses ${name} in a web address, a path and an opaque address`, () => {
      expect(sanitiseLinkTarget(`https://example.com/a${char}b`).ok).toBe(false);
      expect(sanitiseLinkTarget(`D:\\docs\\a${char}b.txt`).ok).toBe(false);
      expect(sanitiseLinkTarget(`mailto:a${char}b@example.com`).ok).toBe(false);
    });
  }

  // 082 T280: one stray `%` must not stop every other escape in the same target being read.
  it('refuses an encoded mark beside an escape that is not valid UTF-8', () => {
    expect(sanitiseLinkTarget('https://example.com/a%E2%80%AE%FFb').ok).toBe(false);
    expect(sanitiseLinkTarget('https://example.com/a%FF%C2%ADb').ok).toBe(false);
    expect(sanitiseLinkTarget('https://example.com/a%FFb').ok).toBe(true);
  });

  it('refuses an encoded mark beside a stray percent sign', () => {
    expect(sanitiseLinkTarget('https://example.com/100%/a%C2%ADb').ok).toBe(false);
    expect(sanitiseLinkTarget('https://example.com/%zz%C2%AD').ok).toBe(false);
    expect(sanitiseLinkTarget('D:\\docs\\50%\\%E2%80%8Bb.txt').ok).toBe(false);
    expect(sanitiseLinkTarget('https://example.com/100%/ordinary').ok).toBe(true);
  });

  it('refuses the same characters written percent-encoded', () => {
    expect(sanitiseLinkTarget('https://example.com/%E2%80%AEfdp.exe').ok).toBe(false);
    expect(sanitiseLinkTarget('mailto:a@example.com%E2%80%8E').ok).toBe(false);
    expect(sanitiseLinkTarget('tel:%EF%BB%BF123').ok).toBe(false);
  });

  it('does not find an allowlisted protocol link that carries one', () => {
    const allow = protocolAllowlistSet(['tel', 'mailto']);
    expect(detectProtocolSpans('call tel:12\u202E34 now', allow, new Set())).toEqual([]);
    expect(detectProtocolSpans('call tel:1234 now', allow, new Set())).toHaveLength(1);
  });

  it('leaves ordinary text in any script alone', () => {
    for (const target of ['D:\\docs\\résumé.txt', 'https://example.com/ページ', '/home/me/שלום.txt', 'mailto:me@example.com']) {
      expect(sanitiseLinkTarget(target).ok, target).toBe(true);
    }
  });
});
