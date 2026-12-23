/**
 * A preview panel's status bar (044 FR-015a, FR-015c, FR-015d, FR-015e; contracts/menus-and-controls.md §8).
 *
 * ══ THE EDITOR'S BAR ══
 *
 * The same element and classes as the editor's status strip (`editor/status-strip.tsx`), so the two bars
 * look, dim and theme as one; the panel shows it under the same `editor.showStatusBar` setting.
 *
 * ══ ITS READOUTS (#637, FR-118a – FR-118c, superseding FR-118's "one readout") ══
 *
 * The leading group holds, in the editor strip's order and forms (`preview-readouts.ts`): while text is selected,
 * the source line(s) it spans where the rendered selection maps back, and its character count; then the document's
 * line, character and word counts. They are drawn with the editor's readout class, labels, short forms and announced
 * names, filtered by the same two preferences (`editor.statusBar.showCursorPosition` for the line,
 * `editor.statusBar.showCounts` for the counts), and fitted to the width by the editor's own rules — measured on a
 * hidden ruler (`useStripMeasure`) and decided by `fitReadouts`: every label shortens before anything hides, then
 * `words → chars → lines → selected → line`. The body's own readout (074 R8: an image's size, a PDF's page) keeps its
 * place after them, unfitted and clipped with an ellipsis. The hovered or focused link's target (FR-118) is not on
 * this bar: the panel's link popup shows it (#755, `link-target-popover.tsx`).
 *
 * ══ THE CONTROLS ══
 *
 * The trailing group holds the scroll-sync toggle (FR-122c) and the preview's route back to its source, in the
 * mirror image of the editor's Open Preview button:
 *
 * | Preview is | Button (token `editorPanel`)          | Click                                         |
 * |------------|---------------------------------------|-----------------------------------------------|
 * | standalone | *Open in Editor*, `aria-pressed=false` | an editor of the file focused, else one to the preview's left (FR-015c) |
 * | parented   | *Open in Editor*, `aria-pressed=true`  | the parent, its tab and window focused (FR-015d) |
 *
 * One label in both states (v1 review, #732), as the editor's Open Preview button keeps one label pressed or not.
 *
 * The group is measured whole and subtracted before the readouts are fitted, so width never hides either control.
 * A binary provider has no editor to route to and no text to count (FR-015e), and a bar holding nothing is not
 * drawn: the panel does not render this component for one, and this component renders nothing if asked anyway.
 *
 * Every panel action has a menu item (Principle VI): the route is on the body menu's and the header menu's Navigate
 * section, the toggle is their *Synchronise Scrolling*, and each calls the one function the panel hands in.
 */
import { memo, useRef, type ReactElement } from 'react';
import { FOCUS_MODE_STRIP_CLASS, FocusModeBadge, usePanelInFocusMode } from '../workspace/focus-mode-badge.js';
import type { PreviewProviderKind } from '@throng/core';
import { IconButton } from '../common/icon-button.js';
import { SyncScrollButton } from './sync-scroll-button.js';
import { ReadOnlyMarker } from './read-only-marker.js';
import { SettingToggleButton } from '../common/setting-toggle-button.js';
import { BAR_GAP, readoutText, type Readout } from '../editor/status-strip.js';
import { panelChrome } from '../common/panel-chrome.js';
import { fitReadouts, labelShortens, type LabelForm, type ReadoutId, type SegmentId, type SegmentWidth } from '../editor/status-strip-fit.js';
import { useStripMeasure } from '../editor/status-strip-measure.js';
import type { DocumentMetrics } from '../editor/document-metrics-store.js';
import { previewReadouts, type PreviewSelectionReadout } from './preview-readouts.js';
import '../editor/editor.css';
import { needsDaemonIf } from '../common/daemon-link.js';

