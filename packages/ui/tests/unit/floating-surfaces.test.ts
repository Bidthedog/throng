import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 018 / FR-013 — every FLOATING SURFACE flips and clamps.
 *
 * The requirement says this in as many words, and says exactly why the obvious guard would be useless:
 *
 *   "The guard enforcing this requirement MUST DISCOVER floating surfaces rather than checking two
 *    known class names — a guard that enumerates two of three implementations reports green while this
 *    requirement is false."
 *
 * That is not a hypothetical. The feature began by naming two bespoke floating lists; there were three.
 * The third — the font typeahead — opened straight downward with no measurement at all, so on the last
 * row of a short window it opened off the bottom of the screen. Nobody had listed it, so nobody checked
 * it, and a guard written around the two that WERE listed would have passed.
 *
 * So this guard finds them: it walks every renderer stylesheet, and a rule that positions itself out of
 * the flow AND lifts itself above the page is a floating surface, whatever it is called. Each one must
 * be REGISTERED below with where its flip and its clamp live. A new one fails this test until someone
 * has answered the question — which is the whole point.
 */

const RENDERER = fileURLToPath(new URL('../../src/renderer', import.meta.url));

function walk(dir: string, match: RegExp): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path, match));
    else if (match.test(entry)) out.push(path);
  }
  return out;
}

/**
 * The floating surfaces, and where each one's flip and clamp live.
 *
 * Registered, not merely listed: the value is the ANSWER to "does this flip and clamp, and where?".
 */
