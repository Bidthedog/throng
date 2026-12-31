import {
  isAbsoluteProgramPath,
  logCaught,
  programById,
  programsForPlatform,
  resolveProgram,
  type ExternalProgram,
  effectiveProgramPaths,
  type ExternalProgramsSettings,
  type ProgramDetection,
  type ProgramPlatform,
  type ProgramResolution,
} from '@throng/core';
import type { ExternalProgramsConfirmInput, ExternalProgramsState, ProgramProblem, ProgramView } from '@throng/ipc-contract';

/** The folders a search leaves out. */
interface SearchSkips {
  readonly launchDir: string;
  readonly projectRoots: readonly string[];
}

export interface ExternalProgramsServiceDeps {
  readonly platform: ProgramPlatform;
  /** The settings as last read from disk. */
  readonly readSettings: () => ExternalProgramsSettings;
  /** One config write holding both settings (data-model.md). */
  readonly writeSettings: (next: ExternalProgramsSettings) => Promise<void>;
  readonly detection: ProgramDetection;
  /**
   * The folders detection must not look in: the launch folder and every opened project. Null while the projects are not
   * known, when nothing is looked for.
   */
  readonly skip: () => SearchSkips | null;
  /** Resolves once {@link skip} knows the projects, or once it is no longer worth waiting for them. */
  readonly whenSkipKnown?: () => Promise<void>;
  /** Whether `absPath` names an existing program. */
  readonly exists: (absPath: string) => boolean;
  /** {@link exists} off the thread: `prepare()` gathers the stored paths' answers with it, and `state()` serves them. */
  readonly existsAsync?: (absPath: string) => Promise<boolean>;
  /** Called once when a program is first found unusable, so the window can raise its one notice (FR-014d). */
  readonly onProblem?: (problem: ProgramProblem) => void;
  /**
   * The record that the dialog was seen, kept outside the settings (the app's state folder) so clearing it changes no
   * setting (FR-014l). Absent in tests that do not care.
   */
  readonly seen?: {
    read(): Promise<'seen' | 'cleared' | null>;
    write(state: 'seen' | 'cleared'): Promise<void>;
  };
  /** Called when a reported problem is dropped, so the windows forget they raised it and a later failure raises it again. */
  readonly onCleared?: () => void;
}

/**
 * The external-programs start gate (082 FR-014b to FR-014d). It decides which programs the user still has to confirm,
 * holds every caller of a program until they have, and answers "where is this program" from the stored path alone.
 */
/**
 * The service's settings writer over the config store (082 FR-043, FR-014b, T320). When the store cannot write, because the
 * file is malformed or unreadable, the user's choices are still kept for this session and Confirm completes: the dialog
 * cannot be dismissed, so a refused write would trap the window, and the repair FR-043 offers would be out of reach. The
 * store never replaces text it could not read, and the settings notice already says the file is the problem, so this
 * says nothing more than a log line. Nothing is stored, so the next start asks again.
 */
export function writeOrKeepInMemory(
  write: (next: ExternalProgramsSettings) => Promise<{ ok: true } | { ok: false; error: string }>,
  remember: (next: ExternalProgramsSettings) => void,
  log: (message: string) => void,
): (next: ExternalProgramsSettings) => Promise<void> {
  return async (next) => {
    const outcome = await write(next);
    if (!outcome.ok) log(`external programs: could not save the choices (${outcome.error}); keeping them for this session`);
    remember(next); // after a good write too: it is the settings now
  };
}

export class ExternalProgramsService {
  private pending: ProgramView[] | null = null;
  /** The stored settings `pending` was worked out from: it is only the dialog's list while they are unchanged. */
  private pendingFor = '';
  /** The skipped folders `pending` was worked out with. */
  private pendingSkipping = '';
  private gate: { promise: Promise<void>; open: () => void } | null = null;
  /** The programs reported unusable, by id: reported once, forgotten when the program works again. */
  private readonly reported = new Map<string, ProgramProblem>();
  /** What `prepare()` found about each stored path; a path it has not checked is taken to exist (nothing is stat'ed on this thread). */
  private readonly storedExists = new Map<string, boolean>();
  /** The seen record as read once by `prepare()`; `undefined` until then. */
  private seenState: 'seen' | 'cleared' | null | undefined;
  /** Set by `later()`: the dialog was closed without confirming, so nothing waits on it and unstored programs read as not set. */
  private deferred = false;
  private readonly uncatalogued = new Set<string>();
  /** Set by the reset button: the record is cleared for the next start, but this session's dialog state is unchanged. */
  private clearedByButton = false;
  /** What `prepareAll()` found for every program, for the dialog opened from Preferences (FR-014r). */
  private detectedAll: Map<string, string | null> | null = null;
  /** The skipped folders `detectedAll` was worked out with. */
  private detectedAllSkipping = '';
  private detecting: Promise<void> | null = null;

