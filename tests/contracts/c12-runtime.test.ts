import { describe, expect, test } from 'vitest';
import type {
  LatticeCoord,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { makeAudioSeconds, ok } from '../../src/core/model';
import { representativeProjection, tickToX } from '../../src/core/geometry';
import { pitchFromMidi } from '../../src/core/pitch';
import type {
  EditorController,
  EditorIntent,
} from '../../src/application/interaction';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultInteractionConfig,
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function idleAudioPort(): AudioPort {
  const initialTime = makeAudioSeconds(0);
  if (!initialTime.ok) throw new Error('zero is a valid audio time');
  return {
    ensureReady: async () => ok(undefined),
    now: () => initialTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

const IDLE_TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  onFrame: () => () => undefined,
});

function createRuntime(
  overrides: Partial<EditorInitialState> = {},
  idFactory: () => string = (() => {
    let next = 0;
    return () => `runtime-note-${++next}`;
  })(),
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    size: overrides.size ?? SIZE,
  });
  return createEditor(initial, {
    nextNoteId: idFactory,
    nextRunId: () => 'runtime-run',
    audio: idleAudioPort(),
    timers: IDLE_TIMERS,
    midiFiles: { open: async () => ok(null) },
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused decoder' },
    }),
  });
}

function noteFor(
  project: Project,
  id: string,
  coord: LatticeCoord,
  overrides: Partial<Note> = {},
): Note {
  return {
    id: id as NoteId,
    trackId: project.tracks[0]!.id,
    pitch: { basisId: project.space.basis.id, coord },
    start: 0 as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Velocity,
    ...overrides,
  };
}

function finishPointer(
  editor: EditorController,
  area: 'tonnetz' | 'keyboard' | 'roll',
  point: Readonly<{ x: number; y: number }>,
  pointerId = 7,
): void {
  editor.dispatch(deepFreeze({ type: 'pointer-down', area, point, pointerId }));
  editor.dispatch(deepFreeze({ type: 'pointer-up', pointerId, point }));
}

function dispatch(editor: EditorController, intent: EditorIntent): void {
  editor.dispatch(deepFreeze(intent));
}