export interface PreviewStatusBarProps {
  panelId: string;
  /** A binary provider's preview has no route to an editor, and so no bar (FR-015e). */
  providerKind: PreviewProviderKind;
  /** Parented → the button draws pressed; its label is *Open in Editor* either way. */
  parented: boolean;
  /** The preview's editor route (`runPreviewEditorRoute`), shared with both menus (FR-015b). */
  onEditorRoute: () => void;
  /** 050 R26 — the file moved to another project: the route is unavailable. */
  editorRouteDisabled?: boolean;
  /** FR-122c — `editor.previews.syncScroll` as the window holds it, shown as the toggle's pressed state. */
  syncScroll: boolean;
  /** FR-122 — the toggle's click: the panel's `toggleSyncScroll` call, shared with its body menu row. */
  onToggleSyncScroll: () => void;
  /** 054 — `false` for a provider that draws one picture (Mermaid): no scroll-sync toggle. Absent reads `true`. */
  showSyncScroll?: boolean;
  /**
   * 073 FR-036b — a provider whose grid edits long cells in a dialog: whether that is on for THIS panel, and the
   * toggle's click. Absent for every other provider, which draws no such control.
   */
  cellDialog?: { on: boolean; onToggle: () => void };
  /** 073 FR-013 — a provider whose grid wraps its cells: whether wrapping is on for THIS panel, and the toggle's click. */
  wrap?: { on: boolean; onToggle: () => void };
  /** 073 FR-039a — a provider whose grid locks its first row / column: whether each is on for THIS panel, and the toggle's click. */
  lockFirstRow?: { on: boolean; onToggle: () => void };
  lockFirstColumn?: { on: boolean; onToggle: () => void };
  /**
   * #772 — a provider that shows front matter: whether its Show front matter setting is on, and the toggle's click, which
   * flips the setting for every preview of the type. Absent for every other provider.
   */
  frontMatter?: { on: boolean; onToggle: () => void };
  /** 073 FR-050a — a read-only grid (a workbook): the bar carries the permanent **Read-only** marker. */
  readOnly?: boolean;
  /** 074 R8 — the body's own readout (an image's size, a PDF's page); omitted, `null` or empty shows nothing. */
  readout?: string | null;
  /** FR-118a — the drawn document's counts, or `null` until they settle (no counts are drawn). */
  metrics?: DocumentMetrics | null;
  /** FR-118b — the selection's readouts, or `null` with nothing selected. */
  selection?: PreviewSelectionReadout | null;
  /** The editor's two readout preferences (040 FR-030, FR-031). Absent reads both on. */
  readoutPrefs?: { showCursorPosition: boolean; showCounts: boolean };
}

/** A readout's string at `form` — the line is always drawn alone here, so it ends in a full stop (067 FR-134). */
function textAt(r: Readout, form: LabelForm): string {
  return r.id === 'line' ? readoutText('line', r.figure, form, { comma: false }) : readoutText(r.id, r.figure, form);
}

const ALL_ON = { showCursorPosition: true, showCounts: true };

/** The body's own readout, one clipped line; nothing for an absent or empty one. */
function BodyReadout({ panelId, text }: { panelId: string; text: string | null | undefined }): ReactElement | null {
  if (!text) return null;
  return (
    <span className="editor-status-strip__readout preview-status-bar__readout" data-testid={`preview-status-readout-${panelId}`}>
      {text}
    </span>
  );
}

/** The cell dialog toggle's name: the setting's own label, so the control and the Preferences row read alike. */
const CELL_DIALOG_LABEL = 'Edit long cells in a dialog';
/** The Wrap toggle's name (FR-013). */
const WRAP_LABEL = 'Wrap cells';
/** The two lock toggles' names (FR-039a). */
const LOCK_ROW_LABEL = 'Lock first row';
const LOCK_COLUMN_LABEL = 'Lock first column';
/** #772 — the Show front matter toggle's name: the setting's own label (`markdownProvider`). */
const FRONT_MATTER_LABEL = 'Show front matter';

