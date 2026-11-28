import { describe, expect, test } from 'vitest';
import { makeTick, type Project } from '../../src/core/model';
import {
  collapseEditsSince,
  commitEdit,
  createEditorState,
  redo,
  undo,
  type EditorState,
  type EditorSession,
} from '../../src/application/editor';
import { createProject, deepFreeze } from '../fixtures/project';

function tick(value: number) {
  const result = makeTick(value);
  if (!result.ok) throw new Error('fixture tick is invalid');
  return result.value;
}

function session(): EditorSession {
  return {
    editHead: tick(0),
    selection: [],
    timelineSelection: [],
    editTrackId: 'track-1' as EditorSession['editTrackId'],
    trackViews: {},
    headAfterInsert: 'drag-start',
    snapEnabled: true,
    followPlayback: true,
    barNavigationFromPlaybackHead: false,
    seekPlaybackOnHeadMove: false,
    playFromInsertedNotes: false,
    loop: null,
    loopEnabled: false,
    metronomeEnabled: false,
    pasteToSourceTrack: false,
    velocityLaneVisible: false,
    velocityLaneMinimized: false,
    grid: { noteQuarters: 0.25, kind: 'straight', swing: 0 },
    viewport: {
      scrollTick: tick(0),
      pixelsPerTick: 2,
      pitchRowHeight: 12,
      scrollY: 0,
      tonnetzPanX: 0,
    },
  };
}

function editAt(state: EditorState, start: number): EditorState {
  const note = state.project.notes[0];
  if (note === undefined) throw new Error('fixture note is missing');
  const result = commitEdit(
    state,
    deepFreeze({
      type: 'replace-notes' as const,
      notes: [{ ...note, start: tick(start) }],
    }),
    deepFreeze({}),
  );
  if (!result.ok) throw new Error('fixture edit is invalid');
  return result.value;
}

function projectAt(start: number): Project {
  const project = createProject();
  return deepFreeze({
    ...project,
    notes: [{ ...project.notes[0]!, start: tick(start) }],
  });
}

describe('C04 history collapse', () => {
  test('collapses edits after the checkpoint and preserves the earlier history', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const checkpoint = editAt(initial, 30);
    const first = editAt(checkpoint, 50);
    const edited = commitEdit(
      editAt(first, 70),
      deepFreeze({
        type: 'set-tempo-map' as const,
        tempoMap: first.project.tempoMap,
      }),
      deepFreeze({ editHead: tick(99) }),
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;

    const current = edited.value;
    const result = collapseEditsSince(current, checkpoint);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.history.past).toHaveLength(2);
    expect(result.value.history.past[0]).toBe(checkpoint.history.past[0]);
    expect(result.value.history.past[1]).toMatchObject({
      beforeProject: checkpoint.project,
      afterProject: current.project,
      beforeSelection: checkpoint.session.selection,
      afterSelection: current.session.selection,
      beforeTimelineSelection: checkpoint.session.timelineSelection,
      afterTimelineSelection: current.session.timelineSelection,
      beforeEditHead: checkpoint.session.editHead,
      afterEditHead: current.session.editHead,
    });
    expect(result.value.session).toEqual(current.session);
    expect(result.value.history.future).toEqual([]);

    const undone = undo(result.value);
    expect(undone.project).toBe(checkpoint.project);
    expect(undone.session.editHead).toBe(checkpoint.session.editHead);
    const redone = redo(undone);
    expect(redone.project).toBe(current.project);
    expect(redone.session.editHead).toBe(current.session.editHead);
  });

  test('returns the current state when no history entries were added', () => {
    const current = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const result = collapseEditsSince(current, current);

    expect(result).toEqual({ ok: true, value: current });
    if (result.ok) expect(result.value).toBe(current);
  });

  test('rejects a checkpoint with a different project and no added history', () => {
    const current = createEditorState(projectAt(0), deepFreeze(session()));
    const checkpoint = createEditorState(projectAt(10), deepFreeze(session()));

    expect(collapseEditsSince(current, checkpoint)).toMatchObject({
      ok: false,
      error: { code: 'InvalidHistoryCheckpoint' },
    });
  });

  test('rejects unrelated history prefixes and project anchors', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const checkpoint = editAt(initial, 30);
    const differentBranch = editAt(editAt(initial, 40), 50);
    const unrelatedAnchor = editAt(
      createEditorState(projectAt(10), deepFreeze(session())),
      20,
    );

    expect(collapseEditsSince(differentBranch, checkpoint)).toMatchObject({
      ok: false,
      error: { code: 'InvalidHistoryCheckpoint' },
    });
    expect(collapseEditsSince(unrelatedAnchor, initial)).toMatchObject({
      ok: false,
      error: { code: 'InvalidHistoryCheckpoint' },
    });
  });

  test('uses the actual current project when the latest entry is stale', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const checkpoint = editAt(initial, 30);
    const recorded = editAt(checkpoint, 50);
    const current = Object.freeze({ ...recorded, project: projectAt(70) });

    const result = collapseEditsSince(current, checkpoint);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project).toBe(current.project);
    expect(result.value.history.past[1]).toMatchObject({
      beforeProject: checkpoint.project,
      afterProject: current.project,
    });
  });
});
