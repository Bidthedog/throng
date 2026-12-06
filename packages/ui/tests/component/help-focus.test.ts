/**
 * 082 FR-164 — what F1 reads from the focused element and the active pane, before core's resolver picks a section.
 *
 * Layer: component — a hand-built DOM stands in for the panel boxes, a preview's provider mark, a framed picture and a
 * Mermaid frame; the dispatcher's own wiring is `window-help-key.test.ts`'s.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { helpFocusOf, PREVIEW_PROVIDER_ATTR } from '../../src/renderer/help/help-focus.js';
import { DIAGRAM_FILLS_PANEL_ATTR, DIAGRAM_ZOOM_KEY_ATTR } from '../../src/renderer/preview/diagram/diagram-zoom.js';

const kinds: Record<string, string | undefined> = { blank: undefined, ed: 'editor', pv: 'preview', md: 'preview' };
const kindOf = (id: string): string | undefined => kinds[id];

function mount(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}

afterEach(() => {
  document.body.innerHTML = '';
});

const ask = (from: Element | null, over: Partial<Parameters<typeof helpFocusOf>[0]> = {}) =>
  helpFocusOf({ from, activePane: 'workspace', activePanelId: undefined, kindOf, ...over });

describe('what holds focus (FR-164)', () => {
  it('each side-pane panel reports its own identity, whatever panel is active (FR-173)', () => {
    mount('<div id="x" tabindex="0"></div>');
    const of = (activePane: 'files' | 'projects' | 'subworkspaces' | 'notifications') =>
      ask(document.getElementById('x'), { activePane, activePanelId: 'ed' });
    expect(of('files')).toEqual({ kind: 'sidePanel', panel: 'explorer' });
    expect(of('projects')).toEqual({ kind: 'sidePanel', panel: 'projects' });
    expect(of('subworkspaces')).toEqual({ kind: 'sidePanel', panel: 'subWorkspaces' });
    expect(of('notifications')).toEqual({ kind: 'sidePanel', panel: 'notifications' });
  });

  it('focus inside a panel box is that panel, even when it is not the active one', () => {
    mount('<div data-panel-host="ed"><input id="i"></div><div data-panel-host="blank"></div>');
    expect(ask(document.getElementById('i'), { activePanelId: 'blank' })).toEqual({ kind: 'panel', panelType: 'editor' });
  });

  it('a highlighted panel is Workspace Mode, and its title bar, body or status bar Panel Mode', () => {
    mount(
      '<div data-panel-host="ed" id="frame" tabindex="-1">' +
        '<div data-panel-chrome="head" data-chrome-of="ed"><button id="head">x</button></div>' +
        '<div data-panel-chrome="body" data-chrome-of="ed" id="body"><input id="content"></div>' +
        '</div>',
    );
    expect(ask(document.getElementById('frame'))).toEqual({ kind: 'keyboardMode', mode: 'workspace' });
    expect(ask(document.getElementById('head'))).toEqual({ kind: 'keyboardMode', mode: 'panel' });
    expect(ask(document.getElementById('body'))).toEqual({ kind: 'keyboardMode', mode: 'panel' });
    // Panel Body Mode is the panel's own section.
    expect(ask(document.getElementById('content'))).toEqual({ kind: 'panel', panelType: 'editor' });
  });

  it('in App Mode, names the part of the window focus is on, whichever pane is active', () => {
    mount(
      '<div data-tab-group="explorer-toolbar"><button id="toolbar">x</button></div>' +
        '<div data-tab-group="notifications-head"><button id="nhead">x</button></div>' +
        '<div data-section="notifications-list"><div id="nrow" tabindex="-1">x</div></div>' +
        '<div data-tab-group="workspace-tabs"><div id="tab" role="button">x</div></div>' +
        '<div data-section="workspace-body"><div id="tabbody" data-workspace-stop tabindex="-1"></div></div>' +
        '<footer data-tab-group="status-bar" id="status" tabindex="-1"></footer>' +
        '<div data-tab-group="window-controls"><button id="cog">x</button></div>',
    );
    const of = (id: string) => ask(document.getElementById(id), { activePane: 'projects' });
    expect(of('toolbar')).toEqual({ kind: 'windowPart', part: 'explorerToolbar' });
    expect(of('nhead')).toEqual({ kind: 'sidePanel', panel: 'notifications' });
    expect(of('nrow')).toEqual({ kind: 'sidePanel', panel: 'notifications' });
    expect(of('tab')).toEqual({ kind: 'windowPart', part: 'tabStrip' });
    expect(of('tabbody')).toEqual({ kind: 'windowPart', part: 'workspace' });
    expect(of('status')).toEqual({ kind: 'windowPart', part: 'statusBar' });
    expect(of('cog')).toEqual({ kind: 'windowPart', part: 'windowControls' });
  });

  it('a blank panel has no type', () => {
    mount('<div data-panel-host="blank"><select id="s"></select></div>');
    expect(ask(document.getElementById('s'))).toEqual({ kind: 'panel' });
  });

  it('focus on the body in the workspace is the active panel', () => {
    mount('<div data-panel-host="ed"></div>');
    expect(ask(document.body, { activePanelId: 'ed' })).toEqual({ kind: 'panel', panelType: 'editor' });
  });

  it('a preview names its provider', () => {
    mount(`<div data-panel-host="pv"><div ${PREVIEW_PROVIDER_ATTR}="csv"><button id="b"></button></div></div>`);
    expect(ask(document.getElementById('b'))).toEqual({ kind: 'panel', panelType: 'preview', provider: 'csv' });
  });

  it('a Mermaid frame inside a Markdown preview is the diagram, not the preview', () => {
    mount(`<div data-panel-host="md"><div ${PREVIEW_PROVIDER_ATTR}="markdown"><div ${DIAGRAM_ZOOM_KEY_ATTR}="k" tabindex="0" id="f"><svg></svg></div></div></div>`);
    expect(ask(document.getElementById('f'))).toEqual({ kind: 'inline', element: 'diagram' });
  });

  it('a framed picture is an image', () => {
    mount(`<div data-panel-host="md"><div ${DIAGRAM_ZOOM_KEY_ATTR}="k" tabindex="0" id="f"><svg data-throng-picture></svg></div></div>`);
    expect(ask(document.getElementById('f'))).toEqual({ kind: 'inline', element: 'image' });
  });

  it('a plain image is an image', () => {
    mount('<div data-panel-host="md"><img id="im" alt="" tabindex="0"></div>');
    expect(ask(document.getElementById('im'))).toEqual({ kind: 'inline', element: 'image' });
  });

  it('a frame that fills its panel is the panel, so a Mermaid file previews as its own type', () => {
    mount(`<div data-panel-host="pv"><div ${PREVIEW_PROVIDER_ATTR}="mermaid"><div ${DIAGRAM_ZOOM_KEY_ATTR}="k" ${DIAGRAM_FILLS_PANEL_ATTR} id="f"></div></div></div>`);
    expect(ask(document.getElementById('f'))).toEqual({ kind: 'panel', panelType: 'preview', provider: 'mermaid' });
  });

  it('a sub-workspace window is the sub-workspaces page, whatever has focus (FR-171)', () => {
    mount('<div data-panel-host="ed"><input id="i"></div>');
    expect(ask(document.getElementById('i'), { subWorkspaceWindow: true })).toEqual({ kind: 'subWorkspaceWindow' });
    expect(ask(document.body, { subWorkspaceWindow: true, activePane: 'files' })).toEqual({ kind: 'subWorkspaceWindow' });
  });

  it('a dialog or a menu is nothing the guide has a section for', () => {
    mount('<div role="dialog"><button id="b"></button></div>');
    expect(ask(document.getElementById('b'), { activePanelId: 'ed' })).toEqual({ kind: 'none' });
  });

  it('with no panel active and the workspace holding focus, there is nothing to name', () => {
    mount('<div id="x"></div>');
    expect(ask(document.getElementById('x'))).toEqual({ kind: 'none' });
  });
});
