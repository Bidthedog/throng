import { chmodSync, lstatSync, statSync } from 'node:fs';
import process from 'node:process';
import { logExpected, type EndpointOptions, type IEndpointSecurity } from '@throng/core';

/** Owner-only creation: no group or other bits. The owner keeps every bit, so nothing else the process makes is hurt. */
const CREATE_MASK = 0o077;

/**
 * Endpoints on Linux and macOS (082 FR-026, FR-027). A socket is created under a narrow umask and then set to the owner
 * alone, so no instant exists when another account could connect. Who serves one is told from the file itself: a socket
 * owned by the current user can only have been made by that user's own process, whatever its mode (a previous release
 * left it open to the group; the new component narrows its own).
 */
export class PosixEndpointSecurity implements IEndpointSecurity {
  constructor(
    /** The account this process runs as. Injected so another identity can be simulated. */
    private readonly uid: number | undefined = process.getuid?.(),
  ) {}

  createOwnerOnly(address: string, _options?: EndpointOptions): { begin(): void; end(): void; listenCalled(): void } {
    let previous: number | undefined;
    const restore = (): void => {
      if (previous !== undefined) {
        process.umask(previous);
        previous = undefined;
      }
    };
    return {
      begin: () => {
        // The mask is process-wide, so it covers only the synchronous bind: `listen` binds a path before it returns.
        previous = process.umask(CREATE_MASK);
      },
      listenCalled: restore,
      end: () => {
        restore();
        try {
          chmodSync(address, 0o600);
        } catch (error) {
          logExpected('posix-endpoint-security: restrict the socket', 'it does not exist when the listen failed', error);
        }
      },
    };
  }

  confirmPeerIsCurrentUser(address: string): Promise<boolean> {
    try {
      const link = lstatSync(address);
      if (link.isSymbolicLink()) return Promise.resolve(false);
      const info = statSync(address);
      const mine = this.uid === undefined || info.uid === this.uid;
      return Promise.resolve(info.isSocket() && mine);
    } catch (error) {
      logExpected('posix-endpoint-security: confirm the endpoint', 'an endpoint that is not there cannot be confirmed', error);
      return Promise.resolve(false);
    }
  }
}
