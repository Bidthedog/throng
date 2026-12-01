import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectService, type IUserContext } from '@throng/core';
import { DocumentStateRepository, ProjectRepository, openDatabase, runMigrations, type ThrongDatabase } from '@throng/persistence';
import { DocumentIpcService } from '../../src/document-service.js';
import type { RpcRouter } from '../../src/rpc-router.js';

/**
 * Pruning stored per-file document state removes a row only when the project's root can be reached and the row's
 * file is absent from it (082 FR-032, SC-015).
 *
 * Layer: integration — the rows are in a real database and the root is a real folder that can go away.
 */
const userContext: IUserContext = { currentUser: () => ({ userId: 'alice', userName: 'Alice' }) };

let dataDir: string;
let db: ThrongDatabase;
let root: string;
let projectId: string;
let handlers: Map<string, (params: unknown) => unknown>;

const call = (method: string, params: unknown): any => handlers.get(method)!(params);

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'throng-prune-'));
  db = openDatabase({ databasePath: join(dataDir, 'throng.db') });
  runMigrations(db);
  root = join(dataDir, 'proj');
  mkdirSync(root);
  const store = new ProjectRepository(db);
  const projects = new ProjectService({ store, userContext, newId: () => randomUUID(), now: () => new Date().toISOString() });
  handlers = new Map();
  new DocumentIpcService(new DocumentStateRepository(db), userContext, (owner, id) => store.getById(owner, id)?.rootFolder ?? null).register({
    register: (m: string, h: (params: unknown) => unknown) => handlers.set(m, h),
  } as unknown as RpcRouter);
  projectId = projects.create({ name: 'Proj', colour: '#6aa3ff', rootFolder: root }).id;
  writeFileSync(join(root, 'kept.rs'), 'fn main() {}');
  call('document.setState', { projectId, relPath: 'kept.rs', languageId: 'rust' });
  call('document.setState', { projectId, relPath: 'gone.rs', languageId: 'go' });
});
afterEach(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const rows = (): string[] =>
  ['kept.rs', 'gone.rs'].filter((relPath) => call('document.getState', { projectId, relPath }).state !== null);

describe('document.pruneMissing', () => {
  it('removes only the rows of files that are absent from a reachable root', () => {
    expect(call('document.pruneMissing', { projectId, rootReachable: true })).toEqual({ pruned: 1 });
    expect(rows()).toEqual(['kept.rs']);
  });

  it('removes nothing when the root is no longer there', () => {
    rmSync(root, { recursive: true });
    expect(call('document.pruneMissing', { projectId, rootReachable: true })).toEqual({ pruned: 0 });
    expect(rows()).toEqual(['kept.rs', 'gone.rs']);
  });

  it('removes nothing when the root is a folder with nothing in it, as an unmounted drive leaves', () => {
    rmSync(join(root, 'kept.rs'));
    expect(call('document.pruneMissing', { projectId, rootReachable: true })).toEqual({ pruned: 0 });
    expect(rows()).toEqual(['kept.rs', 'gone.rs']);
  });

  it('removes nothing when the caller did not list the root first', () => {
    expect(call('document.pruneMissing', { projectId })).toEqual({ pruned: 0 });
    expect(rows()).toEqual(['kept.rs', 'gone.rs']);
  });
});
