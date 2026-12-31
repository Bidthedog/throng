/**
 * 082 FR-014b to FR-014b3, FR-014f to FR-014q — the dialog that asks the user to confirm each external program throng
 * starts.
 *
 * It is the shared confirmation dialog with two ways out: Confirm, which hands back every entry as the rows show it (the
 * path of each, `""` for a cleared one, and which ids are denied), and "I'll do this later", which Esc also does and
 * which stores nothing. A press outside does nothing. The header has a close (X) beside the (?). All four routes out
 * without saving (X, Esc, Cancel, "I'll do this later") go through one check (FR-174): rows that differ from what was
 * loaded raise the app's save prompt (Save, Discard, Keep editing) before the dialog goes. throng starts no external
 * program before Confirm. F1 opens the guide at this dialog's section and leaves the dialog open.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { isAbsoluteProgramPath, logCaught } from '@throng/core';
import type { ExternalProgramsConfirmInput, ExternalProgramsState, ProgramView } from '@throng/ipc-contract';
import { ConfirmProvider, createConfirmGate, useChoose, type ConfirmGate } from '../confirm-dialog.js';
import { helpFor } from '../help/modal-help-sections.js';
import { NOT_ABSOLUTE_MESSAGE, ProgramEntry, ProgramGroups, usePathCheck } from './program-entry.js';
import './external-programs.css';

export { NOT_ABSOLUTE_MESSAGE };

export interface ExternalProgramsDialogProps {
  programs: readonly ProgramView[];
  onConfirm(result: ExternalProgramsConfirmInput): void | Promise<void>;
  /** "I'll do this later" and Esc: the dialog is closed and nothing is stored. */
  onLater(): void;
  /** Opens the OS file picker at `current`; resolves the chosen file or `null`. */
  browse(current: string): Promise<string | null>;
  /** Asks main whether an absolute path names a program. Absent, no entry is ever green. */
  namesProgram?(path: string): Promise<boolean>;
  /**
   * `start` (default): the dialog throng raises at startup, with the welcome and "I'll do this later" / Confirm.
   * `inApp`: opened from inside the app (a button, a notice, Preferences): no welcome, Cancel / Save (FR-014ab).
   */
  mode?: 'start' | 'inApp';
  /** Told, on every change, whether the rows differ from what the dialog opened with. */
  onEdited?(edited: boolean): void;
  /** The program to scroll to and focus when the dialog opens (FR-014y): a notice's cog names its program. */
  focusId?: string;
  /** Set when the dialog is back because main refused what was sent. */
  refused?: RefusedRows;
}

/** What a refused Confirm sent, for the dialog to start from again. */
interface RefusedRows {
  readonly rows: ExternalProgramsConfirmInput;
  /** The programs whose path main offered and no longer does. Their rows hold what is stored or found now. */
  readonly gone: readonly string[];
}

interface Draft {
  path: string;
  denied: boolean;
  /** The path sent for it was refused, and the user has not entered another. */
  gone?: boolean;
}

const initialDraft = (p: ProgramView): Draft => ({ path: p.stored ?? p.detected ?? '', denied: p.denied });

const resultOf = (drafts: Record<string, Draft>): ExternalProgramsConfirmInput => ({
  paths: Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, d.path])),
  denied: Object.entries(drafts)
    .filter(([, d]) => d.denied)
    .map(([id]) => id),
});

/** What to show after `sent` was refused, now that main offers `programs`. */
function refusedRows(sent: ExternalProgramsConfirmInput, programs: readonly ProgramView[]): RefusedRows {
  const kept = programs.filter((p) => p.id in sent.paths);
  const gone = kept.filter((p) => {
    const path = sent.paths[p.id];
    return path !== '' && path === sent.detected?.[p.id] && path !== p.detected && path !== p.stored;
  });
  return {
    rows: { paths: Object.fromEntries(kept.map((p) => [p.id, gone.includes(p) ? initialDraft(p).path : (sent.paths[p.id] ?? '')])), denied: sent.denied },
    gone: gone.map((p) => p.id),
  };
}

