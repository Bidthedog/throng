import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Modal } from './common/modal.js';

/**
 * THE confirmation model (018 / US6, FR-048/048a).
 *
 * A confirmation is modal and blocking: the user is consenting to a consequence, and the
 * constitution requires its decision buttons keep TEXT LABELS, because the label IS the statement of
 * the consequence being consented to. That is why there are two notice models and not one — putting
 * "delete this theme?" in the same auto-dismissing corner widget as "saved" would let it be missed,
 * or dismissed without a decision.
 *
 * 018 folds every other confirmation in the application into this one. Before, there were FIVE:
 *
 *   - this promise-based modal
 *   - a RIVAL modal in the preferences window, which exists only because this provider was never
 *     mounted there, so `useConfirm()` threw and the themes surface had to grow its own
 *   - an inline confirm STRIP, also in preferences
 *   - and three n-way decision modals — application close, dirty close, unsaved open — each with its
 *     own component and its own bespoke markup
 *
 * The three n-way modals are confirmations by every behavioural test: modal, blocking, text-labelled
 * buttons stating a consequence. They differ from a binary confirm only in ARITY. So this model takes
 * an ordered set of `choices` (defaulting to Cancel + Accept) and an optional `details` region, and
 * one component serves all of them. A second component for "the same thing but with three buttons"
 * is precisely the duplication this story exists to remove.
 *
 * THE BINARY CASE KEEPS ITS EXACT SHAPE. `confirm-accept` alone is asserted by thirteen end-to-end
 * suites; `confirm-dialog` by most of them. That is what lets those suites keep passing untouched —
 * and a migration that forces a thirteen-file test rewrite is a migration people quietly decline to
 * do (FR-053).
 */

/**
 * Whether a decision button may be pressed, owned by the content that decides it (082 FR-014b). The dialog's details
 * hold their own state, which the provider never sees: they set the gate, and the button follows it.
 */
