import { describe, expect, it } from 'vitest';
import {
  SHIPPED_PREVIEW_PROVIDERS,
  WINDOWS_DEFAULT_COMMAND_EXTENSIONS,
  type ExecutableRule,
  type IExecutableProbe,
  type IFileSystem,
  type IPathForms,
  type IShellIntegration,
  type LinkResolutionRequest,
  type PreviewSettings,
} from '@throng/core';
import { FileLinkResolver, type FileLinkResolverDeps } from '../../src/main/file-link-resolver.js';

/**
 * 082 FR-001, FR-002, FR-004 — a followed link to an executable, or to an application bundle, reveals it selected in
 * the OS file manager and never opens it, whichever route the link came from.
 *
 * Layer: unit — `FileLinkResolver` over an in-memory file system, probe and shell; main's own decision is under test.
 */
const PATH_FORMS = {
  homeDirectory: () => '/home/someone',
  fromDriveForm: () => null,
  fromFileUrl: () => null,
  fromHomeForm: () => null,
  fromMountTable: () => null,
  qualifyRooted: (p: string) => p,
  fileUrlLocalPath: () => null,
} as unknown as IPathForms;

const PREVIEW: PreviewSettings = {
  updateDelayMs: 300,
  maxWaitMs: 1000,
  copyFormat: 'rich',
  syncScroll: true,
  providers: {},
};

const NONE = new Uint8Array(0);

function build(rule: ExecutableRule, disk: Record<string, { kind: 'file' | 'folder'; mode?: number }>, root: string | null = null) {
  const calls: string[] = [];
  const fs = {
    stat: async (path: string) => {
      const entry = disk[path];
      if (entry === undefined) throw new Error('ENOENT');
      return { kind: entry.kind, isSymlink: false };
    },
    realpath: async (path: string) => path,
  } as unknown as IFileSystem;
  const probe: IExecutableProbe = {
    probe: async (path) => {
      const entry = disk[path];
      return entry === undefined ? null : { isDirectory: entry.kind === 'folder', mode: entry.mode ?? 0o644, header: NONE };
    },
  };
  const resolver = new FileLinkResolver({
    fs,
    pathForms: PATH_FORMS,
    executableRule: rule,
    executableProbe: probe,
    hostLocality: { localIdentity: () => ({ hostNames: [], addresses: [], wslHosts: [] }), networkVolumes: () => [] },
    projectRootFor: () => root,
    previewRegistry: SHIPPED_PREVIEW_PROVIDERS,
    readPreviewSettings: () => PREVIEW,
  } as FileLinkResolverDeps);
  resolver.setShell({
    openFolder: async (p: string) => void calls.push(`folder:${p}`),
    revealInFileManager: async (p: string) => void calls.push(`reveal:${p}`),
    openWithDefaultProgram: async (p: string) => void calls.push(`open:${p}`),
  } as unknown as IShellIntegration);
  return { resolver, calls };
}

const request = (text: string, kind: LinkResolutionRequest['kind'] = 'detectedPath'): LinkResolutionRequest => ({
  text,
  kind,
  panelId: 'p1',
  baseDirectory: '/work',
  originProjectId: 'proj-1',
});

const MAC: ExecutableRule = { platform: 'macos' };
const LINUX: ExecutableRule = { platform: 'linux' };
const WINDOWS: ExecutableRule = { platform: 'windows', commandExtensions: WINDOWS_DEFAULT_COMMAND_EXTENSIONS };