  constructor(private readonly deps: ExternalProgramsServiceDeps) {}

  /**
   * Looks for the programs that need confirming without blocking UI main's thread (Constitution XII), so the next `state()`
   * reads the answer instead of searching the disk itself. Opens the gate when nothing is left to confirm.
   */
  async prepare(): Promise<void> {
    await this.search();
    // Skipping another folder can leave nothing to confirm, and then no dialog comes to open the gate.
    if (this.pendingFor === signatureOf(this.deps.readSettings()) && this.isConfirmed()) this.openGate();
  }

  private async search(): Promise<void> {
    if (this.deps.whenSkipKnown) await this.deps.whenSkipKnown();
    const settings = this.deps.readSettings();
    await this.checkStored(settings);
    await this.loadSeen(settings);
    const signature = signatureOf(settings);
    const skip = this.deps.skip();
    const skipping = skippingOf(skip);
    if (this.pending !== null && this.pendingFor === signature && this.stillStands(this.pending, skipping)) return;
    const catalogue = programsForPlatform(this.deps.platform);
    const hasAny = catalogue.some((p) => Object.prototype.hasOwnProperty.call(settings.paths, p.id));
    const toLookFor = catalogue.filter(
      (p) =>
        !settings.denied.includes(p.id) && // a denied program is never detected (FR-014j)
        (!Object.prototype.hasOwnProperty.call(settings.paths, p.id) || (settings.paths[p.id] === '' && settings.autoEmpty.includes(p.id))),
    );
    const views = await Promise.all(toLookFor.map(async (p) => view(p, await this.look(p, skip), answerOf(settings, p.id))));
    if (skippingOf(this.deps.skip()) !== skipping) return this.search(); // what was found may be in a folder skipped now
    const after = this.deps.readSettings();
    if (signatureOf(after) !== signature) return; // changed while looking: the next ask looks again
    this.pendingFor = signature;
    this.pendingSkipping = skipping;
    this.pending = hasAny ? views.filter((v) => v.detected !== null) : views;
  }

  /**
   * Whether what was found holds with the folders skipped now. A list with no path in it does: skipping another folder
   * finds nothing more. One made before the projects were known never does, since nothing was looked for.
   */
  private stillStands(found: readonly ProgramView[], skipping: string): boolean {
    if (this.pendingSkipping === skipping) return true;
    return this.pendingSkipping !== NOT_KNOWN && found.every((v) => v.detected === null);
  }

  /** Where a program is, or null when it is not found or the folders to skip are not known. */
  private async look(p: ExternalProgram, skip: SearchSkips | null): Promise<string | null> {
    if (skip === null) return null;
    const detection = this.deps.detection;
    return detection.detectAsync ? detection.detectAsync(p, skip) : detection.detect(p, skip);
  }

  /**
   * Reads the seen record once. A settings file that already holds a value for every program counts as seen (FR-014b3), so
   * the record is written for it and no dialog follows.
   */
  private async loadSeen(settings: ExternalProgramsSettings): Promise<void> {
    if (this.seenState !== undefined || this.deps.seen === undefined) return;
    this.seenState = await this.deps.seen.read();
    const everyValued = programsForPlatform(this.deps.platform).every((p) => Object.prototype.hasOwnProperty.call(settings.paths, p.id));
    if (this.seenState === null && everyValued) {
      this.seenState = 'seen';
      await this.recordSeen();
    }
  }

  /**
   * Writes the seen record once the answers are stored. A record that cannot be written fails nothing: it only decides
   * whether the dialog shows at the next start.
   */
  private async recordSeen(): Promise<void> {
    await this.deps.seen?.write('seen').catch((e: unknown) => logCaught('external-programs: record that the dialog was seen', e));
  }

  /**
   * "I'll do this later" (FR-014m): the dialog closes with nothing stored and no seen record. Nothing may hang on the gate, so
   * it is released, and a program with no stored value reads as not set; the next start shows the dialog again.
   */
  later(): void {
    if (!this.isConfirmed()) this.deferred = true; // opened from Preferences on a confirmed app, it only closes
    this.openGate();
  }

