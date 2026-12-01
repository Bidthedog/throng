import type { ExternalProgram, ProgramDetection } from '../config/external-programs.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ProgramDetection contract violation: ${message}`);
}

export interface ProgramDetectionHarness {
  /** A subject whose search path is exactly `searchPath` (absolute and relative entries, joined as the OS joins them). */
  make(searchPath: readonly string[]): ProgramDetection;
  /** The file name a program of this name has on this platform (`probe` is `probe.exe` on Windows). */
  readonly fileNameOf: (name: string) => string;
  /** A new empty folder. */
  createDir(): string;
  /**
   * Creates a file that would record that it ran, if anything ran it, and returns its absolute path.
   * `wasRun` reports whether it did.
   */
  createProgram(dir: string, fileName: string): string;
  wasRun(programPath: string): boolean;
}

const entry = (candidates: readonly string[]): ExternalProgram => ({
  id: 'probe',
  platforms: ['win32', 'linux', 'darwin'],
  group: 'system',
  purpose: 'probe',
  withoutIt: 'probe',
  candidates,
  searchName: 'throngprobe',
});

/**
 * Reusable contract for any `ProgramDetection` (082 FR-014a, contracts/platform-seams.md): where a program is looked
 * for, and that looking never runs it. Throws on the first violation.
 */
export function runProgramDetectionContract(h: ProgramDetectionHarness): Promise<void> {
  const name = h.fileNameOf('throngprobe');
  const nothing = { launchDir: h.createDir(), projectRoots: [] as string[] };

  // An absolute search-path entry is searched, and the program found is not run.
  const bin = h.createDir();
  const found = h.createProgram(bin, name);
  assert(h.make([bin]).detect(entry([]), nothing) === found, 'an absolute search-path entry must be searched');
  assert(!h.wasRun(found), 'detection must never run a program');

  // A system candidate comes before the search path.
  const system = h.createDir();
  const systemProgram = h.createProgram(system, 'candidate-' + name);
  assert(h.make([bin]).detect(entry([systemProgram]), nothing) === systemProgram, 'a system candidate must come first');

  // A relative entry is never searched.
  const cwdHolder = h.createDir();
  h.createProgram(cwdHolder, name);
  for (const relative of ['.', '', 'bin', './bin', '..']) {
    assert(h.make([relative]).detect(entry([]), nothing) === null, `a relative entry ${JSON.stringify(relative)} must be skipped`);
  }

  // The launch folder and every project root, and anything under one, are skipped even when absolute.
  const launch = h.createDir();
  h.createProgram(launch, name);
  assert(h.make([launch]).detect(entry([]), { launchDir: launch, projectRoots: [] }) === null, 'the launch folder must be skipped');
  const project = h.createDir();
  h.createProgram(project, name);
  assert(h.make([project]).detect(entry([]), { launchDir: nothing.launchDir, projectRoots: [project] }) === null, 'a project root must be skipped');
  const parent = h.createDir();
  const child = h.createDir();
  h.createProgram(child, name);
  assert(h.make([child]).detect(entry([]), { launchDir: nothing.launchDir, projectRoots: [child] }) === null, 'a project folder must be skipped');
  assert(h.make([parent, bin]).detect(entry([]), nothing) === found, 'a folder without the program must not stop the search');

  // A candidate under a skipped folder is skipped too.
  assert(h.make([]).detect(entry([h.createProgram(project, 'candidate-' + name)]), { launchDir: nothing.launchDir, projectRoots: [project] }) === null, 'a candidate under a project root must be skipped');

  // Nothing found is null, and a candidate that does not exist is not returned.
  assert(h.make([]).detect(entry([]), nothing) === null, 'nothing found must be null');
  assert(h.make([]).detect(entry([bin + '/does-not-exist']), nothing) === null, 'a missing candidate must not be returned');

  // The non-blocking search answers exactly as the blocking one does (Constitution XII), and runs nothing either.
  return (async () => {
    const same = async (searchPath: readonly string[], e: ExternalProgram, skip: { launchDir: string; projectRoots: string[] }, why: string): Promise<void> => {
      const subject = h.make(searchPath);
      assert(subject.detectAsync !== undefined, 'a detection must offer the non-blocking search');
      assert((await subject.detectAsync(e, skip)) === subject.detect(e, skip), why);
    };
    await same([bin], entry([]), nothing, 'the non-blocking search must find what the blocking one finds');
    await same([bin], entry([systemProgram]), nothing, 'the non-blocking search must put a system candidate first');
    await same(['.', 'bin'], entry([]), nothing, 'the non-blocking search must skip relative entries');
    await same([launch], entry([]), { launchDir: launch, projectRoots: [] }, 'the non-blocking search must skip the launch folder');
    await same([project], entry([]), { launchDir: nothing.launchDir, projectRoots: [project] }, 'the non-blocking search must skip a project root');
    await same([], entry([bin + '/does-not-exist']), nothing, 'the non-blocking search must not return a missing candidate');
    assert(!h.wasRun(found), 'the non-blocking search must never run a program');
  })();
}
