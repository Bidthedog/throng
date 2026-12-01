import { normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppSettings, IFileSystem } from '@throng/core';
import { EditorService } from '../../src/main/editor-service.js';

/**
 * Opening an entry that is not a regular file refuses it as a file throng cannot open as text, without reading it
 * (082 FR-098).
 *
 * Layer: unit — the decision is made from what `stat` says, before any read; a fake file system records the reads.
 */
function service(stat: { kind: 'file' | 'folder'; isSymlink: boolean; special?: boolean }) {
  const reads: string[] = [];
  const fs = {
    exists: () => Promise.resolve(true),
    realpath: (p: string) => Promise.resolve(p),
    stat: () => Promise.resolve(stat),
    size: () => Promise.resolve(0),
    readBytes: (p: string) => {
      reads.push(p);
      return Promise.resolve(new TextEncoder().encode('text'));
    },
  } as unknown as IFileSystem;
  const settings = () => ({ editor: { maxOpenFileBytes: 1_000_000, fallbackEncoding: 'windows-1252' } }) as unknown as AppSettings;
  return { svc: new EditorService(fs, settings), reads };
}

const request = { absPath: '/proj/entry', ownerRoot: '/proj', ownerKind: 'project' as const, allProjectRoots: ['/proj'] };

describe('EditorService.load of an entry that is not a regular file', () => {
  it('refuses it as not text and never reads it', async () => {
    const { svc, reads } = service({ kind: 'file', isSymlink: false, special: true });
    const res = await svc.load(request);
    expect(res).toMatchObject({ ok: false, reason: 'binary' });
    expect(reads).toEqual([]);
  });

  it('still opens a regular file', async () => {
    const { svc, reads } = service({ kind: 'file', isSymlink: false });
    expect(await svc.load(request)).toMatchObject({ ok: true, text: 'text' });
    expect(reads).toEqual([normalize('/proj/entry')]); // the service reads the path in this OS's form
  });
});
