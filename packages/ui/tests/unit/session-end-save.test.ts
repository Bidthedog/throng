/**
 * 082 FR-111 and FR-112 — when the operating system ends the session, throng saves the window's geometry and
 * then the workspace, without asking, on each platform's own route.
 *
 * Layer: unit — the routing decision over fake event sources; the real events need a shutting-down OS.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { wireSessionEnd } from '../../src/main/session-end.js';

function setup(os: 'windows' | 'linux' | 'macos') {
  const window = new EventEmitter();
  const powerMonitor = new EventEmitter();
  const calls: string[] = [];
  wireSessionEnd({
    os,
    window,
    powerMonitor,
    saveGeometry: () => calls.push('geometry'),
    saveOnQuit: () => calls.push('save'),
  });
  return { window, powerMonitor, calls };
}

describe('session end', () => {
  it('saves the geometry first and then the workspace when Windows ends the session', () => {
    const { window, calls } = setup('windows');
    window.emit('query-session-end');
    expect(calls).toEqual(['geometry', 'save']);
  });

  it('does the same from the session-end event when no query came first', () => {
    const { window, calls } = setup('windows');
    window.emit('session-end');
    expect(calls).toEqual(['geometry', 'save']);
  });

  it('saves once when both Windows events arrive', () => {
    const { window, calls } = setup('windows');
    window.emit('query-session-end');
    window.emit('session-end');
    expect(calls).toEqual(['geometry', 'save']);
  });

  it.each(['linux', 'macos'] as const)('saves the geometry and the workspace on a %s shutdown', (os) => {
    const { powerMonitor, calls } = setup(os);
    powerMonitor.emit('shutdown');
    expect(calls).toEqual(['geometry', 'save']);
  });

  it('never holds the session back: it neither cancels the event nor asks anything (FR-112)', () => {
    const window = new EventEmitter();
    const asked: string[] = [];
    wireSessionEnd({
      os: 'windows',
      window,
      powerMonitor: new EventEmitter(),
      saveGeometry: () => undefined,
      saveOnQuit: () => undefined,
    });
    const event = { preventDefault: () => asked.push('prevented') };

    window.emit('query-session-end', event);
    window.emit('session-end', event);

    expect(asked).toEqual([]);
  });

  it('says the session is ending from the first event on, so a quit that follows is not held or asked about', () => {
    const window = new EventEmitter();
    const powerMonitor = new EventEmitter();
    const session = wireSessionEnd({ os: 'macos', window, powerMonitor, saveGeometry: () => undefined, saveOnQuit: () => undefined });
    expect(session.ending()).toBe(false);

    powerMonitor.emit('shutdown');

    expect(session.ending()).toBe(true);
  });

  it('listens only on the route its platform has', () => {
    const win = setup('windows');
    win.powerMonitor.emit('shutdown');
    expect(win.calls).toEqual([]);

    const lin = setup('linux');
    lin.window.emit('session-end');
    expect(lin.calls).toEqual([]);
  });
});
