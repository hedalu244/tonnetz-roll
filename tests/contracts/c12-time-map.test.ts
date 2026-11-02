import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import type { AudioPort, TimerPort } from '../../src/ports';
import type { EditorController } from '../../src/application/interaction';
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
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  ScaleDefinition,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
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
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

describe('C12 time-map editing', () => {
  test('does not create change points or history when setting active values', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        editHead: 5000 as Tick,
      },
    });
    const before = editor.getSnapshot();
    expect(before.headTempo).toEqual({
      bpm: 120,
      hasPoint: false,
      isChangePoint: false,
    });
    expect(before.headMeter).toEqual({
      numerator: 4,
      denominator: 4,
      hasPoint: false,
      isChangePoint: false,
    });
    expect(before.headScale).toEqual({
      scale: { fifths: 0, mode: 'major' },
      hasPoint: false,
      isChangePoint: false,
    });

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 120 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 4,
      denominator: 4,
    });

    expect(editor.getSnapshot().editor.project.tempoMap).toEqual(
      project.tempoMap,
    );
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual(
      project.meterMap,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().dirty).toBe(false);
    editor.dispose();
  });

  test('adds and replaces tempo events at the head, then undo returns to unspecified', () => {
    const editor = createRuntime({
      session: {
        ...createDefaultSession(createDefaultProject()),
        editHead: 480 as Tick,
      },
    });

    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 120,
      hasPoint: false,
      isChangePoint: false,
    });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    expect(editor.getSnapshot().editor.project.tempoMap).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.tempoMap[0]).toEqual({
      at: 480,
      microsecondsPerQuarter: 60_000_000 / 90,
    });
    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 90,
      hasPoint: true,
      isChangePoint: true,
    });
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    expect(editor.getSnapshot().dirty).toBe(true);

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 100 });
    expect(editor.getSnapshot().editor.project.tempoMap).toHaveLength(1);
    expect(editor.getSnapshot().headTempo.bpm).toBe(100);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(2);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().headTempo.bpm).toBe(90);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().dirty).toBe(false);

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    const mark = editor
      .getSnapshot()
      .scene.ruler.marks.find(
        ({ kind, tick }) => kind === 'tempo' && tick === 480,
      );
    if (mark === undefined) throw new Error('tempo mark is not visible');
    const ruler = editor.getSnapshot().scene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: mark.x + 20, y: ruler.y + 5 },
      pointerId: 1,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    expect(editor.getSnapshot().headTempo.bpm).toBe(90);
    dispatch(editor, { type: 'delete-tempo-at-head' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 120,
      hasPoint: false,
      isChangePoint: false,
    });
    editor.dispose();
  });

  test('places meter events on the preceding default bar line', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        editHead: 5000 as Tick,
      },
    });

    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.project.meterMap[0]).toEqual({
      at: 3840,
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().headMeter).toEqual({
      numerator: 3,
      denominator: 4,
      hasPoint: true,
      isChangePoint: true,
    });
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().headMeter.isChangePoint).toBe(false);
    const meterMark = editor
      .getSnapshot()
      .scene.ruler.marks.find(
        ({ kind, tick }) => kind === 'meter' && tick === 3840,
      );
    if (meterMark === undefined) throw new Error('meter mark is not visible');
    const ruler = editor.getSnapshot().scene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: meterMark.x + 20, y: ruler.y + 10 },
      pointerId: 3,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
    expect(editor.getSnapshot().headMeter.isChangePoint).toBe(true);
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 5,
      denominator: 8,
    });
    expect(editor.getSnapshot().editor.project.meterMap).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.meterMap[0]).toMatchObject({
      numerator: 5,
      denominator: 8,
    });
    dispatch(editor, { type: 'delete-meter-at-head' });
    expect(editor.getSnapshot().editor.project.meterMap).toHaveLength(0);
    expect(editor.getSnapshot().headMeter).toMatchObject({
      numerator: 4,
      denominator: 4,
      isChangePoint: false,
    });

    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 5,
      denominator: 4,
    });
    dispatch(editor, { type: 'delete-meter-at-head' });
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(5);
    editor.dispose();
  });

  test('edits scale points at the preceding bar line and removes them', () => {
    const editor = createRuntime({
      session: {
        ...createDefaultSession(createDefaultProject()),
        editHead: 5000 as Tick,
        snapEnabled: false,
      },
    });
    const gMajor: ScaleDefinition = { fifths: 1, mode: 'major' };
    const dMajor: ScaleDefinition = { fifths: 2, mode: 'major' };

    dispatch(editor, { type: 'set-scale-at-head', scale: gMajor });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 3840, scale: gMajor },
    ]);
    expect(editor.getSnapshot().headScale).toEqual({
      scale: gMajor,
      hasPoint: true,
      isChangePoint: true,
    });

    const changed = deepFreeze({
      ...createDefaultProject(),
      scaleMap: [{ at: 3840 as Tick, scale: gMajor }],
    });
    const replacement = createRuntime({
      project: changed,
      session: {
        ...createDefaultSession(changed),
        editHead: 7000 as Tick,
        snapEnabled: false,
      },
    });
    dispatch(replacement, { type: 'set-scale-at-head', scale: dMajor });
    expect(replacement.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 3840, scale: dMajor },
    ]);
    dispatch(replacement, { type: 'delete-scale-at-head' });
    expect(replacement.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(replacement.getSnapshot().headScale).toEqual({
      scale: { fifths: 0, mode: 'major' },
      hasPoint: false,
      isChangePoint: false,
    });
    editor.dispose();
    replacement.dispose();
  });

  test('places scale points at bar lines under the active and default meter', () => {
    const base = createDefaultProject();
    const changedMeter = deepFreeze({
      ...base,
      meterMap: [{ at: 3840 as Tick, numerator: 3, denominator: 4 }],
    });
    const changedEditor = createRuntime({
      project: changedMeter,
      session: {
        ...createDefaultSession(changedMeter),
        editHead: 7000 as Tick,
        snapEnabled: false,
      },
    });
    dispatch(changedEditor, {
      type: 'set-scale-at-head',
      scale: { fifths: 1, mode: 'major' },
    });
    expect(changedEditor.getSnapshot().editor.project.scaleMap[0]?.at).toBe(
      6720,
    );
    changedEditor.dispose();

    const defaultEditor = createRuntime({
      session: {
        ...createDefaultSession(base),
        editHead: 7000 as Tick,
        snapEnabled: false,
      },
    });
    dispatch(defaultEditor, {
      type: 'set-scale-at-head',
      scale: { fifths: 1, mode: 'major' },
    });
    expect(defaultEditor.getSnapshot().editor.project.scaleMap[0]?.at).toBe(
      3840,
    );
    defaultEditor.dispose();

    const onBarLine = createRuntime({
      session: {
        ...createDefaultSession(base),
        editHead: 7680 as Tick,
      },
    });
    dispatch(onBarLine, {
      type: 'set-scale-at-head',
      scale: { fifths: 1, mode: 'major' },
    });
    expect(onBarLine.getSnapshot().editor.project.scaleMap[0]?.at).toBe(7680);
    onBarLine.dispose();
  });

  test('allows replacing and deleting a tick-zero scale point', () => {
    const base = createDefaultProject();
    const initialScale: ScaleDefinition = { fifths: 1, mode: 'major' };
    const project = deepFreeze({
      ...base,
      scaleMap: [{ at: 0 as Tick, scale: initialScale }],
    });
    const editor = createRuntime({ project });
    const before = editor.getSnapshot();
    expect(before.headScale).toEqual({
      scale: { fifths: 1, mode: 'major' },
      hasPoint: true,
      isChangePoint: true,
    });

    dispatch(editor, {
      type: 'set-scale-at-head',
      scale: { fifths: 2, mode: 'major' },
    });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 0, scale: { fifths: 2, mode: 'major' } },
    ]);
    const replaced = editor.getSnapshot();
    dispatch(editor, { type: 'delete-scale-at-head' });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      replaced.editor.history.past.length + 1,
    );
    expect(editor.getSnapshot().headScale).toEqual({
      scale: { fifths: 0, mode: 'major' },
      hasPoint: false,
      isChangePoint: false,
    });
    editor.dispose();
  });

  test('tick-zero tempo, meter, and scale points can be deleted', () => {
    const base = createDefaultProject();
    const defaultScale: ScaleDefinition = { fifths: 0, mode: 'major' };
    const pointScale: ScaleDefinition = { fifths: 1, mode: 'major' };
    const note = {
      id: 'tick-zero-time-map-note' as NoteId,
      trackId: base.tracks[0]!.id,
      pitch: { basisId: base.space.basis.id, coord: { u: 0, v: 0 } },
      start: 0 as Tick,
      duration: 480 as TickDuration,
      velocity: 96 as Velocity,
    } satisfies Note;
    const project = deepFreeze({
      ...base,
      notes: [note],
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 600_000 }],
      meterMap: [{ at: 0 as Tick, numerator: 3, denominator: 4 }],
      scaleMap: [{ at: 0 as Tick, scale: pointScale }],
    });
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), selection: [note.id] },
    });
    const before = editor.getSnapshot();
    expect(before.headTempo).toEqual({
      bpm: 100,
      hasPoint: true,
      isChangePoint: true,
    });
    expect(before.headMeter).toEqual({
      numerator: 3,
      denominator: 4,
      hasPoint: true,
      isChangePoint: true,
    });
    expect(before.headScale).toEqual({
      scale: { fifths: 1, mode: 'major' },
      hasPoint: true,
      isChangePoint: true,
    });

    expect(
      before.scene.ruler.marks.filter(({ tick }) => tick === 0),
    ).toHaveLength(3);
    dispatch(editor, { type: 'delete-tempo-at-head' });
    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 120,
      hasPoint: false,
      isChangePoint: false,
    });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().headTempo).toEqual(before.headTempo);
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);

    dispatch(editor, { type: 'delete-meter-at-head' });
    expect(editor.getSnapshot().headMeter).toEqual({
      numerator: 4,
      denominator: 4,
      hasPoint: false,
      isChangePoint: false,
    });
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().headMeter).toEqual(before.headMeter);
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);

    dispatch(editor, { type: 'delete-scale-at-head' });
    expect(editor.getSnapshot().headScale).toEqual({
      scale: defaultScale,
      hasPoint: false,
      isChangePoint: false,
    });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(
      editor.getSnapshot().scene.ruler.marks.filter(({ tick }) => tick === 0),
    ).toHaveLength(0);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().headScale).toEqual(before.headScale);
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);

    const afterDeletes = editor.getSnapshot();
    dispatch(editor, { type: 'delete-tempo-at-head' });
    dispatch(editor, { type: 'delete-meter-at-head' });
    dispatch(editor, { type: 'delete-scale-at-head' });
    expect(editor.getSnapshot().editor.project).toBe(
      afterDeletes.editor.project,
    );
    expect(editor.getSnapshot().editor.history).toBe(
      afterDeletes.editor.history,
    );
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.project.notes).toEqual([note]);
    editor.dispose();
  });

  test('does not record an unchanged scale and adds an explicit default point with undo and redo', () => {
    const editor = createRuntime({
      session: {
        ...createDefaultSession(createDefaultProject()),
        editHead: 5000 as Tick,
      },
    });
    const before = editor.getSnapshot();
    dispatch(editor, {
      type: 'set-scale-at-head',
      scale: { fifths: 0, mode: 'major' },
    });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().dirty).toBe(false);

    dispatch(editor, { type: 'add-scale-point-at-head' });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 3840, scale: { fifths: 0, mode: 'major' } },
    ]);
    expect(editor.getSnapshot().headScale.hasPoint).toBe(true);
    expect(editor.getSnapshot().dirty).toBe(true);
    const added = editor.getSnapshot();
    dispatch(editor, { type: 'add-scale-point-at-head' });
    expect(editor.getSnapshot().editor.project).toBe(added.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(added.editor.history);
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);

    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(editor.getSnapshot().dirty).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([
      { at: 3840, scale: { fifths: 0, mode: 'major' } },
    ]);
    expect(editor.getSnapshot().dirty).toBe(true);
    editor.dispose();
  });

  test('adds explicit tempo and meter points using their displayed values', () => {
    const editor = createRuntime({
      session: {
        ...createDefaultSession(createDefaultProject()),
        editHead: 5000 as Tick,
      },
    });
    dispatch(editor, { type: 'add-tempo-point-at-head' });
    dispatch(editor, { type: 'add-meter-point-at-head' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([
      {
        at: 5000,
        microsecondsPerQuarter: timelineDefaults.tempo.microsecondsPerQuarter,
      },
    ]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([
      {
        at: 3840,
        numerator: timelineDefaults.meter.numerator,
        denominator: timelineDefaults.meter.denominator,
      },
    ]);
    const afterAdd = editor.getSnapshot();
    dispatch(editor, { type: 'add-tempo-point-at-head' });
    dispatch(editor, { type: 'add-meter-point-at-head' });
    expect(editor.getSnapshot().editor.project).toBe(afterAdd.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(afterAdd.editor.history);
    editor.dispose();
  });

  test('notifies for an invalid scale and preserves head, notes, and selection', () => {
    const base = createDefaultProject();
    const note = {
      id: 'scale-unchanged-note' as NoteId,
      trackId: base.tracks[0]!.id,
      pitch: { basisId: base.space.basis.id, coord: { u: 0, v: 0 } },
      start: 0 as Tick,
      duration: 480 as TickDuration,
      velocity: 96 as Velocity,
    } satisfies Note;
    const project = deepFreeze({ ...base, notes: [note] });
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 5000 as Tick,
        selection: [note.id],
      },
    });
    const before = editor.getSnapshot();
    dispatch(editor, {
      type: 'set-scale-at-head',
      scale: { fifths: 8, mode: 'major' },
    });
    expect(editor.getSnapshot().notices).toHaveLength(1);
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);

    dispatch(editor, {
      type: 'set-scale-at-head',
      scale: { fifths: 1, mode: 'major' },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(5000);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.project.notes).toEqual([note]);

    dispatch(editor, { type: 'delete-scale-at-head' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(5000);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.project.notes).toEqual([note]);
    dispatch(editor, { type: 'add-scale-point-at-head' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(5000);
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    expect(editor.getSnapshot().editor.project.notes).toEqual([note]);
    editor.dispose();
  });

  test('creates ruler marks for explicit scale points in tempo, meter, scale order', () => {
    const base = createDefaultProject();
    const editor = createRuntime({
      project: deepFreeze({
        ...base,
        tempoMap: [{ at: 3840 as Tick, microsecondsPerQuarter: 600_000 }],
        meterMap: [{ at: 3840 as Tick, numerator: 3, denominator: 4 }],
        scaleMap: [{ at: 3840 as Tick, scale: { fifths: 1, mode: 'major' } }],
      }),
    });
    expect(
      editor
        .getSnapshot()
        .scene.ruler.marks.filter(({ tick }) => tick === 3840)
        .map(({ kind, label }) => ({ kind, label })),
    ).toEqual([
      { kind: 'tempo', label: '♩100' },
      { kind: 'meter', label: '3/4' },
      { kind: 'scale', label: 'G' },
    ]);
    expect(
      editor
        .getSnapshot()
        .scene.ruler.marks.some(({ kind }) => kind === 'scale'),
    ).toBe(true);
    editor.dispose();
  });

  test('notifies invalid values, allows playback edits, and ignores edits during a gesture', async () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [
        {
          id: 'time-map-note' as NoteId,
          trackId: base.tracks[0]!.id,
          pitch: {
            basisId: base.space.basis.id,
            coord: { u: 0, v: 0 },
          },
          start: 0 as Tick,
          duration: 480 as TickDuration,
          velocity: 96 as Velocity,
        } satisfies Note,
      ],
    });
    const editor = createRuntime({ project });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 19 });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 301 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 33,
      denominator: 4,
    });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 3,
    });
    expect(editor.getSnapshot().editor.project).toBe(project);
    expect(editor.getSnapshot().notices).toHaveLength(4);

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60);
    if (key === undefined) throw new Error('keyboard key is not visible');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.centerRect.x + key.centerRect.width / 2,
        y: key.centerRect.y + key.centerRect.height / 2,
      },
      pointerId: 2,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    const gestureProject = editor.getSnapshot().editor.project;
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    dispatch(editor, {
      type: 'set-scale-at-head',
      scale: { fifths: 1, mode: 'major' },
    });
    dispatch(editor, { type: 'add-tempo-point-at-head' });
    dispatch(editor, { type: 'add-meter-point-at-head' });
    dispatch(editor, { type: 'add-scale-point-at-head' });
    expect(editor.getSnapshot().editor.project).toBe(gestureProject);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);
    const playingProject = editor.getSnapshot().editor.project;
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.project).not.toBe(playingProject);
    expect(editor.getSnapshot().editor.project.tempoMap).not.toEqual(
      playingProject.tempoMap,
    );
    expect(editor.getSnapshot().editor.project.meterMap).not.toEqual(
      playingProject.meterMap,
    );
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().notices).toHaveLength(4);
    editor.dispose();
  });
});
