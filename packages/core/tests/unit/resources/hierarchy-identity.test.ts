/**
 * 082 FR-039, SC-018 — the resource monitor places a process under a terminal panel only when it is the same process that
 * terminal started, not one that merely has the same process id; and while the roster is stale it attributes no process it
 * cannot confirm.
 *
 * Layer: unit — the pure hierarchy over generated readings.
 */
import { describe, expect, it } from 'vitest';
import {
  buildHierarchy,
  processKey,
  type HierarchyRoster,
  type Metrics,
  type ProcessReading,
  type ResourceNode,
} from '../../../src/resources/index.js';

const reading = (pid: number, ppid: number, imageName: string, startedAt: number): ProcessReading => ({
  pid,
  ppid,
  createTime: startedAt,
  imageName,
  cpuTime: 0,
  privateWorkingSet: 0,
  ioReadBytes: 0,
  ioWriteBytes: 0,
  startedAt,
});

const metrics = (readings: ProcessReading[]) =>
  new Map<string, Metrics>(readings.map((x) => [processKey(x.pid, x.createTime), { cpu: 0, memory: 1, gpu: 0, ioRead: 0, ioWrite: 0 }]));

const rosterWith = (terminal: Partial<HierarchyRoster['terminals'][number]>, stale = false): HierarchyRoster => ({
  daemonPid: 200,
  agentPid: null,
  collectorPid: null,
  terminals: [{ panelId: 'n1', projectId: 'p1', osPid: 300, conhostPid: null, attached: [], ...terminal }],
  locks: [],
  ui: [],
  ...(stale ? { daemonStaleSince: 1 } : {}),
});

function panelProcesses(readings: ProcessReading[], roster: HierarchyRoster): ResourceNode[] {
  const { root } = buildHierarchy({ readings, metrics: metrics(readings), roster, context: null, lineage: new Map() });
  const found: ResourceNode[] = [];
  const walk = (n: ResourceNode, underPanel: boolean): void => {
    if (underPanel && n.kind === 'process') found.push(n);
    for (const c of n.children) walk(c, underPanel || n.owner.panelId === 'n1');
  };
  walk(root, false);
  return found.filter((n) => n.owner.panelId === 'n1');
}

const shellOf = (nodes: ResourceNode[]) => nodes.find((n) => n.process?.pid === 300);

describe('a terminal’s shell', () => {
  it('is placed under its panel when the start time matches', () => {
    const nodes = panelProcesses([reading(300, 1, 'bash', 5_000)], rosterWith({ osStartedAt: 5_000 }));
    expect(shellOf(nodes)).toBeDefined();
  });

  it('is not placed under the panel when only the process id matches', () => {
    // The shell ended and the number was handed to an unrelated process started later.
    const nodes = panelProcesses([reading(300, 1, 'unrelated', 9_000)], rosterWith({ osStartedAt: 5_000 }));
    expect(shellOf(nodes)).toBeUndefined();
  });

  it('is placed from a fresh roster that holds no start time yet', () => {
    const nodes = panelProcesses([reading(300, 1, 'pwsh', 5_000)], rosterWith({}));
    expect(shellOf(nodes)).toBeDefined();
  });

  it('is not placed from a stale roster that holds no start time to confirm it', () => {
    const nodes = panelProcesses([reading(300, 1, 'pwsh', 5_000)], rosterWith({}, true));
    expect(shellOf(nodes)).toBeUndefined();
  });

  it('is placed from a stale roster when the start time confirms it', () => {
    const nodes = panelProcesses([reading(300, 1, 'pwsh', 5_000)], rosterWith({ osStartedAt: 5_000 }, true));
    expect(shellOf(nodes)).toBeDefined();
  });
});

describe('what hangs below the shell', () => {
  it('leaves out the children of an unconfirmed shell', () => {
    const readings = [reading(300, 1, 'unrelated', 9_000), reading(301, 300, 'child', 9_500)];
    const nodes = panelProcesses(readings, rosterWith({ osStartedAt: 5_000 }));
    expect(nodes.find((n) => n.process?.pid === 301)).toBeUndefined();
  });
});