describe('a followed link to an executable is revealed, not opened (FR-001, FR-002)', () => {
  it.each(['detectedPath', 'fileHyperlink'] as const)('reveals an executable outside the project, for a %s', async (kind) => {
    const { resolver, calls } = build(LINUX, { '/opt/tool': { kind: 'file', mode: 0o755 } });
    await expect(resolver.follow(request('/opt/tool', kind))).resolves.toEqual({ kind: 'revealed-not-run', path: '/opt/tool' });
    expect(calls).toEqual(['reveal:/opt/tool']);
  });

  it('reveals a Windows command file by its name', async () => {
    const { resolver, calls } = build(WINDOWS, { '/opt/setup.cmd': { kind: 'file' } });
    await expect(resolver.follow(request('/opt/setup.cmd'))).resolves.toEqual({ kind: 'revealed-not-run', path: '/opt/setup.cmd' });
    expect(calls).toEqual(['reveal:/opt/setup.cmd']);
  });

  it('still reveals an ordinary file outside the project as before, with no notice outcome', async () => {
    const { resolver, calls } = build(LINUX, { '/opt/notes.txt': { kind: 'file' } });
    await expect(resolver.follow(request('/opt/notes.txt'))).resolves.toEqual({ kind: 'revealed' });
    expect(calls).toEqual(['reveal:/opt/notes.txt']);
  });

  it('hands an executable inside the project to the renderer marked executable, and touches nothing', async () => {
    const { resolver, calls } = build(LINUX, { '/proj/run': { kind: 'file', mode: 0o755 } }, '/proj');
    const outcome = await resolver.follow(request('/proj/run'));
    expect(outcome).toMatchObject({ kind: 'openInThrong', link: { path: '/proj/run', executable: true } });
    expect(calls).toEqual([]);
  });
});

describe('a hand-off to the OS on an implicit route never runs an executable (FR-001, FR-002, T231)', () => {
  it('reveals it and answers notRun, so the preview-body link route shows the notice', async () => {
    const { resolver, calls } = build(LINUX, { '/proj/run': { kind: 'file', mode: 0o755 } }, '/proj');
    await expect(resolver.openWithDefaultProgram({ ...request('/proj/run'), route: 'implicit' })).resolves.toEqual({
      ok: false,
      reason: 'notRun',
      path: '/proj/run',
    });
    expect(calls).toEqual(['reveal:/proj/run']);
  });

  it('opens an ordinary file as before', async () => {
    const { resolver, calls } = build(LINUX, { '/proj/notes.txt': { kind: 'file' } }, '/proj');
    await expect(resolver.openWithDefaultProgram({ ...request('/proj/notes.txt'), route: 'implicit' })).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['open:/proj/notes.txt']);
  });

  it('leaves the explicit Open Program item to run what the user chose to run (FR-170)', async () => {
    const { resolver, calls } = build(LINUX, { '/proj/run': { kind: 'file', mode: 0o755 } }, '/proj');
    await expect(resolver.openWithDefaultProgram({ ...request('/proj/run'), route: 'explicit' })).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['open:/proj/run']);
  });
});

describe('an application bundle is revealed, never launched (FR-004)', () => {
  it('reveals a bundle selected in its parent, not as a folder', async () => {
    const { resolver, calls } = build(MAC, { '/Apps/Tool.app': { kind: 'folder', mode: 0o755 } });
    await expect(resolver.follow(request('/Apps/Tool.app'))).resolves.toEqual({ kind: 'revealed-not-run', path: '/Apps/Tool.app' });
    expect(calls).toEqual(['reveal:/Apps/Tool.app']);
  });

  it('reveals a bundle named with a trailing separator', async () => {
    const { resolver, calls } = build(MAC, { '/Apps/Tool.app': { kind: 'folder' } });
    await expect(resolver.follow(request('/Apps/Tool.app/'))).resolves.toEqual({ kind: 'revealed-not-run', path: '/Apps/Tool.app' });
    expect(calls).toEqual(['reveal:/Apps/Tool.app']);
  });

  it('answers not found for a missing location under a bundle, and opens nothing', async () => {
    const { resolver, calls } = build(MAC, { '/Apps/Tool.app': { kind: 'folder' } });
    await expect(resolver.follow(request('/Apps/Tool.app/Contents/gone.txt'))).resolves.toEqual({
      kind: 'notFound',
      path: '/Apps/Tool.app/Contents/gone.txt',
    });
    expect(calls).toEqual([]);
  });

  it('opens an ordinary folder as before', async () => {
    const { resolver, calls } = build(MAC, { '/Apps/Tools': { kind: 'folder' } });
    await expect(resolver.follow(request('/Apps/Tools'))).resolves.toEqual({ kind: 'revealed' });
    expect(calls).toEqual(['folder:/Apps/Tools']);
  });

  it('does not treat the suffix as a bundle outside macOS', async () => {
    const { resolver, calls } = build(LINUX, { '/Apps/Tool.app': { kind: 'folder' } });
    await expect(resolver.follow(request('/Apps/Tool.app'))).resolves.toEqual({ kind: 'revealed' });
    expect(calls).toEqual(['folder:/Apps/Tool.app']);
  });

  it('reveals a bundle for the explicit Open in OS Explorer item too', async () => {
    const { resolver, calls } = build(MAC, { '/Apps/Tool.app': { kind: 'folder' } });
    await expect(resolver.revealInFileManager(request('/Apps/Tool.app'))).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['reveal:/Apps/Tool.app']);
  });
});

