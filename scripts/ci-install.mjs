/**
 * `npm ci` for a CI runner, with a bound on each attempt (#824).
 *
 *   node scripts/ci-install.mjs [npm ci arguments…]
 *
 * On a hosted runner `npm ci` now and then installs everything, prints its summary and never exits, and the job waits
 * out its whole timeout before GitHub cancels it. This runs `npm ci` with its output passed straight through, and:
 *
 * - once npm has printed its summary (`added N packages` or `up to date`), the install is complete: a process still
 *   running EXIT_GRACE_MS later is stopped, and the step succeeds;
 * - an attempt that prints no summary within ATTEMPT_MS is stopped and tried again, up to ATTEMPTS times
 *   (`npm ci` removes node_modules itself, so a retry starts clean);
 * - npm's own failure is returned at once: a resolve or network error is not a stall, and retrying would hide it.
 *
 * Node builtins only: it runs before node_modules exists.
 */
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Three times the slowest install the last nightly took (103s, Windows unit). */
export const ATTEMPT_MS = 300_000;
/** How long npm may take to exit once it has printed its summary; it normally exits within a second. */
export const EXIT_GRACE_MS = 30_000;
export const ATTEMPTS = 3;

const SUMMARY = /\badded \d+ packages?\b|\bup to date\b/;

/**
 * One attempt. Resolves to `{ code }` when npm exits on its own, `{ stalled: 'after-install' }` when it outlived the grace
 * after its summary, or `{ stalled: 'before-install' }` when it printed no summary within the bound.
 */
function attempt(child, setTimer, clearTimer) {
  return new Promise((resolve) => {
    let settled = false;
    let tail = '';
    let timer;
    const settle = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimer(timer);
      resolve(outcome);
    };
    const stop = (stalled) => () => {
      settle({ stalled });
      child.kill();
    };
    timer = setTimer(stop('before-install'), ATTEMPT_MS);
    child.onOutput((text) => {
      if (settled || tail === null) return;
      // Keep a little of the previous chunk, so a summary split across two chunks still matches.
      const seen = tail + text;
      if (SUMMARY.test(seen)) {
        tail = null;
        clearTimer(timer);
        timer = setTimer(stop('after-install'), EXIT_GRACE_MS);
      } else {
        tail = seen.slice(-200);
      }
    });
    child.onExit((code) => settle({ code: code ?? 1 }));
  });
}

/**
 * Runs `npm ci <args>` through `start` until it succeeds, fails, or stalls ATTEMPTS times. Returns the exit code for the
 * step. `start(args)` returns `{ onOutput(cb), onExit(cb), kill() }`.
 */
export async function install({ args, start, log = console.error, setTimer = setTimeout, clearTimer = clearTimeout }) {
  for (let n = 1; n <= ATTEMPTS; n++) {
    const outcome = await attempt(start(args), setTimer, clearTimer);
    if (outcome.stalled === 'after-install') {
      log(`::warning::npm ci installed everything but had not exited ${EXIT_GRACE_MS / 1000}s later; stopped it (#824).`);
      return 0;
    }
    if (outcome.stalled === 'before-install') {
      log(`::warning::npm ci attempt ${n} of ${ATTEMPTS} printed no summary in ${ATTEMPT_MS / 1000}s; stopped it (#824).`);
      continue;
    }
    return outcome.code;
  }
  log(`::error::npm ci stalled on all ${ATTEMPTS} attempts (#824).`);
  return 1;
}

/** The real npm ci: output passed through, and the whole process tree stopped on kill. */
function startNpm(args) {
  const windows = process.platform === 'win32';
  const child = spawn('npm', ['ci', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    // On Windows npm is a .cmd, which needs a shell; elsewhere a group of its own, so kill reaches its children.
    shell: windows,
    detached: !windows,
  });
  return {
    onOutput(cb) {
      child.stdout.on('data', (chunk) => {
        process.stdout.write(chunk);
        cb(chunk.toString());
      });
      child.stderr.on('data', (chunk) => {
        process.stderr.write(chunk);
        cb(chunk.toString());
      });
    },
    // 'exit', not 'close': a grandchild still holding the pipes must not keep the step waiting.
    onExit(cb) {
      child.on('exit', (code) => cb(code));
    },
    kill() {
      if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // Already gone.
        }
      }
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // process.exit, not a return: a stopped npm's grandchildren may still hold the pipes open.
  install({ args: process.argv.slice(2), start: startNpm }).then((code) => process.exit(code));
}