  /** Lets everything that waits on the dialog go on. */
  private openGate(): void {
    this.gate?.open();
    this.gate = null;
  }

  /**
   * Looks for every program, stored or not, so the dialog opened from Preferences can offer "Restore the detected path"
   * (FR-014o, FR-014r). Changes nothing stored.
   */
  prepareAll(): Promise<void> {
    // One search at a time: a dialog that reads its state twice while it opens shares the answer (FR-014o).
    this.detecting ??= this.detectEvery().finally(() => {
      this.detecting = null;
    });
    return this.detecting;
  }

  private async detectEvery(): Promise<void> {
    if (this.deps.whenSkipKnown) await this.deps.whenSkipKnown();
    const skip = this.deps.skip();
    const skipping = skippingOf(skip);
    const found = await Promise.all(programsForPlatform(this.deps.platform).map(async (p) => [p.id, await this.look(p, skip)] as const));
    if (skippingOf(this.deps.skip()) !== skipping) return this.detectEvery();
    this.detectedAll = new Map(found);
    this.detectedAllSkipping = skipping;
  }

  /**
   * What a dialog's state read does first: look for what needs confirming, and, whenever the dialog is due (at start, or
   * after the reset button), detect every program so each entry can offer its detected path, stored or not (FR-014o).
   * An earlier search for every program is made again when other folders are to be skipped now. Detection only informs the
   * dialog; nothing it finds is stored unless the user restores it and confirms.
   */
  async prepareForDialog(): Promise<void> {
    await this.prepare();
    const outOfDate = this.detectedAll !== null && this.detectedAllSkipping !== skippingOf(this.deps.skip());
    if (this.showsAtStartup() || outOfDate) await this.prepareAll();
  }

  /** Clears the record that the dialog was seen, so the next start lists every program with its stored value (FR-014l). */
  async showAgainNextStart(): Promise<void> {
    await this.deps.seen?.write('cleared');
    this.clearedByButton = true;
  }

  /**
   * Puts the flag to `show` (FR-166): Preferences' Reset sets it, and its Revert puts it back to what it was when the
   * window opened. Only the seen record moves; no stored path or denial does.
   */
  async setShowAtStartup(show: boolean): Promise<void> {
    if (show) return this.showAgainNextStart();
    await this.deps.seen?.write('seen');
    this.seenState = 'seen';
    this.clearedByButton = false;
  }

  /**
   * Whether the dialog is set to appear at the next start (FR-014u): the user has not confirmed yet (including after
   * "I'll do this later"), or the reset button cleared the record. False once they confirm.
   */
  private showsAtStartup(): boolean {
    if (this.clearedByButton) return true;
    if (this.deps.seen === undefined) return !this.isConfirmed();
    return this.seenState !== 'seen';
  }

  /** Whether `id` is a program the dialog lists on this platform. */
  knows(id: string): boolean {
    return programsForPlatform(this.deps.platform).some((p) => p.id === id);
  }

  /** A request to show the dialog inside the Preferences window, waiting for that window to take it (FR-014ac). */
  private dialogRequest: { programId: string | null } | null = null;

  /** Records that the dialog is wanted in Preferences, at `programId`'s entry when it is not null. The latest request wins. */
  requestDialog(programId: string | null): void {
    this.dialogRequest = { programId };
  }

  /** What the Preferences window takes when it loads or is told: the pending request, once, or null. */
  takeDialogRequest(): { programId: string | null } | null {
    const request = this.dialogRequest;
    this.dialogRequest = null;
    return request;
  }

  /** Whether `absPath` names a program that can be started: FR-014d's check, off the thread, for the dialog's live state. */
  async names(absPath: string): Promise<boolean> {
    if (!isAbsoluteProgramPath(absPath)) return false;
    return (this.deps.existsAsync ?? ((p: string) => Promise.resolve(this.deps.exists(p))))(absPath);
  }

  private async checkStored(settings: ExternalProgramsSettings): Promise<void> {
    const check = this.deps.existsAsync ?? ((p: string) => Promise.resolve(this.deps.exists(p)));
    const stored = [...new Set(Object.values(settings.paths).filter((p): p is string => typeof p === 'string' && p !== '' && isAbsoluteProgramPath(p)))];
    const answers = await Promise.all(stored.map(async (p) => [p, await check(p)] as const));
    this.storedExists.clear();
    for (const [p, ok] of answers) this.storedExists.set(p, ok);
  }