export interface ConfirmGate {
  get(): boolean;
  set(enabled: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createConfirmGate(initial = true): ConfirmGate {
  let enabled = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => enabled,
    set: (next) => {
      if (next === enabled) return;
      enabled = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const ALWAYS_ENABLED = createConfirmGate(true);

function ChoiceButton(props: {
  choice: ConfirmChoice;
  className: string | undefined;
  autoFocus: boolean;
  onPress: () => void;
}): ReactElement {
  const gate = props.choice.gate ?? ALWAYS_ENABLED;
  const enabled = useSyncExternalStore(gate.subscribe, gate.get);
  return (
    <button
      type="button"
      className={props.className}
      data-testid={props.choice.testId}
      autoFocus={props.autoFocus}
      disabled={!enabled}
      onClick={props.onPress}
    >
      {props.choice.label}
    </button>
  );
}

export interface ConfirmChoice {
  /** The button is disabled while the gate says so. */
  gate?: ConfirmGate;
  /** States the consequence. NEVER an icon — the constitution's exception to the icon rule. */
  label: string;
  /** What `confirm()` resolves to when this is chosen. */
  value: string;
  danger?: boolean;
  /** Preserved verbatim from the surface being folded in (e.g. `app-close-terminate`). */
  testId?: string;
}

export interface ConfirmOptions {
  title?: string;
  /**
   * The question, as text or as marked-up content.
   *
   * A ReactNode rather than a string so a dialog can EMPHASISE the nouns inside its own sentence —
   * the file names in "Unsaved changes", which are the one part a user actually needs to read before
   * answering. Every existing caller passes a plain string and is unaffected, and the rendered text
   * content is unchanged, so the suites that read this message keep reading the same words.
   */
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as destructive. */
  danger?: boolean;
  /** An extra, visually highlighted warning shown below the message (FR-026a) —
   *  e.g. that a destroy also removes the panel from other windows/sub-workspaces. */
  warningMessage?: string;
  /**
   * An ordered set of decision buttons. Omit for the binary Cancel/Accept case, whose shape is
   * unchanged.
   *
   * This is what absorbs the three n-way modals: the app-close prompt's three choices, the
   * dirty-close prompt's three, the unsaved-open prompt's four.
   */
  choices?: readonly ConfirmChoice[];
  /**
   * Which `choices` value's button should take initial focus (046 US4, T073).
   *
   * Without this, the dialog always focused the LAST choice — correct for the binary case (the
   * primary action is last), but wrong once a caller's default action is neither first nor last:
   * Unload's three-button dialog (Keep running / End terminals / Cancel) must focus whichever of
   * the first two is the user's own configured default, not always Cancel.
   */
  initialFocusValue?: string;
  /** A details region — e.g. the app-close prompt's table of running terminals. */
  details?: ReactNode;
  /** Override the root/message identifiers, so a folded-in surface keeps the ones its tests use. */
  testIds?: { overlay?: string; dialog?: string; message?: string };
  /**
   * `false` for a dialog the user can leave only through one of its buttons: no ✕, and Esc and a press on the scrim do
   * nothing (082 FR-014b, the external programs dialog). Default `true`.
   */
  dismissable?: boolean;
  /** With `dismissable` false, still draw the ✕, which dismisses (082 FR-174). */
  closeButton?: boolean;
  /**
   * A key pressed anywhere in the dialog, before the dialog's own Esc and Tab handling. A key the handler
   * default-prevents is left alone (082 FR-014k: F1 opens the guide and leaves the dialog open).
   */
  onKeyDown?(event: ReactKeyboardEvent<HTMLDivElement>): void;
  /** The guide section this dialog is about: a (?) in its header and F1 open it (082 FR-162). Absent: no (?). */
  help?: { url: string; label: string };
}

interface ConfirmContextValue {
  confirm(options: ConfirmOptions): Promise<boolean>;
  /** The n-way form: resolves to the chosen `value`, or `null` if dismissed. */
  choose(options: ConfirmOptions): Promise<string | null>;
  /** Whether a consent prompt is open in this window (082 FR-044). */
  consentOpen: { current: boolean };
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

/** The value a dismissal (Escape) resolves to — the safe answer, which loses no work. */
const DISMISSED = null;

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: string | null) => void;
}

export function ConfirmProvider({ children }: { children: ReactNode }): ReactElement {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const choose = useCallback(
    (options: ConfirmOptions) =>
      new Promise<string | null>((resolve) => {
        setPending((current) => {
          // There is ONE dialog slot, so a second question asked while the first is on screen would
          // overwrite it — and the first promise would NEVER SETTLE. Its `await` would hang forever.
          //
          // That is not hypothetical: the application-close prompt awaits its answer and then closes the
          // window, so a confirmation opening underneath it would leave the app unclosable, with no
          // error and nothing on screen to explain why.
          //
          // The displaced question is answered — DISMISSED, the safe answer, the one that loses no work.
          current?.resolve(DISMISSED);
          return { ...options, resolve };
        });
      }),
    [],
  );

  // The binary case, unchanged: `true` when accepted, `false` when cancelled or dismissed.
  const confirm = useCallback(
    (options: ConfirmOptions) => choose(options).then((v) => v === 'accept'),
    [choose],
  );

  const settle = (value: string | null): void => {
    if (pending) pending.resolve(value);
    setPending(null);
  };

  // 082 FR-044: whether a consent prompt is open in this window. Held here, not in each asking hook, so a paste in one
  // terminal is dropped while another's prompt is open.
  const consentOpen = useRef(false);
  const value = useMemo<ConfirmContextValue>(() => ({ confirm, choose, consentOpen }), [confirm, choose]);

  // The binary default. Cancel first, accept last — the destructive answer is never the one under
  // the pointer when the dialog opens.
  const choices: readonly ConfirmChoice[] = pending?.choices ?? [
    { label: pending?.cancelLabel ?? 'Cancel', value: 'cancel', testId: 'confirm-cancel' },
    {
      label: pending?.confirmLabel ?? 'Confirm',
      value: 'accept',
      danger: pending?.danger,
      testId: 'confirm-accept',
    },
  ];

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {pending ? (
        /*
         * An APP modal (#732): the window is faded and inert beneath it, and the keyboard stays in it — a confirmation
         * is BLOCKING, and a dialog you can Tab out of into the live application is not. Escape, the ✕ and a press on
         * the scrim all DISMISS, which resolves to the safe answer that loses no work (maintainer's v1 review,
         * 2026-11-28, superseding the scrim that dismissed nothing). The decision buttons are the other ways out.
         */
        <Modal
          scope="app"
          {...(pending.title ? { title: pending.title } : {})}
          onDismiss={() => settle(DISMISSED)}
          dismissable={pending.dismissable !== false}
          {...(pending.closeButton ? { closeButton: true } : {})}
          {...(pending.onKeyDown ? { onKeyDown: pending.onKeyDown } : {})}
          {...(pending.help ? { help: pending.help } : {})}
          testId={pending.testIds?.dialog ?? 'confirm-dialog'}
          overlayTestId={pending.testIds?.overlay ?? 'confirm-overlay'}
          className="modal"
        >
          <p className="modal__message" data-testid={pending.testIds?.message ?? 'confirm-message'}>
            {pending.message}
          </p>
          {pending.warningMessage ? (
            <p className="modal__warning" data-testid="confirm-warning" role="alert">
              {pending.warningMessage}
            </p>
          ) : null}
          {pending.details}
          <div className="modal__buttons">
            {choices.map((c, i) => (
              <ChoiceButton
                key={c.value}
                choice={c}
                className={
                  // The LAST choice is the primary one, and it is the only one that may be styled
                  // destructive. Text labels throughout — the label is the consequence.
                  i === choices.length - 1
                    ? c.danger
                      ? 'modal__confirm modal__confirm--danger'
                      : 'modal__confirm'
                    : c.danger
                      ? 'modal__confirm--danger'
                      : undefined
                }
                autoFocus={
                  pending.initialFocusValue !== undefined
                    ? c.value === pending.initialFocusValue
                    : i === choices.length - 1
                }
                onPress={() => settle(c.value)}
              />
            ))}
          </div>
        </Modal>
      ) : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within a ConfirmProvider');
  return ctx.confirm;
}

/**
 * {@link useConfirm}, or null where no provider is mounted — for a hook that is also mounted bare (an editor
 * view in isolation) and asks only on a path that needs a provider to be reachable at all.
 */
export function useOptionalConfirm(): ((options: ConfirmOptions) => Promise<boolean>) | null {
  return useContext(ConfirmContext)?.confirm ?? null;
}

/** The n-way form — resolves to the chosen `value`, or `null` if the user dismissed the dialog. */
/** The window's one open-consent flag (082 FR-044), or a private one where no provider is mounted. */
export function useConsentOpenFlag(): { current: boolean } {
  const ctx = useContext(ConfirmContext);
  const fallback = useRef(false);
  return ctx?.consentOpen ?? fallback;
}

export function useChoose(): (options: ConfirmOptions) => Promise<string | null> {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useChoose must be used within a ConfirmProvider');
  return ctx.choose;
}
