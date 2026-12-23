import { useEffect, useId, useMemo, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import {
  FIND_IN_FILES_KIND,
  GUIDE_MAP,
  PREVIEW_KIND,
  defaultPanelTypeRegistry,
  previewPanelTypeLabel,
  helpUrl,
  type PanelKind,
  type PanelTypeContext,
  type TerminalMemory,
} from '@throng/core';
import { useWorkspace } from '../state/workspace-store.js';
import { useAppSettings } from '../config/config-store.js';
import {
  selectKind,
  setValue,
  canConfirm,
  confirmConfig,
  type FormDeps,
} from './form-state.js';
import { EMPTY_DRAFT, getDraft, setDraft, clearDraft, subscribeDraft } from './panel-draft-store.js';
import { useFlavours } from './use-flavours.js';
import { useCapabilities } from './use-capabilities.js';
import { TerminalInputs } from './terminal-inputs.js';
import { EditorInputs } from './editor-inputs.js';
import {
  clearPanelExit,
  dismissPanelExit,
  useVisiblePanelExit,
} from '../terminal/exit-store.js';
import { markExplicitRetype } from '../terminal/explicit-retype.js';
import { useNotify } from '../common/notification.js';
import { HelpLink } from '../common/help-link.js';
import { effectiveHelpBase } from '../help/help-opener.js';
import { terminalSubject, usePanelPlace } from '../common/panel-subject.js';
import { panelExitNoticeInput } from '../terminal/panel-exit-notice.js';
import { requestPanelFocusAfterRetype, usePanelFocusTarget } from '../workspace/panel-focus.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import './panel-type.css';
import { NEEDS_DAEMON } from '../common/daemon-link.js';

/**
 * The Panel type-selection form (005 / US1, FR-001..006). Replaces the inert
 * "Empty Panel" body for an untyped Panel: a **Panel Type** dropdown (sourced from
 * the registry, so a new type appears with no change here — SC-010), the selected
 * type's own inputs, and Confirm / Clear. Confirm is gated by the
 * descriptor's validation (FR-005); Confirm assigns the type+config to the Panel
 * via the workspace store (it then becomes typed and this form is replaced).
 *
 * Only the type-specific inputs block is per-type; the selection / confirm / clear
 * flow is shared, so future types plug in by registering a descriptor and adding
 * their inputs component.
 */
/** The list's value for an empty preview of `providerId`. */
const previewChoice = (providerId: string): string => `${PREVIEW_KIND}:${providerId}`;

/** The list's value for a draft: its type, or for a preview its provider's choice. */
function choiceOf(state: ReturnType<typeof getDraft>): string | null {
  if (state.selectedKind === PREVIEW_KIND && state.values.providerId) return previewChoice(state.values.providerId);
  return state.selectedKind;
}

/** Choose a list value: a type's own defaults, or the preview type naming the chosen provider. */
function selectChoice(state: ReturnType<typeof getDraft>, choice: string, deps: FormDeps): ReturnType<typeof getDraft> {
  const prefix = `${PREVIEW_KIND}:`;
  if (!choice.startsWith(prefix)) return selectKind(state, choice, deps);
  const chosen = selectKind(state, PREVIEW_KIND, deps);
  return chosen.selectedKind === PREVIEW_KIND ? setValue(chosen, 'providerId', choice.slice(prefix.length)) : chosen;
}

/** Drafts the form seeded itself, not the reader's: across mounts, so a returning panel can be re-seeded. */
const SEEDED = new WeakSet<object>();

export function PanelTypeForm({
  panelId,
  projectRoot,
  rootless = false,
  terminalMemory,
  formerKind,
  formerProviderId,
}: {
  panelId: string;
  projectRoot: string | null;
  /** Sub-workspace-owned Panel: a null root is allowed (launches at home, FR-028). */
  rootless?: boolean;
  /**
   * 025 FR-007a — what this Panel remembered from its previous terminal. The empty state a
   * Panel returns to when its terminal closes IS the edit screen, so the form seeds from this
   * rather than from bare defaults. Absent on a Panel that has never hosted a terminal, which
   * is exactly today's behaviour.
   */
  terminalMemory?: TerminalMemory;
  /** 002 FR-016a — the type the panel had before it returned to this form; preselected when the form offers it. */
  formerKind?: PanelKind;
  /** With `formerKind` `preview`, the provider that preview was for: the form starts on that preview. */
  formerProviderId?: string;
}): ReactElement {
  const ws = useWorkspace();
  const focusTarget = usePanelFocusTarget(panelId);
  const flavours = useFlavours();
  const { elevated } = useCapabilities();
  const registry = defaultPanelTypeRegistry;
  // 039 FR-001/FR-004 (#223) — the three New Panel checkboxes seed from Preferences → Terminal
  // for a FRESH Panel. `terminalMemory` still wins over these (FR-005), which is what keeps 025
  // FR-007a's "the empty state is the edit screen" true.
  const settings = useAppSettings();
  const terminalDefaults = useMemo(
    () => ({
      rememberCommand: settings.terminals.defaultRememberCommand,
      rememberDirectory: settings.terminals.defaultRememberDirectory,
      runAsAdmin: settings.terminals.defaultRunAsAdmin,
      // 076 FR-025 — Terminal notifications seeds from its default too.
      notifications: settings.terminals.defaultNotifications,
    }),
    [
      settings.terminals.defaultRememberCommand,
      settings.terminals.defaultRememberDirectory,
      settings.terminals.defaultRunAsAdmin,
      settings.terminals.defaultNotifications,
    ],
  );
  /*
   * 039 FR-008a — the elevation capability reaches the DESCRIPTOR, not just the checkbox.
   *
   * `terminalDefaults.runAsAdmin` was seeded straight from the preference here, with no elevation
   * check, while `terminal-inputs.tsx` disabled the control it fed. So an unelevated throng with
   * the preference on opened this dialog with `runAsAdmin` already `true` behind a box the user
   * could not untick — and Confirm persisted that `true` into the Panel, where it waits for the
   * next elevated launch. The gate was on the control and not on the value that reaches it.
   *
   * It is resolved in `defaults()` rather than here so every caller of the descriptor inherits it.
   *
   * `elevated` starts `false` and becomes true a tick later on an elevated machine, so a user who
   * chooses "Terminal" in that first moment seeds `false` and ticks the box themselves once the
   * control enables. That is the safe direction to fail in, and FR-007 already says an open dialog
   * need not track a preference that changes under it.
   */
  const ctx = useMemo<PanelTypeContext>(
    () => ({ projectRoot, flavours, rootless, terminalMemory, terminalDefaults, daemonElevated: elevated }),
    [projectRoot, flavours, rootless, terminalMemory, terminalDefaults, elevated],
  );
  const deps = useMemo<FormDeps>(() => ({ registry, ctx }), [registry, ctx]);
  // The draft lives in a cross-window store keyed by panelId, so a cloned Panel's
  // form mirrors across the project + sub-workspace windows live. Local edits
  // broadcast; the sync listener applies remote drafts with broadcast:false.
  const state = useSyncExternalStore(
    (cb) => subscribeDraft(panelId, cb),
    () => getDraft(panelId),
  );

  // `listOfferable()`, not `list()` (043 FR-017): the registry holds every type so a panel's header
  // can resolve its label and icon, and this dropdown offers only the ones a user may pick.
  const types = registry.listOfferable();
  /*
   * 002 FR-016a — a panel back at the blank form starts on the type it last had, when that type is one the form offers
   * (a Find in Files panel's is not, so nothing is selected). Only while no draft exists: a choice the reader has made,
   * here or in a mirrored window, is never replaced. Not broadcast — every window holding the panel seeds the same.
   */
  /*
   * The preselection is filled from the context it saw, and the shell list arrives a moment AFTER the form mounts:
   * a Terminal chosen against no shells has no flavour, fails validation, and kept Confirm greyed until the type
   * was chosen again. So while the draft is still exactly the one this seeded (untouched by the reader), it is
   * re-filled whenever the context changes.
   */
  const seeded = useRef<ReturnType<typeof getDraft> | null>(null);
  /*
   * The choices the list offers: the offerable types, then one empty preview per enabled preview provider (each a
   * `preview:<provider>` choice). A panel with no project root (a sub-workspace's own) gets neither Find in Files
   * nor a preview, which search and show only a project's files.
   */
  const { registry: previewRegistry } = usePreviewProviders();
  const projectBound = projectRoot !== null;
  const choices = useMemo(
    () => [
      ...types
        .filter((t) => projectBound || t.id !== FIND_IN_FILES_KIND)
        .map((t) => ({ id: t.id as string, label: t.label })),
      ...(projectBound
        ? previewRegistry
            .list()
            .filter((p) => settings.editor.previews.providers[p.id]?.enabled === true)
            .map((p) => ({ id: previewChoice(p.id), label: previewPanelTypeLabel(p) }))
        : []),
    ],
    [types, projectBound, previewRegistry, settings.editor.previews.providers],
  );
  // There is no "no type": the form starts on the type the panel last had, where it offers that type, else Terminal.
  const formerChoice = formerKind === PREVIEW_KIND && formerProviderId !== undefined ? previewChoice(formerProviderId) : formerKind;
  const defaultKind: string =
    formerChoice !== undefined && choices.some((c) => c.id === formerChoice) ? formerChoice : (choices[0]?.id ?? 'terminal');
  useEffect(() => {
    const current = getDraft(panelId);
    // A draft this form seeded and nobody touched is re-seeded: a panel returning to the form with another former type
    // starts on that one, though an earlier form for it seeded Terminal.
    if (current !== EMPTY_DRAFT && current !== seeded.current && !SEEDED.has(current)) return;
    const next = selectChoice(EMPTY_DRAFT, defaultKind, deps);
    seeded.current = next;
    SEEDED.add(next);
    setDraft(panelId, next, { broadcast: false });
  }, [panelId, defaultKind, deps]);
  const confirmable = canConfirm(state, deps);
  // 080 FR-017 — the topic page's task that teaches the chosen type, not the Quick start's tour of it.
  const previewProviderId = state.selectedKind === PREVIEW_KIND ? state.values.providerId : undefined;
  const coversChoice = (t: (typeof GUIDE_MAP)[number]): boolean =>
    previewProviderId !== undefined
      ? t.previewTypes.includes(previewProviderId)
      : state.selectedKind !== null && t.panelTypes.includes(state.selectedKind);
  const guideTask =
    state.selectedKind === null
      ? undefined
      : (GUIDE_MAP.find((t) => coversChoice(t) && t.page !== 'quick-start') ?? GUIDE_MAP.find(coversChoice));
  const historyEnabled = settings.terminals.formHistory.enabled;

  const onConfirm = (): void => {
    const result = confirmConfig(state, deps);
    if (result) {
      clearPanelExit(panelId);
      clearDraft(panelId);
      // Confirm is a deliberate user action: mark the next attach for this panel as an
      // EXPLICIT re-type (008 FR-002/FR-007), so if a session is still running for this
      // panel the daemon terminates it and cold-starts the chosen flavour instead of
      // reusing the old one. Set locally BEFORE typing the panel (which mounts the
      // terminal and attaches); the mirror in other windows never runs this, so it
      // reuses the new session. Only a terminal attaches.
      if (result.kind === 'terminal') {
        // 067 FR-063 — remembered when the form is CONFIRMED, once per field, never per keystroke. Empties
        // are skipped here as well as in main; with the history off nothing is recorded (FR-064a).
        const flavourId = state.values.flavourId;
        const startupCommand = (state.values.startupCommand ?? '').trim();
        const shellArguments = (state.values.shellArguments ?? '').trim();
        if (historyEnabled && flavourId && (startupCommand !== '' || shellArguments !== '')) {
          window.throng?.formHistory?.record(flavourId, {
            ...(startupCommand !== '' ? { startupCommand } : {}),
            ...(shellArguments !== '' ? { shellArguments } : {}),
          });
        }
        markExplicitRetype(panelId);
        // 051 FR-046 — an observation the previous terminal left behind (a start failure reverted it
        // here without an orderly end) must not clear the startup command the user just confirmed.
        ws.setTerminalMemory(panelId, { observedCommand: undefined });
      }
      // 048 FR-132 — the keyboard goes into the new content, clicked or pressed: parked for the view
      // that replaces this form, since the Confirm button that held focus unmounts with it.
      requestPanelFocusAfterRetype(panelId);
      ws.setPanelType(panelId, result.kind, result.config);
      // Mirror the confirmed type+config to the Panel's other views (FR-027a).
      window.throng?.panel?.notifyTyped?.(panelId, result.kind, result.config);
    }
  };

  // When a previous terminal in this Panel ended (exit/crash/launch failure), the
  // Panel reverted here; surface that as the form returns (FR-017/019/020). Read
  // reactively so dismissing the notice (011, US1) hides it immediately, and a fresh
  // exit re-shows it (recurrence, FR-003).
  const lastExit = useVisiblePanelExit(panelId);

  /*
   * 018 / FR-051 — the terminal-exit notice, through THE notification model.
   *
   * It reports as INFO rather than an error: a terminal you told to exit has not failed, and the
   * message is a courtesy telling you what the shell said on its way out. So it dismisses itself
   * after five seconds, while a real failure would persist until acknowledged. That is severity
   * doing its job — and it is the one place in this migration where the old behaviour (a strip that
   * sat there until you clicked it) was arguably wrong.
   */
  const { notify } = useNotify();
  /*
   * 030 FR-026 — the notice names the TERMINAL FLAVOUR, and the panel it was in (FR-022).
   *
   * The flavour comes from what the Panel REMEMBERED, not from a live session: this notice is
   * raised by the form the Panel reverts to, which is precisely the moment the terminal is gone.
   * `terminalMemory` survives `clearPanelType` for exactly this class of reason.
   *
   * ══ THE FLAVOUR ID IS THE FALLBACK, AND IT IS NOT DECORATION ══
   *
   * `useFlavours` resolves ASYNCHRONOUSLY (a `listFlavours` IPC that re-detects installed shells),
   * and this form mounts at the same moment the exit lands — so on the first render the label is not
   * known yet. Measured: raising with the panel subject and then again with the flavour produced TWO
   * exit notices for one exit, because the duplicate rule now (correctly) treats different subjects
   * as different events. So the subject is READ THROUGH A REF and the raise depends only on the
   * exit: one exit, one notice, whatever resolves afterwards. The remembered id is used until the
   * label arrives, because a notice that names "cmd" is worth more than a notice that names nothing.
   */
  const place = usePanelPlace(panelId);
  const exitFlavour =
    flavours.find((f) => f.value === terminalMemory?.flavourId)?.label ?? terminalMemory?.flavourId;
  const exitSubjectRef = useRef(terminalSubject(place, exitFlavour));
  exitSubjectRef.current = terminalSubject(place, exitFlavour);
  useEffect(() => {
    if (!lastExit) return;
    notify(panelExitNoticeInput(panelId, lastExit, exitSubjectRef.current, () => dismissPanelExit(panelId)));
  }, [lastExit, panelId, notify]);

  /*
   * Enter in a text box or on a checkbox moves to the next control, so the form fills in from the keyboard top to
   * bottom and Enter on the last one reaches Confirm. A history list picking a value spends its Enter first. Ctrl+Enter
   * (Cmd+Enter) submits from any control.
   */
  const enterMovesOn = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.altKey || event.shiftKey) return;
    // Ctrl+Enter (Cmd+Enter on macOS) anywhere in the form submits it, as in the grid's cell dialog.
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (confirmable) onConfirm();
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !['text', 'search', 'checkbox', ''].includes(target.type)) return;
    const controls = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href]'),
    ].filter((el) => !(el as HTMLInputElement).disabled && el.tabIndex >= 0 && el.closest('[hidden]') === null);
    const next = controls[controls.indexOf(target) + 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  // The label names the drop-down by id: wrapped round the (?) as well, it would otherwise take its first button, so a
  // click anywhere on the row opened the help.
  const typeSelectId = useId();

  return (
    // 046 FR-125 — the untyped panel's focus target: its type picker, or the control last focused here.
    <div className="panel-type-form" data-testid={`panel-type-form-${panelId}`} {...focusTarget} onKeyDown={enterMovesOn}>
      {/* 018 / FR-051 — the last of the four copy-pasted error strips. It is the shared notification
          model now (see the effect above), and its per-panel identifiers are preserved. */}
      <label className="panel-type-form__field" htmlFor={typeSelectId}>
        <span className="panel-type-form__field-title">
          Panel Type
          {/* 080 FR-017 — the chosen type's guide task; none until a type with a task is chosen. */}
          {guideTask !== undefined ? (
            <HelpLink
              url={helpUrl({ page: guideTask.page, anchor: guideTask.anchor }, { base: effectiveHelpBase() })}
              label={guideTask.task}
              testId={`help-link-panel-type-${panelId}`}
              className="icon-button panel-type-form__help-link"
            />
          ) : null}
        </span>
        <select
          id={typeSelectId}
          data-testid={`panel-type-select-${panelId}`}
          data-panel-focus-first=""
          value={choiceOf(state) ?? defaultKind}
          onChange={(e) => setDraft(panelId, selectChoice(state, e.target.value, deps), { broadcast: true })}
        >
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {state.selectedKind === 'terminal' ? (
        <TerminalInputs
          values={state.values}
          flavours={flavours}
          elevated={elevated}
          onChange={(next) => setDraft(panelId, { ...state, values: next }, { broadcast: true })}
        />
      ) : state.selectedKind === 'editor' ? (
        <EditorInputs rootless={rootless} />
      ) : state.selectedKind === FIND_IN_FILES_KIND ? (
        <p className="panel-type-form__hint" data-testid="find-in-files-inputs-hint">
          Find in Files opens when you confirm, to search and replace across this project.
        </p>
      ) : previewProviderId !== undefined ? (
        <p className="panel-type-form__hint" data-testid="preview-inputs-hint">
          An empty {previewRegistry.get(previewProviderId)?.displayName ?? ''} Preview opens when you confirm. Drag a
          file it shows onto it from the File Explorer, or select it and open one there.
        </p>
      ) : null}

      <div className="panel-type-form__actions">
        <button
          type="button"
          className="panel-type-form__confirm"
          data-testid={`panel-type-confirm-${panelId}`}
          {...NEEDS_DAEMON}
          disabled={!confirmable}
          onClick={onConfirm}
        >
          Confirm
        </button>
        <button
          type="button"
          className="panel-type-form__clear"
          data-testid={`panel-type-clear-${panelId}`}
          onClick={() => {
            // Clear resets ONLY the form fields (011, US1) — it MUST NOT clear the
            // exit notice or any error state. Clearing the form leaves a visible
            // exit notice visible; dismissing the notice is a separate control.
            setDraft(panelId, selectChoice(EMPTY_DRAFT, defaultKind, deps), { broadcast: true });
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}
