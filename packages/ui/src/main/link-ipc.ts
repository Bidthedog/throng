import { logCaught, type LinkActionOutcome, type LinkFollowOutcome, type LinkResolution, type LinkResolutionRequest } from '@throng/core';

/**
 * `throng:links:*` — the only way a renderer learns anything about a file link
 * (045 FR-035 – FR-037, `contracts/settings-and-environment.md` §3).
 *
 * Four channels, all `invoke`, all answering the window that asked: `follow` for a Ctrl+click, the
 * chord and Open Link (one bounded pass, data-model §16.18); `resolve` for the Link menu's one resolution
 * when it opens; `reveal` and `open` for the menu's explicit OS items. There is no `send` and no
 * broadcast here, and that absence is a policy rather than an omission (I6): every answer contains a
 * resolved absolute path, and broadcasting one would hand one window's filesystem to every other.
 *
 * ══ THE HANDLERS ARE A GATE, NOT A PASS-THROUGH ══
 *
 * A renderer is untrusted about paths. So each handler rebuilds the request from its whitelisted
 * fields and forwards NOTHING else (I1) — an `absPath` or a `projectRoot` a renderer adds is dropped on the
 * floor rather than reaching the resolver, where it might later be believed. A request with no
 * `panelId` is refused outright rather than resolved against no project (I2): main derives the
 * owning root from the panel, and a resolution with no root to check against would silently answer
 * `inProject: false` for a file that is in fact inside one, which is the shape of a bug that only
 * shows up as a missing menu item.
 *
 * ══ FAILURES COME BACK AS VALUES ══
 *
 * A handler that rejects surfaces across the bridge as an opaque `Error: Error invoking remote
 * method` with the real reason stripped. Every one of these answers a value instead, so the caller
 * has something it can turn into ONE notice naming the file and the reason (030).
 */

/** The slice of Electron's `ipcMain` this module needs. */
export interface LinkIpcMain {
  handle(channel: string, listener: (event: unknown, payload: unknown) => unknown): void;
  on(channel: string, listener: (event: unknown, payload: unknown) => unknown): void;
}

/** What the channels are served by — `FileLinkResolver`, structurally. */
export interface LinkIpcService {
  resolve(request: LinkResolutionRequest): Promise<LinkResolution>;
  revealInFileManager(request: LinkResolutionRequest): Promise<LinkActionOutcome>;
  openWithDefaultProgram(request: LinkResolutionRequest): Promise<LinkActionOutcome>;
  follow(request: LinkResolutionRequest): Promise<LinkFollowOutcome>;
}

/**
 * 082 FR-001b: asking before a file is handed to the OS on an implicit route. `enabled` reads
 * `confirmations.openFileInOs` per request; `ask` shows the consent prompt and resolves what the user chose.
 */
export interface LinkIpcConsent {
  readonly enabled: () => boolean;
  readonly ask: (item: string) => Promise<'open' | 'cancel'>;
}

/** 082 FR-005: asking before throng contacts another machine. `enabled` reads `confirmations.openExternalLink`. */
export interface LinkIpcRemote {
  readonly enabled: () => boolean;
  readonly ask: (item: string) => Promise<'open' | 'cancel'>;
}

export interface LinkIpcOptions {
  readonly consent?: LinkIpcConsent;
  readonly remote?: LinkIpcRemote;
}

const KINDS = new Set(['detectedPath', 'fileHyperlink', 'exactPath']);

/**
 * I1/I2/I7. Rebuild the request from the six fields it is allowed to have, or `null`.
 *
 * Written as a whitelist rather than a delete-list on purpose: a delete-list has to be updated every
 * time someone invents a new field to smuggle, and it fails open when nobody does.
 *
 * `originProjectId` is an **ID and not a root**, and the difference is the confinement: main looks
 * the id up in its own project cache, so a renderer naming one it does not own gets nothing, while
 * a renderer able to name a ROOT could name `C:\`. Same reasoning as `authoritative()`.
 */