  /** What the dialog lists and what the Preferences editor shows. Detects only for ids that need confirming. */
  state(): ExternalProgramsState {
    const settings = this.deps.readSettings();
    const catalogue = programsForPlatform(this.deps.platform);
    // A search for every program (FR-014o) wins over the narrower one that decided what to list.
    const found = (v: ProgramView): ProgramView => (this.detectedAll?.has(v.id) ? { ...v, detected: this.detectedAll.get(v.id) ?? null } : v);
    const unconfirmed = this.unconfirmed(catalogue, settings).map(found);
    const all = catalogue.map((p) => unconfirmed.find((u) => u.id === p.id) ?? found(view(p, null, answerOf(settings, p.id), settings.denied.includes(p.id))));
    return { unconfirmed, all, problems: [...this.reported.values()], unavailable: this.unavailable(catalogue, settings), showsAtStartup: this.showsAtStartup() };
  }

  /** {@link unavailableNow} after looking again off the thread, for a caller that redraws on a change (the menu). */
  async unavailableAfterLooking(): Promise<ProgramProblem[]> {
    await this.prepare();
    return this.unavailableNow();
  }

  /** What cannot start now, without looking for anything: for a caller that only needs to say why (the menu's reasons). */
  unavailableNow(): ProgramProblem[] {
    return this.unavailable(programsForPlatform(this.deps.platform), this.deps.readSettings());
  }

  /** Every program that is stored as not set, or stored where nothing is. A program not yet confirmed is not listed. */
  private unavailable(catalogue: readonly ExternalProgram[], settings: ExternalProgramsSettings): ProgramProblem[] {
    const out: ProgramProblem[] = [];
    if (this.firstStartPending(settings.paths)) return out;
    for (const p of catalogue) {
      if (this.isPendingConfirmation(p.id)) continue;
      const resolved = resolveProgram(p.id, effectiveProgramPaths(settings), (path) => this.storedExists.get(path) ?? true);
      if (resolved.kind === 'ok') continue;
      out.push({ id: p.id, kind: resolved.kind, name: p.label ?? p.id, ...(resolved.kind === 'missing' ? { path: resolved.path } : {}), purpose: p.purpose, withoutIt: p.withoutIt });
    }
    return out;
  }

  isConfirmed(): boolean {
    return this.unconfirmed(programsForPlatform(this.deps.platform), this.deps.readSettings()).length === 0;
  }

  /** Resolves once nothing is left to confirm. Terminal attach and every helper wait on it. */
  async whenConfirmed(): Promise<void> {
    await this.prepare(); // looks off the thread, so the answer below reads it instead of searching the disk
    if (this.deferred || this.isConfirmed()) return;
    this.gate ??= makeGate();
    return this.gate.promise;
  }

  /**
   * Stores every entry exactly as the dialog showed it and releases the gate. `""` is stored for a cleared row; it is
   * marked `autoEmpty` only when the dialog showed nothing detected for it. A denied program keeps its path and is listed in
   * `denied` (FR-014q): the ids in `input.paths` are the dialog's word on denial, and a program it did not show keeps its own.
   */
  async confirm(input: ExternalProgramsConfirmInput): Promise<void> {
    const known = new Set(programsForPlatform(this.deps.platform).map((p) => p.id));
    for (const [id, value] of Object.entries(input.paths)) {
      if (!known.has(id)) throw new Error(`Unknown external program: ${id}`);
      if (value !== '' && !isAbsoluteProgramPath(value)) throw new Error(`The path for ${id} must be absolute.`);
    }
    for (const id of input.denied) if (!known.has(id)) throw new Error(`Unknown external program: ${id}`);
    const settings = this.deps.readSettings();
    await this.prepare();
    if (input.detected) await this.refuseSkipped(input.paths, input.detected, settings);
    const shown = new Map(this.state().unconfirmed.map((p) => [p.id, p]));
    const paths = { ...settings.paths, ...input.paths };
    const autoEmpty = new Set(settings.autoEmpty);
    const shownDetected = (id: string): string | null | undefined => (input.detected ? input.detected[id] : shown.get(id)?.detected);
    for (const [id, value] of Object.entries(input.paths)) {
      // Clearing a program that had an answer, or one that was found, is the user's own choice, not "nothing was found".
      if (value === '' && answerOf(settings, id) === null && shownDetected(id) === null) autoEmpty.add(id);
      else autoEmpty.delete(id);
    }
    const denied = new Set(settings.denied.filter((id) => !Object.prototype.hasOwnProperty.call(input.paths, id)));
    for (const id of input.denied) denied.add(id);
    await this.deps.writeSettings({ paths, autoEmpty: [...autoEmpty], denied: [...denied] });
    // The dialog was seen (FR-014l); the record lives outside the settings. Only Confirm writes it (FR-014m).
    this.seenState = 'seen';
    this.clearedByButton = false;
    this.deferred = false;
    await this.recordSeen();
    this.forgetFound();
    await this.prepare(); // the list is worked out again off the thread, never by a search on UI main
  }