/** The rows: each program's entry under its group. Keeps the gate and the values in step with what they show. */
function ProgramRows({
  programs,
  browse,
  namesProgram,
  gate,
  onValues,
  focusId,
  seed,
  gone,
  saveFailed,
  onEntryFocus,
}: {
  programs: readonly ProgramView[];
  /** The rows as the user left them when the save prompt sent them back (Keep editing), or when main refused them. */
  seed: ExternalProgramsConfirmInput | undefined;
  /** The programs whose row still answers a path that was refused. */
  gone: readonly string[];
  /** Main refused what was sent, and no program is to blame. */
  saveFailed: boolean;
  /** The program whose entry took focus last, so Keep editing can return to it. */
  onEntryFocus(id: string): void;
  browse(current: string): Promise<string | null>;
  namesProgram: ((path: string) => Promise<boolean>) | undefined;
  gate: ConfirmGate;
  onValues(result: ExternalProgramsConfirmInput, gone: readonly string[]): void;
  focusId: string | undefined;
}): ReactElement {
  const root = useRef<HTMLDivElement | null>(null);
  // FR-014y: opened at one program, its entry is in view and its field has the keyboard. A denied entry's field is
  // disabled, so the button that allows it takes the keyboard instead.
  useEffect(() => {
    if (focusId === undefined) return;
    const entry = root.current?.querySelector<HTMLElement>(`[data-testid="external-program-${focusId}"]`);
    if (!entry) return;
    entry.scrollIntoView?.({ block: 'center' });
    const field = entry.querySelector<HTMLInputElement>('input:not([disabled])');
    (field ?? entry.querySelector<HTMLElement>('button:not([disabled])'))?.focus();
  }, [focusId]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      programs.map((p) => [
        p.id,
        // A program main has found since the rows were left has no row in them.
        { ...(seed && p.id in seed.paths ? { path: seed.paths[p.id] ?? '', denied: seed.denied.includes(p.id) } : initialDraft(p)), gone: gone.includes(p.id) },
      ]),
    ),
  );
  const patch = (id: string, change: Partial<Draft>): void =>
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? { path: '', denied: false }), ...('path' in change ? { gone: false } : {}), ...change } }));
  const invalid = (d: Draft | undefined): boolean => d !== undefined && !d.denied && d.path !== '' && !isAbsoluteProgramPath(d.path);
  useEffect(() => {
    onValues(
      resultOf(drafts),
      Object.keys(drafts).filter((id) => drafts[id]?.gone),
    );
    gate.set(!Object.values(drafts).some(invalid));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `invalid` reads `drafts`, which is the dependency
  }, [drafts]);

  return (
    <div
      className="external-programs__dialog"
      ref={root}
      onFocus={(event) => {
        const testId = (event.target as Element).closest('.external-programs__entry')?.getAttribute('data-testid');
        if (testId) onEntryFocus(testId.slice('external-program-'.length));
      }}
    >
      {saveFailed ? (
        <div className="external-programs__error" role="alert" data-testid="external-programs-refused">
          Nothing was saved. Check the programs and try again.
        </div>
      ) : null}
      <ProgramGroups programs={programs}>
        {(p) => {
          const d = drafts[p.id] ?? initialDraft(p);
          return (
            <DialogEntry
              key={p.id}
              program={p}
              draft={d}
              invalid={invalid(d)}
              namesProgram={namesProgram}
              onInput={(path) => patch(p.id, { path })}
              onBrowse={() => {
                void browse(d.path).then((chosen) => {
                  if (chosen !== null) patch(p.id, { path: chosen });
                });
              }}
              onClear={() => patch(p.id, { path: '' })}
              onRestore={() => {
                if (p.detected !== null) patch(p.id, { path: p.detected });
              }}
              onToggleDeny={() => patch(p.id, { denied: !d.denied })}
            />
          );
        }}
      </ProgramGroups>
    </div>
  );
}

