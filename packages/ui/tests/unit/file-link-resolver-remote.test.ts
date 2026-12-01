import { describe, expect, it, vi } from 'vitest';
import {
  SHIPPED_PREVIEW_PROVIDERS,
  type IFileSystem,
  type IHostLocality,
  type IPathForms,
  type IShellIntegration,
  type LinkResolutionRequest,
  type PreviewSettings,
} from '@throng/core';
import { FileLinkResolver, type FileLinkResolverDeps } from '../../src/main/file-link-resolver.js';

/**
 * 082 FR-005, FR-006, FR-007 — a link to another machine is decided before anything is read from disk: a follow answers
 * `needs-confirm` until the user confirmed, the link menu does no existence check for it, and the project's own host
 * and the terminal's directory host are not another machine.
 *
 * Layer: unit — `FileLinkResolver` over a file system that counts every call.
 */
const PATH_FORMS = {
  homeDirectory: () => 'C:\\Users\\someone',
  fromDriveForm: () => null,
  fromFileUrl: () => null,
  fromHomeForm: () => null,
  fromMountTable: () => null,
  qualifyRooted: (p: string) => p,
  fileUrlLocalPath: () => null,
} as unknown as IPathForms;

const PREVIEW: PreviewSettings = { updateDelayMs: 300, maxWaitMs: 1000, copyFormat: 'rich', syncScroll: true, providers: {} };

const LOCALITY: IHostLocality = {
  localIdentity: () => ({ hostNames: ['devbox'], addresses: ['192.168.1.20'], wslHosts: ['wsl$'] }),
  networkVolumes: () => ['Z:'],
};

function build(root: string | null) {
  const statCalls: string[] = [];
  const shellCalls: string[] = [];
  const fs = {
    stat: vi.fn(async (path: string) => {
      statCalls.push(path);
      return { kind: 'file' as const, isSymlink: false };
    }),
    realpath: async (p: string) => p,
  } as unknown as IFileSystem;
  const resolver = new FileLinkResolver({
    fs,
    pathForms: PATH_FORMS,
    executableRule: { platform: 'windows' },
    executableProbe: { probe: async () => null },
    hostLocality: LOCALITY,
    projectRootFor: () => root,
    previewRegistry: SHIPPED_PREVIEW_PROVIDERS,
    readPreviewSettings: () => PREVIEW,
  } as FileLinkResolverDeps);
  resolver.setShell({
    openFolder: async (p: string) => void shellCalls.push(`folder:${p}`),
    revealInFileManager: async (p: string) => void shellCalls.push(`reveal:${p}`),
    openWithDefaultProgram: async (p: string) => void shellCalls.push(`open:${p}`),
  } as unknown as IShellIntegration);
  return { resolver, statCalls, shellCalls };
}

const request = (text: string, extra: Partial<LinkResolutionRequest> = {}): LinkResolutionRequest => ({
  text,
  kind: 'detectedPath',
  panelId: 'p1',
  originProjectId: 'proj-1',
  ...extra,
});

describe('following a link to another machine (FR-005)', () => {
  it('asks to confirm before any file system call, naming the host and the full target', async () => {
    const { resolver, statCalls, shellCalls } = build('C:\\proj');
    await expect(resolver.follow(request('\\\\fileserver\\share\\a.txt'))).resolves.toEqual({
      kind: 'needs-confirm',
      host: 'fileserver',
      target: '\\\\fileserver\\share\\a.txt',
    });
    expect(statCalls).toEqual([]);
    expect(shellCalls).toEqual([]);
  });

  it('asks for a mapped drive too', async () => {
    const { resolver, statCalls } = build('C:\\proj');
    await expect(resolver.follow(request('Z:\\docs\\a.txt'))).resolves.toMatchObject({ kind: 'needs-confirm', host: 'Z:' });
    expect(statCalls).toEqual([]);
  });

  it('follows by the link’s own class rule once confirmed', async () => {
    const { resolver, statCalls, shellCalls } = build('C:\\proj');
    await expect(resolver.follow(request('\\\\fileserver\\share\\a.txt', { confirmed: true }))).resolves.toEqual({ kind: 'revealed' });
    expect(statCalls.length).toBeGreaterThan(0);
    expect(shellCalls).toEqual(['reveal:\\\\fileserver\\share\\a.txt']);
  });

  it('does not ask about this computer or a local path', async () => {
    const { resolver } = build('C:\\proj');
    for (const text of ['\\\\localhost\\c$\\a.txt', '\\\\devbox\\share\\a.txt', 'C:\\proj\\a.txt']) {
      await expect(resolver.follow(request(text)), text).resolves.not.toMatchObject({ kind: 'needs-confirm' });
    }
  });
});

