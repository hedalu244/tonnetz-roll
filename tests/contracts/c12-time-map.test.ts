import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { AudioPort, TimerPort } from '../../src/ports';
import type {
  EditorController,
  GestureModifiers,
  TimelinePointValue,
} from '../../src/application/interaction';
import type { MousePreferences } from '../../src/application/config';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_MIDI_ENCODER,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const NO_MODIFIERS: GestureModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});
const GRID_16TH = Object.freeze({
  noteQuarters: 0.25,
  kind: 'straight',
  swing: 2 / 3,
} as const);

function createRuntime(
  overrides: Partial<EditorInitialState> = {},
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition:
      overrides.pitchSystemDefinition ?? DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: overrides.autosaveDelayMs ?? TEST_AUTOSAVE_DELAY_MS,
    recovered: overrides.recovered ?? null,
  });
  const zero = makeAudioSeconds(0);
  if (!zero.ok) throw new Error('zero is a valid audio time');
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => zero.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  const timers: TimerPort = Object.freeze({
    every: () => () => undefined,
    after: () => () => undefined,
    onFrame: () => () => undefined,
  });
  return createEditor(initial, {
    nextNoteId: () => 'unused-note',
    nextTrackId: () => 'unused-track',
    nextRunId: () => 'time-map-run',
    audio,
    timers,
    autosave: NOOP_AUTOSAVE_PORT,
    files: DEFAULT_TEST_FILE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused decoder' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function configWithHeadAfterEdit(
  headAfterEdit: MousePreferences['editing']['headAfterEdit'],
): EditorInitialState['config'] {
  const base = DEFAULT_APP_CONFIG;
  return deepFreeze({
    ...base,
    mouse: {
      ...base.mouse,
      editing: { ...base.mouse.editing, headAfterEdit },
    },
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

function makeNote(project: ReturnType<typeof createDefaultProject>): Note {
  return Object.freeze({
    id: 'timeline-map-note' as NoteId,
    trackId: project.tracks[0]!.id,
    pitch: {
      basisId: project.space.basis.id,
      coord: Object.freeze({ u: 0, v: 0 }),
    },
    start: 0 as Tick,
    duration: 480 as TickDuration,
    velocity: 96 as Velocity,
  });
}

function rightClickAt(
  editor: EditorController,
  lane: 'tempo' | 'meter' | 'scale',
  tick: number,
): void {
  const scene = editor.getSnapshot().scene;
  const row = scene.geometry.layout.rulerRows[lane];
  const pointerId = 501;
  const point = {
    x: tickToX(scene.geometry.timeAxis, tick as Tick),
    y: row.y + row.height / 2,
  };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'ruler',
    point,
    pointerId,
    button: 'right',
  });
  dispatch(editor, { type: 'pointer-up', point, pointerId });
}

function leftClickAt(
  editor: EditorController,
  lane: 'tempo' | 'meter' | 'scale',
  tick: number,
  modifiers: GestureModifiers = NO_MODIFIERS,
): void {
  const scene = editor.getSnapshot().scene;
  const row = scene.geometry.layout.rulerRows[lane];
  const pointerId = 502;
  const point = {
    x: tickToX(scene.geometry.timeAxis, tick as Tick),
    y: row.y + row.height / 2,
  };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'ruler',
    point,
    pointerId,
    button: 'left',
    modifiers,
  });
  dispatch(editor, { type: 'pointer-up', point, pointerId, modifiers });
}

