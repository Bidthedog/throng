/**
 * 082 FR-008, FR-009, SC-004 — a directory report changes a panel's directory only from a flavour whose shell integration
 * emits it and is on, and only when it names an absolute path this machine can open.
 *
 * Layer: unit — pure acceptance rules.
 */
import { describe, expect, it } from 'vitest';
import { flavourAcceptsDirectoryReports, parseDirectoryReport } from '@throng/core';
import { acceptDirectoryReport } from '../../src/renderer/terminal/directory-report.js';

describe('which flavours a report can move', () => {
  it.each(['windows-powershell', 'pwsh', 'git-bash'])('%s with integration on', (id) => {
    expect(flavourAcceptsDirectoryReports(id, true)).toBe(true);
  });

  it.each(['windows-powershell', 'pwsh', 'git-bash'])('%s with integration off is not moved', (id) => {
    expect(flavourAcceptsDirectoryReports(id, false)).toBe(false);
  });

  it.each(['bash', 'zsh', 'cmd', 'fish', 'wsl-ubuntu', 'my-own'])('%s has no reporting integration, so output never moves it', (id) => {
    expect(flavourAcceptsDirectoryReports(id, true)).toBe(false);
  });
});

describe('what a report may name', () => {
  it.each(['/home/u/project', 'C:\\work\\app', 'C:/work/app', 'D:\\', '\\\\server\\share\\dir', '\\\\nas\\data'])('accepts %s', (p) => {
    expect(parseDirectoryReport(p)).toBe(p);
  });

  it.each(['relative/dir', '..', '.', 'dir', 'file:///etc', 'https://example.com/x', 'ftp://host/p', '\\\\', '//server/share', '', '   ', '/a\nb', '/a\u001b[0m', 'C:'])(
    'ignores %j',
    (p) => {
      expect(parseDirectoryReport(p)).toBeNull();
    },
  );

  it('trims surrounding space', () => {
    expect(parseDirectoryReport('  /tmp/x \n')).toBe('/tmp/x');
  });
});

describe('the OSC 9 handler decision', () => {
  const TOKEN = 'abc123';
  const ok = { flavourId: 'pwsh', shellIntegration: true, token: TOKEN };

  it('accepts the report of a flavour with integration on, carrying this terminal\u2019s token', () => {
    expect(acceptDirectoryReport(`9;${TOKEN};C:\\src`, ok)).toBe('C:\\src');
    expect(acceptDirectoryReport(`9;${TOKEN};/work/a;b`, ok)).toBe('/work/a;b');
  });

  it('ignores a report a program prints without the token, or with another one, or before the token is known (082 FR-008)', () => {
    expect(acceptDirectoryReport('9;C:\\src', ok)).toBeNull();
    expect(acceptDirectoryReport('9;wrong;C:\\src', ok)).toBeNull();
    expect(acceptDirectoryReport(`9;${TOKEN}C:\\src`, ok)).toBeNull();
    expect(acceptDirectoryReport(`9;${TOKEN};C:\\src`, { ...ok, token: undefined })).toBeNull();
    expect(acceptDirectoryReport('9;;C:\\src', { ...ok, token: '' })).toBeNull();
  });

  it('ignores a report printed by a program under a flavour that does not report', () => {
    expect(acceptDirectoryReport(`9;${TOKEN};/etc`, { ...ok, flavourId: 'bash' })).toBeNull();
    expect(acceptDirectoryReport(`9;${TOKEN};/etc`, { ...ok, shellIntegration: false })).toBeNull();
  });

  it('ignores a relative, other-scheme or malformed report', () => {
    expect(acceptDirectoryReport(`9;${TOKEN};sub/dir`, ok)).toBeNull();
    expect(acceptDirectoryReport(`9;${TOKEN};file:///etc`, ok)).toBeNull();
    expect(acceptDirectoryReport(`9;${TOKEN};`, ok)).toBeNull();
  });

  it('leaves a notification payload alone', () => {
    expect(acceptDirectoryReport('build done', ok)).toBe('not-ours');
  });
});

describe('the snippet and the token', () => {
  it('carries the placeholder, which the launch replaces with this terminal\u2019s token', async () => {
    const { BASH_PROMPT_COMMAND, BUILTIN_SHELL_INTEGRATION, DIRECTORY_REPORT_TOKEN_PLACEHOLDER, withDirectoryToken } = await import('@throng/core');
    expect(BASH_PROMPT_COMMAND).toContain(DIRECTORY_REPORT_TOKEN_PLACEHOLDER);
    expect(BUILTIN_SHELL_INTEGRATION.pwsh).toContain(DIRECTORY_REPORT_TOKEN_PLACEHOLDER);
    const made = withDirectoryToken(BASH_PROMPT_COMMAND, 'tok');
    expect(made).toContain(']9;9;tok;%s');
    expect(made).not.toContain(DIRECTORY_REPORT_TOKEN_PLACEHOLDER);
  });
});
