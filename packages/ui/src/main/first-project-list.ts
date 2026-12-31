/** How long a caller waits for the list. The background component has been started by then, so it normally answers at once. */
const LIMIT_MS = 5000;

/**
 * Whether main has been given the list of projects yet. The search for programs leaves every project folder out, so it
 * waits for the list; one that is late, as when the background component did not start, is not waited on for ever.
 */
export class FirstProjectList {
  private known = false;
  private gaveUp = false;
  /** The project folders last listed. */
  private roots = '';
  private arrived: () => void = () => undefined;
  private readonly settled: Promise<void>;

  constructor(limitMs = LIMIT_MS) {
    this.settled = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.gaveUp = true;
        resolve();
      }, limitMs);
      this.arrived = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  isKnown(): boolean {
    return this.known;
  }

  /** Resolves when the list is there, or when the wait for it is over. */
  wait(): Promise<void> {
    return this.settled;
  }

  /**
   * Main has a list, of the projects in `roots`. True when the windows were told about the programs without it: they gave
   * up waiting for the first one, or this one has other folders than the last.
   */
  given(roots: readonly string[]): boolean {
    const now = JSON.stringify([...roots].sort());
    const changed = now !== this.roots;
    this.roots = now;
    if (this.known) return changed;
    this.known = true;
    this.arrived();
    return this.gaveUp;
  }
}
