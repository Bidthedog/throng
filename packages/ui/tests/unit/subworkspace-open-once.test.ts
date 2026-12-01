import { describe, expect, it, vi } from 'vitest';
import { openSubWorkspace, type OpenableWindow, type OpenSubWorkspaceDeps } from '../../src/main/subworkspace-open.js';
import { WindowManager, type ManagedWindow } from '../../src/main/window-manager.js';

/**
 * 082 FR-124, FR-125 — a sub-workspace has at most one window however fast it is opened, and closing the main window
 * leaves none behind, including one still opening.
 *
 * Layer: unit — the decision path and the window registry, both free of Electron.
 */
class FakeWindow implements OpenableWindow, ManagedWindow {
  destroyed = false;
  closed = false;
  private readonly listeners = new Map<string, Array<() => void>>();
  isDestroyed(): boolean {
    return this.destroyed;
  }
  isMinimized(): boolean {
    return false;
  }
  restore(): void {}
  focus = vi.fn();
  moveTop(): void {}
  on(event: 'focus' | 'closed', listener: () => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
  close(): void {
    this.closed = true;
    this.destroyed = true;
    for (const l of this.listeners.get('closed') ?? []) l();
  }
}

function harness(loadMs = 0) {
  const manager = new WindowManager();
  const created: FakeWindow[] = [];
  const inFlight = new Map<string, Promise<unknown>>();
  const deps: OpenSubWorkspaceDeps<FakeWindow> = {
    getChild: (id) => manager.getChild(id) as FakeWindow | undefined,
    loadBounds: () => new Promise((resolve) => setTimeout(() => resolve(undefined), loadMs)),
    createWindow: () => {
      const win = new FakeWindow();
      created.push(win);
      return win;
    },
    registerChild: (id, win) => manager.registerChild(id, win),
    watchBounds: () => undefined,
    inFlight: inFlight as OpenSubWorkspaceDeps<FakeWindow>['inFlight'],
  };
  return { manager, created, deps };
}

describe('opening a sub-workspace more than once before its window appears', () => {
  it('gives one window for five opens made together', async () => {
    const { created, deps } = harness(20);

    const outcomes = await Promise.all([1, 2, 3, 4, 5].map(() => openSubWorkspace('sw-1', deps)));

    expect(created).toHaveLength(1);
    expect(outcomes.every((o) => o.kind === 'opened' || o.kind === 'focused')).toBe(true);
  });

  it('brings the one window forward for an open made while it is still opening', async () => {
    const { created, deps } = harness(20);

    const first = openSubWorkspace('sw-1', deps);
    const second = openSubWorkspace('sw-1', deps);
    await Promise.all([first, second]);

    expect(created).toHaveLength(1);
    expect(created[0]!.focus).toHaveBeenCalled();
  });

  it('opens a second window for a different sub-workspace', async () => {
    const { created, deps } = harness(5);
    await Promise.all([openSubWorkspace('sw-1', deps), openSubWorkspace('sw-2', deps)]);
    expect(created).toHaveLength(2);
  });

  it('can open again once the window it opened has closed', async () => {
    const { created, deps } = harness(0);
    await openSubWorkspace('sw-1', deps);
    created[0]!.close();

    const again = await openSubWorkspace('sw-1', deps);

    expect(again.kind).toBe('opened');
    expect(created).toHaveLength(2);
  });
});

describe('a new main window after the first closed (macOS activate)', () => {
  it('lets sub-workspace windows register again', () => {
    const manager = new WindowManager();
    const first = new FakeWindow();
    manager.registerMain(first);
    first.close();

    manager.registerMain(new FakeWindow());
    const child = new FakeWindow();
    manager.registerChild('sw-1', child);

    expect(child.closed).toBe(false);
    expect(manager.childCount()).toBe(1);
  });
});

describe('closing the main window', () => {
  it('closes a sub-workspace window that registers after the main window has closed', () => {
    const manager = new WindowManager();
    const main = new FakeWindow();
    manager.registerMain(main);
    main.close();

    const late = new FakeWindow();
    manager.registerChild('sw-1', late);

    expect(late.closed).toBe(true);
    expect(manager.childCount()).toBe(0);
  });

  it('closes every window that was open when it closed', () => {
    const manager = new WindowManager();
    const main = new FakeWindow();
    const a = new FakeWindow();
    const b = new FakeWindow();
    manager.registerMain(main);
    manager.registerChild('a', a);
    manager.registerChild('b', b);

    main.close();

    expect(a.closed && b.closed).toBe(true);
  });
});
