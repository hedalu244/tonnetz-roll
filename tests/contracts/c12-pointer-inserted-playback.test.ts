import { describe, expect, test } from 'vitest';
import type { Tick, TickDuration } from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import {
  createDefaultProject,
  createDefaultSession,
} from '../../src/composition/defaults';
import type { EditorController } from '../../src/application/interaction';
import { createRuntime, dispatch, noteFor } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';

const NO_MODIFIERS = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});

function rollPoint(editor: EditorController, tick: number, step = 0) {
  const scene = editor.getSnapshot().scene;
  const row = scene.pitchRows.find((candidate) => candidate.step === step);
  if (row === undefined) throw new Error('expected pitch row');
  return Object.freeze({
    x: tickToX(scene.geometry.timeAxis, tick as Tick),
    y: row.y,
  });
}

function noteRect(editor: EditorController, id: string) {
  const target = editor
    .getSnapshot()
    .scene.roll.notes.find((candidate) => candidate.id === id);
  if (target === undefined) throw new Error(`note ${id} is not visible`);
  return target.rect;
}

function center(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function startPlayback(editor: EditorController): void {
  dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
}

describe('C12 pointer inserted-note playback navigation', () => {
  test.each([true, false])(
    'indirect keyboard input at the edit head seeks independently of head-move seeking (%s)',
    async (playFromInsertedNotes) => {
      const project = createDefaultProject();
      const existing = noteFor(
        project,
        'indirect-playback-source',
        { two: 5, three: 0 },
        { start: 0 as Tick, duration: 20_000 as TickDuration },
      );
      const editor = createRuntime({
        project: deepFreeze({ ...project, notes: [existing] }),
        session: deepFreeze({
          ...createDefaultSession(project),
          editHead: 0 as Tick,
          playFromInsertedNotes,
          headAfterInsert: 'drag-start',
          seekPlaybackOnHeadMove: false,
        }),
      });
      startPlayback(editor);
      await Promise.resolve();
      await Promise.resolve();
      dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
      expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
      const before = editor.getSnapshot();
      expect(before.scene.playHeadX).toBe(
        tickToX(before.scene.geometry.timeAxis, 0 as Tick),
      );
      const key = before.scene.keyboard.keys.find(
        (candidate) => candidate.step === 0,
      );
      if (key === undefined) throw new Error('expected keyboard key');
      const point = { x: key.rect.x + key.rect.width / 2, y: key.centerY };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'keyboard',
        point,
        pointerId: 101,
        modifiers: NO_MODIFIERS,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point,
        pointerId: 101,
        modifiers: NO_MODIFIERS,
      });
      const after = editor.getSnapshot();
      const inserted = after.editor.project.notes.find(
        ({ id }) => id !== existing.id,
      );
      if (inserted === undefined) throw new Error('expected indirect input');
      expect(inserted.start).toBe(3840);
      expect(after.scene.playHeadX).toBe(
        tickToX(
          after.scene.geometry.timeAxis,
          (playFromInsertedNotes ? 3840 : 0) as Tick,
        ),
      );
      expect(after.editor.session.editHead).toBe(3840);
      expect(after.playing).toBe(true);
      editor.dispose();
    },
  );

  test('leftward direct input seeks from the inserted note start, not the drag anchor', async () => {
    const project = createDefaultProject();
    const existing = noteFor(
      project,
      'leftward-playback-source',
      { two: 5, three: 0 },
      { start: 0 as Tick, duration: 50_000 as TickDuration },
    );
    const editor = createRuntime({
      project: deepFreeze({ ...project, notes: [existing] }),
      session: deepFreeze({
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        headAfterInsert: 'drag-start',
        playFromInsertedNotes: true,
      }),
    });
    startPlayback(editor);
    await Promise.resolve();
    await Promise.resolve();
    const anchor = rollPoint(editor, 960);
    const end = rollPoint(editor, 480);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: anchor,
      pointerId: 102,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 102,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 102,
      modifiers: NO_MODIFIERS,
    });
    const snapshot = editor.getSnapshot();
    const inserted = snapshot.editor.project.notes.find(
      ({ id }) => id !== existing.id,
    );
    if (inserted === undefined) throw new Error('expected leftward input');
    expect(inserted.start).toBe(480);
    expect(snapshot.editor.session.editHead).toBe(960);
    expect(snapshot.scene.playHeadX).toBe(
      tickToX(snapshot.scene.geometry.timeAxis, 480 as Tick),
    );
    editor.dispose();
  });

  test('Ctrl-drag duplication seeks to the copied range while a regular move does not', async () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      project: deepFreeze(project),
      session: deepFreeze({
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        headAfterInsert: 'drag-start',
        playFromInsertedNotes: true,
      }),
    });
    const origin = rollPoint(editor, 0);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: origin,
      pointerId: 107,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: origin,
      pointerId: 107,
      modifiers: NO_MODIFIERS,
    });
    const source = editor.getSnapshot().editor.project.notes[0];
    if (source === undefined) throw new Error('expected source input note');
    startPlayback(editor);
    await Promise.resolve();
    await Promise.resolve();
    const originalPoint = center(noteRect(editor, source.id));
    const movedPoint = {
      x: tickToX(editor.getSnapshot().scene.geometry.timeAxis, 480 as Tick),
      y: originalPoint.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: originalPoint,
      pointerId: 108,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: movedPoint,
      pointerId: 108,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: movedPoint,
      pointerId: 108,
      modifiers: NO_MODIFIERS,
    });
    const afterMove = editor.getSnapshot();
    const movedSource = afterMove.editor.project.notes.find(
      ({ id }) => id === source.id,
    );
    expect(movedSource?.start).toBe(480);
    expect(afterMove.scene.playHeadX).toBe(
      tickToX(afterMove.scene.geometry.timeAxis, 0 as Tick),
    );
    const copyAnchor = center(noteRect(editor, source.id));
    const copyDestination = {
      x: tickToX(editor.getSnapshot().scene.geometry.timeAxis, 960 as Tick),
      y: copyAnchor.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: copyAnchor,
      pointerId: 103,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: copyDestination,
      pointerId: 103,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: copyDestination,
      pointerId: 103,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    const snapshot = editor.getSnapshot();
    const copied = snapshot.editor.project.notes.find(
      ({ id }) => id !== source.id,
    );
    if (copied === undefined) throw new Error('expected copied note');
    expect(copied.start).toBe(960);
    expect(snapshot.scene.playHeadX).toBe(
      tickToX(snapshot.scene.geometry.timeAxis, 960 as Tick),
    );
    editor.dispose();
  });

  test('a completely duplicated input leaves editor history unchanged but still seeks', async () => {
    const base = createDefaultProject();
    const source = noteFor(
      base,
      'duplicate-noop-playback-source',
      { two: 4, three: 0 },
      { start: 0 as Tick, duration: 50_000 as TickDuration },
    );
    const project = deepFreeze({ ...base, notes: [source] });
    const editor = createRuntime({
      project,
      session: deepFreeze({
        ...createDefaultSession(project),
        editHead: 960 as Tick,
        headAfterInsert: 'drag-start',
        playFromInsertedNotes: true,
        seekPlaybackOnHeadMove: true,
      }),
    });
    startPlayback(editor);
    await Promise.resolve();
    await Promise.resolve();
    const keyboardKey = editor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0);
    if (keyboardKey === undefined) throw new Error('expected keyboard key');
    const input = {
      x: keyboardKey.rect.x + keyboardKey.rect.width / 2,
      y: keyboardKey.centerY,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: input,
      pointerId: 104,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: input,
      pointerId: 104,
      modifiers: NO_MODIFIERS,
    });
    const first = editor.getSnapshot();
    expect(first.editor.project.notes).toHaveLength(2);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    dispatch(editor, {
      type: 'update-playback-navigation',
      patch: { seekPlaybackOnHeadMove: false },
    });
    for (let index = 0; index < 4; index += 1)
      dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    const beforeDuplicate = editor.getSnapshot();
    expect(beforeDuplicate.editor.session.editHead).toBe(960);
    expect(beforeDuplicate.scene.playHeadX).toBe(
      tickToX(beforeDuplicate.scene.geometry.timeAxis, 0 as Tick),
    );
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: input,
      pointerId: 105,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: input,
      pointerId: 105,
      modifiers: NO_MODIFIERS,
    });
    const afterDuplicate = editor.getSnapshot();
    expect(afterDuplicate.editor.project).toBe(beforeDuplicate.editor.project);
    expect(afterDuplicate.editor).toBe(beforeDuplicate.editor);
    expect(afterDuplicate.editor.history).toBe(beforeDuplicate.editor.history);
    expect(afterDuplicate.editor.project.notes).toHaveLength(2);
    expect(afterDuplicate.scene.playHeadX).toBe(
      tickToX(afterDuplicate.scene.geometry.timeAxis, 960 as Tick),
    );
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('overlap correction seeks to the primary input start, not the adjusted existing note', async () => {
    const project = createDefaultProject();
    const seedEditor = createRuntime({ project: deepFreeze(project) });
    const initialKey = seedEditor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0);
    if (initialKey === undefined) throw new Error('expected seed keyboard key');
    const initialPoint = {
      x: initialKey.rect.x + initialKey.rect.width / 2,
      y: initialKey.centerY,
    };
    dispatch(seedEditor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: initialPoint,
      pointerId: 109,
      modifiers: NO_MODIFIERS,
    });
    dispatch(seedEditor, {
      type: 'pointer-up',
      point: initialPoint,
      pointerId: 109,
      modifiers: NO_MODIFIERS,
    });
    const created = seedEditor.getSnapshot().editor.project.notes[0];
    if (created === undefined) throw new Error('expected seed input note');
    seedEditor.dispose();
    const existing = deepFreeze({
      ...created,
      id: 'overlap-playback-source' as typeof created.id,
      start: 0 as Tick,
      duration: 2000 as TickDuration,
    });
    const editor = createRuntime({
      project: deepFreeze({ ...project, notes: [existing] }),
      session: deepFreeze({
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        playFromInsertedNotes: true,
        headAfterInsert: 'drag-start',
        seekPlaybackOnHeadMove: false,
      }),
    });
    dispatch(editor, {
      type: 'update-mouse',
      patch: { editing: { overlap: 'truncate-earlier' } },
    });
    startPlayback(editor);
    await Promise.resolve();
    await Promise.resolve();
    for (let index = 0; index < 4; index += 1)
      dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().scene.playHeadX).toBe(
      tickToX(editor.getSnapshot().scene.geometry.timeAxis, 0 as Tick),
    );
    const keyboardKey = editor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0);
    if (keyboardKey === undefined) throw new Error('expected keyboard key');
    const input = {
      x: keyboardKey.rect.x + keyboardKey.rect.width / 2,
      y: keyboardKey.centerY,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: input,
      pointerId: 106,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: input,
      pointerId: 106,
      modifiers: NO_MODIFIERS,
    });
    const snapshot = editor.getSnapshot();
    const inserted = snapshot.editor.project.notes.find(
      ({ id }) => id !== existing.id,
    );
    if (inserted === undefined) throw new Error('expected overlap input');
    expect(inserted.start).toBe(960);
    expect(snapshot.scene.playHeadX).toBe(
      tickToX(snapshot.scene.geometry.timeAxis, 960 as Tick),
    );
    expect(
      snapshot.editor.project.notes.find(({ id }) => id === existing.id)
        ?.duration,
    ).toBe(960);
    editor.dispose();
  });
});
