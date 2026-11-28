import { describe, expect, test } from 'vitest';
import { tickToX } from '../../src/core/geometry';
import { NOOP_MIDI_OUTPUT_PORT } from '../fixtures/midi-input';
import {
  makeAudioSeconds,
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
  ok,
} from '../../src/core/model';
import type {
  Note,
  NoteId,
  Project,
  Track,
  TrackId,
} from '../../src/core/model';
import type {
  AudioPort,
  MidiInputEvent,
  MidiInputPort,
  TimerPort,
} from '../../src/ports';
import type { PointerEditingPreferences } from '../../src/application/config';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultAppConfig,
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { pitchFromMidi } from '../../src/core/midi';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import { timelineDefaults } from '../fixtures/timeline';
import { defaultResolvedTonnetzShape } from '../fixtures/tonnetz-shapes';
import {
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
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});
const NO_MODIFIERS = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});
const TRACK_TWO = 'overlap-track-2' as TrackId;

type NoteSeed = Readonly<{
  id: string;
  midi: number;
  start: number;
  duration: number;
  trackId?: TrackId;
}>;

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note overlap runtime fixture is invalid');
  return result.value;
}

function track(id: TrackId): Track {
  return {
    id,
    name: String(id),
    midiChannel: 1,
    color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
    passthrough: [],
  };
}