function beginTimelinePointDrag(
  editor: EditorController,
  lane: 'tempo' | 'meter' | 'scale',
  from: number,
  to: number,
  pointerId: number,
): Readonly<{ x: number; y: number }> {
  const scene = editor.getSnapshot().scene;
  const row = scene.geometry.layout.rulerRows[lane];
  const y = row.y + row.height / 2;
  const start = { x: tickToX(scene.geometry.timeAxis, from as Tick), y };
  const end = { x: tickToX(scene.geometry.timeAxis, to as Tick), y };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'ruler',
    point: start,
    pointerId,
    button: 'left',
    modifiers: NO_MODIFIERS,
  });
  dispatch(editor, {
    type: 'pointer-move',
    point: end,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
  return end;
}

function dragTimelinePoint(
  editor: EditorController,
  lane: 'tempo' | 'meter' | 'scale',
  from: number,
  to: number,
  pointerId = 510,
): void {
  const end = beginTimelinePointDrag(editor, lane, from, to, pointerId);
  dispatch(editor, {
    type: 'pointer-up',
    point: end,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
}

function leftClickNote(editor: EditorController, noteId: NoteId): void {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find(({ id }) => id === noteId);
  if (note === undefined) throw new Error('note rectangle is missing');
  const point = {
    x: note.rect.x + note.rect.width / 2,
    y: note.rect.y + note.rect.height / 2,
  };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'roll',
    point,
    pointerId: 503,
    button: 'left',
    modifiers: NO_MODIFIERS,
  });
  dispatch(editor, {
    type: 'pointer-up',
    point,
    pointerId: 503,
    modifiers: NO_MODIFIERS,
  });
}

describe('C12 time-map editing', () => {
  test('keeps timeline selection references during pointer-only dispatches', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      timelineSelection: [{ lane: 'tempo' as const, at: 0 as Tick }],
    });
    const editor = createRuntime({ project, session });
    const selected = editor.getSnapshot().editor.session.timelineSelection;

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 81,
      point: { x: 12, y: 20 },
      buttons: 0,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toBe(
      selected,
    );
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 81,
      point: { x: 28, y: 34 },
      buttons: 0,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toBe(
      selected,
    );

    dispatch(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    editor.dispose();
  });

  test('moves an unselected point alone, replaces a destination and undoes the move', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [
        { at: 960 as Tick, microsecondsPerQuarter: 400_000 },
        { at: 1920 as Tick, microsecondsPerQuarter: 300_000 },
      ],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 480 as Tick,
        selection: [note.id],
      },
      config: configWithHeadAfterEdit('preserve'),
    });

    const previewEnd = beginTimelinePointDrag(editor, 'tempo', 960, 1920, 511);
    const during = editor.getSnapshot();
    expect(during.editor.project).toBe(project);
    expect(during.editor.session.selection).toEqual([]);
    expect(during.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    expect(
      during.scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toContain(1920);
    expect(during.editor.project.notes[0]?.start).toBe(note.start);
    dispatch(editor, {
      type: 'pointer-up',
      point: previewEnd,
      pointerId: 511,
      modifiers: NO_MODIFIERS,
    });

    const moved = editor.getSnapshot();
    expect(moved.editor.project.tempoMap).toEqual([
      { at: 1920, microsecondsPerQuarter: 400_000 },
    ]);
    expect(moved.editor.session.selection).toEqual([]);
    expect(moved.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 1920 },
    ]);
    expect(moved.editor.session.editHead).toBe(480);
    expect(moved.editor.history.past).toHaveLength(1);

    dispatch(editor, { type: 'shortcut', command: 'undo' });
    const restored = editor.getSnapshot();
    expect(restored.editor.project).toEqual(project);
    expect(restored.editor.session.selection).toEqual([]);
    expect(restored.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    expect(restored.editor.session.editHead).toBe(480);
    editor.dispose();
  });

  test('updates a point-only move preview and edit head on every pointer move', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        grid: GRID_16TH,
      },
      config: configWithHeadAfterEdit('position'),
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.geometry.layout.rulerRows.tempo;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 960 as Tick),
      y: row.y + row.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 517,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });

    for (const tick of [1440, 1920] as const) {
      const point = {
        x: tickToX(scene.geometry.timeAxis, tick as Tick),
        y: start.y,
      };
      dispatch(editor, {
        type: 'pointer-move',
        point,
        pointerId: 517,
        modifiers: NO_MODIFIERS,
      });
      const snapshot = editor.getSnapshot();
      expect(
        snapshot.scene.ruler.lanes.tempo.marks.map(({ tick: at }) => at),
      ).toEqual([tick]);
      expect(snapshot.scene.editHead.x).toBe(
        tickToX(snapshot.scene.geometry.timeAxis, tick as Tick),
      );
    }

    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(project);
    editor.dispose();
  });

  test('updates the edit head when the snap helper changes without changing the point delta', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 100 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        grid: GRID_16TH,
      },
      config: configWithHeadAfterEdit('nearest-grid'),
    });

    const scene = editor.getSnapshot().scene;
    const row = scene.geometry.layout.rulerRows.tempo;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 100 as Tick),
      y: row.y + row.height / 2,
    };
    const end = {
      x: tickToX(scene.geometry.timeAxis, 580 as Tick),
      y: start.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 518,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 518,
      modifiers: Object.freeze({ ...NO_MODIFIERS, alt: true }),
    });
    const unsnapped = editor.getSnapshot();
    expect(unsnapped.mouse.editing.headAfterEdit).toBe('nearest-grid');
    expect(unsnapped.editor.session.snapEnabled).toBe(true);
    expect(
      unsnapped.scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toEqual([580]);
    const unsnappedHeadX = unsnapped.scene.editHead.x;
    expect(unsnappedHeadX).toBe(
      tickToX(unsnapped.scene.geometry.timeAxis, 580 as Tick),
    );

    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: NO_MODIFIERS,
    });
    const snapped = editor.getSnapshot();
    expect(
      snapped.scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toEqual([580]);
    expect(snapped.scene.editHead.x).not.toBe(unsnappedHeadX);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    editor.dispose();
  });

  test('a click below the drag threshold selects without moving, and cancel leaves the point unchanged', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        selection: [note.id],
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.geometry.layout.rulerRows.tempo;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 960 as Tick),
      y: row.y + row.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 512,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 512,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project).toBe(project);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);

    const beforeCancel = editor.getSnapshot();
    beginTimelinePointDrag(editor, 'tempo', 960, 1920, 513);
    expect(
      editor
        .getSnapshot()
        .scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toContain(1920);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    const canceled = editor.getSnapshot();
    expect(canceled.editor.project).toBe(beforeCancel.editor.project);
    expect(canceled.editor.history).toBe(beforeCancel.editor.history);
    expect(canceled.editor.session.selection).toEqual(
      beforeCancel.editor.session.selection,
    );
    expect(canceled.editor.session.timelineSelection).toEqual(
      beforeCancel.editor.session.timelineSelection,
    );
    expect(
      canceled.scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toContain(960);
    editor.dispose();
  });

  test('moves a selected note and selected tempo and meter points together during playback', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
      meterMap: [{ at: 960 as Tick, numerator: 3, denominator: 4 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 480 as Tick,
        selection: [note.id],
      },
      config: configWithHeadAfterEdit('preserve'),
    });
    leftClickAt(editor, 'tempo', 960, { ...NO_MODIFIERS, shift: true });
    leftClickAt(editor, 'meter', 960, { ...NO_MODIFIERS, shift: true });
    const before = editor.getSnapshot();
    expect(before.editor.session.selection).toEqual([note.id]);
    expect(before.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
    ]);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(true);

    const previewEnd = beginTimelinePointDrag(editor, 'tempo', 960, 1920, 514);
    const during = editor.getSnapshot();
    expect(during.editor.project).toBe(project);
    expect(
      during.scene.ruler.lanes.tempo.marks.map(({ tick }) => tick),
    ).toContain(1920);
    dispatch(editor, {
      type: 'pointer-up',
      point: previewEnd,
      pointerId: 514,
      modifiers: NO_MODIFIERS,
    });

    const moved = editor.getSnapshot();
    expect(moved.editor.project.notes[0]?.start).toBe(960);
    expect(moved.editor.project.notes[0]?.pitch).toEqual(note.pitch);
    expect(moved.editor.project.tempoMap).toEqual([
      { at: 1920, microsecondsPerQuarter: 400_000 },
    ]);
    expect(moved.editor.project.meterMap).toEqual([
      { at: 1920, numerator: 3, denominator: 4 },
    ]);
    expect(moved.editor.session.selection).toEqual([note.id]);
    expect(moved.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 1920 },
      { lane: 'meter', at: 1920 },
    ]);
    expect(moved.editor.session.editHead).toBe(480);
    expect(moved.editor.history.past).toHaveLength(1);
    expect(moved.playing).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    const restored = editor.getSnapshot();
    expect(restored.editor.project).toEqual(project);
    expect(restored.editor.session.selection).toEqual([note.id]);
    expect(restored.editor.session.timelineSelection).toEqual(
      before.editor.session.timelineSelection,
    );
    expect(restored.editor.session.editHead).toBe(480);

    const noteRect = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === note.id);
    if (noteRect === undefined) throw new Error('note rectangle is missing');
    const notePoint = {
      x: noteRect.rect.x + noteRect.rect.width / 2,
      y: noteRect.rect.y + noteRect.rect.height / 2,
    };
    const timeAxis = editor.getSnapshot().scene.geometry.timeAxis;
    const destination = {
      x:
        notePoint.x +
        tickToX(timeAxis, 960 as Tick) -
        tickToX(timeAxis, 0 as Tick),
      y: notePoint.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 516,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: destination,
      pointerId: 516,
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: destination,
      pointerId: 516,
      modifiers: NO_MODIFIERS,
    });
    const noteDragged = editor.getSnapshot();
    expect(noteDragged.editor.project.notes[0]?.start).toBe(960);
    expect(noteDragged.editor.project.notes[0]?.pitch).toEqual(note.pitch);
    expect(noteDragged.editor.project.tempoMap).toEqual([
      { at: 1920, microsecondsPerQuarter: 400_000 },
    ]);
    expect(noteDragged.editor.project.meterMap).toEqual([
      { at: 1920, numerator: 3, denominator: 4 },
    ]);
    expect(noteDragged.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 1920 },
      { lane: 'meter', at: 1920 },
    ]);
    editor.dispose();
  });

  test('moves a point from tick zero and removes the old tick-zero event', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
    });
    const editor = createRuntime({ project });
    leftClickAt(editor, 'tempo', 0);
    dragTimelinePoint(editor, 'tempo', 0, 480, 515);
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([
      { at: 480, microsecondsPerQuarter: 500_000 },
    ]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 480 },
    ]);
    editor.dispose();
  });

  test('reuses a mixed note and timeline preview while movement stays on one grid point', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        selection: [note.id],
        timelineSelection: [{ lane: 'tempo', at: 960 as Tick }],
        grid: GRID_16TH,
      },
      config: configWithHeadAfterEdit('preserve'),
    });
    const initial = editor.getSnapshot();
    const noteRect = initial.scene.roll.notes.find(({ id }) => id === note.id);
    if (noteRect === undefined) throw new Error('note rectangle is missing');
    const start = {
      x: noteRect.rect.x + noteRect.rect.width / 2,
      y: noteRect.rect.y + noteRect.rect.height / 2,
    };
    const timeAxis = initial.scene.geometry.timeAxis;
    const destination = (delta: number) => ({
      x:
        start.x +
        tickToX(timeAxis, delta as Tick) -
        tickToX(timeAxis, 0 as Tick),
      y: start.y,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 519,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: destination(240),
      pointerId: 519,
      modifiers: NO_MODIFIERS,
    });
    const first = editor.getSnapshot();
    const firstPreviewX = first.scene.roll.previews[0]?.rect.x;
    if (firstPreviewX === undefined)
      throw new Error('note move preview is missing');
    expect(
      first.scene.ruler.lanes.tempo.marks.map(({ tick: at }) => at),
    ).toContain(1200);

    dispatch(editor, {
      type: 'pointer-move',
      point: destination(241),
      pointerId: 519,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot()).toBe(first);

    dispatch(editor, {
      type: 'pointer-move',
      point: destination(480),
      pointerId: 519,
      modifiers: NO_MODIFIERS,
    });
    const moved = editor.getSnapshot();
    expect(
      moved.scene.ruler.lanes.tempo.marks.map(({ tick: at }) => at),
    ).toContain(1440);
    const movedPreviewX = moved.scene.roll.previews[0]?.rect.x;
    if (movedPreviewX === undefined)
      throw new Error('note move preview is missing');
    expect(movedPreviewX).toBeGreaterThan(firstPreviewX);
    dispatch(editor, {
      type: 'pointer-move',
      point: destination(720),
      pointerId: 519,
      modifiers: NO_MODIFIERS,
    });
    const movedAgain = editor.getSnapshot();
    expect(
      movedAgain.scene.ruler.lanes.tempo.marks.map(({ tick: at }) => at),
    ).toContain(1680);
    expect(movedAgain.scene.roll.previews[0]?.rect.x).toBeGreaterThan(
      movedPreviewX,
    );
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    editor.dispose();
  });

  test('moves timeline points by one grid cell from the earliest selected item', () => {
    const base = createDefaultProject();
    const pointOnlyProject = deepFreeze({
      ...base,
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const pointOnly = createRuntime({
      project: pointOnlyProject,
      session: {
        ...createDefaultSession(pointOnlyProject),
        timelineSelection: [{ lane: 'tempo', at: 960 as Tick }],
        grid: GRID_16TH,
      },
    });
    dispatch(pointOnly, {
      type: 'shortcut',
      command: 'move-selection-right',
    });
    expect(pointOnly.getSnapshot().editor.project.tempoMap).toEqual([
      { at: 1200, microsecondsPerQuarter: 400_000 },
    ]);
    expect(pointOnly.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 1200 },
    ]);
    pointOnly.dispose();

    const note = makeNote(base);
    const mixedProject = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 400_000 }],
    });
    const mixed = createRuntime({
      project: mixedProject,
      session: {
        ...createDefaultSession(mixedProject),
        selection: [note.id],
        timelineSelection: [{ lane: 'tempo', at: 960 as Tick }],
        grid: GRID_16TH,
      },
    });
    dispatch(mixed, {
      type: 'shortcut',
      command: 'move-selection-right',
    });
    const shifted = mixed.getSnapshot();
    expect(shifted.editor.project.notes[0]?.start).toBe(240);
    expect(shifted.editor.project.notes[0]?.pitch).toEqual(note.pitch);
    expect(shifted.editor.project.tempoMap).toEqual([
      { at: 1200, microsecondsPerQuarter: 400_000 },
    ]);
    expect(shifted.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 1200 },
    ]);
    expect(shifted.editor.history.past).toHaveLength(1);
    mixed.dispose();
  });

  test('selects marks with click modifiers, deletes three lanes in one edit, and undoes them together', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({ ...base, notes: [note] });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        selection: [note.id],
      },
    });
    const values: readonly TimelinePointValue[] = [
      { lane: 'tempo', bpm: 120 },
      { lane: 'meter', numerator: 3, denominator: 4 },
      { lane: 'scale', scale: { fifths: 1, mode: 'major' } },
    ];
    for (const value of values)
      dispatch(editor, {
        type: 'add-timeline-point',
        at: 960 as Tick,
        value,
      });

    const head = editor.getSnapshot().editor.session.editHead;
    leftClickAt(editor, 'tempo', 960);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    leftClickNote(editor, note.id);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    leftClickAt(editor, 'tempo', 960, { ...NO_MODIFIERS, shift: true });
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    leftClickAt(editor, 'meter', 960, { ...NO_MODIFIERS, shift: true });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
    ]);
    leftClickAt(editor, 'meter', 960, { ...NO_MODIFIERS, shift: true });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    leftClickAt(editor, 'meter', 960, { ...NO_MODIFIERS, ctrl: true });
    leftClickAt(editor, 'scale', 960, { ...NO_MODIFIERS, meta: true });

    const selected = editor.getSnapshot();
    expect(selected.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
      { lane: 'scale', at: 960 },
    ]);
    expect(selected.editor.session.editHead).toBe(head);
    expect(selected.editor.session.selection).toEqual([note.id]);
    const historyLength = selected.editor.history.past.length;
    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });
    expect(editor.getSnapshot().editor.project).not.toBe(
      selected.editor.project,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      historyLength + 1,
    );
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
      selected.editor.session.timelineSelection,
    );

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    const deleted = editor.getSnapshot();
    expect(deleted.editor.project.tempoMap).toEqual([]);
    expect(deleted.editor.project.meterMap).toEqual([]);
    expect(deleted.editor.project.scaleMap).toEqual([]);
    expect(deleted.editor.project.notes).toEqual([]);
    expect(deleted.editor.session.timelineSelection).toEqual([]);
    expect(deleted.editor.history.past).toHaveLength(historyLength + 2);

    dispatch(editor, { type: 'shortcut', command: 'undo' });
    const restored = editor.getSnapshot();
    expect(restored.editor.project.tempoMap).toEqual([
      { at: 960, microsecondsPerQuarter: 500_000 },
    ]);
    expect(restored.editor.project.meterMap).toEqual([
      { at: 960, numerator: 3, denominator: 4 },
    ]);
    expect(restored.editor.project.scaleMap).toEqual([
      { at: 960, scale: { fifths: 1, mode: 'major' } },
    ]);
    expect(restored.editor.session.selection).toEqual([note.id]);
    expect(restored.editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
      { lane: 'scale', at: 960 },
    ]);
    editor.dispose();
  });

  test('selects dialog targets without moving the head and reconciles note and timeline selection', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 500_000 }],
      meterMap: [{ at: 960 as Tick, numerator: 4, denominator: 4 }],
      scaleMap: [
        { at: 960 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        selection: [note.id],
      },
    });
    leftClickAt(editor, 'tempo', 960);
    leftClickAt(editor, 'meter', 960, { ...NO_MODIFIERS, shift: true });
    const beforeDialogHead = editor.getSnapshot().editor.session.editHead;
    rightClickAt(editor, 'meter', 960);
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(beforeDialogHead);
    dispatch(editor, { type: 'close-timeline-editor' });
    leftClickNote(editor, note.id);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    rightClickAt(editor, 'scale', 960);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'scale', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatch(editor, { type: 'close-timeline-editor' });

    leftClickAt(editor, 'tempo', 960);
    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    leftClickAt(editor, 'tempo', 960);
    dispatch(editor, { type: 'shortcut', command: 'select-all' });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
      { lane: 'meter', at: 960 },
      { lane: 'scale', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);

    leftClickAt(editor, 'tempo', 960);
    const scene = editor.getSnapshot().scene;
    const noteRect = scene.roll.notes.find(({ id }) => id === note.id);
    if (noteRect === undefined) throw new Error('note rectangle is missing');
    const notePoint = {
      x: noteRect.rect.x + noteRect.rect.width / 2,
      y: noteRect.rect.y + noteRect.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 503,
      button: 'left',
      modifiers: { ...NO_MODIFIERS, shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: notePoint,
      pointerId: 503,
      modifiers: { ...NO_MODIFIERS, shift: true },
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 960 },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 505,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: notePoint,
      pointerId: 505,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);

    leftClickAt(editor, 'tempo', 960);
    const inputScene = editor.getSnapshot().scene;
    const inputPoint = {
      x: tickToX(inputScene.geometry.timeAxis, 1200 as Tick),
      y: noteRect.rect.y + noteRect.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: inputPoint,
      pointerId: 504,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: inputPoint,
      pointerId: 504,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    expect(editor.getSnapshot().editor.session.selection).toHaveLength(1);
    editor.dispose();
  });

  test('adds explicit values in one edit and closes the add editor', () => {
    const base = createDefaultProject();
    const note = makeNote(base);
    const project = deepFreeze({ ...base, notes: [note] });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 1920 as Tick,
        selection: [note.id],
      },
    });
    const before = editor.getSnapshot();
    const values: readonly TimelinePointValue[] = [
      { lane: 'tempo', bpm: 120 },
      { lane: 'meter', numerator: 4, denominator: 4 },
      { lane: 'scale', scale: { fifths: 0, mode: 'major' } },
    ];

    dispatch(editor, { type: 'set-snap-enabled', value: false });
    for (const [index, value] of values.entries()) {
      rightClickAt(editor, value.lane, 7);
      expect(editor.getSnapshot().timelineEditor).toEqual({
        mode: 'add',
        at: 7,
        value,
      });
      dispatch(editor, {
        type: 'add-timeline-point',
        at: 7 as Tick,
        value,
      });
      const current = editor.getSnapshot();
      expect(current.timelineEditor).toBeNull();
      expect(current.editor.history.past).toHaveLength(index + 1);
      expect(current.editor.session.editHead).toBe(7);
      expect(current.editor.session.selection).toEqual([]);
      expect(current.editor.session.timelineSelection).toEqual([
        { lane: value.lane, at: 7 },
      ]);
      expect(current.editor.history.past.at(-1)?.beforeSelection).toEqual(
        index === 0 ? [note.id] : [],
      );
      expect(
        current.editor.history.past.at(-1)?.beforeTimelineSelection,
      ).toEqual(index === 0 ? [] : [{ lane: values[index - 1]!.lane, at: 7 }]);
      expect(current.editor.project.notes).toEqual([note]);
    }
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([
      { at: 7, microsecondsPerQuarter: 500_000 },
    ]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([
      { at: 7, numerator: 4, denominator: 4 },
    ]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 7, scale: { fifths: 0, mode: 'major' } },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'scale', at: 7 },
    ]);

    dispatch(editor, { type: 'shortcut', command: 'undo' });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([
      { at: 7, microsecondsPerQuarter: 500_000 },
    ]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([
      { at: 7, numerator: 4, denominator: 4 },
    ]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 7, scale: { fifths: 0, mode: 'major' } },
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'scale', at: 7 },
    ]);
    expect(before.editor.project.notes).toEqual([note]);
    expect(before.editor.project.tempoMap).toEqual([]);
    editor.dispose();
  });

  test('add leaves an existing point and its editor unchanged, while set ignores a blank tick', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 600_000 }],
    });
    const editor = createRuntime({ project });
    rightClickAt(editor, 'tempo', 960);
    const before = editor.getSnapshot();

    dispatch(editor, {
      type: 'add-timeline-point',
      at: 960 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    expect(editor.getSnapshot()).toBe(before);
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');

    dispatch(editor, {
      type: 'set-timeline-point',
      at: 1200 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    expect(editor.getSnapshot()).toBe(before);
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([
      { at: 960, microsecondsPerQuarter: 600_000 },
    ]);
    editor.dispose();
  });

  test('replaces values only at an existing tick and skips same-value changes', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 7 as Tick, microsecondsPerQuarter: 600_000 }],
      meterMap: [{ at: 7 as Tick, numerator: 3, denominator: 4 }],
      scaleMap: [
        { at: 7 as Tick, scale: { fifths: 1, mode: 'major' as const } },
      ],
    });
    const editor = createRuntime({ project });
    const values: readonly TimelinePointValue[] = [
      { lane: 'tempo', bpm: 90 },
      { lane: 'meter', numerator: 5, denominator: 8 },
      { lane: 'scale', scale: { fifths: -2, mode: 'minor' } },
    ];
    for (const value of values)
      dispatch(editor, { type: 'set-timeline-point', at: 7 as Tick, value });

    const changed = editor.getSnapshot();
    expect(changed.editor.history.past).toHaveLength(3);
    expect(changed.editor.project.tempoMap.map(({ at }) => at)).toEqual([7]);
    expect(changed.editor.project.meterMap.map(({ at }) => at)).toEqual([7]);
    expect(changed.editor.project.scaleMap.map(({ at }) => at)).toEqual([7]);
    expect(changed.editor.project.tempoMap[0]?.microsecondsPerQuarter).toBe(
      60_000_000 / 90,
    );
    expect(changed.editor.project.meterMap[0]).toEqual({
      at: 7,
      numerator: 5,
      denominator: 8,
    });
    expect(changed.editor.project.scaleMap[0]).toEqual({
      at: 7,
      scale: { fifths: -2, mode: 'minor' },
    });

    for (const value of values)
      dispatch(editor, { type: 'set-timeline-point', at: 7 as Tick, value });
    expect(editor.getSnapshot()).toBe(changed);
    expect(editor.getSnapshot().editor.project).toBe(changed.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(changed.editor.history);
    expect(editor.getSnapshot().dirty).toBe(changed.dirty);
    editor.dispose();
  });

  test('changes points move the edit head to the nearest grid and deletion keeps it there', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [
        { at: 7 as Tick, microsecondsPerQuarter: 600_000 },
        { at: 1920 as Tick, microsecondsPerQuarter: 400_000 },
      ],
      meterMap: [
        { at: 7 as Tick, numerator: 3, denominator: 4 },
        { at: 1920 as Tick, numerator: 5, denominator: 4 },
      ],
      scaleMap: [
        { at: 7 as Tick, scale: { fifths: 1, mode: 'major' as const } },
        { at: 1920 as Tick, scale: { fifths: -1, mode: 'minor' as const } },
      ],
    });
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: 0 as Tick },
    });
    const values: readonly TimelinePointValue[] = [
      { lane: 'tempo', bpm: 90 },
      { lane: 'meter', numerator: 7, denominator: 8 },
      { lane: 'scale', scale: { fifths: 2, mode: 'minor' } },
    ];
    for (const value of values)
      dispatch(editor, { type: 'set-timeline-point', at: 7 as Tick, value });
    expect(
      editor.getSnapshot().editor.project.tempoMap.map(({ at }) => at),
    ).toEqual([7, 1920]);
    expect(
      editor.getSnapshot().editor.project.meterMap.map(({ at }) => at),
    ).toEqual([7, 1920]);
    expect(
      editor.getSnapshot().editor.project.scaleMap.map(({ at }) => at),
    ).toEqual([7, 1920]);
    for (const lane of ['tempo', 'meter', 'scale'] as const)
      dispatch(editor, { type: 'delete-timeline-point', lane, at: 7 as Tick });
    expect(
      editor.getSnapshot().editor.project.tempoMap.map(({ at }) => at),
    ).toEqual([1920]);
    expect(
      editor.getSnapshot().editor.project.meterMap.map(({ at }) => at),
    ).toEqual([1920]);
    expect(
      editor.getSnapshot().editor.project.scaleMap.map(({ at }) => at),
    ).toEqual([1920]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(7);
    editor.dispose();
  });

  test('deletes only the requested event, including tick zero and sole events', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 7 as Tick, microsecondsPerQuarter: 600_000 },
        { at: 1920 as Tick, microsecondsPerQuarter: 400_000 },
      ],
      meterMap: [{ at: 0 as Tick, numerator: 3, denominator: 4 }],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 1, mode: 'major' as const } },
      ],
    });
    const editor = createRuntime({ project });
    dispatch(editor, {
      type: 'delete-timeline-point',
      lane: 'tempo',
      at: 7 as Tick,
    });
    dispatch(editor, {
      type: 'delete-timeline-point',
      lane: 'meter',
      at: 0 as Tick,
    });
    dispatch(editor, {
      type: 'delete-timeline-point',
      lane: 'scale',
      at: 0 as Tick,
    });
    expect(
      editor.getSnapshot().editor.project.tempoMap.map(({ at }) => at),
    ).toEqual([0, 1920]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    const afterDelete = editor.getSnapshot();
    for (const lane of ['tempo', 'meter', 'scale'] as const)
      dispatch(editor, {
        type: 'delete-timeline-point',
        lane,
        at: 100 as Tick,
      });
    expect(editor.getSnapshot()).toBe(afterDelete);
    editor.dispose();
  });

  test('rejects invalid values and positions without changing the project', () => {
    const project = deepFreeze(createDefaultProject());
    const editor = createRuntime({ project });
    const invalidScale = {
      lane: 'scale',
      scale: { fifths: 8, mode: 'major' },
    } as unknown as TimelinePointValue;
    const intents: readonly EditorIntentInput[] = [
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'tempo', bpm: 19 },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'tempo', bpm: 301 },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'tempo', bpm: Number.NaN },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'meter', numerator: 0, denominator: 4 },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'meter', numerator: 1.5, denominator: 4 },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'meter', numerator: 33, denominator: 4 },
      },
      {
        type: 'set-timeline-point',
        at: 0 as Tick,
        value: { lane: 'meter', numerator: 3, denominator: 3 },
      },
      { type: 'set-timeline-point', at: 0 as Tick, value: invalidScale },
      {
        type: 'set-timeline-point',
        at: -1 as Tick,
        value: { lane: 'tempo', bpm: 90 },
      },
      {
        type: 'set-timeline-point',
        at: 1.5 as Tick,
        value: { lane: 'tempo', bpm: 90 },
      },
      {
        type: 'add-timeline-point',
        at: -1 as Tick,
        value: { lane: 'tempo', bpm: 90 },
      },
      { type: 'delete-timeline-point', lane: 'tempo', at: -1 as Tick },
      { type: 'delete-timeline-point', lane: 'tempo', at: 1.5 as Tick },
    ];
    for (const intent of intents) dispatch(editor, intent);
    expect(editor.getSnapshot().editor.project).toBe(project);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().dirty).toBe(false);
    expect(editor.getSnapshot().notices).toHaveLength(intents.length);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      '変化点の位置が不正です。',
    );
    editor.dispose();
  });

  test('keeps the add editor open when its value is invalid', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    rightClickAt(editor, 'tempo', 7);
    const before = editor.getSnapshot();
    dispatch(editor, {
      type: 'add-timeline-point',
      at: 7 as Tick,
      value: { lane: 'tempo', bpm: 19 },
    });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().timelineEditor).toEqual(before.timelineEditor);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    editor.dispose();
  });

  test('ignores timeline point intents during a gesture', () => {
    const project = deepFreeze(createDefaultProject());
    const editor = createRuntime({ project });
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0);
    if (key === undefined) throw new Error('keyboard key is not visible');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.centerRect.x + key.centerRect.width / 2,
        y: key.centerRect.y + key.centerRect.height / 2,
      },
      pointerId: 31,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    const before = editor.getSnapshot();
    dispatch(editor, {
      type: 'add-timeline-point',
      at: 7 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    dispatch(editor, {
      type: 'set-timeline-point',
      at: 7 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    dispatch(editor, {
      type: 'delete-timeline-point',
      lane: 'tempo',
      at: 7 as Tick,
    });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    editor.dispose();
  });

  test('opening a dialog leaves the head alone and adding a point moves it', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [
        { at: 7 as Tick, microsecondsPerQuarter: 600_000 },
        { at: 960 as Tick, microsecondsPerQuarter: 450_000 },
      ],
    });
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: 0 as Tick },
    });

    rightClickAt(editor, 'tempo', 7);
    expect(editor.getSnapshot().timelineEditor).toEqual({
      mode: 'edit',
      at: 7,
      value: { lane: 'tempo', bpm: 100 },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);

    dispatch(editor, { type: 'close-timeline-editor' });
    rightClickAt(editor, 'tempo', 850);
    expect(editor.getSnapshot().timelineEditor).toEqual({
      mode: 'edit',
      at: 960,
      value: { lane: 'tempo', bpm: 133.33333333333334 },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);

    dispatch(editor, { type: 'close-timeline-editor' });
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    rightClickAt(editor, 'tempo', 850);
    expect(editor.getSnapshot().timelineEditor).toEqual({
      mode: 'add',
      at: 850,
      value: { lane: 'tempo', bpm: 100 },
    });
    dispatch(editor, {
      type: 'add-timeline-point',
      at: 850 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    dispatch(editor, {
      type: 'delete-timeline-point',
      lane: 'tempo',
      at: 850 as Tick,
    });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    expect(editor.getSnapshot().editor.session.editHead).toBe(850);
    editor.dispose();
  });

  test('scene target follows its tick and uses the shared position label format', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 7 as Tick, microsecondsPerQuarter: 600_000 }],
    });
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: 1920 as Tick },
    });
    rightClickAt(editor, 'tempo', 7);
    const scene = editor.getSnapshot().scene;
    expect(scene.ruler.editorTarget).toEqual({
      lane: 'tempo',
      tick: 7,
      x: tickToX(scene.geometry.timeAxis, 7 as Tick),
      label: '1.1.7',
    });
    expect(scene.editHead.label).toBe('1.3.0');
    dispatch(editor, { type: 'close-timeline-editor' });
    expect(editor.getSnapshot().scene.ruler.editorTarget).toBeNull();
    editor.dispose();
  });

  test('keeps the dialog target open through head movement and closes on lifecycle intents', () => {
    const editor = createRuntime();
    rightClickAt(editor, 'tempo', 480);
    leftClickAt(editor, 'tempo', 960);
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().timelineEditor?.at).toBe(480);

    dispatch(editor, { type: 'close-timeline-editor' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    rightClickAt(editor, 'tempo', 480);
    dispatch(editor, { type: 'new-project' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    rightClickAt(editor, 'tempo', 480);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    rightClickAt(editor, 'tempo', 480);
    dispatch(editor, { type: 'app-hidden' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    editor.dispose();
  });

  test('keeps previous snapshots unchanged when the target value changes', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 7 as Tick, microsecondsPerQuarter: 600_000 }],
    });
    const editor = createRuntime({ project });
    rightClickAt(editor, 'tempo', 7);
    const before = editor.getSnapshot();
    dispatch(editor, {
      type: 'set-timeline-point',
      at: 7 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    const after = editor.getSnapshot();
    expect(before.timelineEditor).toEqual({
      mode: 'edit',
      at: 7,
      value: { lane: 'tempo', bpm: 100 },
    });
    expect(after.timelineEditor).toEqual({
      mode: 'edit',
      at: 7,
      value: { lane: 'tempo', bpm: 90 },
    });
    expect(Object.isFrozen(before.timelineEditor)).toBe(true);
    expect(Object.isFrozen(before.timelineEditor?.value)).toBe(true);
    expect(before.editor.project.tempoMap[0]?.microsecondsPerQuarter).toBe(
      600_000,
    );
    editor.dispose();
  });

  test('closes an edit editor when undo removes its target point', () => {
    const editor = createRuntime();
    dispatch(editor, {
      type: 'add-timeline-point',
      at: 960 as Tick,
      value: { lane: 'tempo', bpm: 90 },
    });
    rightClickAt(editor, 'tempo', 960);
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    editor.dispose();
  });

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'does not move the edit head when a change point is selected with %s',
    (headAfterEdit) => {
      const base = createDefaultProject();
      const project = deepFreeze({
        ...base,
        ppq: 480,
        tempoMap: [
          { at: 7 as Tick, microsecondsPerQuarter: 600_000 },
          { at: 100 as Tick, microsecondsPerQuarter: 650_000 },
        ],
      });
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
          grid: GRID_16TH,
        },
        config: configWithHeadAfterEdit(headAfterEdit),
      });

      leftClickAt(editor, 'tempo', 7);
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
        { lane: 'tempo', at: 7 },
      ]);
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);

      const beforeDeselect = editor.getSnapshot().editor.session.editHead;
      leftClickAt(editor, 'tempo', 7, { ...NO_MODIFIERS, shift: true });
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
      expect(editor.getSnapshot().editor.session.editHead).toBe(beforeDeselect);

      leftClickAt(editor, 'tempo', 7, { ...NO_MODIFIERS, shift: true });
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      editor.dispose();
    },
  );

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'does not move the edit head when opening a change point with %s',
    (headAfterEdit) => {
      const base = createDefaultProject();
      const project = deepFreeze({
        ...base,
        ppq: 480,
        tempoMap: [{ at: 100 as Tick, microsecondsPerQuarter: 600_000 }],
      });
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
          timelineSelection: [{ lane: 'tempo', at: 100 as Tick }],
          grid: GRID_16TH,
        },
        config: configWithHeadAfterEdit(headAfterEdit),
      });

      rightClickAt(editor, 'tempo', 100);
      expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
        { lane: 'tempo', at: 100 },
      ]);
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      editor.dispose();
    },
  );

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'moves the edit head to an added change point with %s',
    (headAfterEdit) => {
      const base = createDefaultProject();
      const project = deepFreeze({ ...base, ppq: 480 });
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
          snapEnabled: false,
          grid: GRID_16TH,
        },
        config: configWithHeadAfterEdit(headAfterEdit),
      });

      rightClickAt(editor, 'tempo', 100);
      expect(editor.getSnapshot().timelineEditor?.mode).toBe('add');
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      dispatch(editor, { type: 'close-timeline-editor' });

      dispatch(editor, {
        type: 'add-timeline-point',
        at: 100 as Tick,
        value: { lane: 'tempo', bpm: 90 },
      });
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
        { lane: 'tempo', at: 100 },
      ]);
      expect(editor.getSnapshot().editor.session.editHead).toBe(100);
      dispatch(editor, { type: 'shortcut', command: 'undo' });
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
      editor.dispose();
    },
  );

  test.each([
    ['position', true, 100],
    ['nearest-grid', true, 120],
    ['nearest-grid', false, 100],
    ['preserve', true, 600],
  ] as const)(
    'moves the edit head after a changed off-grid value with %s and snap %s',
    (headAfterEdit, snapEnabled, expectedHead) => {
      const base = createDefaultProject();
      const project = deepFreeze({
        ...base,
        ppq: 480,
        tempoMap: [{ at: 100 as Tick, microsecondsPerQuarter: 600_000 }],
      });
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
          snapEnabled,
          grid: GRID_16TH,
        },
        config: configWithHeadAfterEdit(headAfterEdit),
      });

      dispatch(editor, {
        type: 'set-timeline-point',
        at: 100 as Tick,
        value: { lane: 'tempo', bpm: 90 },
      });
      expect(editor.getSnapshot().editor.session.editHead).toBe(expectedHead);
      expect(
        editor.getSnapshot().editor.project.tempoMap[0]?.microsecondsPerQuarter,
      ).toBe(60_000_000 / 90);
      dispatch(editor, { type: 'shortcut', command: 'undo' });
      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      expect(
        editor.getSnapshot().editor.project.tempoMap[0]?.microsecondsPerQuarter,
      ).toBe(600_000);
      editor.dispose();
    },
  );

  test('does not move the edit head when a change-point value is unchanged', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      ppq: 480,
      tempoMap: [{ at: 100 as Tick, microsecondsPerQuarter: 600_000 }],
    });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 600 as Tick,
        grid: GRID_16TH,
      },
    });

    dispatch(editor, {
      type: 'set-timeline-point',
      at: 100 as Tick,
      value: { lane: 'tempo', bpm: 100 },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });
});
