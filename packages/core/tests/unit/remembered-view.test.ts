import { describe, expect, it } from 'vitest';
import { parseRememberedView, parseRememberedViews, remembersView, SHIPPED_PREVIEW_PROVIDERS, previewSettingsDefaults } from '../../src/index.js';

/**
 * 082 FR-178 — the remembered view file, read as untrusted data. A bad field is dropped and the rest kept; nothing throws.
 */
describe('parseRememberedViews', () => {
  it('keeps a valid entry for each type that remembers a view', () => {
    expect(
      parseRememberedViews({
        pdf: { fit: false, scale: 1.5, layout: 'two' },
        image: { fit: true },
        svg: { scale: 2 },
        csv: { zoom: 2, wrapCells: true, lockFirstRow: true, lockFirstColumn: false },
        html: { zoom: -1 },
      }),
    ).toEqual({
      pdf: { fit: false, scale: 1.5, layout: 'two' },
      image: { fit: true },
      svg: { scale: 2 },
      csv: { zoom: 2, wrapCells: true, lockFirstRow: true, lockFirstColumn: false },
      html: { zoom: -1 },
    });
  });

  it('drops a field of the wrong type or out of range, and keeps its neighbours', () => {
    expect(parseRememberedView('pdf', { fit: 'yes', scale: 9999, layout: 'diagonal' })).toBeUndefined();
    expect(parseRememberedView('pdf', { fit: 'yes', scale: 2, layout: 'wrap' })).toEqual({ scale: 2, layout: 'wrap' });
    expect(parseRememberedView('csv', { zoom: 1.5, wrapCells: 'x' })).toBeUndefined();
    expect(parseRememberedView('pdf', { scale: Number.NaN })).toBeUndefined();
  });

  it('keeps only the fields a type has: a PDF has no zoom level, a CSV no scale', () => {
    expect(parseRememberedView('pdf', { zoom: 2, scale: 2 })).toEqual({ scale: 2 });
    expect(parseRememberedView('csv', { scale: 2, zoom: 2 })).toEqual({ zoom: 2 });
  });

  it('ignores an unknown type, a non-object entry, and a document that is not an object', () => {
    expect(parseRememberedViews({ markdown: { zoom: 1 }, pdf: 'x', csv: [] })).toEqual({});
    expect(parseRememberedViews(null)).toEqual({});
    expect(parseRememberedViews([1, 2])).toEqual({});
    expect(parseRememberedViews('{"pdf":{}}')).toEqual({});
  });

  it('an entry with no surviving field is not an entry', () => {
    expect(parseRememberedViews({ html: {}, csv: { bogus: 1 } })).toEqual({});
  });

  it('knows which types remember a view', () => {
    expect(['pdf', 'csv', 'svg', 'image', 'html'].every(remembersView)).toBe(true);
    expect(remembersView('markdown')).toBe(false);
    expect(remembersView('toString')).toBe(false);
  });
});

describe('the Remember the last view settings (FR-178)', () => {
  it('ships on for exactly the five types that remember a view', () => {
    const defaults = previewSettingsDefaults(SHIPPED_PREVIEW_PROVIDERS).providers;
    for (const id of ['pdf', 'csv', 'svg', 'image', 'html']) expect(defaults[id]?.rememberView, id).toBe(true);
    for (const id of ['markdown', 'mermaid', 'spreadsheet']) expect(defaults[id]?.rememberView, id).toBeUndefined();
  });
});
