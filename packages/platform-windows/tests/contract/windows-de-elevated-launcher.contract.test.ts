import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import type { IExternalProgramResolver } from '@throng/core';
import { detectedPrograms } from '@throng/core/testing';
import { WindowsDeElevatedLauncher, WindowsProgramDetection } from '@throng/platform-windows';

/**
 * Issue #94 / 019 FR-015 — **why nobody has ever known why the de-elevated launch fails.**
 *
 * The launcher spawns a PowerShell shim that performs the shell-token
 * `CreateProcessWithTokenW` handoff. That shim is careful: `$ErrorActionPreference='Stop'`
 * and precise throws — `"CreateProcessWithTokenW failed: 1314"`, `"OpenProcessToken failed: …"`.
 * Every one of those messages goes into `/dev/null`, because the launch is spawned with
 * `stdio: 'ignore'` and `.unref()`ed, returning `void`. When the handoff fails, the daemon
 * learns nothing, the agent never connects, and the panel hangs with no prompt and no error.
 *
 * This pins the reporting seam: a shim that fails must be able to say WHY, while the launch
 * stays fire-and-forget in *lifetime* — only its **failure** becomes observable.
 *
 * NOTE ON THE FAKE SHIM: `launch` starts the powershell the user confirmed (082 FR-014),
 * so a resolver that confirms a temp tree's powershell.exe substitutes the shim through the
 * seam the production path already has. The real
 * shim's behaviour is elevation-dependent (`CreateProcessWithTokenW` needs a privilege a
 * medium session lacks), which is exactly the kind of environment-dependent proof this
 * feature exists to eliminate — so the shim is substituted, and its exit/stderr behaviour
 * is *verified in the test itself* rather than assumed.
 *
 * NOT COVERED HERE — "a zero exit reports nothing", and why it is stated rather than
 * silently absent: the launcher's argv is fixed (`-NoProfile -ExecutionPolicy Bypass
 * -EncodedCommand …`), so every substitutable exe REJECTS it and exits non-zero, while the
 * one program that accepts it — the real powershell running this script — exits 0 only when
 * elevated (`CreateProcessWithTokenW` needs a privilege a medium session does not hold).
 * A deterministic zero-exit shim therefore does not exist at this seam; the nearest honest
 * proof is the `@admin` de-elevation E2E, where a launch that SUCCEEDS must produce a
 * working prompt and no `[throng]` error text. `report` is guarded by a single
 * `if (code !== 0)`, which the first test exercises live.
 *
 * EXPECTED TO FAIL until FR-015 is implemented: `report` does not exist.
 */

const SHIM_ARGV = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'];

const dirs: string[] = [];

/** Build a `SystemRoot` tree whose powershell.exe is `realExe`, and return the root. */
function fakeSystemRoot(realExe: string): string {
  const root = mkdtempSync(join(tmpdir(), 'throng-shim-'));
  dirs.push(root);
  const dir = join(root, 'System32', 'WindowsPowerShell', 'v1.0');
  mkdirSync(dir, { recursive: true });
  copyFileSync(realExe, join(dir, 'powershell.exe'));
  return root;
}

/** A resolver that confirms the fake tree's powershell.exe as the user's PowerShell. */
function shimAt(root: string): IExternalProgramResolver {
  const path = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return {
    resolve: (id) => (id === 'powershell' ? { kind: 'ok', path } : { kind: 'notSet', id }),
    searchSkips: () => ({ launchDir: '', projectRoots: [] }),
  };
}

/** This machine's real PowerShell, confirmed. */
const REAL_PROGRAMS = detectedPrograms(new WindowsProgramDetection());

/**
 * The premise-check that keeps the "a zero exit reports nothing" case honest: run the fake
 * shim the same way the launcher does and report what it ACTUALLY did. A launcher that
 * reported nothing because the shim never ran would otherwise pass vacuously.
 */
function runShim(root: string): Promise<{ code: number | null; stderr: string }> {
  const exe = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    const child = spawn(exe, [...SHIM_ARGV, 'QQBCAEMA'], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('exit', (code) => resolve({ code, stderr }));
  });
}

/** Resolve as soon as `reasons` grows, else after `ms` — never a fixed sleep on the happy path. */
function waitForReport(reasons: string[], ms: number): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = setInterval(() => {
      if (reasons.length > 0 || Date.now() - started >= ms) {
        clearInterval(tick);
        resolve();
      }
    }, 50);
  });
}

const originalSystemRoot = process.env.SystemRoot;