describe('a network mount whose table is still being read (082 FR-005a, T292)', () => {
  it('waits for the first read of the table before answering, so a mount is never counted as this computer', async () => {
    let table: string[] = [];
    let release: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      release = () => {
        table = ['/Volumes/share'];
        resolve();
      };
    });
    const locality: IHostLocality = { ...LOCALITY, networkVolumes: () => table, ready: () => ready };
    const resolver = new FileLinkResolver({
      fs: { stat: vi.fn(async () => ({ kind: 'file' as const, isSymlink: false })), realpath: async (p: string) => p } as unknown as IFileSystem,
      pathForms: { ...PATH_FORMS, fromMountTable: () => null } as unknown as IPathForms,
      executableRule: { platform: 'macos' },
      executableProbe: { probe: async () => null },
      hostLocality: locality,
      projectRootFor: () => '/Users/me/proj',
      previewRegistry: SHIPPED_PREVIEW_PROVIDERS,
      readPreviewSettings: () => PREVIEW,
    } as unknown as FileLinkResolverDeps);
    const answer = resolver.follow(request('/Volumes/share/a.txt'));
    release();
    await expect(answer).resolves.toMatchObject({ kind: 'needs-confirm' });
  });
});

describe('the host of the project and of the terminal (FR-007)', () => {
  it('does not ask for a link on the machine that holds the project root', async () => {
    const { resolver } = build('\\\\fileserver\\share\\proj');
    await expect(resolver.follow(request('\\\\FILESERVER\\other\\a.txt'))).resolves.not.toMatchObject({ kind: 'needs-confirm' });
  });

  it('does not ask for a link on the project’s mapped drive', async () => {
    const { resolver } = build('Z:\\proj');
    await expect(resolver.follow(request('Z:\\elsewhere\\a.txt'))).resolves.not.toMatchObject({ kind: 'needs-confirm' });
  });

  it('does not ask for a link on the machine of the terminal’s directory', async () => {
    const { resolver } = build('C:\\proj');
    const outcome = await resolver.follow(request('\\\\fileserver\\share\\a.txt', { baseDirectory: '\\\\fileserver\\home\\me' }));
    expect(outcome).not.toMatchObject({ kind: 'needs-confirm' });
  });

  it('still asks for a different machine than the terminal’s', async () => {
    const { resolver } = build('C:\\proj');
    const outcome = await resolver.follow(request('\\\\other\\share\\a.txt', { baseDirectory: '\\\\fileserver\\home\\me' }));
    expect(outcome).toMatchObject({ kind: 'needs-confirm', host: 'other' });
  });
});

describe('the link menu for another machine (FR-006)', () => {
  it('does no existence check and answers as for a link not yet resolved', async () => {
    const { resolver, statCalls } = build('C:\\proj');
    const answer = await resolver.resolve(request('\\\\fileserver\\share\\run.exe'));
    expect(answer).toMatchObject({ ok: false, executableByExtension: true });
    expect(statCalls).toEqual([]);
  });

  it('checks a local link as before', async () => {
    const { resolver, statCalls } = build('C:\\proj');
    await resolver.resolve(request('C:\\proj\\a.txt'));
    expect(statCalls.length).toBeGreaterThan(0);
  });
});