describe('a trailing separator does not make a file a folder', () => {
  it.each(['detectedPath', 'fileHyperlink'] as const)(
    'reveals an executable named with a trailing separator instead of opening it, for a %s',
    async (kind) => {
      const { resolver, calls } = build(LINUX, { '/opt/tool': { kind: 'file', mode: 0o755 } });
      await expect(resolver.follow(request('/opt/tool/', kind))).resolves.toEqual({ kind: 'revealed-not-run', path: '/opt/tool' });
      expect(calls).toEqual(['reveal:/opt/tool']);
    },
  );

  it('hands an in-project file named with a trailing separator to the renderer, and touches nothing', async () => {
    const { resolver, calls } = build(LINUX, { '/proj/README.md': { kind: 'file' } }, '/proj');
    const outcome = await resolver.follow(request('/proj/README.md/'));
    expect(outcome).toMatchObject({ kind: 'openInThrong', link: { path: '/proj/README.md', kind: 'file' } });
    expect(calls).toEqual([]);
  });

  it('reveals the file, not opens it, for the explicit Open in OS Explorer item', async () => {
    const { resolver, calls } = build(LINUX, { '/opt/tool': { kind: 'file', mode: 0o755 } });
    await expect(resolver.revealInFileManager(request('/opt/tool/'))).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['reveal:/opt/tool']);
  });

  it('answers the Link menu with the file it is, not a folder', async () => {
    const { resolver } = build(LINUX, { '/opt/tool': { kind: 'file', mode: 0o755 } });
    await expect(resolver.resolve(request('/opt/tool/'))).resolves.toMatchObject({
      ok: true,
      link: { path: '/opt/tool', kind: 'file', executable: true },
    });
  });

  it('still opens a real folder named with a trailing separator', async () => {
    const { resolver, calls } = build(LINUX, { '/opt/tools': { kind: 'folder' } });
    await expect(resolver.follow(request('/opt/tools/'))).resolves.toEqual({ kind: 'revealed' });
    expect(calls).toEqual(['folder:/opt/tools']);
  });
});

describe('a location that is not there is reported, and no folder is opened in its place', () => {
  // On Linux and macOS a backslash is a name character, so the parent of the first one is `.`: the OS opened the home folder.
  it.each(['D:\\my notes\\x', 'D:/my notes/', '/opt/gone.txt', '/opt/gone/'])('%s: Ctrl+click answers notFound', async (text) => {
    const { resolver, calls } = build(LINUX, { '/opt': { kind: 'folder' } });
    const path = text.replace(/\/$/, '');
    await expect(resolver.follow(request(text, 'exactPath'))).resolves.toEqual({ kind: 'notFound', path });
    expect(calls).toEqual([]);
  });

  it.each(['D:\\my notes\\x', '/opt/gone.txt', '/opt/gone/'])('%s: Open in OS Explorer answers gone', async (text) => {
    const { resolver, calls } = build(LINUX, { '/opt': { kind: 'folder' } });
    await expect(resolver.revealInFileManager(request(text, 'exactPath'))).resolves.toEqual({ ok: false, reason: 'gone', path: text });
    expect(calls).toEqual([]);
  });
});