afterEach(() => {
  if (originalSystemRoot === undefined) delete process.env.SystemRoot;
  else process.env.SystemRoot = originalSystemRoot;
  // Best-effort: the shim is fire-and-forget by design, so a still-exiting one can hold
  // its own image open (EPERM). `maxRetries` covers the window; a leftover temp dir is
  // not worth failing a passing assertion over.
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      /* the OS still holds the copied shim; the temp dir is reaped with the run dir */
    }
  }
});

/**
 * 045 Open item O2 (#394) — **can the UI MAIN process de-elevate, or must it ask the daemon?**
 *
 * FR-038 requires Open in OS Explorer and Open in OS Default Program not to start an application
 * with administrator rights when throng itself is running elevated. Both actions are performed in
 * UI main. The open question was whether the de-elevation mechanism is available there at all, or
 * whether it is something only the daemon can do — because if it is the daemon's, FR-038 has to be
 * delivered over an RPC and the design changes shape.
 *
 * A vitest process is an ordinary Node process, exactly as UI main is, and neither is the daemon.
 * So what this file can observe about availability HERE is what main would observe.
 *
 * The `@admin`-dependent half — that an elevated host really does produce a medium-integrity
 * child — is not asserted here: it belongs to the action it protects, and lives in
 * `packages/ui/tests/integration/link-de-elevated-open.integration.test.ts`.
 */
describe('045 O2 — de-elevation availability outside the daemon', () => {
  it('is available in an ordinary Node process, which is what UI main is', () => {
    // `isAvailable()` is a property of the PLATFORM, not of being the daemon: the mechanism is
    // `CreateProcessWithTokenW` with the interactive user's shell token, which any elevated
    // Windows process can ask for. Nothing about it is daemon-specific, so FR-038 does not have
    // to be handed over an RPC.
    expect(new WindowsDeElevatedLauncher().isAvailable()).toBe(process.platform === 'win32');
  });

  it('exposes `launch`, and not `IDeElevator.wrap` — they are different seams', () => {
    // Worth pinning, because the 045 contract text says "launch through `IDeElevator.wrap`".
    // `wrap` rewrites a spec that node-pty then spawns; it needs a spawner on the other side, and
    // a reveal has none. The seam that actually starts a de-elevated process is this one.
    const subject = new WindowsDeElevatedLauncher() as unknown as Record<string, unknown>;
    expect(typeof subject.launch).toBe('function');
    expect(subject.wrap).toBeUndefined();
  });
});