const REGISTERED: Readonly<Record<string, string>> = {
  // 073 — both sit INSIDE the grid's own scroller or body, positioned against it, never over the page.
  '.data-grid__editor':
    'grid/data-grid.tsx — laid over its cell inside the grid canvas; it scrolls with the cell and cannot leave the panel',
  '.picture-backdrop__form':
    'preview/diagram/picture-backdrop.tsx (#748) — anchored under its view-control button; useAnchoredPosition flips + clamps it on BOTH axes via clampToViewport',
  // 083 slice 1 — Caret Selection Mode's caret, drawn at the caret inside its own panel frame.
  '.caret-bar':
    'common/caret-bar.ts — placed in its panel frame at the caret, which is in the panel; it neither flips nor needs a clamp',
  '.copied-flyout':
    'common/copied-flyout.ts — centred above its Copy button, flips below it with no room above, clamped to the window width',
  '.context-menu':
    'workspace/context-menu.tsx — measures and flips X/Y against the viewport; submenus flip too',
  '.ctl__font-list':
    'preferences/pickers.tsx — flips above its field when it would open off the bottom; max-height + scroll clamps it',
  // Not anchored to anything, so there is no edge to flip away from: these are centred or corner-pinned
  // overlays that cover the window by design, and clamping is the browser's job.
  '.modal-overlay': 'the app-closing overlay\'s full-viewport frame — centred, nothing to flip away from',
  // #732 — THE modal (common/modal.tsx). Anchored to nothing: its scrim is inset over its panel (panel scope) or the
  // window (app scope), and its box is centred, or top-centred, inside that scrim with a max-width and max-height of
  // 100%, so it is clamped by construction and has no edge to flip away from.
  '.throng-modal-overlay':
    'common/modal.tsx (#732) — a panel modal\'s scrim, inset:0 over its own panel box; the box is centred in it and clamped to it by max-width/max-height 100%; nothing to flip away from',
  '.throng-modal-overlay--app':
    'common/modal.tsx (#732) — an app modal\'s scrim, fixed inset:0 over the window; the box is centred in it and clamped to it; nothing to flip away from',
  '.throng-modal-overlay--unhosted':
    'common/modal.tsx (#732) — a panel modal whose panel has no box to draw into, laid fixed over the window instead; centred and clamped as the app scope is',
  // 082 FR-169 — the in-window Preferences panel (native Wayland). Dragged by its title bar, so there is no anchor to flip away from.
  '.prefs-panel':
    'preferences/panel-geometry.ts clampPosition (082 FR-169) — dragged by its title bar, clamped on both axes to the window on every move and on resize; panelSize shrinks it to fit; dragged, not anchored, so nothing to flip away from',
  '.prefs-panel__title':
    'preferences/preferences-panel.css (082 FR-169) — the panel\'s own title bar, absolutely placed inside .prefs-panel, which clamps it; it cannot leave the panel',
  '.print-preview__toast':
    'print-preview/print-toast.tsx (maintainer, 2026-11-22) — a field\'s validation message, bottom-centre of the Print Preview window; a max-width of the viewport clamps it, and it is anchored to nothing, so nothing to flip away from',
  '.modal-blocker':
    'common/modal-blocker.tsx (075 FR-071 on Linux) — an invisible inset:0 layer over a window a modal Print Preview covers; nothing to flip away from',
  '.transient-scrim':
    'common/transient-scrim.tsx — the ONE scrim shared by every registry-held overlay, so a hand-off between two overlays in different component trees cannot leave a frame with no scrim at all; inset:0, so nothing to flip away from',
  '.notices':
    'corner-pinned toast stack — a fixed width and a max-height of the viewport clamp it, and the oldest scrolls out of the top rather than the newest being pushed off; nothing to flip away from',
  '.drag-ghost': 'follows the pointer by design — it is meant to leave the window',
  '.tree-drag-label':
    'explorer/drag-action-label.tsx — beside the pointer during a tree drag; flips + clamps on BOTH axes via clampToViewport',
  '.history-input__list':
    'panel-type/history-input.tsx (067 FR-062) — the remembered-values list under a terminal form field. ANCHORED to its field, so it flips: measured in a layout effect, it opens above the field when the window has more room there, and its max-height is clamped to the room on the chosen side; one truncated line per row',
  '.colour-picker':
    'common/colour-picker.tsx — flips + clamps on BOTH axes via clampToViewport (021/FR-036); found BY this guard',
  '.language-picker':
    'editor/language-picker.tsx — CLAMPS its height to the room above its strip; it opens upward from the bottom of its panel, so there is nothing below to flip to (found BY this guard, in 016)',
  // `.terminal-link-tip` was here until 045's round five deleted it. A link's hover is now a `title` on
  // the panel, drawn by the app's one title tooltip (`.title-tooltip`, below). The wording that tip
  // carried moved to `.link-hint`.
  '.cm-ws-hover-name':
    'editor/view-whitespace.ts (059 FR-067) — the whitespace marker name: opens above the pointer and FLIPS below it when there is no room above; CLAMPS its left edge between the window edges',
  '.status-popover':
    'resources/status-popover.tsx (055 FR-115) — the status-bar item\'s popover. ANCHORED to the item at the bottom of the window, so it has edges to run off and flips: placed by useAnchoredPosition (clampToViewport — the positioner the tab and attention popovers share), which flips it above the bar and clamps whatever remains; measured in a layout effect and held `visibility: hidden` until placed. Its width is fixed, its max-width the viewport\'s',
  '.info-helper-popover':
    'common/help-tip.tsx (055 FR-119) — the sentences a "?" helper opens. ANCHORED to its helper, so it has edges to run off and flips: placed by useAnchoredPosition (clampToViewport — the positioner the tab and attention popovers share), measured in a layout effect and held `visibility: hidden` until placed; portaled to the body so no scroll container clips it; its max-width keeps it narrower than the window',

  // Everything below is CHROME, not a popup: fixed furniture with a z-index, anchored to nothing, so
  // there is no edge for it to flip away from. Registered rather than pattern-matched away, because the
  // question "is this a floating surface?" is the one a human has to answer — and answering it for a
  // handful of chrome elements is the price of a guard that cannot miss the next real popup.
  '.title-bar': 'chrome — pinned to the top of the window',
  '.throng-status-bar': 'chrome — pinned to the bottom of the window',
  '.find-bar': 'chrome — pinned inside its panel, clamped by the panel',
  '.pane-collapse': 'chrome — a rail button pinned to its pane',
  '.resize-handle': 'chrome — a drag edge pinned to its pane',
  '.resize-handle--leading': 'chrome — the same drag edge, leading side',
  '.explorer-panel--active': 'chrome — an active-pane highlight, not a surface',
  '.projects-panel--active':
    'chrome — the SAME active-pane highlight one panel along (046 US2, T040), sharing the identical '
    + '::after rule with .explorer-panel--active (panes.css)',
  '.subworkspaces-panel--active':
    'chrome — the same active-panel highlight (082 FR-172), sharing the ::after rule with .explorer-panel--active (panes.css)',
  '.notifications-panel--active':
    'chrome — the same active-panel highlight (082 FR-172), sharing the ::after rule with .explorer-panel--active (panes.css)',
  '.panel-box__flash':
    'chrome — 047 FR-083\'s border flash (workspace/panel-flash.ts): inset:0 over its own panel, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.panel-box__split-mode':
    'chrome — 048 FR-026\'s split-mode pulse (workspace/panel-placeholder.tsx): inset:0 over its own panel, clamped to it by construction, `pointer-events: none`, opacity-only animation; anchored to nothing, so nothing to flip away from',
  '.outer-edge-zones':
    'chrome — 048 FR-060\'s outer-edge drop bands (workspace/outer-edge-zones.tsx): inset:0 over the tab body that hosts them, each band a fixed 16px strip inside it, shown only while a panel is dragged; anchored to nothing, so nothing to flip away from',
  '.tab-body':
    'chrome — 054 FR-072\'s maximised panel (`.tab-body[data-maximised] .panel-box--maximised`, theme.css): the panel lifted inset over the tab body that holds it, clamped to that body by construction; anchored to nothing, so nothing to flip away from',
  '.maximise-layer':
    'chrome — 054 FR-070\'s section layer (workspace/maximise-layer.tsx): inset over the tab body that holds it, clamped to it by construction; anchored to nothing, so nothing to flip away from',
  '.editor-pending-chord':
    'chrome — the two-stroke chord indication (046 FR-092), pinned to the bottom-right of its own editor and clamped to it by max-width; anchored to nothing, so nothing to flip away from',
  '.data-grid__resize':
    'chrome — a grid column\'s resize edge (073 FR-006, #768): a 7px strip centred on its header\'s divider, raised over the next column letter it overlaps. Clipped to the header strip (`overflow: clip`) and anchored to nothing, so nothing to flip away from',
  '.tab-strip':
    'chrome — the tab strip itself. Its z-index belongs to the ::before/::after OVERFLOW FADES (031/#225), which are decoration painted over the scrolling track and are `pointer-events: none`. Nothing opens out of it, so there is no edge to flip away from; the fades are clamped to the strip by construction',
  '.explorer-path-popover':
    'explorer/path-popover.tsx — the File Explorer row hover popover (069 FR-059): the row\'s icon, large, beside its path. ANCHORED to its row through the same useAnchoredPosition as the tab popover, so it opens below the row, flips above it when there is no room below, and clamps whatever remains so no part leaves the viewport; held `visibility: hidden` until placed',
  '.project-popover':
    "sidebar/project-row-popover.tsx — the Projects pane row popover (#695, 077 FR-027): the full name, ID, path and counts. ANCHORED to its row through the same useAnchoredPosition as the tab popover, so it opens below the row, flips above it when there is no room below (the last rows of the list), and clamps whatever remains so no part leaves the viewport; held `visibility: hidden` until placed, portaled to the body, and `pointer-events: none` so it never swallows the row's click",
  '.tabstrip-popover':
    "workspace/tab-popover.tsx — the tab hover popover (031 US6 / FR-051). ANCHORED to its chip, so it has edges to run off and really does flip: it opens down-left by default and clampToViewport right-aligns it to the chip when opening at the chip's left edge would overflow the window (the LAST tab in the strip, which is where a hover is most likely to be asked for), flips it above the chip when there is no room below, and clamps whatever remains so no part leaves the viewport. Measured in a layout effect and held `visibility: hidden` until placed, so it never paints at the wrong position first",
  '.notification-place-popover':
    "notifications/place-popover.tsx (068 FR-075) — the full Project › Tab › Panel path of a Notifications panel entry, built as the attention popover is. ANCHORED to its entry, so it has edges to run off: placed by clampToViewport through useAnchoredPosition (flips above when there is no room below, clamps whatever remains), measured in a layout effect and held `visibility: hidden` until placed, portaled to the body, and `pointer-events: none` so it never swallows the entry's click",
  '.attention-popover':
    "attention/attention-popover.tsx — the project-row / category-header mark popover (057 FR-097, FR-098), built as the tab popover is. ANCHORED to its mark, so it has edges to run off: it opens down-left and clampToViewport right-aligns it when the mark's left edge would overflow, flips it above the mark when there is no room below (the last rows of the project list), and clamps whatever remains so no part leaves the viewport. Measured in a layout effect and held `visibility: hidden` until placed, portaled to the body, and `pointer-events: none` so it never swallows the row's click",
  '.link-hint':
    'common/title-tooltips.tsx (the one link popover, #755) — the plain-click link hint (045 FR-165, FR-166, round four). ANCHORED at the link\'s bottom-right, so `clampToViewport` (the same positioner the context menu, colour picker and tab popover share) slides it back on screen; FR-165c says staying on screen wins over not covering the link, so it is never FLIPPED to the opposite side the way those are. Measured in a layout effect and held `visibility: hidden` until placed, and `pointer-events: none` so the click that raised it keeps its ordinary meaning',
  '.preview-diagram-frame__toolbar':
    'chrome — 054 FR-046b\'s diagram view controls (preview/diagram/diagram-frame.tsx): pinned to the top-left INSIDE its own diagram box, which clips it (overflow: hidden); anchored to nothing that moves, so nothing to flip away from',
  '.explorer__body':
    'chrome — the keyboard section box over a list whose rows are positioned (theme.css): an ::after overlay inset over its own list, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.pane-explorer__empty':
    'chrome — the keyboard section box over a list whose rows are positioned (theme.css): an ::after overlay inset over its own list, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.project-list':
    'chrome — the keyboard section box over a list whose rows are positioned (theme.css): an ::after overlay inset over its own list, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.subworkspace-list':
    'chrome — the keyboard section box over a list whose rows are positioned (theme.css): an ::after overlay inset over its own list, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.data-grid':
    'chrome — a data grid\'s keyboard focus ring (grid/grid.css): an ::after overlay inset over its own grid, which clips it (overflow: hidden), `pointer-events: none`, above the sticky header and gutter; anchored to nothing, so nothing to flip away from',
  '.preview-html__stage':
    'chrome — an HTML page\'s keyboard focus ring (preview/providers/html/html.css): an ::after overlay inset over its own stage, which clips it (overflow: hidden), `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.preview-pdf-view':
    'chrome — a PDF\'s keyboard focus ring (preview/providers/pdf/pdf.css): an ::after overlay inset over its own view, clamped to it by construction, `pointer-events: none`, above the pages\' positioned layers; anchored to nothing, so nothing to flip away from',
  '.panel-box__body':
    'chrome — a panel body\'s keyboard box in Panel Mode (theme.css): an ::after overlay inset over its own body above any status bar inside it, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.tab-strip__ring':
    'chrome — the keyboard section box over the tab strip, whose tabs paint over its outline (theme.css): an element inset over its own strip, clamped to it by construction, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.preview-diagram-frame':
    'chrome — 054 FR-046l / FR-032: a diagram\'s focus ring and its Find in Files reveal mark (preview/diagram/diagram.css), ::after / ::before overlays inset over their own diagram box, which clips them (overflow: hidden), `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.preview-diagram-frame--in-pane':
    'chrome — the same diagram focus ring as `.preview-diagram-frame` above, drawn always for a diagram in Focus Mode (preview/diagram/diagram.css): an ::after overlay inset over its own diagram box, `pointer-events: none`; anchored to nothing, so nothing to flip away from',
  '.preview-diagram-host--revealed':
    'chrome — 054 FR-032\'s reveal mark, selected through the host it marks (`.preview-diagram-host--revealed .preview-diagram-frame::before`): the same inset overlay over its own diagram box as `.preview-diagram-frame` above',
  '.preview-pdf__toolbar':
    'chrome — 074 FR-062a\'s PDF view controls (preview/providers/pdf/pdf-body.tsx): pinned to the top-left INSIDE the PDF view, outside its scrolling pages; anchored to nothing that moves, so nothing to flip away from',
  '.preview-pdf__text':
    'chrome — 074 FR-068a\'s selectable text layer (PDF.js TextLayer): inset over its own page canvas, clamped to that page by construction; anchored to nothing, so nothing to flip away from',
  '.preview-pdf__link':
    'chrome — 074 FR-066\'s link hotspots: inset over their own page at the link\'s rectangle, clamped to that page by construction; anchored to nothing, so nothing to flip away from',
  '.zoom-indicator':
    'chrome — #486 / 054 FR-046n\'s zoom percentage (workspace/zoom-indicator.tsx): pinned to the bottom-left INSIDE the panel or diagram box that zoomed, which clips it, `pointer-events: none`, no controls; anchored to nothing that moves, so nothing to flip away from',
  '.title-tooltip':
    'common/title-tooltips.tsx (constitution v6.7.0) — the app\'s stand-in for the OS `title` tooltip. ANCHORED below the resting pointer, and clampToViewport FLIPS it above the pointer at the window\'s foot and clamps whatever remains; measured in a layout effect and held `visibility: hidden` until placed, `pointer-events: none`',
  '.link-target-popover':
    'common/link-target-popover.tsx (#755) — the hovered or focused link\'s target, pinned to the bottom-left INSIDE its own panel, which clips it, with a max-width of the panel less its insets; `pointer-events: none`; anchored to nothing that moves, so nothing to flip away from',
  '.project-insert': 'a drag INSERTION MARKER inside its list — a line, not a surface',
  '.subworkspace-insert': 'a drag insertion marker inside its list',
  '.tab-insert': 'a drag insertion marker inside the tab strip',
};

