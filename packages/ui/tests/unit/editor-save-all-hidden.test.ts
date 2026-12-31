import { afterEach, describe, expect, it, vi } from 'vitest';
import { setEditorState, removeEditorState } from '../../src/renderer/editor/editor-state.js';
import { registerEditorActions, unregisterEditorActions, type EditorActions } from '../../src/renderer/editor/editor-actions.js';
import { saveAllEditors, type SaveAllLeftover } from '../../src/renderer/editor/editor-save-all.js';
import { saveAllMessage } from '../../src/renderer/editor/save-all-notice.js';

/**
 * 082 FR-107, FR-108 — Save All reaches every dirty editor in its scope, showing or not, and names each it did not save.
 *
 * Layer: unit — the renderer's orchestration over a stub bridge. The coordinator's own scope rules are core's
 * `editorsInScope`; what is claimed here is that the renderer asks main for the editors it cannot see and says what
 * came back unsaved.
 */
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

const layout = (panelIds: string[]) =>
  ({
    activeTabId: 't1',
    tabs: [
      {
        id: 't1',
        root: {
          type: 'split',
          id: 's',
          direction: 'row',
          children: panelIds.map((id) => ({ type: 'panel', id, originProjectId: 'p1', kind: 'editor' })),
        },
      },
    ],
  }) as never;

function bridge(result: {
  saved?: string[];
  skippedUnpathed?: string[];
  failed?: { panelId: string; reason: string; partWritten?: true }[];
  names?: Record<string, string>;
}) {
  const saveAll = vi.fn(() => Promise.resolve({ saved: [], skippedUnpathed: [], failed: [], names: {}, ...result }));
  Reflect.set(globalThis, 'window', { throng: { editor: { saveAll } } });
  return saveAll;
}

describe('Save All beyond what the window shows', () => {
  it('asks main to save the dirty editors this window holds no view of, in the scope it was given', async () => {
    const saveAll = bridge({ saved: ['hidden'] });

    await saveAllEditors({ layout: layout([]), activeProjectId: 'p1', scope: 'project' });

    expect(saveAll).toHaveBeenCalledWith({ scope: 'project', activeTabId: 't1', activeProjectId: 'p1' });
  });

  it('names an editor it could not save, with the cause, and an unpathed one it passed by', async () => {
    bridge({
      failed: [{ panelId: 'a', reason: 'io' }],
      skippedUnpathed: ['b'],
      names: { a: 'notes.txt', b: 'Untitled' },
    });
    const report = vi.fn();

    await saveAllEditors({ layout: layout([]), activeProjectId: 'p1', scope: 'all', report });

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      failed: [{ name: 'notes.txt', reason: 'io' }],
      unpathed: ['Untitled'],
    });
  });

  it.each([
    ['one of them', [{ panelId: 'a', reason: 'io', partWritten: true as const }, { panelId: 'b', reason: 'io' }], 'Some of their files now hold only part'],
    ['all of them', [{ panelId: 'a', reason: 'io', partWritten: true as const }], 'Their files now hold only part'],
  ])('says so when a save left a file holding only part of the text: %s', async (_which, failed, said) => {
    bridge({ failed });
    const report = vi.fn();
    await saveAllEditors({ layout: layout([]), activeProjectId: 'p1', scope: 'all', report });
    expect(saveAllMessage(report.mock.calls[0]?.[0] as SaveAllLeftover)).toContain(said);
  });

  it('says nothing when everything saved', async () => {
    bridge({ saved: ['a'] });
    const report = vi.fn();
    await saveAllEditors({ layout: layout([]), activeProjectId: 'p1', scope: 'all', report });
    expect(report).not.toHaveBeenCalled();
  });

  it('still saves a mounted editor through its own action before asking main for the rest', async () => {
    const saveAll = bridge({});
    setEditorState('shown', {
      filePath: 'D:/p/shown.txt',
      displayName: 'shown.txt',
      dirty: true,
      movedOut: false,
      replaced: false,
      ownerProjectId: 'p1',
    });
    const order: string[] = [];
    const actions = {
      save: vi.fn(() => {
        order.push('local');
        return Promise.resolve(true);
      }),
      isDirty: () => true,
    } as unknown as EditorActions;
    registerEditorActions('shown', actions);
    saveAll.mockImplementation(() => {
      order.push('main');
      return Promise.resolve({ saved: [], skippedUnpathed: [], failed: [], names: {} });
    });
    try {
      await saveAllEditors({ layout: layout(['shown']), activeProjectId: 'p1', scope: 'all' });
    } finally {
      removeEditorState('shown');
      unregisterEditorActions('shown');
    }

    expect(order).toEqual(['local', 'main']);
  });
});
