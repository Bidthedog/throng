import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { PropertiesListeners } from '../../src/main/properties-listeners.js';

/**
 * 082 FR-128 — opening and closing Properties any number of times leaves nothing held for a closed dialog, and a
 * window that goes away while one is open still stops its calculation.
 *
 * Layer: unit — the bookkeeping between one window's `destroyed` event and the service, over a plain emitter.
 */
const sender = (): EventEmitter => new EventEmitter();

describe('the listeners Properties holds for a window', () => {
  it('holds none after twenty open and close cycles', () => {
    const service = { close: vi.fn() };
    const listeners = new PropertiesListeners(service);
    const window = sender();

    for (let i = 0; i < 20; i += 1) {
      listeners.track(window, `req-${i}`);
      listeners.release(`req-${i}`);
    }

    expect(window.listenerCount('destroyed')).toBe(0);
    expect(service.close).toHaveBeenCalledTimes(20);
  });

  it('stops a running calculation when the window goes away with the dialog open', () => {
    const service = { close: vi.fn() };
    const listeners = new PropertiesListeners(service);
    const window = sender();
    listeners.track(window, 'req-1');

    window.emit('destroyed');

    expect(service.close).toHaveBeenCalledWith('req-1');
    expect(window.listenerCount('destroyed')).toBe(0);
  });

  it('stops only the dialogs of the window that went away', () => {
    const service = { close: vi.fn() };
    const listeners = new PropertiesListeners(service);
    const a = sender();
    const b = sender();
    listeners.track(a, 'a-1');
    listeners.track(b, 'b-1');

    a.emit('destroyed');

    expect(service.close).toHaveBeenCalledTimes(1);
    expect(service.close).toHaveBeenCalledWith('a-1');
    expect(b.listenerCount('destroyed')).toBe(1);
  });

  it('closes an unknown request without holding anything', () => {
    const service = { close: vi.fn() };
    new PropertiesListeners(service).release('never-tracked');
    expect(service.close).toHaveBeenCalledWith('never-tracked');
  });
});