  /** Has the next look search again, though nothing it depends on in the settings or the skipped folders has changed. */
  private forgetFound(): void {
    this.pending = null;
    this.detectedAllSkipping = OUT_OF_DATE;
  }

  /**
   * Refuses a path the dialog offered that a search would leave out by now: its folder became a project while the dialog
   * was open, or the program moved. What was found is then looked for again, so the dialog offers what is there now. A path the
   * user typed or chose, or one already stored, is theirs to keep.
   */
  private async refuseSkipped(
    paths: Readonly<Record<string, string>>,
    detected: Readonly<Record<string, string | null>>,
    settings: ExternalProgramsSettings,
  ): Promise<void> {
    const skip = this.deps.skip();
    if (skip === null) return;
    const offered = programsForPlatform(this.deps.platform).filter((p) => paths[p.id] && paths[p.id] === detected[p.id] && paths[p.id] !== settings.paths[p.id]);
    const found = await Promise.all(offered.map((p) => this.look(p, skip)));
    const gone = offered.filter((p, i) => found[i] !== paths[p.id]).map((p) => p.id);
    if (gone.length === 0) return;
    this.forgetFound();
    await this.prepare();
    throw new Error(`No longer found where the dialog offered it: ${gone.join(', ')}.`);
  }

  /** The stored path for `id`, checked; never anything else (FR-014, FR-014d). */
  resolve(id: string): ProgramResolution {
    warnIfUncatalogued(id, this.uncatalogued);
    const settings = this.deps.readSettings();
    const paths = settings.paths;
    const resolved = resolveProgram(id, effectiveProgramPaths(settings), this.deps.exists);
    if (resolved.kind === 'ok' || resolved.kind === 'denied') this.dropReported(id); // a denied program raises nothing (FR-014j)
    // On a first start nothing is stored: the dialog is how programs get set, and a notice behind it is noise (FR-014b). Once
    // the user has confirmed, a program with no entry (one a newer release added) is not set and is reported (FR-014b1).
    else if (this.firstStartPending(paths) || this.isPendingConfirmation(id)) return resolved;
    else this.report(resolved);
    return resolved;
  }

  /** True while nothing has ever been confirmed: no program of this platform has a stored entry. */
  private firstStartPending(paths: Readonly<Record<string, string>>): boolean {
    if (this.deferred) return false; // the dialog is closed: unstored programs read as not set (FR-014m)
    return !programsForPlatform(this.deps.platform).some((p) => Object.prototype.hasOwnProperty.call(paths, p.id));
  }

  /** A custom terminal flavour whose file is missing: the same one notice, with the link to the flavours setting (FR-014d). */
  reportCustom(input: { id: string; label: string; path: string }): void {
    if (this.reported.has(input.id)) return;
    const problem: ProgramProblem = {
      id: input.id,
      kind: 'missing',
      path: input.path,
      name: input.label,
      purpose: `The ${input.label} terminal`,
      withoutIt: `the ${input.label} terminal does not start.`,
      settingKey: 'terminals.flavours',
    };
    this.reported.set(input.id, problem);
    this.deps.onProblem?.(problem);
  }

  /** The custom flavour's file is there again: its notice's condition is over. */
  clearCustom(id: string): void {
    this.dropReported(id);
  }

  private dropReported(id: string): void {
    if (this.reported.delete(id)) this.deps.onCleared?.();
  }

