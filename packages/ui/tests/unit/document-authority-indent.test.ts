import { describe, expect, it } from 'vitest';
import { DocumentAuthority } from '../../src/main/document-authority.js';

// 082 FR-103: the document's indentation is read once, from the content as loaded.
// Layer: unit — pure logic over the authority, no host.

describe('the authority reads a document indentation once', () => {
  it('keeps the answer while the user types and reads again only when the content is replaced', () => {
    const authority = new DocumentAuthority('p1', '\tone\n\ttwo\n', undefined, undefined, undefined);
    expect(authority.inferredIndent).toEqual({ style: 'tabs' });

    authority.reset('  one\n  two\n');
    expect(authority.inferredIndent).toEqual({ style: 'spaces', width: 2 });
  });
});