function PreviewStatusBarView({
  panelId,
  providerKind,
  parented,
  onEditorRoute,
  editorRouteDisabled = false,
  syncScroll,
  onToggleSyncScroll,
  showSyncScroll = true,
  cellDialog,
  wrap,
  lockFirstRow,
  lockFirstColumn,
  frontMatter,
  readOnly = false,
  readout,
  metrics = null,
  selection = null,
  readoutPrefs = ALL_ON,
}: PreviewStatusBarProps): ReactElement | null {
  // 054 FR-078 — Focus Mode is shown on the maximised panel's own strip. Every hook before the early return.
  const focusMode = usePanelInFocusMode(panelId);
  const barRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const measured = useStripMeasure(barRef, controlsRef, rulerRef);
  /*
   * 073 FR-013, FR-039a — a grid's two lock switches and its Wrap switch: pressed while this panel locks its first row /
   * column, or wraps its cells. Accelerators over every grid menu's checked *Lock First Row*, *Lock First Column* and
   * *Wrap cell contents* rows (Principle VI). The CSV Preview Editor's, and a spreadsheet preview's (2026-12-02).
   */
  const gridViewToggles = (
    <>
      {lockFirstRow !== undefined ? (
        <SettingToggleButton
          token="lockFirstRow"
          label={LOCK_ROW_LABEL}
          on={lockFirstRow.on}
          onToggle={lockFirstRow.onToggle}
          testId={`preview-lock-row-${panelId}`}
          className="editor-status-strip__preview"
        />
      ) : null}
      {lockFirstColumn !== undefined ? (
        <SettingToggleButton
          token="lockFirstColumn"
          label={LOCK_COLUMN_LABEL}
          on={lockFirstColumn.on}
          onToggle={lockFirstColumn.onToggle}
          testId={`preview-lock-column-${panelId}`}
          className="editor-status-strip__preview"
        />
      ) : null}
      {wrap !== undefined ? (
        <SettingToggleButton
          token="wrapCells"
          label={WRAP_LABEL}
          on={wrap.on}
          onToggle={wrap.onToggle}
          testId={`preview-wrap-${panelId}`}
          className="editor-status-strip__preview"
        />
      ) : null}
    </>
  );
  // 044 FR-015e — a binary provider's bar offers no editor route, and is not shown while it would carry nothing.
  // 074 FR-022, FR-062 — what it can carry is the body's readout (an image's size, a PDF's page).
  if (providerKind !== 'text') {
    const hasReadout = readout !== null && readout !== undefined && readout !== '';
    const hasToggles = wrap !== undefined || lockFirstRow !== undefined || lockFirstColumn !== undefined;
    // 073 FR-050a — a read-only grid's bar always carries its marker, so it is drawn for it alone.
    if (!hasReadout && !readOnly && !hasToggles) return null;
    return (
      <div
        className={`editor-status-strip preview-status-bar${focusMode ? ` ${FOCUS_MODE_STRIP_CLASS}` : ''}`}
        data-testid={`preview-status-bar-${panelId}`}
        {...panelChrome('status', panelId)}
      >
        <FocusModeBadge panelId={panelId} active={focusMode} />
        <div className="editor-status-strip__group editor-status-strip__group--readouts">
          {hasReadout ? <BodyReadout panelId={panelId} text={readout} /> : null}
        </div>
        {readOnly || hasToggles ? (
          <div className="editor-status-strip__group editor-status-strip__group--controls" data-testid={`preview-status-controls-${panelId}`}>
            {gridViewToggles}
            {readOnly ? <ReadOnlyMarker panelId={panelId} /> : null}
          </div>
        ) : null}
      </div>
    );
  }

  // The preferences filter BEFORE the fit and the ruler: a readout switched off reserves no width (040 FR-014) and is
  // absent from the accessibility tree rather than hidden in it (FR-017).
  const wanted = (id: ReadoutId): boolean => (id === 'line' ? readoutPrefs.showCursorPosition : readoutPrefs.showCounts);
  const present = previewReadouts(selection, metrics).filter((r) => wanted(r.id));
  const fit = fitReadouts({
    available: measured.barWidth - measured.controls - BAR_GAP,
    widths: Object.fromEntries(
      present.filter((r) => measured.widths[r.id]).map((r) => [r.id, measured.widths[r.id]]),
    ) as Partial<Record<SegmentId, SegmentWidth>>,
    gap: BAR_GAP,
  });
  const forms = new Map(fit.segments.map((s) => [s.id, s.label]));
  const readouts = previewReadouts(selection, metrics, Object.fromEntries(forms) as Partial<Record<ReadoutId, LabelForm>>).filter(
    (r) => forms.has(r.id) && wanted(r.id),
  );

  return (
    <div
      className={`editor-status-strip preview-status-bar${focusMode ? ` ${FOCUS_MODE_STRIP_CLASS}` : ''}`}
      data-testid={`preview-status-bar-${panelId}`}
      {...panelChrome('status', panelId)}
      ref={barRef}
    >
      <FocusModeBadge panelId={panelId} active={focusMode} />
      {/* The leading group keeps the controls trailing under the strip's `space-between`, where the editor's own
          bar draws its controls. */}
      <div className="editor-status-strip__group editor-status-strip__group--readouts">
        {readouts.map((r) => (
          <span
            key={r.id}
            className="editor-status-strip__readout"
            data-testid={`preview-status-${r.id}-${panelId}`}
            data-readout={r.id}
            data-label={forms.get(r.id) ?? 'full'}
            // Announced by its full name (040 FR-015), and never a live region (FR-016): it changes with every
            // selection move, and announcing each one would interrupt the reader.
            aria-label={r.accessibleName}
          >
            {r.text}
          </span>
        ))}
        {/* 074 R8 — after the persistent readouts, so it never displaces them; unfitted, clipped by the ellipsis
            rule (`preview.css`). */}
        <BodyReadout panelId={panelId} text={readout} />
      </div>
      <div
        className="editor-status-strip__group editor-status-strip__group--controls"
        data-testid={`preview-status-controls-${panelId}`}
        // Measured whole: the readouts get whatever the controls do not take, so width never hides a control.
        ref={controlsRef}
      >
        {/* #772 — Show front matter, before the scroll-sync toggle: pressed while the type's setting shows it. An
            accelerator over the body menu's checked *Show Front Matter* row (Principle VI). */}
        {frontMatter !== undefined ? (
          <SettingToggleButton
            token="frontMatter"
            label={FRONT_MATTER_LABEL}
            on={frontMatter.on}
            onToggle={frontMatter.onToggle}
            testId={`preview-front-matter-${panelId}`}
            className="editor-status-strip__preview"
          />
        ) : null}
        {/* FR-122c — the scroll-sync toggle, immediately before the route, on every flowing text preview. */}
        {showSyncScroll ? (
          <SyncScrollButton testId={`preview-sync-scroll-${panelId}`} on={syncScroll} onToggle={onToggleSyncScroll} />
        ) : null}
        <IconButton
          token="editorPanel"
          className="editor-status-strip__preview"
          testId={`preview-editor-${panelId}`}
          title="Open in Editor"
          ariaPressed={parented}
          dataAttrs={needsDaemonIf(!parented)}
          disabled={editorRouteDisabled}
          onClick={onEditorRoute}
        />
        {/* 073 FR-036b — the cell dialog's per-panel switch, at the trailing end: pressed while the dialog is on
            for this panel. Present only for a provider that declares one. An accelerator over the header
            menu's checked *Edit Long Cells in Dialog* item (Principle VI). */}
        {gridViewToggles}
        {cellDialog !== undefined ? (
          <SettingToggleButton
            token="cellDialog"
            label={CELL_DIALOG_LABEL}
            on={cellDialog.on}
            onToggle={cellDialog.onToggle}
            testId={`preview-cell-dialog-${panelId}`}
            className="editor-status-strip__preview"
          />
        ) : null}
      </div>
      {/* The ruler (040 FR-021, FR-022a): every present readout in each label form it has, drawn where it can be
          measured and nowhere it can be seen or heard — so the fit is decided in one pass. */}
      <div className="editor-status-strip__ruler" aria-hidden="true" ref={rulerRef}>
        {present.flatMap((r) =>
          (labelShortens(r.id) ? (['full', 'short'] as const) : (['full'] as const)).map((form) => (
            <span key={`${r.id}:${form}`} className="editor-status-strip__readout" data-measure={`${r.id}:${form}`}>
              {textAt(r, form)}
            </span>
          )),
        )}
      </div>
    </div>
  );
}