function DialogEntry(props: {
  program: ProgramView;
  draft: Draft;
  invalid: boolean;
  namesProgram: ((path: string) => Promise<boolean>) | undefined;
  onInput(text: string): void;
  onBrowse(): void;
  onClear(): void;
  onRestore(): void;
  onToggleDeny(): void;
}): ReactElement {
  const check = usePathCheck(props.draft.path, props.namesProgram);
  return (
    <ProgramEntry
      program={props.program}
      path={props.draft.path}
      denied={props.draft.denied}
      check={check}
      invalid={props.invalid}
      gone={props.draft.gone ?? false}
      onInput={props.onInput}
      onBrowse={props.onBrowse}
      onClear={props.onClear}
      onRestore={props.onRestore}
      onToggleDeny={props.onToggleDeny}
    />
  );
}

/** Whether two results store the same thing: the diff Save or Confirm would write. */
const sameResult = (a: ExternalProgramsConfirmInput, b: ExternalProgramsConfirmInput): boolean => {
  const ids = new Set([...Object.keys(a.paths), ...Object.keys(b.paths)]);
  for (const id of ids) if ((a.paths[id] ?? '') !== (b.paths[id] ?? '')) return false;
  const denied = (r: ExternalProgramsConfirmInput): string => [...r.denied].sort().join('\n');
  return denied(a) === denied(b);
};

function ConfirmPrograms({ programs, onConfirm, onLater, browse, namesProgram, mode = 'start', focusId, refused, onEdited }: ExternalProgramsDialogProps): null {
  const choose = useChoose();
  const latest = useRef<ExternalProgramsConfirmInput>({ paths: {}, denied: [] });
  const asked = useRef(false);
  const focusedEntry = useRef<string | undefined>(undefined);
  const stillGone = useRef<readonly string[]>(refused?.gone ?? []);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // What the rows hold on load: anything else is a change not yet stored (FR-174).
    const loaded = resultOf(Object.fromEntries(programs.map((p) => [p.id, initialDraft(p)])));
    const detected = Object.fromEntries(programs.map((p) => [p.id, p.detected]));
    let seed = refused?.rows;
    let focusOn = refused?.gone[0] ?? focusId;
    const ask = async (): Promise<void> => {
      const gate = createConfirmGate(true);
      const answer = await choose({
      title: 'Confirm the programs throng may start',
      message: (
        <>
          {mode === 'start' ? (
            <span className="external-programs__thanks" data-testid="external-programs-thanks">
              Thank you for choosing throng!
            </span>
          ) : null}
          <span className="external-programs__intro" data-testid="external-programs-intro">
            throng runs other programs in the background, and has auto-detected the following paths. Please confirm, change, or deny each program.
          </span>
        </>
      ),
      details: (
        <ProgramRows
          programs={programs}
          browse={browse}
          namesProgram={namesProgram}
          gate={gate}
          onValues={(v, gone) => {
            latest.current = v;
            stillGone.current = gone;
            onEdited?.(!sameResult(v, loaded));
          }}
          focusId={focusOn}
          seed={seed}
          gone={stillGone.current}
          saveFailed={refused?.gone.length === 0}
          onEntryFocus={(id) => (focusedEntry.current = id)}
        />
      ),
      choices: [
        // The same two answers either way (FR-014m, FR-014ab): the first stores nothing, the second stores what the rows show.
        { label: mode === 'start' ? "I'll do this later" : 'Cancel', value: 'later', testId: 'external-programs-later' },
        { label: mode === 'start' ? 'Confirm' : 'Save', value: 'accept', testId: 'external-programs-confirm', gate },
      ],
      initialFocusValue: 'accept',
      // A press on the scrim does nothing (FR-014m); Esc is handled below as "I'll do this later". The ✕ is the same
      // route (FR-174): it dismisses, and a dismissal is read as Cancel / "I'll do this later".
      dismissable: false,
      closeButton: true,
      testIds: { dialog: 'external-programs-dialog', overlay: 'external-programs-dialog-overlay' },
      // FR-014k, FR-162 — the (?) and F1, anywhere in the dialog, open this dialog's guide section; the dialog stays.
      help: helpFor('programs', 'Program dialog'),
      onKeyDown: (event) => {
        // FR-014m — Esc is the button's own answer, so the two cannot differ.
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.querySelector<HTMLElement>('[data-testid="external-programs-later"]')?.click();
        }
      },
      });
      if (answer === 'accept') {
        void onConfirm({ ...latest.current, detected });
        return;
      }
      // X, Esc, Cancel and "I'll do this later": rows that differ from what was loaded are asked about first.
      if (sameResult(latest.current, loaded)) {
        onLater();
        return;
      }
      const rows = latest.current;
      const valid = Object.entries(rows.paths).every(([id, path]) => rows.denied.includes(id) || path === '' || isAbsoluteProgramPath(path));
      const saveGate = createConfirmGate(valid);
      const decision = await choose({
        title: 'Unsaved changes',
        message: 'You have changed programs that are not saved yet. Save them before you close?',
        choices: [
          { label: 'Keep editing', value: 'keep', testId: 'external-programs-unsaved-keep' },
          { label: 'Discard', value: 'discard', danger: true, testId: 'external-programs-unsaved-discard' },
          { label: 'Save', value: 'save', testId: 'external-programs-unsaved-save', gate: saveGate },
        ],
        initialFocusValue: 'save',
        testIds: { dialog: 'external-programs-unsaved' },
      });
      if (decision === 'save') {
        void onConfirm({ ...rows, detected });
      } else if (decision === 'discard') {
        onLater();
      } else {
        // Keep editing, and Esc on the prompt: back to the rows as they were, at the one the user was in.
        seed = rows;
        focusOn = focusedEntry.current ?? focusOn;
        await ask();
      }
    };
    void ask();
  }, [choose, programs, browse, namesProgram, onConfirm, onLater, mode, focusId, refused, onEdited]);
  return null;
}

