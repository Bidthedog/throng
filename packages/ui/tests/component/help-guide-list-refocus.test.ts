// @vitest-environment-options { "url": "throng-help://app/guide/layout/" }
/**
 * 083 manual test — Enter on an entry in the Help window's guide page list loads that page, and the page started with
 * nothing focused, so Tab began again from the top. A page loaded from the list puts the keyboard back on its own
 * entry. Layer: component — the shipped script in a document; the half that asks for it on Enter is in
 * `help-guide-keys.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(resolve(__dirname, '../../../../site/assets/site.js'), 'utf8');

const PAGE =
  '<nav class="guide-nav" aria-label="Guide"><ul><li><a href="/guide/" id="g1">Start</a></li>' +
  '<li><a href="/guide/layout/" id="g2" aria-current="page">Layout</a></li></ul></nav>' +
  '<p>Some text</p><a href="/guide/b/" id="b">B</a>';

function load(): void {
  document.body.innerHTML = PAGE;
  new Function(SCRIPT)();
}

afterEach(() => {
  window.name = '';
});

describe('a guide page loaded from the page list', () => {
  it('focuses its own entry, once', () => {
    window.name = 'throng-help:list-focus';
    load();
    expect(document.activeElement).toBe(document.getElementById('g2'));
    expect(window.name).toBe('');
  });

  it('leaves focus alone when it was not opened from the list', () => {
    load();
    expect(document.activeElement).not.toBe(document.getElementById('g2'));
  });
});
