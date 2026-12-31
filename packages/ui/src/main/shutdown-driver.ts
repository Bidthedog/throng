import { logCaught, ShutdownRun, type ShutdownTaskSpec, type ShutdownView } from '@throng/core';

/** One shutdown step and the work it does. `run` may honour `signal`; a step that does not is simply abandoned. */
export interface ShutdownStep extends ShutdownTaskSpec {
  run(signal: AbortSignal): Promise<void>;
}

/** How long Cancel waits for the step in progress before abandoning it (FR-038). */
export const CANCEL_WAIT_MS = 5000;

/**
 * The longest any one step may hold the close (#933). The wait for a file being saved in place has no other limit; every
 * other step has a shorter one of its own, and reaches this only when that failed. The step is abandoned, and the steps
 * after it still run.
 */
export const STEP_LIMIT_MS = 20_000;

/**
 * Runs the steps of one shutdown in order and makes them cancellable (067 FR-037, FR-038). Publishes a view on every
 * change. Cancel is ignored once {@link pointOfNoReturn} has been called.
 */
export class ShutdownDriver {
  private cancelRequested = false;
  private pastNoReturn = false;
  private run_: ShutdownRun | null = null;
  private onCancel: (() => void) | null = null;

  constructor(
    private readonly publish: (view: ShutdownView) => void,
    private readonly now: () => number,
    private readonly cancelWaitMs: number = CANCEL_WAIT_MS,
    /** Records each step's start and end, so the log of a close that hung names the step it hung in. */
    private readonly log: (message: string) => void = () => {},
    private readonly stepLimitMs: number = STEP_LIMIT_MS,
  ) {}

  get cancelled(): boolean {
    return this.cancelRequested;
  }

  cancel(): void {
    if (this.pastNoReturn || this.cancelRequested) return;
    this.cancelRequested = true;
    if (this.run_) {
      this.run_.cancel();
      this.publish(this.run_.view());
    }
    this.onCancel?.();
  }

  pointOfNoReturn(): void {
    this.pastNoReturn = true;
  }

  async run(steps: readonly ShutdownStep[]): Promise<'completed' | 'cancelled'> {
    if (this.cancelRequested) return 'cancelled';
    const run = new ShutdownRun(steps, this.now);
    this.run_ = run;
    for (const [index, step] of steps.entries()) {
      if (this.cancelRequested) return 'cancelled';
      run.begin(index);
      this.publish(run.view());
      const started = this.now();
      this.log(`app-close: ${step.id} started`);
      const finished = await this.settle(step);
      this.log(`app-close: ${step.id} ${finished ? 'ended' : 'abandoned'} after ${this.now() - started} ms`);
      if (finished) run.finish(index);
      else run.abandon(index);
      this.publish(run.view());
    }
    return this.cancelRequested ? 'cancelled' : 'completed';
  }

  /** True when the step ended by itself, false when its limit, or Cancel's wait, ran out first. */
  private settle(step: ShutdownStep): Promise<boolean> {
    const controller = new AbortController();
    return new Promise<boolean>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const done = (finished: boolean): void => {
        // An abandoned step can still end, by when `onCancel` belongs to the step after it.
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(limit);
        this.onCancel = null;
        resolve(finished);
      };
      const abandon = (): void => {
        controller.abort();
        done(false);
      };
      const limit = setTimeout(abandon, this.stepLimitMs);
      const startWait = (): void => {
        timer = setTimeout(abandon, this.cancelWaitMs);
      };
      this.onCancel = startWait;
      if (this.cancelRequested) startWait();
      step.run(controller.signal).then(
        () => done(true),
        (error: unknown) => {
          logCaught(`shutdown: ${step.id}`, error);
          done(true);
        },
      );
    });
  }
}