  /**
   * A program the user has not been asked about yet (FR-014b1, FR-014b2): its one surface is the dialog, so nothing else
   * reports it. Until `prepare()` has looked, an id with no stored entry is taken to be pending; once it has, only the ids
   * the dialog is offering are, and an id the search did not find is not set, as a later start leaves it.
   */
  private isPendingConfirmation(id: string): boolean {
    if (this.deferred) return false;
    const settings = this.deps.readSettings();
    const looked = this.pending !== null && this.pendingFor === signatureOf(settings);
    if (!looked) return !Object.prototype.hasOwnProperty.call(settings.paths, id);
    return (this.pending ?? []).some((v) => v.id === id);
  }

  /** A program the background component, or its terminal host, could not start: the same one notice (FR-014d). */
  reportRemote(problem: { id: string; kind: 'notSet' | 'missing'; path?: string }): void {
    this.report(problem.kind === 'missing' ? { kind: 'missing', id: problem.id, path: problem.path ?? '' } : { kind: 'notSet', id: problem.id });
  }

  private report(resolved: Exclude<ProgramResolution, { kind: 'ok' } | { kind: 'denied' }>): void {
    if (this.reported.has(resolved.id)) return;
    const program = programsForPlatform(this.deps.platform).find((p) => p.id === resolved.id);
    if (!program) return;
    const problem: ProgramProblem = {
      id: resolved.id,
      kind: resolved.kind,
      name: program.label ?? program.id,
      ...(resolved.kind === 'missing' ? { path: resolved.path } : {}),
      purpose: program.purpose,
      withoutIt: program.withoutIt,
    };
    this.reported.set(resolved.id, problem);
    this.deps.onProblem?.(problem);
  }

  /** The stored map, for the background component. */
  paths(): Readonly<Record<string, string | false>> {
    return effectiveProgramPaths(this.deps.readSettings()); // a denied id travels as `false`: the component starts nothing for it
  }

  private unconfirmed(catalogue: readonly ExternalProgram[], settings: ExternalProgramsSettings): ProgramView[] {
    const signature = signatureOf(settings);
    // Shown again after a reset (FR-014l): every program, with its stored value and no search for one that has a value.
    if (this.seenState === 'cleared') {
      const found = this.pending !== null && this.pendingFor === signature ? this.pending : [];
      return catalogue.map((p) => view(p, found.find((v) => v.id === p.id)?.detected ?? null, answerOf(settings, p.id), settings.denied.includes(p.id)));
    }
    if (this.pending !== null && this.pendingFor === signature) return this.pending;
    // Never a search here (Constitution XII): until `prepare()` has looked, this is decided from the settings alone. A first
    // start lists every program, found or not; a later one lists nothing until the search says a newer program was found
    // (FR-014b2).
    const hasAny = catalogue.some((p) => Object.prototype.hasOwnProperty.call(settings.paths, p.id));
    return hasAny ? [] : catalogue.map((p) => view(p, null, null, settings.denied.includes(p.id)));
  }
}

/**
 * The user's answer about a program: its path, or `""` when they cleared it. Null when they gave none: nothing is stored,
 * or it is empty only because nothing was found.
 */
function answerOf(settings: ExternalProgramsSettings, id: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(settings.paths, id)) return null;
  return settings.paths[id] === '' && settings.autoEmpty.includes(id) ? null : (settings.paths[id] ?? null);
}

/**
 * An id the catalogue lacks can never be set by the user, so it reads as not set forever (Principle X: every program
 * throng starts has a catalogue entry from the change that first starts it). Said once per id, loudly.
 */
export function warnIfUncatalogued(id: string, said: Set<string>): void {
  if (programById(id) !== undefined || said.has(id)) return;
  said.add(id);
  logCaught('external programs', new Error(`"${id}" is not in the program catalogue: add its entry (group, purpose, withoutIt) in the change that first starts it`));
}

function signatureOf(settings: ExternalProgramsSettings): string {
  return JSON.stringify([settings.paths, settings.autoEmpty, settings.denied]);
}

/** The folders a search skipped, to compare with those of another, in whatever order they come. */
function skippingOf(skip: SearchSkips | null): string {
  return skip === null ? NOT_KNOWN : JSON.stringify([skip.launchDir, ...[...skip.projectRoots].sort()]);
}

/** {@link skippingOf} while the projects are not known. */
const NOT_KNOWN = 'not known';
/** In place of the folders a search skipped, for one that is not to be used again. */
const OUT_OF_DATE = 'out of date';

function view(p: ExternalProgram, detected: string | null, stored: string | null, denied = false): ProgramView {
  return { id: p.id, group: p.group, denied, purpose: p.purpose, withoutIt: p.withoutIt, detected, stored };
}

function makeGate(): { promise: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}