function makeNoteValue(project: Project, seed: NoteSeed): Note {
  const pitch = required(
    pitchFromMidi(
      project.space,
      required(makeMidiNote(seed.midi)),
      DEFAULT_MIDI_REFERENCE,
      {
        horizontalForm: defaultResolvedTonnetzShape().horizontalForm,
      },
    ),
  );
  return required(
    makeNote(
      {
        id: required(makeNoteId(seed.id)),
        trackId: seed.trackId ?? project.tracks[0]!.id,
        pitch,
        start: required(makeTick(seed.start)),
        duration: required(makeDuration(seed.duration)),
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function projectWithNotes(seeds: readonly NoteSeed[]): Project {
  const base = createDefaultProject();
  const project: Project = {
    ...base,
    tracks: [...base.tracks, track(TRACK_TWO)],
    notes: [],
  };
  return deepFreeze({
    ...project,
    notes: seeds.map((seed) => makeNoteValue(project, seed)),
  });
}

function configWithOverlap(
  overlap: 'preserve' | 'truncate-earlier' | 'replace-existing',
  patch: Partial<PointerEditingPreferences> = {},
) {
  const defaults = createDefaultAppConfig();
  return deepFreeze({
    ...defaults,
    mouse: {
      ...defaults.mouse,
      editing: { ...defaults.mouse.editing, ...patch, overlap },
    },
  });
}

function runtime(
  project: Project,
  options: Readonly<{
    selection?: readonly NoteId[];
    config?: ReturnType<typeof createDefaultAppConfig>;
    session?: Partial<EditorInitialState['session']>;
    sessionProject?: Project;
    audio?: AudioPort;
    midiInput?: MidiInputPort;
    nextNoteId?: () => string;
  }> = {},
): EditorController {
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...createDefaultSession(options.sessionProject ?? project),
      snapEnabled: false,
      ...options.session,
      selection: options.selection ?? [],
    },
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: options.config ?? createDefaultAppConfig(),
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
  });
  let nextId = 0;
  let runId = 0;
  return createEditor(initial, {
    nextNoteId: options.nextNoteId ?? (() => `overlap-issued-${++nextId}`),
    nextTrackId: () => 'unused-track',
    nextRunId: () => `overlap-run-${++runId}`,
    audio: options.audio ?? audioPort(),
    timers: TIMERS,
    files: DEFAULT_TEST_FILE_PORT,
    autosave: NOOP_AUTOSAVE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused MIDI decoder' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: options.midiInput ?? midiInputPort(),
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function audioPort(onSchedule: () => void = () => undefined): AudioPort {
  const zero = required(makeAudioSeconds(0));
  return {
    ensureReady: async () => ok(undefined),
    now: () => zero,
    schedule: () => {
      onSchedule();
      return ok(undefined);
    },
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

function midiInputPort(): MidiInputPort {
  const listeners = new Set<(event: MidiInputEvent) => void>();
  return {
    listDevices: async () => ok([]),
    connect: async () => ok(undefined),
    audioNow: () => required(makeAudioSeconds(0)),
    disconnect: () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function noteById(editor: EditorController, id: string): Note {
  const note = editor
    .getSnapshot()
    .editor.project.notes.find((candidate) => candidate.id === id);
  if (note === undefined) throw new Error(`note ${id} is missing`);
  return note;
}

function pointAt(editor: EditorController, tick: number, step: number) {
  const scene = editor.getSnapshot().scene;
  const row = scene.pitchRows.find((candidate) => candidate.step === step);
  if (row === undefined) throw new Error('pitch row is not visible');
  return Object.freeze({
    x: tickToX(scene.geometry.timeAxis, tick as Note['start']),
    y: row.rect.y + row.rect.height / 2,
  });
}

function insertByDrag(
  editor: EditorController,
  start: number,
  end: number,
  step = 0,
  pointerId = 1,
): void {
  const from = pointAt(editor, start, step);
  const to = pointAt(editor, end, step);
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point: from,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-move',
    point: to,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point: to,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
}

function moveNote(
  editor: EditorController,
  id: string,
  start: number,
  pointerId = 2,
): void {
  const rect = editor
    .getSnapshot()
    .scene.roll.notes.find((candidate) => candidate.id === id)?.rect;
  if (rect === undefined) throw new Error(`note ${id} is not visible`);
  const from = Object.freeze({
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  });
  const to = Object.freeze({
    x:
      from.x +
      (start - noteById(editor, id).start) *
        editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick,
    y: from.y,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point: from,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-move',
    point: to,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point: to,
    pointerId,
    modifiers: NO_MODIFIERS,
  });
}

describe('C12 note overlap runtime', () => {
  test.each([
    { mode: 'replace', expected: ['overlap-issued-1'] },
    { mode: 'add', expected: ['selected-other', 'overlap-issued-1'] },
    { mode: 'preserve', expected: ['selected-other'] },
  ] as const)(
    'truncates the main input preview and commits one undoable edit with $mode selection',
    ({ mode, expected }) => {
      const project = projectWithNotes([
        { id: 'existing-later', midi: 60, start: 120, duration: 200 },
        { id: 'selected-other', midi: 64, start: 500, duration: 100 },
      ]);
      const selected = required(makeNoteId('selected-other'));
      const editor = runtime(project, {
        selection: [selected],
        config: configWithOverlap('truncate-earlier', {
          afterInputSelection: mode,
          clickLength: { kind: 'remember', from: 'input' },
        }),
        session: { editHead: required(makeTick(777)) },
      });
      const before = editor.getSnapshot().editor.project;
      const from = pointAt(editor, 20, 0);
      const to = pointAt(editor, 220, 0);
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: from,
        pointerId: 11,
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-move',
        point: to,
        pointerId: 11,
        modifiers: NO_MODIFIERS,
      });

      const preview = editor.getSnapshot().scene.roll.previews[0];
      if (preview === undefined) throw new Error('input preview is missing');
      expect(preview.rect.width).toBeCloseTo(
        100 * editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick,
      );
      expect(editor.getSnapshot().scene.roll.notes).toHaveLength(2);

      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point: to,
        pointerId: 11,
        modifiers: NO_MODIFIERS,
      });
      const state = editor.getSnapshot().editor;
      const inserted = noteById(editor, 'overlap-issued-1');
      expect(inserted).toMatchObject({ start: 20, duration: 100 });
      expect(noteById(editor, 'existing-later')).toMatchObject({
        start: 120,
        duration: 200,
      });
      expect(state.project.notes.map(({ id }) => id)).toEqual([
        'existing-later',
        'selected-other',
        'overlap-issued-1',
      ]);
      expect(state.session.selection).toEqual(expected);
      expect(state.session.editHead).toBe(20);
      expect(state.history.past).toHaveLength(1);

      dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
      expect(editor.getSnapshot().editor.project).toBe(before);
      expect(editor.getSnapshot().editor.session.editHead).toBe(777);
      dispatchEditorIntent(editor, { type: 'shortcut', command: 'redo' });
      expect(noteById(editor, 'overlap-issued-1').duration).toBe(100);

      const rememberedInput = pointAt(editor, 400, 0);
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: rememberedInput,
        pointerId: 12,
        modifiers: NO_MODIFIERS,
      });
      const rememberedPreview = editor.getSnapshot().scene.roll.previews[0];
      if (rememberedPreview === undefined)
        throw new Error('remembered input preview is missing');
      expect(rememberedPreview.rect.width).toBeCloseTo(
        100 * editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick,
      );
      dispatchEditorIntent(editor, {
        type: 'cancel-gesture',
        reason: 'escape',
      });
      editor.dispose();
    },
  );

  test('cancels a corrected preview without changing the Project or history', () => {
    const project = projectWithNotes([
      { id: 'later-note', midi: 60, start: 120, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('truncate-earlier'),
    });
    const from = pointAt(editor, 20, 0);
    const to = pointAt(editor, 220, 0);
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: from,
      pointerId: 13,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: to,
      pointerId: 13,
    });
    expect(editor.getSnapshot().scene.roll.previews[0]?.rect.width).toBeCloseTo(
      100 * editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick,
    );
    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(project);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('move preview hides corrected originals and draws adjusted versions once', () => {
    const project = projectWithNotes([
      { id: 'existing-earlier', midi: 60, start: 0, duration: 300 },
      { id: 'moving', midi: 60, start: 480, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('truncate-earlier'),
    });
    const rect = editor
      .getSnapshot()
      .scene.roll.notes.find((candidate) => candidate.id === 'moving')?.rect;
    if (rect === undefined) throw new Error('moving note is not visible');
    const from = Object.freeze({
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    });
    const to = Object.freeze({
      x:
        from.x -
        380 * editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick,
      y: from.y,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: from,
      pointerId: 22,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: to,
      pointerId: 22,
    });

    const scene = editor.getSnapshot().scene;
    expect(scene.roll.notes.map(({ id }) => id)).toEqual([]);
    expect(scene.roll.previews).toHaveLength(2);
    const startX = tickToX(scene.geometry.timeAxis, 0 as Note['start']);
    const nextX = tickToX(scene.geometry.timeAxis, 100 as Note['start']);
    const existingPreview = scene.roll.previews.find(
      ({ rect: previewRect }) => Math.abs(previewRect.x - startX) < 0.01,
    );
    const movedPreview = scene.roll.previews.find(
      ({ rect: previewRect }) => Math.abs(previewRect.x - nextX) < 0.01,
    );
    expect(existingPreview?.rect.width).toBeCloseTo(nextX - startX);
    expect(movedPreview?.rect.width).toBeCloseTo(
      200 * scene.geometry.timeAxis.pixelsPerTick,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: to,
      pointerId: 22,
    });
    expect(noteById(editor, 'existing-earlier').duration).toBe(100);
    expect(noteById(editor, 'moving').start).toBe(100);
    editor.dispose();
  });

  test.each([
    {
      name: 'a moved note beginning first is shortened',
      existing: { id: 'later', midi: 60, start: 100, duration: 200 },
      movedStart: 480,
      destination: 0,
      expectedMoved: { start: 0, duration: 100 },
      expectedExisting: { start: 100, duration: 200 },
    },
    {
      name: 'an existing note beginning first is shortened',
      existing: { id: 'earlier', midi: 60, start: 0, duration: 300 },
      movedStart: 480,
      destination: 100,
      expectedMoved: { start: 100, duration: 200 },
      expectedExisting: { start: 0, duration: 100 },
    },
  ])(
    '$name',
    ({
      existing,
      movedStart,
      destination,
      expectedMoved,
      expectedExisting,
    }) => {
      const project = projectWithNotes([
        existing,
        { id: 'moving', midi: 60, start: movedStart, duration: 200 },
      ]);
      const editor = runtime(project, {
        config: configWithOverlap('truncate-earlier'),
      });
      moveNote(editor, 'moving', destination);
      expect(noteById(editor, 'moving')).toMatchObject(expectedMoved);
      expect(noteById(editor, existing.id)).toMatchObject(expectedExisting);
      expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
      expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
      dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
      expect(editor.getSnapshot().editor.project).toEqual(project);
      editor.dispose();
    },
  );

  test('replace-existing removes overlapped existing notes and keeps the main input', () => {
    const project = projectWithNotes([
      { id: 'replace-me', midi: 60, start: 120, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('replace-existing'),
    });
    insertByDrag(editor, 20, 220, 0, 17);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(noteById(editor, 'overlap-issued-1')).toMatchObject({
      start: 20,
      duration: 200,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'overlap-issued-1',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('preserve leaves overlap; changing the setting alone does not edit the Project', () => {
    const project = projectWithNotes([
      { id: 'existing', midi: 60, start: 120, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('preserve'),
    });
    insertByDrag(editor, 20, 220, 0, 18);
    expect(noteById(editor, 'existing').duration).toBe(200);
    expect(noteById(editor, 'overlap-issued-1').duration).toBe(200);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    editor.dispose();

    const settingOnly = runtime(
      projectWithNotes([
        { id: 'already-overlapping-a', midi: 60, start: 0, duration: 300 },
        { id: 'already-overlapping-b', midi: 60, start: 100, duration: 200 },
      ]),
    );
    const before = settingOnly.getSnapshot().editor.project;
    settingOnly.dispatch({
      type: 'update-mouse',
      patch: { editing: { overlap: 'truncate-earlier' } },
    });
    expect(settingOnly.getSnapshot().editor.project).toBe(before);
    expect(settingOnly.getSnapshot().editor.history.past).toHaveLength(0);
    settingOnly.dispose();
  });

  test('does not apply overlap correction to velocity, split, join, or delete', () => {
    const overlapping = projectWithNotes([
      { id: 'first', midi: 60, start: 0, duration: 300 },
      { id: 'second', midi: 60, start: 100, duration: 200 },
    ]);
    const velocity = runtime(overlapping, {
      selection: [required(makeNoteId('first'))],
      config: configWithOverlap('truncate-earlier'),
    });
    velocity.dispatch({ type: 'shortcut', command: 'velocity-up' });
    expect(noteById(velocity, 'first').duration).toBe(300);
    expect(noteById(velocity, 'second').duration).toBe(200);
    velocity.dispose();

    const splitProject = projectWithNotes([
      { id: 'split', midi: 60, start: 0, duration: 300 },
      { id: 'split-peer', midi: 60, start: 100, duration: 200 },
    ]);
    const split = runtime(splitProject, {
      selection: [required(makeNoteId('split'))],
      config: configWithOverlap('truncate-earlier'),
      session: { editHead: required(makeTick(150)) },
    });
    split.dispatch({ type: 'shortcut', command: 'split-at-head' });
    expect(noteById(split, 'split').duration).toBe(150);
    expect(noteById(split, 'split-peer').duration).toBe(200);
    expect(split.getSnapshot().editor.project.notes).toHaveLength(3);
    split.dispose();

    const joinProject = projectWithNotes([
      { id: 'join-first', midi: 60, start: 0, duration: 100 },
      { id: 'join-second', midi: 60, start: 100, duration: 100 },
      { id: 'join-peer', midi: 60, start: 50, duration: 60 },
    ]);
    const join = runtime(joinProject, {
      selection: [
        required(makeNoteId('join-first')),
        required(makeNoteId('join-second')),
      ],
      config: configWithOverlap('truncate-earlier'),
    });
    join.dispatch({ type: 'shortcut', command: 'join-selection' });
    expect(noteById(join, 'join-first').duration).toBe(200);
    expect(noteById(join, 'join-peer').duration).toBe(60);
    join.dispose();

    const remove = runtime(overlapping, {
      selection: [required(makeNoteId('first'))],
      config: configWithOverlap('truncate-earlier'),
    });
    remove.dispatch({ type: 'shortcut', command: 'delete-selection' });
    expect(
      remove.getSnapshot().editor.project.notes.map(({ id }) => id),
    ).toEqual(['second']);
    remove.dispose();
  });

  test('applies correction to paste, duplicate, quantize, transpose, arrows, and track move', () => {
    const pasteProject = projectWithNotes([
      { id: 'paste-source', midi: 60, start: 0, duration: 200 },
      { id: 'paste-peer', midi: 60, start: 100, duration: 300 },
    ]);
    const paste = runtime(pasteProject, {
      selection: [required(makeNoteId('paste-source'))],
      config: configWithOverlap('truncate-earlier'),
      session: { editHead: required(makeTick(20)) },
    });
    paste.dispatch({ type: 'shortcut', command: 'copy' });
    paste.dispatch({ type: 'shortcut', command: 'paste' });
    expect(noteById(paste, 'overlap-issued-1')).toMatchObject({
      start: 20,
      duration: 80,
    });
    expect(noteById(paste, 'paste-peer').duration).toBe(300);
    expect(paste.getSnapshot().editor.history.past).toHaveLength(1);
    paste.dispose();

    const duplicateProject = projectWithNotes([
      { id: 'duplicate-source', midi: 60, start: 0, duration: 100 },
      { id: 'duplicate-peer', midi: 60, start: 160, duration: 300 },
    ]);
    const duplicate = runtime(duplicateProject, {
      selection: [required(makeNoteId('duplicate-source'))],
      config: configWithOverlap('truncate-earlier'),
    });
    duplicate.dispatch({ type: 'shortcut', command: 'duplicate' });
    expect(noteById(duplicate, 'overlap-issued-1')).toMatchObject({
      start: 240,
      duration: 100,
    });
    expect(noteById(duplicate, 'duplicate-peer').duration).toBe(80);
    duplicate.dispose();

    const quantizeProject = projectWithNotes([
      { id: 'quantized', midi: 60, start: 50, duration: 200 },
      { id: 'quantize-peer', midi: 60, start: 100, duration: 300 },
    ]);
    const quantize = runtime(quantizeProject, {
      selection: [required(makeNoteId('quantized'))],
      config: configWithOverlap('truncate-earlier'),
    });
    quantize.dispatch({ type: 'shortcut', command: 'quantize-selection' });
    expect(noteById(quantize, 'quantized')).toMatchObject({
      start: 0,
      duration: 100,
    });
    quantize.dispose();

    const transposeProject = projectWithNotes([
      { id: 'transposed', midi: 60, start: 0, duration: 200 },
      { id: 'transpose-peer', midi: 61, start: 100, duration: 300 },
    ]);
    const transpose = runtime(transposeProject, {
      selection: [required(makeNoteId('transposed'))],
      config: configWithOverlap('truncate-earlier'),
    });
    transpose.dispatch({ type: 'shortcut', command: 'transpose-up' });
    expect(noteById(transpose, 'transposed').duration).toBe(100);
    expect(noteById(transpose, 'transpose-peer').duration).toBe(300);
    transpose.dispose();

    const arrowProject = projectWithNotes([
      { id: 'shifted', midi: 60, start: 0, duration: 200 },
      { id: 'arrow-peer', midi: 60, start: 150, duration: 300 },
    ]);
    const arrow = runtime(arrowProject, {
      selection: [required(makeNoteId('shifted'))],
      config: configWithOverlap('truncate-earlier'),
    });
    arrow.dispatch({ type: 'shortcut', command: 'move-selection-right' });
    expect(noteById(arrow, 'shifted')).toMatchObject({
      start: 240,
      duration: 200,
    });
    expect(noteById(arrow, 'arrow-peer').duration).toBe(90);
    arrow.dispose();

    const trackProject = projectWithNotes([
      {
        id: 'track-move',
        midi: 60,
        start: 0,
        duration: 200,
        trackId: TRACK_TWO,
      },
      { id: 'track-peer', midi: 60, start: 100, duration: 300 },
    ]);
    const trackMove = runtime(trackProject, {
      selection: [required(makeNoteId('track-move'))],
      config: configWithOverlap('truncate-earlier'),
      session: {
        trackViews: {
          [TRACK_TWO]: {
            visible: true,
            locked: false,
            muted: false,
            soloed: false,
          },
        },
      },
    });
    trackMove.dispatch({
      type: 'shortcut',
      command: 'move-selection-to-edit-track',
    });
    expect(noteById(trackMove, 'track-move')).toMatchObject({
      trackId: trackProject.tracks[0]?.id,
      duration: 100,
    });
    expect(noteById(trackMove, 'track-peer').duration).toBe(300);
    trackMove.dispose();
  });

  test('unsupported pitch spaces notify and commit only the main edit', () => {
    const base = projectWithNotes([
      { id: 'selected', midi: 60, start: 0, duration: 200 },
      { id: 'target', midi: 61, start: 100, duration: 200 },
    ]);
    const project = deepFreeze({
      ...base,
      space: {
        ...base.space,
        tuning: {
          kind: 'generator-ratios' as const,
          originHz: 261.625565,
          generators: [
            { numerator: 3, denominator: 2 },
            { numerator: 5, denominator: 4 },
          ] as const,
        },
      },
    });
    const editor = runtime(project, {
      selection: [required(makeNoteId('selected'))],
      config: configWithOverlap('truncate-earlier'),
      sessionProject: base,
    });
    editor.dispatch({ type: 'shortcut', command: 'move-selection-right' });
    expect(noteById(editor, 'selected').start).toBe(240);
    expect(noteById(editor, 'target').start).toBe(100);
    expect(noteById(editor, 'target').duration).toBe(200);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    const notices = editor.getSnapshot().notices.map(({ message }) => message);
    expect(notices.some((message) => message.includes('重なり補正'))).toBe(
      true,
    );
    expect(notices).toContain('この音律では音高の表示範囲を計算できません。');
    editor.dispose();
  });

  test('playback reschedules once after a corrected commit', async () => {
    let schedules = 0;
    const project = projectWithNotes([
      { id: 'later-note', midi: 60, start: 120, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('truncate-earlier'),
      audio: audioPort(() => {
        schedules += 1;
      }),
    });
    editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    const before = schedules;
    insertByDrag(editor, 20, 220, 0, 20);
    expect(schedules - before).toBe(1);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(noteById(editor, 'overlap-issued-1').duration).toBe(100);
    editor.dispose();
  });

  test('step input uses the current overlap setting and records one edit', async () => {
    const listeners = new Set<(event: MidiInputEvent) => void>();
    const midi: MidiInputPort = {
      listDevices: async () => ok([{ id: 'keyboard', name: 'Keyboard' }]),
      connect: async () => ok(undefined),
      audioNow: () => required(makeAudioSeconds(0)),
      disconnect: () => undefined,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const project = projectWithNotes([
      { id: 'existing', midi: 60, start: 60, duration: 200 },
    ]);
    const editor = runtime(project, {
      config: configWithOverlap('truncate-earlier'),
      midiInput: midi,
    });
    editor.dispatch({ type: 'refresh-midi-devices' });
    await Promise.resolve();
    await Promise.resolve();
    editor.dispatch({ type: 'connect-midi-device', deviceId: 'keyboard' });
    await Promise.resolve();
    await Promise.resolve();
    const pitch = required(makeMidiNote(60));
    const velocity = required(makeVelocity(96));
    for (const [type, receivedAt] of [
      ['note-on', 10],
      ['note-off', 20],
    ] as const) {
      const event: MidiInputEvent =
        type === 'note-on'
          ? {
              type,
              deviceId: 'keyboard',
              channel: 0,
              note: pitch,
              velocity,
              receivedAt: required(makeAudioSeconds(receivedAt)),
            }
          : {
              type,
              deviceId: 'keyboard',
              channel: 0,
              note: pitch,
              receivedAt: required(makeAudioSeconds(receivedAt)),
            };
      for (const listener of listeners) listener(deepFreeze(event));
    }
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().editor.project.notes.at(-1)).toMatchObject({
      start: 0,
      duration: 60,
    });
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'overlap-issued-1',
    ]);
    editor.dispose();
  });
});