describe('C12 runtime', () => {
  test('keeps no-op snapshots stable and publishes pending playback to subscribers', () => {
    const editor = createRuntime();
    let notifications = 0;
    const unsubscribe = editor.subscribe(() => {
      notifications += 1;
    });
    const before = editor.getSnapshot();

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 9,
      point: { x: 1, y: 1 },
    });
    expect(editor.getSnapshot()).toBe(before);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    const pending = editor.getSnapshot();
    expect(pending).not.toBe(before);
    expect(pending.playing).toBe(true);
    expect(notifications).toBe(1);

    unsubscribe();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    expect(editor.getSnapshot()).not.toBe(pending);
    expect(notifications).toBe(1);
    editor.dispose();
  });

  test('adds one undoable note from each visible input area and floors roll start to its cell', () => {
    const tonnetz = createRuntime();
    const tonnetzScene = tonnetz.getSnapshot().scene;
    const node = tonnetzScene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    finishPointer(tonnetz, 'tonnetz', node.center);
    expect(tonnetz.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(tonnetz.getSnapshot().editor.history.past).toHaveLength(1);
    tonnetz.dispose();

    const keyboard = createRuntime();
    const keyboardScene = keyboard.getSnapshot().scene;
    const key = keyboardScene.keyboard.keys.find(
      (candidate) => candidate.midi === 60,
    )!;
    const keyPoint = {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    };
    finishPointer(keyboard, 'keyboard', keyPoint);
    expect(keyboard.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(keyboard.getSnapshot().editor.history.past).toHaveLength(1);
    keyboard.dispose();

    const roll = createRuntime();
    const rollScene = roll.getSnapshot().scene;
    const row = rollScene.pitchRows.find((candidate) => candidate.midi === 60)!;
    const cellLine = rollScene.roll.gridLines.find(
      (candidate) => candidate.kind === 'snap' && candidate.tick === 240,
    )!;
    const rollPoint = { x: cellLine.x + 1, y: row.y };
    finishPointer(roll, 'roll', rollPoint);
    expect(roll.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(roll.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    expect(roll.getSnapshot().editor.history.past).toHaveLength(1);
    roll.dispose();
  });

  test('uses floor and nearest roll anchors and retains the pressed Tonnetz coordinate on a left drag', () => {
    const project = createDefaultProject();
    const session = {
      ...createDefaultSession(project),
      editHead: 480 as Tick,
    };
    const tonnetz = createRuntime({ project, session });
    const node = tonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    dispatch(tonnetz, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 3,
    });
    dispatch(tonnetz, {
      type: 'pointer-up',
      point: { x: node.center.x - 30, y: node.center.y },
      pointerId: 3,
    });
    const indirectNote = tonnetz.getSnapshot().editor.project.notes[0];
    expect(indirectNote).toMatchObject({ start: 240, duration: 240 });
    expect(indirectNote?.pitch.coord).toEqual(node.coord);
    tonnetz.dispose();

    const rollRight = createRuntime({ project });
    const rightScene = rollRight.getSnapshot().scene;
    const rightRow = rightScene.pitchRows.find(({ midi }) => midi === 60)!;
    const rightPoint = {
      x: tickToX(rightScene.geometry.timeAxis, 400 as Tick),
      y: rightRow.y,
    };
    dispatch(rollRight, {
      type: 'pointer-down',
      area: 'roll',
      point: rightPoint,
      pointerId: 4,
    });
    dispatch(rollRight, {
      type: 'pointer-up',
      point: { x: rightPoint.x + 30, y: rightPoint.y },
      pointerId: 4,
    });
    expect(rollRight.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    rollRight.dispose();

    const rollLeft = createRuntime({ project });
    const leftScene = rollLeft.getSnapshot().scene;
    const leftRow = leftScene.pitchRows.find(({ midi }) => midi === 60)!;
    const leftPoint = {
      x: tickToX(leftScene.geometry.timeAxis, 400 as Tick),
      y: leftRow.y,
    };
    dispatch(rollLeft, {
      type: 'pointer-down',
      area: 'roll',
      point: leftPoint,
      pointerId: 5,
    });
    dispatch(rollLeft, {
      type: 'pointer-up',
      point: { x: leftPoint.x - 30, y: leftPoint.y },
      pointerId: 5,
    });
    expect(rollLeft.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    rollLeft.dispose();
  });

  test('stores the clicked Tonnetz coordinate and the displayed representative for a key', () => {
    const tonnetz = createRuntime();
    const node = tonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    finishPointer(tonnetz, 'tonnetz', node.center);
    expect(tonnetz.getSnapshot().editor.project.notes[0]?.pitch.coord).toEqual(
      node.coord,
    );
    tonnetz.dispose();

    const keyboard = createRuntime();
    const before = keyboard.getSnapshot();
    const key = before.scene.keyboard.keys.find(
      (candidate) => candidate.midi === 60,
    )!;
    const projection = representativeProjection(before.scene.geometry.tonnetz!);
    const expected = pitchFromMidi(
      before.editor.project.space,
      key.midi,
      DEFAULT_MIDI_REFERENCE,
      projection,
    );
    expect(expected.ok).toBe(true);
    finishPointer(keyboard, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(keyboard.getSnapshot().editor.project.notes[0]?.pitch).toEqual(
      expected.ok ? expected.value : null,
    );
    keyboard.dispose();
  });

  test('previews a drag without changing Project and restores the original scene on cancel', () => {
    const editor = createRuntime();
    const before = editor.getSnapshot();
    const node = before.scene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 3,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 3,
      point: { x: node.center.x + 40, y: node.center.y },
    });

    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().scene.roll.preview?.valid).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().scene.roll.preview).toBeNull();
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('advances the melody head after insertion and restores it on undo', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'set-head-after-insert', value: 'advance' });
    const scene = editor.getSnapshot().scene;
    const node = scene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    finishPointer(editor, 'tonnetz', node.center);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();
  });

  test('rounds noninteger seek grids to ticks and always moves in the requested direction', () => {
    const project = { ...createDefaultProject(), ppq: 1001 };
    const forward = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 250 as Tick,
      },
    });
    dispatch(forward, { type: 'shortcut', command: 'seek-next-grid' });
    expect(forward.getSnapshot().editor.session.editHead).toBe(501);
    expect(forward.getSnapshot().editor.session.editHead).toBeGreaterThan(250);
    forward.dispose();

    const backward = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 501 as Tick,
      },
    });
    dispatch(backward, { type: 'shortcut', command: 'seek-previous-grid' });
    expect(backward.getSnapshot().editor.session.editHead).toBe(250);
    expect(backward.getSnapshot().editor.session.editHead).toBeLessThan(501);
    backward.dispose();

    const atStart = createRuntime({ project });
    const before = atStart.getSnapshot();
    dispatch(atStart, { type: 'shortcut', command: 'seek-previous-grid' });
    expect(atStart.getSnapshot()).toBe(before);
    atStart.dispose();
  });

  test('selects a complete duplicate without adding a history entry', () => {
    const project = createDefaultProject();
    const existing = noteFor(project, 'existing', { u: 0, v: 0 });
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
    });
    const node = editor
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    finishPointer(editor, 'tonnetz', node.center);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      existing.id,
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('reports unavailable pitch projection and commit errors as notices', () => {
    const editor = createRuntime({
      view: { ...createDefaultViewConfig(), tonnetzHorizontalRatio: 0 },
    });
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.midi === 60)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().notices.at(-1)?.severity).toBe('warning');
    editor.dispose();

    const project = createDefaultProject();
    const reusedId = 'conflicting-id';
    const failed = createRuntime(
      {
        project: {
          ...project,
          notes: [noteFor(project, reusedId, { u: 4, v: -3 })],
        },
      },
      () => reusedId,
    );
    const node = failed
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    finishPointer(failed, 'tonnetz', node.center);
    expect(failed.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(failed.getSnapshot().notices.at(-1)?.severity).toBe('warning');
    failed.dispose();
  });

  test('dispose is idempotent and prevents later dispatch notifications', () => {
    const editor = createRuntime();
    let notifications = 0;
    editor.subscribe(() => {
      notifications += 1;
    });
    editor.dispose();
    editor.dispose();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    expect(notifications).toBe(0);
  });
});
