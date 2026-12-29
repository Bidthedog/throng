/**
 * Collapsing and expanding a category at once, and saving it afterwards (#924).
 *
 * The state the user last gave a category is held over the last list read until a save of it has finished. One save per
 * category is out at a time and it always carries the latest state, so quick toggles end as the user left them whatever
 * order the daemon answers in.
 */

import { logExpected } from '@throng/core';

interface Toggle {
  /** What the user last asked for. */
  wanted: boolean;
  /** Told how the last save went. */
  waiting: ((saved: boolean) => void)[];
}

interface Saved {
  minimised: boolean;
  /** Counts saves and reads together, so a read can tell whether it began before this save finished. */
  at: number;
}

export interface CategoryTogglesOptions {
  save: (id: string, minimised: boolean) => Promise<unknown>;
  /** What {@link CategoryToggles.shown} answers has changed. */
  changed: () => void;
  saved: (id: string, minimised: boolean) => void;
  /** The last state asked for could not be saved, and is given up. */
  failed: (id: string, error: unknown) => void;
}

type WithMinimised = { readonly id: string; readonly minimised: boolean };

export class CategoryToggles {
  private readonly toggles = new Map<string, Toggle>();
  private readonly lastSaved = new Map<string, Saved>();
  private clock = 0;

  constructor(private readonly options: CategoryTogglesOptions) {}

  /** Show `minimised` now and save it. Resolves true once the last state asked for is saved, false if that failed. */
  set(id: string, minimised: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      const under = this.toggles.get(id);
      if (under) {
        under.wanted = minimised;
        under.waiting.push(resolve);
      } else {
        const toggle: Toggle = { wanted: minimised, waiting: [resolve] };
        this.toggles.set(id, toggle);
        void this.saveUntilSettled(id, toggle);
      }
      this.options.changed();
    });
  }

  /** Call as a read of the list begins, and hand the answer to {@link correct} with its result. */
  beginRead(): number {
    this.clock += 1;
    return this.clock;
  }

  /** `categories` as read, with any state saved since the read began put right: the read may have come before it. */
  correct<T extends WithMinimised>(categories: readonly T[], readAt: number): T[] {
    return categories.map((c) => {
      const saved = this.lastSaved.get(c.id);
      return saved && saved.at > readAt && saved.minimised !== c.minimised ? { ...c, minimised: saved.minimised } : c;
    });
  }

  /** `categories` as the user has left them, unsaved toggles included. The same array when there are none to show. */
  shown<T extends WithMinimised>(categories: T[]): T[] {
    const differs = (c: T): boolean => (this.toggles.get(c.id)?.wanted ?? c.minimised) !== c.minimised;
    return categories.some(differs) ? categories.map((c) => (differs(c) ? { ...c, minimised: !c.minimised } : c)) : categories;
  }

  private async saveUntilSettled(id: string, toggle: Toggle): Promise<void> {
    for (;;) {
      const minimised = toggle.wanted;
      let error: unknown;
      let saved = false;
      try {
        await this.options.save(id, minimised);
        saved = true;
      } catch (e) {
        logExpected('category-toggles: save a toggle', 'raised as a notice by `failed`, unless a newer toggle is about to be saved in its place', e);
        error = e;
      }
      if (saved) {
        this.clock += 1;
        this.lastSaved.set(id, { minimised, at: this.clock });
        // Each one, a newer toggle waiting or not: if that one fails, this is what the category goes back to.
        this.options.saved(id, minimised);
      }
      if (toggle.wanted !== minimised) continue;
      this.toggles.delete(id);
      if (!saved) this.options.failed(id, error);
      this.options.changed();
      for (const settle of toggle.waiting) settle(saved);
      return;
    }
  }
}
