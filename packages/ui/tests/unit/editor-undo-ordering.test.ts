/**
 * 082 FR-104 and FR-105 — Undo and Redo act on the newest change the user made, including keystrokes still on
 * their way to the authority, and leave every view equal to the document.
 *
 * Layer: unit — a real authority and real replicas over a wire whose delivery the test controls; the ordering
 * is a property of the two halves together and needs no host.
 */
import { describe, expect, it } from 'vitest';
import { ChangeSet, Text } from '@codemirror/state';
import type { CanonicalChangeMsg, DispatchChangeMsg } from '@throng/core';
import { DocumentAuthority } from '../../src/main/document-authority.js';
import { DocumentReplica } from '../../src/renderer/editor/document-replica.js';
import { clampSelectionJson } from '../../src/renderer/editor/selection-clamp.js';

class View {
  private text: Text;
  readonly replica: DocumentReplica;
  constructor(
    readonly id: string,
    documentId: string,
    initial: string,
    send: (msg: DispatchChangeMsg) => void,
  ) {
    this.text = Text.of(initial.split('\n'));
    this.replica = new DocumentReplica(documentId, id, send);
  }
  type(from: number, insert: string): void {
    const changes = ChangeSet.of({ from, insert }, this.text.length);
    this.text = changes.apply(this.text);
    this.replica.record(changes, null, 'type');
  }
  deliver(msg: CanonicalChangeMsg): void {
    const apply = this.replica.receive(msg);
    if (apply) this.text = apply.changes.apply(this.text);
  }
  get content(): string {
    return this.text.toString();
  }
}

/** Authority replies are held until the test releases them one at a time. */
class SlowWire {
  readonly authority: DocumentAuthority;
  readonly view: View;
  private readonly outbound: DispatchChangeMsg[] = [];
  private readonly replies: CanonicalChangeMsg[] = [];
  constructor(initial: string) {
    this.authority = new DocumentAuthority('doc', initial);
    this.view = new View('view-a', 'doc', initial, (msg) => this.outbound.push(msg));
  }
  /** The authority receives the next request; its reply is queued, not yet delivered. */
  receiveOne(): void {
    const msg = this.outbound.shift();
    if (!msg) return;
    const canonical = this.authority.dispatch(msg);
    if (canonical) this.replies.push(canonical);
  }
  replyOne(): void {
    const reply = this.replies.shift();
    if (reply) this.view.deliver(reply);
  }
  /** The authority's step, as main performs it, then delivered. */
  step(kind: 'undo' | 'redo'): void {
    const msg = kind === 'undo' ? this.authority.undo('view-a') : this.authority.redo('view-a');
    if (msg) this.view.deliver(msg);
  }
  settleAll(): void {
    while (this.outbound.length > 0 || this.replies.length > 0) {
      this.receiveOne();
      this.replyOne();
    }
  }
}

describe('Undo straight after typing', () => {
  it('reverts the typing that was still on its way, and Redo restores it', async () => {
    const wire = new SlowWire('hello');
    wire.view.type(5, '!'); // in flight: the authority has not seen it
    wire.view.type(6, '?'); // buffered behind it

    const undone = wire.view.replica.whenSettled(() => wire.step('undo'));
    // The authority catches up, one slow reply at a time.
    wire.receiveOne();
    wire.replyOne();
    wire.receiveOne();
    wire.replyOne();
    await undone;

    expect(wire.authority.text).toBe('hello');
    expect(wire.view.content).toBe(wire.authority.text);

    await wire.view.replica.whenSettled(() => wire.step('redo'));
    expect(wire.authority.text).toBe('hello!?');
    expect(wire.view.content).toBe(wire.authority.text);
  });

  it('runs two quick Undo presses in the order they were pressed', async () => {
    const wire = new SlowWire('a');
    wire.view.type(1, 'b');
    wire.settleAll();
    wire.view.type(2, 'c');

    const first = wire.view.replica.whenSettled(() => wire.step('undo'));
    const second = wire.view.replica.whenSettled(() => wire.step('undo'));
    wire.settleAll();
    await Promise.all([first, second]);

    expect(wire.authority.text).toBe('a');
    expect(wire.view.content).toBe('a');
  });
});

describe('the selection an Undo restores', () => {
  it('stays inside the document', () => {
    const json = { ranges: [{ anchor: 40, head: 90 }], main: 0 };
    expect(clampSelectionJson(json, 12)).toEqual({ ranges: [{ anchor: 12, head: 12 }], main: 0 });
  });

  it('is left alone when it already fits', () => {
    const json = { ranges: [{ anchor: 1, head: 3 }], main: 0 };
    expect(clampSelectionJson(json, 12)).toEqual(json);
  });
});
