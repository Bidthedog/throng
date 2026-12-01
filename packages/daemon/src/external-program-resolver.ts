import { logCaught, programById, resolveProgram, type DetectionSkips, type IExternalProgramResolver, type ProgramResolution } from '@throng/core';
import {
  EXTERNAL_PROGRAMS_CONFIGURE_METHOD,
  JSON_RPC_INVALID_PARAMS,
  TERMINAL_ATTACH_METHOD,
  type ExternalProgramsConfigureResult,
  type ExternalProgramsProblemParams,
} from '@throng/ipc-contract';
import { RpcError, type RpcRouter } from './rpc-router.js';

/** JSON-RPC error code of "the background component has not been told which programs to use yet". */
export const PROGRAMS_NOT_CONFIGURED_CODE = -32010;

/**
 * The background component's view of the external programs (082 FR-014, FR-015): the map the UI confirmed with the
 * user and sent over `externalPrograms.configure`. Until the first map arrives it starts nothing.
 */
export class ExternalProgramResolver implements IExternalProgramResolver {
  private paths: Readonly<Record<string, string | false>> = {};
  private configured = false;
  private readonly uncatalogued = new Set<string>();
  private waiters: (() => void)[] = [];

  constructor(private readonly exists: (absPath: string) => boolean) {}

  private readonly listeners: ((paths: Readonly<Record<string, string | false>>) => void)[] = [];

  /** Called with the map on every `configure`, the first included. */
  onConfigure(listener: (paths: Readonly<Record<string, string | false>>) => void): void {
    this.listeners.push(listener);
  }

  configure(paths: Readonly<Record<string, string | false>>): void {
    this.paths = { ...paths };
    this.reported.clear(); // a new map is a new chance: a program still unusable is reported again
    this.configured = true;
    for (const listener of this.listeners) listener(this.paths);
    const waiting = this.waiters;
    this.waiters = [];
    for (const release of waiting) release();
  }

  isConfigured(): boolean {
    return this.configured;
  }

  whenConfigured(): Promise<void> {
    if (this.configured) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private readonly problemListeners: ((problem: ExternalProgramsProblemParams) => void)[] = [];
  /** Programs reported unusable and not seen working since: one report each (FR-014d). */
  private readonly reported = new Set<string>();

  /** Called once per program that could not be started, until it works again. */
  onProblem(listener: (problem: ExternalProgramsProblemParams) => void): void {
    this.problemListeners.push(listener);
  }

  resolve(id: string): ProgramResolution {
    if (programById(id) === undefined && !this.uncatalogued.has(id)) {
      this.uncatalogued.add(id);
      logCaught('external programs', new Error(`"${id}" is not in the program catalogue: add its entry (group, purpose, withoutIt) in the change that first starts it`));
    }
    const resolved = resolveProgram(id, this.paths, this.exists);
    if (resolved.kind === 'ok' || resolved.kind === 'denied') {
      this.reported.delete(id); // a denied program raises nothing (FR-014j)
    } else if (!this.reported.has(id)) {
      this.reported.add(id);
      const problem: ExternalProgramsProblemParams = { id, kind: resolved.kind, ...(resolved.kind === 'missing' ? { path: resolved.path } : {}) };
      for (const listener of this.problemListeners) listener(problem);
    }
    return resolved;
  }

  /** The background component detects nothing: detection is the UI's, before the user confirms. */
  searchSkips(): DetectionSkips {
    return { launchDir: '', projectRoots: [] };
  }
}

/** Registers `externalPrograms.configure` and holds terminal attach until the map has arrived. */
export class ExternalProgramsIpcService {
  constructor(private readonly resolver: ExternalProgramResolver) {}

  /** Call after the terminal methods are registered: it wraps their attach. */
  register(router: RpcRouter): void {
    router.register(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, (params): ExternalProgramsConfigureResult => {
      const paths = (params as { paths?: unknown } | null)?.paths;
      if (typeof paths !== 'object' || paths === null || Array.isArray(paths)) {
        throw new RpcError('A "paths" record is required', JSON_RPC_INVALID_PARAMS);
      }
      const checked: Record<string, string | false> = {};
      for (const [id, value] of Object.entries(paths)) {
        if (typeof value !== 'string' && value !== false) throw new RpcError(`The path for "${id}" must be text or false`, JSON_RPC_INVALID_PARAMS);
        checked[id] = value;
      }
      this.resolver.configure(checked);
      return { configured: true };
    });
    router.guard(TERMINAL_ATTACH_METHOD, () => {
      if (!this.resolver.isConfigured()) {
        throw new RpcError('The external programs have not been confirmed yet', PROGRAMS_NOT_CONFIGURED_CODE);
      }
    });
  }
}