type Toggle = { on: boolean; onToggle: () => void } | undefined;
const sameToggle = (a: Toggle, b: Toggle): boolean => a === b || (a !== undefined && b !== undefined && a.on === b.on && a.onToggle === b.onToggle);

/**
 * The bar re-measures its ruler after EVERY render (`useStripMeasure`): a dozen rectangle reads, each a forced layout in
 * a browser. The panel chrome above re-renders once a frame while a pair scrolls in step (the editor's top line moves),
 * and the toggles' props are fresh objects each time, so a plain `memo` would never hold. Compare them by value: a frame
 * that changes nothing the bar draws re-renders and re-measures nothing (073 T077).
 */
export const PreviewStatusBar = memo(PreviewStatusBarView, (a, b) => {
  const { cellDialog: ac, wrap: aw, lockFirstRow: ar, lockFirstColumn: al, frontMatter: af, readoutPrefs: ap, ...ra } = a;
  const { cellDialog: bc, wrap: bw, lockFirstRow: br, lockFirstColumn: bl, frontMatter: bf, readoutPrefs: bp, ...rb } = b;
  if (!sameToggle(ac, bc) || !sameToggle(aw, bw) || !sameToggle(ar, br) || !sameToggle(al, bl) || !sameToggle(af, bf)) return false;
  if (ap !== bp && (ap?.showCursorPosition !== bp?.showCursorPosition || ap?.showCounts !== bp?.showCounts)) return false;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)] as (keyof typeof ra)[]);
  for (const key of keys) if (!Object.is(ra[key], rb[key])) return false;
  return true;
});
