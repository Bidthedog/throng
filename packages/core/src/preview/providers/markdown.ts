/**
 * The Markdown provider's descriptor (044, FR-065, FR-080, FR-092, data-model §2).
 *
 * The core half only: what it accepts and what it lets a user configure. How Markdown is rendered is
 * the renderer's half, `ui/src/renderer/preview/providers/markdown/`.
 *
 * Pure data — no OS, no DOM.
 */
import type { PreviewProviderDescriptor } from '../provider.js';

export const markdownProvider: PreviewProviderDescriptor = {
  id: 'markdown',
  displayName: 'Markdown',
  // 082 FR-164, FR-180: the guide page F1 opens over this type's preview, at its top.
  help: { page: 'markdown' },
  // A picture inside a rendered page: F1 opens how to add and size images.
  inlineHelp: { image: { page: 'markdown', anchor: 'add-and-size-images' } },
  extensions: ['.md', '.markdown'],
  kind: 'text',
  // 074 FR-016, amended 2026-11-22 (maintainer) — Markdown opens in its Throng Preview by default.
  defaultOpenAction: 'preview',
  // 074 FR-103 — drawn as the preview icon with this type's mark.
  previewIcon: 'previewMarkdown',
  // 075 FR-060 — a flowing document, paginated by throng.
  print: 'document',
  // #772 — Show front matter on the status bar and the body menu.
  frontMatterToggle: true,
  settings: [
    // 054 FR-041. First of the own settings: the contract places it straight after Open previews in.
    {
      leaf: 'renderMermaid',
      label: 'Render Mermaid diagrams',
      description:
        'Draw a mermaid code block in a Markdown preview as its diagram. When off, the block shows as code.',
      control: 'toggle',
      default: true,
    },
    // 075 FR-042 — typeset TeX maths ($…$, $$…$$, ```math). Off renders every expression as its source.
    {
      leaf: 'typesetMath',
      label: 'Typeset math',
      description:
        'Draw mathematics written between dollar signs, or in a math code block, as typeset equations.',
      control: 'toggle',
      default: true,
    },
    {
      leaf: 'loadRemoteImages',
      label: 'Load remote images',
      description:
        'Show images a Markdown document links from the web over https. Off shows their alternative text.',
      control: 'toggle',
      default: true,
    },
    // FR-117 (refines FR-085). Declared here, so its key, descriptor, default and parse are generated
    // (FR-071), drawn disabled while Markdown is off.
    {
      leaf: 'showFrontMatter',
      label: 'Show front matter',
      description:
        'Show the metadata block at the top of a Markdown document as a table. Off hides it.',
      control: 'toggle',
      default: true,
    },
    // 047 FR-032b. Declared here for the same reason as `showFrontMatter` above: generated (FR-071),
    // drawn disabled while Markdown is off.
    {
      leaf: 'gutter',
      label: 'Preview gutter',
      description:
        'Show a gutter with a fold arrow beside each heading in a Markdown preview.',
      control: 'toggle',
      default: true,
    },
    // 047 FR-042d. A jump to a heading (Go to Heading, a link) scrolls over this many milliseconds;
    // 0 jumps instantly.
    {
      leaf: 'headingJumpMs',
      label: 'Heading jump scroll duration',
      description: 'How long a Markdown preview takes to scroll to a heading you jump to. 0 jumps at once.',
      control: 'number',
      default: 200,
      // 077 FR-001, FR-012 — stored in ms, 0–1,500 ms.
      storedUnit: 'ms',
      display: 'ms',
      min: 0,
      max: 1500,
      hardMax: 5000,
      // A bounded number takes the slider (018 SC-007's converse guard), so it needs a step: at
      // least 1% of the range (`slider-descriptors.test.ts`), and the shipped 200 lands exactly on
      // one — 0 + 50×4.
      step: 50,
    },
  ],
  remoteImagesSetting: 'loadRemoteImages',
};
