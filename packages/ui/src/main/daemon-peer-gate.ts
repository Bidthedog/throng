import { existsSync } from 'node:fs';
import { EndpointAbsentError, logExpected, type IEndpointSecurity } from '@throng/core';

/**
 * How the gate asks whether anything serves an endpoint before it asks who does. A socket file can be looked at. A Windows
 * named pipe cannot: `existsSync` on `\\.\pipe\…` opens a connection to it, leaves the server an accepted client, and
 * answers false while every instance is busy, which skipped the account check. There every endpoint counts as present and
 * the confirmation reports absence itself ({@link EndpointAbsentError}).
 */
export function endpointPresence(platform: NodeJS.Platform = process.platform): (address: string) => boolean {
  return platform === 'win32' ? () => true : existsSync;
}

/** throng will not talk to the endpoint: the account serving it could not be confirmed as the current one (082 FR-027). */
export class PeerNotConfirmedError extends Error {
  constructor() {
    super('throng could not reach its own background component.');
    this.name = 'PeerNotConfirmedError';
  }
}

/** What the gate found at the endpoint. */
export type PeerState = 'absent' | 'confirmed' | 'refused' | 'unconfirmed';

/**
 * The one check every connection to the background component passes before it sends a byte (082 FR-027, FR-028). An
 * endpoint nobody serves is `absent`, and the caller connects and fails as it always did. One whose server is the current
 * account is `confirmed`. A check that could not be completed (the endpoint was busy, the system would not say) is
 * `unconfirmed`: nothing is sent, but no notice is raised and nothing is cached, so the next ask tries again. Anything else is `refused`: nothing is sent, no process is ended, and one notice is raised at
 * once (FR-029) until the endpoint has been confirmed again.
 */
export class DaemonPeerGate {
  private confirmedAt: number | null = null;
  private refusedReported = false;
  private onRefused: (() => void) | undefined;
  /** The probe under way, shared by every caller that arrives while it runs. */
  private inFlight: Promise<PeerState> | null = null;

  constructor(
    private readonly security: IEndpointSecurity,
    private readonly address: () => string,
    private readonly exists: (path: string) => boolean = endpointPresence(),
    onRefused?: () => void,
    private readonly now: () => number = Date.now,
    /** How long a confirmation is trusted, so a burst of calls asks the system once. */
    private readonly ttlMs = 2000,
  ) {
    this.onRefused = onRefused;
  }

  /** Whether the endpoint is refused now, so a window that opens after the refusal can be told (082 FR-029). */
  isRefused(): boolean {
    return this.refusedReported;
  }

  /** Where the one could-not-reach notice is raised. Set once the windows exist. */
  setOnRefused(raise: () => void): void {
    this.onRefused = raise;
  }

  check(): Promise<PeerState> {
    this.inFlight ??= this.probe().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async probe(): Promise<PeerState> {
    const address = this.address();
    if (!this.exists(address)) {
      this.confirmedAt = null;
      return 'absent';
    }
    if (this.confirmedAt !== null && this.now() - this.confirmedAt < this.ttlMs) return 'confirmed';
    let confirmed: boolean;
    try {
      confirmed = await this.security.confirmPeerIsCurrentUser(address);
    } catch (error) {
      if (error instanceof EndpointAbsentError) {
        this.confirmedAt = null;
        return 'absent';
      }
      logExpected('daemon-peer-gate: confirm the peer', 'the system could not say who serves the endpoint right now; nothing is sent and the next ask tries again', error);
      return 'unconfirmed';
    }
    if (confirmed) {
      this.confirmedAt = this.now();
      this.refusedReported = false;
      return 'confirmed';
    }
    this.confirmedAt = null;
    if (!this.refusedReported) {
      this.refusedReported = true;
      this.onRefused?.();
    }
    return 'refused';
  }
}
