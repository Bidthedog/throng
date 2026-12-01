/**
 * What the Properties dialog holds on a window, and when it lets go (082 FR-128).
 *
 * A window that goes away cannot send its close, so each open registers one `destroyed` listener that stops the
 * dialog's calculation. A close the window DOES send must take that listener away too: left in place it stays for the
 * life of the window, one more for every open and close.
 */
export interface DestroyableSender {
  once(event: 'destroyed', listener: () => void): unknown;
  removeListener(event: 'destroyed', listener: () => void): unknown;
}

export class PropertiesListeners {
  private readonly held = new Map<string, { sender: DestroyableSender; onDestroyed: () => void }>();

  constructor(private readonly service: { close(requestId: string): void }) {}

  /** Stop `requestId`'s calculation if `sender` goes away before the dialog is closed. */
  track(sender: DestroyableSender, requestId: string): void {
    const onDestroyed = (): void => {
      this.held.delete(requestId);
      this.service.close(requestId);
    };
    this.held.set(requestId, { sender, onDestroyed });
    sender.once('destroyed', onDestroyed);
  }

  /** The dialog closed: stop its calculation and drop the listener held for it. */
  release(requestId: string): void {
    const entry = this.held.get(requestId);
    if (entry) {
      entry.sender.removeListener('destroyed', entry.onDestroyed);
      this.held.delete(requestId);
    }
    this.service.close(requestId);
  }
}