function sanitise(payload: unknown): LinkResolutionRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const raw = payload as Record<string, unknown>;
  if (typeof raw.text !== 'string' || raw.text.length === 0) return null;
  if (typeof raw.kind !== 'string' || !KINDS.has(raw.kind)) return null;
  if (typeof raw.panelId !== 'string' || raw.panelId.length === 0) return null;
  return {
    text: raw.text,
    kind: raw.kind as LinkResolutionRequest['kind'],
    // Absent rather than wrong: a base directory that is not a string is not a directory, and
    // FR-022's "an untitled buffer supplies none" is already the handled case.
    baseDirectory: typeof raw.baseDirectory === 'string' ? raw.baseDirectory : undefined,
    panelId: raw.panelId,
    // Absent rather than wrong, and absent means "no owning project" — which judges every target
    // outside one (M3), the safe reading of a claim main could not parse.
    originProjectId: typeof raw.originProjectId === 'string' ? raw.originProjectId : undefined,
    // FR-151 / I7: exactly `true`, or absent. It can only remove readings, so a renderer that lies
    // about it resolves LESS; anything but `true` gets the non-WSL reading, the one that asks more.
    ...(raw.wslFlavour === true ? { wslFlavour: true as const } : {}),
  };
}

export function registerLinkIpc(ipcMain: LinkIpcMain, service: LinkIpcService, options: LinkIpcOptions = {}): void {
  ipcMain.handle('throng:links:resolve', async (_event, payload): Promise<LinkResolution> => {
    const request = sanitise(payload);
    // A malformed request is a NON-LINK, not an error: the renderer asked whether something is a
    // link, and "no" is the honest answer to a question main will not act on (FR-006).
    if (request === null) return { ok: false };
    try {
      return await service.resolve(request);
    } catch (error) {
      logCaught('link-ipc: resolve', error);
      return { ok: false };
    }
  });

  /*
   * 045 T294 (data-model §16.21, §16.22). A request failing the whitelist is `rejected` — no user gesture
   * can build one, so the renderer raises nothing. A service that throws is `failed`, naming the text the
   * user followed and carrying the message; `refused` stays reserved for the OS declining (FR-036).
   */
  ipcMain.handle('throng:links:follow', async (_event, payload): Promise<LinkFollowOutcome> => {
    const request = sanitise(payload);
    if (request === null) return { kind: 'rejected' };
    try {
      const outcome = await service.follow(request);
      if (outcome.kind !== 'needs-confirm') return outcome;
      // 082 FR-005: nothing was contacted. Ask first, then follow by the link's own class rule.
      const remote = options.remote;
      if (remote === undefined) return { kind: 'declined' };
      if (remote.enabled()) {
        const answer = await remote.ask(`${outcome.target} (host: ${outcome.host})`);
        if (answer !== 'open') return { kind: 'declined' };
      }
      return await service.follow({ ...request, confirmed: true });
    } catch (error) {
      logCaught('link-ipc: follow', error);
      return { kind: 'failed', path: request.text, message: error instanceof Error ? error.message : String(error) };
    }
  });

  for (const [channel, act] of [
    ['throng:links:reveal', (r: LinkResolutionRequest) => service.revealInFileManager(r)],
    [
      'throng:links:open',
      async (r: LinkResolutionRequest): Promise<LinkActionOutcome> => {
        // 082 FR-001b, as #792 widens it: every route asks first (setting on), the explicit menu items included, so
        // a double-click and Open in OS Default Program present the same prompt. An implicit route with no way to
        // ask is refused; the explicit route then goes ahead, as the user chose the item.
        const consent = options.consent;
        if (consent === undefined) {
          if (r.route !== 'explicit') return { ok: false, reason: 'refused', path: r.text };
        } else if (consent.enabled() && (await consent.ask(r.text)) !== 'open') {
          return { ok: true };
        }
        return service.openWithDefaultProgram(r);
      },
    ],
  ] as const) {
    ipcMain.handle(channel, async (_event, payload): Promise<LinkActionOutcome> => {
      const parsed = sanitise(payload);
      if (parsed === null) return { ok: false, reason: 'refused', path: '' };
      // Only the explicit route is taken from the renderer; anything else is implicit and asked about (FR-001b).
      // A confirmation is never taken from it: main alone sets `confirmed`, after the prompt (FR-005).
      const explicit = channel === 'throng:links:open' && (payload as Record<string, unknown>).route === 'explicit';
      const request: LinkResolutionRequest = channel === 'throng:links:open' ? { ...parsed, route: explicit ? 'explicit' : 'implicit' } : parsed;
      try {
        return await act(request);
      } catch (error) {
        logCaught(`link-ipc: ${channel}`, error);
        // The path the user named, not a resolved one — we have no resolved one to give.
        return { ok: false, reason: 'refused', path: request.text };
      }
    });
  }
}
