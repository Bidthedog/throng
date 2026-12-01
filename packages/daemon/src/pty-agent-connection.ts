import type { Socket } from 'node:net';

/** The daemon that started an agent, as its pipe names it (`throng.ptyagent.<daemonPid>.<id>`). */
const PIPE_DAEMON = /throng\.ptyagent\.(\d+)\./;

export function daemonPidOfAgentPipe(pipeName: string): number | null {
  const pid = PIPE_DAEMON.exec(pipeName)?.[1];
  return pid === undefined ? null : Number(pid);
}

/**
 * A pipe name ending in this belongs to a terminal host started for an elevated component. Its access list lets in only
 * what runs with administrator rights, so a process of the same account at normal rights cannot reach it.
 */
export const ELEVATED_CLIENT_MARK = '-elev';

/**
 * Reads the launch secret: one line on the host's stdin, written by the starting component, which then closes it. Argv and the
 * environment are readable by every process of the account; a pipe only its two ends hold is not (082 FR-030). Resolves
 * `null` when nothing arrives (no stdin, a hand-started host) within `timeoutMs`.
 */
export function readLaunchSecret(stream: NodeJS.ReadableStream, timeoutMs = 2000): Promise<string | null> {
  return new Promise((resolve) => {
    let text = '';
    let done = false;
    const finish = (value: string | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onEnd);
      resolve(value);
    };
    const onData = (chunk: string | Buffer): void => {
      text += chunk.toString();
      const nl = text.indexOf('\n');
      if (nl >= 0) finish(text.slice(0, nl).trim() || null);
    };
    const onEnd = (): void => finish(text.trim() || null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref();
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onEnd);
  });
}

/** How long a connection may hold the agent's one place without proving it is the component that started it. */
export const HELLO_WINDOW_MS = 5000;

/**
 * Who the terminal host serves (082 FR-030): the one background component that started it, once. A second connection while
 * one is held is closed before anything is sent to it, a connection that does not open with the starting component's
 * `hello` is closed, and nothing — output, exits, process information — is sent until that `hello` has arrived.
 */
export class AgentClientGate {
  private held: Socket | null = null;

  constructor(
    /** The pid of the component that started this host, or `null` when it cannot be told (a hand-started host). */
    private readonly daemonPid: number | null,
    private readonly log: (message: string) => void,
    private readonly helloWindowMs = HELLO_WINDOW_MS,
    /** The secret handed to the host at launch, which only the starting component holds. `null`: a hand-started host. */
    private secret: string | null = null,
  ) {}

  /** Set once the launch secret has been read, before the host listens. */
  setSecret(secret: string | null): void {
    this.secret = secret;
  }

  /** The first step for a new connection: `true` when it may go on to say hello. */
  admit(connection: Socket): boolean {
    if (this.held !== null && !this.held.destroyed) {
      this.log('refused a second connection to the terminal host');
      connection.destroy();
      return false;
    }
    this.held = connection;
    connection.once('close', () => {
      if (this.held === connection) this.held = null;
    });
    const timer = setTimeout(() => {
      if (!this.proved.has(connection)) {
        this.log('closed a connection that did not say hello in time');
        connection.destroy();
      }
    }, this.helloWindowMs);
    timer.unref();
    connection.once('close', () => clearTimeout(timer));
    return true;
  }

  private readonly proved = new WeakSet<Socket>();

  /** Whether `message`, the first command on `connection`, is the starting component's hello. Closes the connection when it is not. */
  verifyHello(connection: Socket, message: unknown): boolean {
    const hello = message as { op?: unknown; daemonPid?: unknown; secret?: unknown } | null;
    const ok =
      hello?.op === 'hello' &&
      (this.daemonPid === null || hello.daemonPid === this.daemonPid) &&
      (this.secret === null || hello.secret === this.secret);
    if (ok) {
      this.proved.add(connection);
      return true;
    }
    this.log('closed a connection whose first command was not the starting component’s hello');
    connection.destroy();
    return false;
  }

  isProved(connection: Socket): boolean {
    return this.proved.has(connection);
  }
}