/** A rule that leaves the flow AND lifts above the page is a floating surface, whatever it is called. */
function floatingSelectors(source: string): string[] {
  const found = new Set<string>();
  // Comments first: a file name in one (`pdf.css`, `diagram-frame.tsx`) would otherwise read as a class selector.
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  // Crude but honest block splitting: selectors up to `{`, declarations up to `}`.
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (match[1] ?? '').trim();
    const body = match[2] ?? '';
    if (selector.startsWith('@') || selector.includes('%')) continue; // at-rules, keyframes
    const positioned = /position:\s*(absolute|fixed)/.test(body);
    const lifted = /z-index:\s*-?\d+/.test(body);
    if (!positioned || !lifted) continue;
    for (const part of selector.split(',')) {
      // The first class in the selector is the surface; `.a .b:hover` is a part of `.a`'s surface.
      const cls = part.trim().match(/\.[a-zA-Z0-9_-]+/);
      if (cls) found.add(cls[0]);
    }
  }
  return [...found];
}

describe('FR-013 — floating surfaces are discovered, not enumerated', () => {
  it('every floating surface in the renderer is registered with its flip and clamp', () => {
    const surfaces = new Set<string>();
    for (const file of walk(RENDERER, /\.css$/)) {
      for (const s of floatingSelectors(readFileSync(file, 'utf8'))) surfaces.add(s);
    }

    // The guard must actually be finding things — a discovering guard that discovers nothing is a
    // guard that passes because its regex broke, which is the failure mode it exists to prevent.
    expect(surfaces.size).toBeGreaterThan(2);

    const unregistered = [...surfaces].filter((s) => !(s in REGISTERED)).sort();
    expect(
      unregistered,
      'these float above the page and nobody has said whether they flip and clamp.\n' +
        'Register each in REGISTERED with where its flip and clamp live — or give it one:\n' +
        unregistered.join('\n'),
    ).toEqual([]);
  });
});