export function ExternalProgramsDialog(props: ExternalProgramsDialogProps): ReactElement {
  return (
    <ConfirmProvider>
      <ConfirmPrograms {...props} />
    </ConfirmProvider>
  );
}

/** What a host's dialog lists, as text to compare. */
const listedBy = (state: ExternalProgramsState, inPreferences: boolean): string => JSON.stringify(inPreferences ? state.all : state.unconfirmed);

/**
 * Where the program dialog is on screen (082 FR-014b, FR-014ac).
 *
 * `scope="start"` (the main window, the default): the dialog throng raises at startup while a program is unconfirmed, above
 * the workspace so no terminal is asked for first. "I'll do this later" hides it for the rest of the session and it returns
 * at the next start. After Confirm it shows again for a program main finds later. It never shows the in-app dialog.
 *
 * `scope="preferences"` (the Preferences window): the dialog opened from inside throng, as that window's modal like the
 * glob exclusions' list editor. Main hands this window a request (`takeOpen`, when it mounts and whenever it is pushed one),
 * and the dialog then lists every program, with no welcome, Cancel and Save, scrolled to the program asked for.
 *
 * When what main offers changes while the dialog is open, the dialog shows it, unless the user has edited a row or is
 * picking a file for one.
 */
export function ExternalProgramsHost({ scope = 'start' }: { scope?: 'start' | 'preferences' }): ReactElement | null {
  const bridge = window.throng?.externalPrograms;
  const [state, setState] = useState<ExternalProgramsState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [requested, setRequested] = useState(false);
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  const [refused, setRefused] = useState<RefusedRows | undefined>(undefined);
  const inPreferences = scope === 'preferences';
  /** The programs the open dialog was made from, whether the user has edited its rows, and whether they were sent. */
  const shown = useRef('');
  const edited = useRef(false);
  const sending = useRef(false);
  /** Whether a file picker is open for one of its rows, and what looks at main's list again. */
  const browsing = useRef(false);
  const reload = useRef<() => void>(() => undefined);
  const onEdited = useCallback((is: boolean) => (edited.current = is), []);
  /** Shows `next`; a dialog on screen starts again from it when `restart` is set, with what main refused of `sent`. */
  const show = useCallback(
    (next: ExternalProgramsState, restart: boolean, sent?: ExternalProgramsConfirmInput): void => {
      setState(next);
      if (!restart) return;
      shown.current = listedBy(next, inPreferences);
      setRefused(sent && refusedRows(sent, inPreferences ? next.all : next.unconfirmed));
      setAttempt((n) => n + 1);
    },
    [inPreferences],
  );
  useEffect(() => {
    if (!bridge) return undefined;
    let live = true;
    const load = (): void => {
      void bridge.state().then((s) => {
        if (live) show(s, !edited.current && !sending.current && !browsing.current && listedBy(s, inPreferences) !== shown.current);
      });
    };
    reload.current = load;
    load();
    const off = bridge.onChanged(load);
    // A request main is holding for this window: taken once, then the dialog is asked for at that program.
    const take = (): void => {
      void bridge.takeOpen?.().then((request) => {
        if (!live || !request) return;
        load();
        setRequested(true);
        setFocusId(request.programId ?? undefined);
        setRefused(undefined);
        setHidden(false);
        setAttempt((n) => n + 1);
      });
    };
    let offOpen: (() => void) | undefined;
    if (inPreferences) {
      take();
      offOpen = bridge.onOpenRequested?.(take);
    }
    return () => {
      live = false;
      off();
      offOpen?.();
    };
  }, [bridge, inPreferences, show]);
  if (!bridge || state === null || hidden) return null;
  if (inPreferences && !requested) return null;
  const programs = inPreferences ? state.all : state.unconfirmed;
  if (programs.length === 0) return null;
  const close = (): void => {
    setHidden(true);
    setRequested(false);
    setFocusId(undefined);
    setRefused(undefined);
  };
  /** The rows stay as they are while the user picks a file for one, so the pick has a row to go to. */
  const browse = async (from: string): Promise<string | null> => {
    browsing.current = true;
    try {
      const chosen = (await bridge.browse?.(from)) ?? null;
      if (chosen !== null) edited.current = true; // until the rows, with the pick in them, say whether they differ
      return chosen;
    } finally {
      browsing.current = false;
      reload.current();
    }
  };
  return (
    <ExternalProgramsDialog
      // A refused confirm asks again: the dialog is the only way past the gate, so it never ends without one.
      key={attempt}
      programs={programs}
      browse={browse}
      {...(bridge.names ? { namesProgram: bridge.names } : {})}
      // Opened from inside the app (FR-014ab): no welcome, Cancel and Save, and at one program when a notice asked.
      mode={inPreferences ? 'inApp' : 'start'}
      onEdited={onEdited}
      {...(focusId !== undefined ? { focusId } : {})}
      {...(refused !== undefined ? { refused } : {})}
      onLater={() => {
        close();
        // At the start this is "I'll do this later": main lets the app run on. In Preferences it is only Cancel.
        if (!inPreferences) void bridge.later?.();
      }}
      onConfirm={async (result) => {
        sending.current = true;
        try {
          await bridge.confirm(result);
          // Main can have found a program since the rows were shown, and terminals wait until the user has answered for
          // it: the start dialog goes only when nothing is left to ask, and comes back when there is.
          if (inPreferences) close();
          else show(await bridge.state(), true);
        } catch (error) {
          console.error('external programs: the confirmation was refused', error);
          const now = await bridge.state().catch((e: unknown) => {
            logCaught('external programs: read what is offered now', e);
            return state;
          });
          show(now, true, result);
        } finally {
          sending.current = false;
        }
      }}
    />
  );
}