describe('WindowsDeElevatedLauncher — a failed de-elevated launch must be able to say why (FR-015)', () => {
  it('reports the shim\'s own stderr when the shim exits non-zero', async () => {
    // node.exe rejects the shim's argv ("bad option: -NoProfile") on stderr and exits
    // non-zero: a stand-in for the real shim's `CreateProcessWithTokenW failed: 1314`.
    const root = fakeSystemRoot(process.execPath);

    // Premise: this shim really does fail, and really does say so on stderr.
    const actual = await runShim(root);
    expect(actual.code, 'the fake shim must exit non-zero for this test to mean anything').not.toBe(0);
    expect(actual.stderr, 'the fake shim must write its reason to stderr').not.toBe('');

    process.env.SystemRoot = root;
    const reasons: string[] = [];
    new WindowsDeElevatedLauncher(shimAt(root)).launch('C:\\Windows\\System32\\cmd.exe', ['/c', 'exit'], (reason) => {
      reasons.push(reason);
    });

    await waitForReport(reasons, 10_000);

    expect(reasons.length, 'a shim that failed must report — today its message goes to /dev/null').toBe(1);
    expect(
      reasons[0],
      "the report must carry the shim's OWN message, not a generic 'launch failed'",
    ).toContain(actual.stderr.trim().split('\n')[0].trim());
  }, 20_000);

  it('reports the shim\'s own failure even when the target cannot be launched at all', async () => {
    // The REAL shim, no substitution — and elevation-independent, because a nonexistent
    // target makes the script throw in EVERY environment: non-elevated it dies at
    // `CreateProcessWithTokenW failed: 1314` (the privilege a medium session lacks — #94's
    // most likely cause), elevated it dies at the same call with "file not found", and on a
    // session with no shell it dies at "no shell window". Whichever it is, the shim knows,
    // and before FR-015 it had no way to say so.
    const reasons: string[] = [];
    new WindowsDeElevatedLauncher(REAL_PROGRAMS).launch('C:\\throng-does-not-exist\\nope.exe', [], (reason) => {
      reasons.push(reason);
    });

    // The shim compiles its C# member definition via Add-Type before it can fail, so this
    // is seconds, not milliseconds — resolved early the moment the reason lands.
    await waitForReport(reasons, 30_000);

    expect(reasons.length, 'a shim that threw must report — today its message goes to /dev/null').toBe(1);
    expect(
      reasons[0],
      "the report must carry the shim's OWN diagnosis (a win32 error), never a generic 'launch failed'",
    ).toMatch(/failed:|no shell window/i);
  }, 45_000);

  it('still returns void synchronously, without blocking or throwing', () => {
    /*
     * A stand-in SIZED LIKE THE THING IT IMPERSONATES.
     *
     * The other tests here use `process.execPath` because they need a shim that fails
     * INFORMATIVELY — they read its stderr. This one reads nothing: it only needs `launch` to
     * spawn something and return. So it should use whatever is most representative, and node.exe
     * is not: it is ~87MB, against the ~444KB `powershell.exe` it stands in for. **200 times the
     * binary production actually spawns**, copied and then cold-spawned inside the timed window.
     *
     * That, not the launcher, is what this assertion has been measuring since it was written. It
     * is why the ceiling went 2s, then 5s, then 8s, and why a machine with a slow disk produced
     * 5888ms, 8522ms and 7317ms on three consecutive runs — a ±20% spread straddling whatever
     * number was chosen. No ceiling survives that, and it cannot grow past the 10s the shim tests
     * budget without ceasing to mean anything.
     *
     * `where.exe` is ~64KB and, like every substitutable exe, rejects the launcher's fixed argv
     * and exits non-zero — the property the file's own header note relies on.
     *
     * Measured after the change: **153ms on the machine that produced 7317ms**, and 35ms on a
     * workstation. The ceiling below is left at 8s deliberately even though the margin is now ~52x:
     * it is a shim-detector, not a performance budget, and a launcher that started waiting on the
     * shim would take the ten to thirty seconds the tests above allow for one.
     *
     * Resolve it BEFORE overwriting SystemRoot below, or it resolves against the fake tree.
     */
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    const root = fakeSystemRoot(standIn);
    process.env.SystemRoot = root;

    // Warm the copy so the spawn below is not reading it back cold behind its own write-back.
    // Near-free now that the file is kilobytes rather than tens of megabytes; it was retained
    // rather than removed so this change alters ONE variable, the thing being copied.
    readFileSync(join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));

    const started = Date.now();
    // No `report` at all: the parameter is optional and the old 2-arg call still works.
    const returned = new WindowsDeElevatedLauncher(shimAt(root)).launch('C:\\Windows\\System32\\cmd.exe', ['/c', 'exit']);
    expect(returned, 'launch must still return void').toBeUndefined();
    /*
     * The ceiling discriminates against WAITING ON THE SHIM, and nothing finer.
     *
     * A shim run is seconds — the tests above allow 10s and 30s, because PowerShell compiles the
     * C# member definition via Add-Type before it can even fail. So the budget has to sit under
     * that to prove anything at all, and THAT is what caps it: this number cannot simply keep
     * rising to meet the slowest disk it meets, because at 10s it stops distinguishing a launcher
     * that returned from one that waited, and the test still passes while proving nothing.
     *
     * Its history is the argument for the warm-read above rather than for a bigger number here.
     * It was 2s and failed 2 runs in 5 (2056 / 2307 / 2541ms). It became 5s, under a commit titled
     * "stop timing the disk" which did not — it widened the tolerance. Then a machine with a slow
     * disk measured 5888ms and the same failure came back, this time on a runner where it is a
     * permanent red rather than an occasional flake.
     *
     * 8s: above the 5888ms observed with a cold read, and below the 10s the shim tests allow. With
     * the disk no longer inside the window the real measurement should be far under this, so a
     * future failure here means the launcher started waiting on something — which is the only
     * thing this assertion was ever supposed to catch.
     */
    const elapsedMs = Date.now() - started;

    // Reported on EVERY run, not only on failure. This assertion has now been resized three times
    // (2s, 5s, 8s) and every resize was argued from a mechanism rather than from a distribution,
    // because the only number anyone ever saw was the one that broke. A ceiling picked from a
    // single failing sample is a guess with a decimal point on it.
    console.log(`[de-elevated-launch] returned in ${elapsedMs}ms (ceiling 8000ms)`);

    expect(elapsedMs, 'launch must not wait on the shim').toBeLessThan(8_000);
  });
});
