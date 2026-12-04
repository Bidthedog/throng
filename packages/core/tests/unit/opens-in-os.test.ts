import { describe, expect, it } from 'vitest';
import { opensInDefaultProgram } from '../../src/explorer/opens-in-os.js';
import { SHIPPED_PREVIEW_PROVIDERS, SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS } from '../../src/preview/providers/index.js';
import type { PreviewSettings } from '../../src/preview/settings-types.js';

/**
 * #799 — the File Explorer badges a file whose double-click hands it to the OS default program. The decision reads
 * the name and the preview settings only; a row cannot read every file's bytes.
 */
function settings(off: readonly string[] = []): PreviewSettings {
  const providers = Object.fromEntries(
    SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS.map((p) => [p.id, { enabled: !off.includes(p.id) }]),
  );
  return { providers } as unknown as PreviewSettings;
}

const opens = (name: string, off: readonly string[] = []): boolean =>
  opensInDefaultProgram(name, SHIPPED_PREVIEW_PROVIDERS, settings(off));

describe('opensInDefaultProgram (#799)', () => {
  it.each(['report.docx', 'Letter.DOC', 'notes.odt', 'deck.pptx', 'scan.tiff', 'art.psd', 'pic.qoi', 'sprite.tga', 'logo.svgz', 'bundle.zip', 'setup.exe', 'song.mp3', 'font.woff2', 'store.sqlite', 'template.ots', 'table.dbf'])(
    'sends %s to the OS: a binary format no preview reads',
    (name) => expect(opens(name)).toBe(true),
  );

  it.each(['app.ts', 'README.md', 'chart.mmd', 'flow.mermaid', 'data.csv', 'logo.svg', 'photo.png', 'paper.pdf', 'book.xlsx', 'sheet.fods', 'memo.rtf', 'table.dif', 'table.slk', 'report.prn', 'Makefile', '.gitignore', 'model.stl'])(
    'opens %s in throng, or leaves it to the byte sniff',
    (name) => expect(opens(name)).toBe(false),
  );

  it('sends a binary preview type to the OS while its preview is turned off', () => {
    expect(opens('paper.pdf', ['pdf'])).toBe(true);
    expect(opens('photo.png', ['image'])).toBe(true);
  });

  it('keeps a text preview type in throng with its preview off: the editor still opens it', () => {
    expect(opens('README.md', ['markdown'])).toBe(false);
    expect(opens('data.csv', ['csv'])).toBe(false);
  });

  it('reads a provider missing from the settings as off, as enabledProviderFor does', () => {
    expect(opensInDefaultProgram('paper.pdf', SHIPPED_PREVIEW_PROVIDERS, { providers: {} } as unknown as PreviewSettings)).toBe(true);
  });
});
