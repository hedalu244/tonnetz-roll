import { describe, expect, test } from 'vitest';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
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
import { defaultLoopRange } from '../../src/application/editor';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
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
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import { DEFAULT_APP_CONFIG, NOOP_CONFIG_STORAGE } from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function idleAudioPort(): AudioPort {
  const initialTime = makeAudioSeconds(0);
  if (!initialTime.ok) throw new Error('zero is a valid audio time');
  return {
    ensureReady: async () => ok(undefined),
    now: () => initialTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

const IDLE_TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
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
    createNewProject: createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  return createEditor(initial, {
    nextNoteId: idFactory,
    nextTrackId: () => 'unused-track-id',
    nextRunId: () => 'runtime-run',
    audio: idleAudioPort(),
    timers: IDLE_TIMERS,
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
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area,
    point,
    pointerId,
  });
  dispatchEditorIntent(editor, { type: 'pointer-up', pointerId, point });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

describe('C12 runtime', () => {
  test('moves the head to the start, end, and neighboring bars without history', async () => {
    const empty = createRuntime();
    dispatch(empty, { type: 'shortcut', command: 'head-end' });
    expect(empty.getSnapshot().editor.session.editHead).toBe(0);
    expect(empty.getSnapshot().editor.history.past).toHaveLength(0);
    empty.dispose();

    const project = createDefaultProject();
    const note = noteFor(
      project,
      'head-navigation',
      { u: 0, v: 0 },
      {
        start: 40_000 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        editHead: 3_900 as Tick,
      },
    });
    const initialHistory = editor.getSnapshot().editor.history;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3_840);
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(7_680);
    dispatch(editor, { type: 'shortcut', command: 'head-end' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(40_240);
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().editor.history).toBe(initialHistory);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);

    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().editor.history).toBe(initialHistory);
    editor.dispose();
  });

  test('scrubs the edit head with nearest snapping without adding history', () => {
    const editor = createRuntime();
    const initial = editor.getSnapshot();
    const { timeAxis, layout } = initial.scene.geometry;
    const rulerY = layout.ruler.y + layout.ruler.height / 2;
    const pressPoint = {
      x: tickToX(timeAxis, 250 as Tick),
      y: rulerY,
    };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pressPoint,
      pointerId: 5,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);

    const at240 = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 275 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(at240);

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 8,
      point: { x: tickToX(timeAxis, 480 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 360 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);

    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 480 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('sets a loop with a ruler right-drag, previews it, and clears it on click', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const { timeAxis, layout } = scene.geometry;
    const y = layout.ruler.y + layout.ruler.height / 2;
    const start = { x: tickToX(timeAxis, 240 as Tick), y };
    const end = { x: tickToX(timeAxis, 960 as Tick), y };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 41,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 41, point: end });
    expect(editor.getSnapshot().scene.ruler.loop).toEqual({
      x: start.x,
      width: end.x - start.x,
      enabled: true,
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 41, point: end });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);

    const previewStart = { x: tickToX(timeAxis, 1200 as Tick), y };
    const previewEnd = { x: tickToX(timeAxis, 1920 as Tick), y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: previewStart,
      pointerId: 42,
      button: 'right',
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 42,
      point: previewEnd,
    });
    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);

    const click = { x: tickToX(timeAxis, 480 as Tick), y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 43,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 43, point: click });
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    editor.dispose();
  });

  test('creates the default loop range when toggled without a range', () => {
    const project = { ...createDefaultProject(), ppq: 480 };
    const cases: readonly Readonly<{
      project: Project;
      end: number;
    }>[] = [
      { project, end: 1920 },
      {
        project: {
          ...project,
          notes: [
            noteFor(
              project,
              'loop-end-2000',
              { u: 0, v: 0 },
              {
                start: 1520 as Tick,
                duration: 480 as TickDuration,
              },
            ),
          ],
        },
        end: 3840,
      },
      {
        project: {
          ...project,
          notes: [
            noteFor(
              project,
              'loop-end-1920',
              { u: 0, v: 0 },
              {
                start: 1440 as Tick,
                duration: 480 as TickDuration,
              },
            ),
          ],
        },
        end: 1920,
      },
      {
        project: {
          ...project,
          notes: [
            noteFor(
              project,
              'loop-meter-change',
              { u: 0, v: 0 },
              {
                start: 1520 as Tick,
                duration: 480 as TickDuration,
              },
            ),
          ],
          meterMap: [
            { at: 0 as Tick, numerator: 4, denominator: 4 },
            { at: 1920 as Tick, numerator: 3, denominator: 4 },
          ],
        },
        end: 3360,
      },
    ];

    for (const { project: caseProject, end } of cases) {
      const editor = createRuntime({ project: caseProject });
      dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

      const snapshot = editor.getSnapshot();
      expect(snapshot.editor.session.loop).toEqual({ start: 0, end });
      expect(snapshot.editor.session.loopEnabled).toBe(true);
      expect(snapshot.scene.ruler.loop?.enabled).toBe(true);
      editor.dispose();
    }

    const alreadyEnabled = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        loopEnabled: true,
      },
    });
    dispatch(alreadyEnabled, { type: 'shortcut', command: 'toggle-loop' });
    expect(alreadyEnabled.getSnapshot().editor.session.loop).toEqual({
      start: 0,
      end: 1920,
    });
    expect(alreadyEnabled.getSnapshot().editor.session.loopEnabled).toBe(true);
    expect(alreadyEnabled.getSnapshot().scene.ruler.loop?.enabled).toBe(true);
    alreadyEnabled.dispose();
  });

  test.each([true, false])(
    'toggles an existing loop without changing its range from %s',
    (loopEnabled) => {
      const project = { ...createDefaultProject(), ppq: 480 };
      const loop = { start: 240 as Tick, end: 960 as Tick };
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          loop,
          loopEnabled,
        },
      });

      dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

      const snapshot = editor.getSnapshot();
      expect(snapshot.editor.session.loop).toEqual(loop);
      expect(snapshot.editor.session.loopEnabled).toBe(!loopEnabled);
      expect(snapshot.scene.ruler.loop?.enabled).toBe(!loopEnabled);
      editor.dispose();
    },
  );

  test('returns a frozen default range and propagates invalid note endpoints', () => {
    const project = deepFreeze({ ...createDefaultProject(), ppq: 480 });
    const result = defaultLoopRange(project);
    expect(result).toEqual({
      ok: true,
      value: { start: 0, end: 1920 },
    });
    if (result.ok) expect(Object.isFrozen(result.value)).toBe(true);

    const invalidProject = deepFreeze({
      ...project,
      notes: [
        noteFor(
          project,
          'loop-invalid-end',
          { u: 0, v: 0 },
          {
            start: Number.MAX_SAFE_INTEGER as Tick,
            duration: 1 as TickDuration,
          },
        ),
      ],
    });
    expect(defaultLoopRange(invalidProject)).toMatchObject({
      ok: false,
      error: { code: 'invalid-tick' },
    });
  });

  test('does not add loop changes to editor history', () => {
    const editor = createRuntime();
    const history = editor.getSnapshot().editor.history;

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

    expect(editor.getSnapshot().editor.history).toBe(history);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('keeps a created range when toggled after notes extend the project', () => {
    const project = { ...createDefaultProject(), ppq: 480 };
    const initialNote = noteFor(
      project,
      'loop-kept',
      { u: 0, v: 0 },
      {
        start: 1520 as Tick,
        duration: 480 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [initialNote] },
      session: {
        ...createDefaultSession(project),
        editHead: 4000 as Tick,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    const originalRange = editor.getSnapshot().editor.session.loop;
    expect(originalRange).toEqual({ start: 0, end: 3840 });

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loop).toEqual(originalRange);
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 64)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(
      Math.max(
        ...editor
          .getSnapshot()
          .editor.project.notes.map((note) => note.start + note.duration),
      ),
    ).toBeGreaterThan(3840);

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loop).toEqual(originalRange);
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    editor.dispose();
  });

  test('recreates the default range from the current project after clearing it', () => {
    const project = { ...createDefaultProject(), ppq: 480 };
    const initialNote = noteFor(
      project,
      'loop-recreated',
      { u: 0, v: 0 },
      {
        start: 1520 as Tick,
        duration: 480 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [initialNote] },
      session: {
        ...createDefaultSession(project),
        editHead: 4000 as Tick,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 0,
      end: 3840,
    });

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 64)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    const scene = editor.getSnapshot().scene;
    const click = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 44,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 44, point: click });
    expect(editor.getSnapshot().editor.session.loop).toBeNull();

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 0,
      end: 5760,
    });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    editor.dispose();
  });

  test('commits a loop range after previewing it during playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-playback-lock', { u: 0, v: 0 });
    const editor = createRuntime({ project: { ...project, notes: [note] } });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    const scene = editor.getSnapshot().scene;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 240 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    const end = {
      x: tickToX(scene.geometry.timeAxis, 960 as Tick),
      y: start.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 44,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 44, point: end });
    const preview = editor.getSnapshot();
    expect(preview.gestureActive).toBe(true);
    expect(preview.editor.session.loop).toBeNull();
    expect(preview.scene.ruler.loop).toEqual({
      x: start.x,
      width: end.x - start.x,
      enabled: true,
    });

    dispatch(editor, { type: 'pointer-up', pointerId: 44, point: end });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('cancels a loop-range preview during playback without changing the session', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-cancel-playback', { u: 0, v: 0 });
    const originalLoop = { start: 240 as Tick, end: 960 as Tick };
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        loop: originalLoop,
        loopEnabled: true,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();

    const scene = editor.getSnapshot().scene;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 1200 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    const end = {
      x: tickToX(scene.geometry.timeAxis, 1920 as Tick),
      y: start.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 45,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 45, point: end });
    dispatch(editor, { type: 'shortcut', command: 'cancel' });

    expect(editor.getSnapshot().editor.session.loop).toEqual(originalLoop);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('clears a loop with a ruler right-click during playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-clear-playback', { u: 0, v: 0 });
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        loop: { start: 240 as Tick, end: 960 as Tick },
        loopEnabled: true,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();

    const scene = editor.getSnapshot().scene;
    const click = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 46,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 46, point: click });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test.each(['cancel-gesture', 'shortcut', 'app-hidden'] as const)(
    'restores the original head when cancelled through %s',
    (cancelPath) => {
      const project = createDefaultProject();
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
        },
      });
      const scene = editor.getSnapshot().scene;
      const point = {
        x: tickToX(scene.geometry.timeAxis, 240 as Tick),
        y:
          scene.geometry.layout.ruler.y +
          scene.geometry.layout.ruler.height / 2,
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'ruler',
        point,
        pointerId: 12,
      });
      dispatch(editor, {
        type: 'pointer-move',
        pointerId: 12,
        point: { ...point, x: tickToX(scene.geometry.timeAxis, 960 as Tick) },
      });
      expect(editor.getSnapshot().editor.session.editHead).toBe(960);

      if (cancelPath === 'cancel-gesture') {
        dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
      } else if (cancelPath === 'shortcut') {
        dispatch(editor, { type: 'shortcut', command: 'cancel' });
      } else {
        dispatch(editor, { type: 'app-hidden' });
      }

      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      expect(editor.getSnapshot().gestureActive).toBe(false);
      expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
      editor.dispose();
    },
  );

  test('clamps head scrubbing to both visible roll edges', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const { layout } = scene.geometry;
    const rulerY = layout.ruler.y + layout.ruler.height / 2;

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: layout.roll.x, y: rulerY },
      pointerId: 21,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x - 500, y: rulerY },
    });
    const atLeftEdge = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x, y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(atLeftEdge);

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width + 500, y: rulerY },
    });
    const atRightEdge = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width, y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(atRightEdge);
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width + 500, y: rulerY },
    });
    editor.dispose();
  });

  test('blocks viewport changes, note input, and shortcuts during head scrubbing', () => {
    const project = createDefaultProject();
    const existing = noteFor(project, 'scrub-block-note', { u: 0, v: 0 });
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
    });
    const initial = editor.getSnapshot();
    const scene = initial.scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 240 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 31,
    });
    const active = editor.getSnapshot();
    const viewport = active.editor.session.viewport;
    const projectBefore = active.editor.project;

    dispatch(editor, {
      type: 'zoom-time',
      factor: 2,
      anchorX: point.x,
    });
    dispatch(editor, { type: 'scroll-time', deltaX: 80 });
    dispatch(editor, { type: 'scroll-pitch', deltaY: 80 });
    dispatch(editor, { type: 'pan-tonnetz', deltaX: 80 });
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);

    const key = scene.keyboard.keys.find(({ midi }) => midi === 64)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.rect.x + key.rect.width / 2,
        y: key.centerY,
      },
      pointerId: 32,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: {
        x: key.rect.x + key.rect.width / 2,
        y: key.centerY,
      },
      pointerId: 32,
    });
    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().editor.project).toBe(projectBefore);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('begins a timeline scrub without stopping playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'scrub-playback-note',
      { u: 0, v: 0 },
      {
        duration: 960 as TickDuration,
      },
    );
    const editor = createRuntime({ project: { ...project, notes: [note] } });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    const scene = editor.getSnapshot().scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 41,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    dispatch(editor, { type: 'pointer-up', pointerId: 41, point });
    editor.dispose();
  });

  test('keeps timeline click behavior as a snapped one-shot seek', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 250 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 51,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'pointer-up', pointerId: 51, point });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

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
      (candidate) => candidate.kind === 'grid' && candidate.tick === 240,
    )!;
    const rollPoint = { x: cellLine.x + 1, y: row.y };
    finishPointer(roll, 'roll', rollPoint);
    expect(roll.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(roll.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    expect(roll.getSnapshot().editor.session.editHead).toBe(240);
    expect(roll.getSnapshot().editor.history.past).toHaveLength(1);
    roll.dispose();
  });

  test('uses one grid cell for clicks from every input area and after a drag returns near its anchor', () => {
    const quarterRoll = createRuntime();
    dispatch(quarterRoll, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const rollScene = quarterRoll.getSnapshot().scene;
    const rollRow = rollScene.pitchRows.find(({ midi }) => midi === 60)!;
    const rollPoint = {
      x: tickToX(rollScene.geometry.timeAxis, 100 as Tick),
      y: rollRow.y,
    };
    finishPointer(quarterRoll, 'roll', rollPoint);
    expect(quarterRoll.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    quarterRoll.dispose();

    const quarterKeyboard = createRuntime();
    dispatch(quarterKeyboard, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const key = quarterKeyboard
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(quarterKeyboard, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(
      quarterKeyboard.getSnapshot().editor.project.notes[0]?.duration,
    ).toBe(960);
    quarterKeyboard.dispose();

    const quarterTonnetz = createRuntime();
    dispatch(quarterTonnetz, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const node = quarterTonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        ({ midi, coord }) => midi === 60 && coord.u === 0 && coord.v === 0,
      )!;
    finishPointer(quarterTonnetz, 'tonnetz', node.center);
    expect(quarterTonnetz.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    quarterTonnetz.dispose();

    const unsnapped = createRuntime();
    dispatch(unsnapped, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    dispatch(unsnapped, { type: 'set-snap-enabled', value: false });
    const unsnappedKey = unsnapped
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(unsnapped, 'keyboard', {
      x: unsnappedKey.rect.x + unsnappedKey.rect.width / 2,
      y: unsnappedKey.centerY,
    });
    expect(unsnapped.getSnapshot().editor.project.notes[0]?.duration).toBe(960);
    unsnapped.dispose();

    const returnedDrag = createRuntime();
    dispatch(returnedDrag, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    dispatch(returnedDrag, {
      type: 'set-head-after-insert',
      value: 'drag-end',
    });
    const dragKey = returnedDrag
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const start = {
      x: dragKey.rect.x + dragKey.rect.width / 2,
      y: dragKey.centerY,
    };
    dispatch(returnedDrag, {
      type: 'pointer-down',
      area: 'keyboard',
      point: start,
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-move',
      point: { x: start.x + 8, y: start.y },
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-move',
      point: { x: start.x + 2, y: start.y },
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-up',
      point: { x: start.x + 2, y: start.y },
      pointerId: 42,
    });
    expect(returnedDrag.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    expect(returnedDrag.getSnapshot().editor.session.editHead).toBe(960);
    returnedDrag.dispose();
  });

  test('uses triplet lines for seeking, click length, and grid rounding state', () => {
    const editor = createRuntime();
    dispatch(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0.5, kind: 'triplet', swing: 0 },
    });
    expect(editor.getSnapshot().gridRounded).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(320);
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 320,
      duration: 320,
    });
    editor.dispose();
  });

  test('rejects invalid grids with a notice and toggles snapping by shortcut', () => {
    const editor = createRuntime();
    const originalGrid = editor.getSnapshot().editor.session.grid;
    dispatch(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0, kind: 'straight', swing: 0 },
    });
    expect(editor.getSnapshot().editor.session.grid).toBe(originalGrid);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      'スナップ間隔の設定が無効です。',
    );

    dispatch(editor, { type: 'shortcut', command: 'toggle-snap' });
    expect(editor.getSnapshot().editor.session.snapEnabled).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'toggle-snap' });
    expect(editor.getSnapshot().editor.session.snapEnabled).toBe(true);
    editor.dispose();
  });

  test('uses the same floored roll anchor in either direction and retains Tonnetz coordinates', () => {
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
    expect(rollRight.getSnapshot().scene.editHead.x).toBe(
      tickToX(rightScene.geometry.timeAxis, 240 as Tick),
    );
    dispatch(rollRight, {
      type: 'pointer-up',
      point: { x: rightPoint.x + 30, y: rightPoint.y },
      pointerId: 4,
    });
    expect(rollRight.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 480,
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
    expect(rollLeft.getSnapshot().scene.editHead.x).toBe(
      tickToX(leftScene.geometry.timeAxis, 240 as Tick),
    );
    dispatch(rollLeft, {
      type: 'pointer-up',
      point: { x: leftPoint.x - 30, y: leftPoint.y },
      pointerId: 5,
    });
    expect(rollLeft.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 0,
      duration: 240,
    });
    rollLeft.dispose();
  });

  test('piano-roll endpoints are independent of the pressed position and viewport origin', () => {
    const project = createDefaultProject();
    for (const pressedTick of [250, 470]) {
      const editor = createRuntime({ project });
      const scene = editor.getSnapshot().scene;
      const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
      const start = {
        x: tickToX(scene.geometry.timeAxis, pressedTick as Tick),
        y: row.y,
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: start,
        pointerId: pressedTick,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: {
          ...start,
          x: tickToX(scene.geometry.timeAxis, 640 as Tick),
        },
        pointerId: pressedTick,
      });
      expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
        start: 240,
        duration: 480,
      });
      editor.dispose();
    }

    const sameCellLeft = createRuntime({ project });
    const leftScene = sameCellLeft.getSnapshot().scene;
    const leftRow = leftScene.pitchRows.find(({ midi }) => midi === 60)!;
    const leftStart = {
      x: tickToX(leftScene.geometry.timeAxis, 470 as Tick),
      y: leftRow.y,
    };
    dispatch(sameCellLeft, {
      type: 'pointer-down',
      area: 'roll',
      point: leftStart,
      pointerId: 470,
    });
    dispatch(sameCellLeft, {
      type: 'pointer-up',
      point: {
        ...leftStart,
        x: tickToX(leftScene.geometry.timeAxis, 300 as Tick),
      },
      pointerId: 470,
    });
    expect(sameCellLeft.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    sameCellLeft.dispose();

    const session = createDefaultSession(project);
    const scrolled = createRuntime({
      project,
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1200 as Tick },
      },
    });
    const scrolledScene = scrolled.getSnapshot().scene;
    const scrolledRow = scrolledScene.pitchRows.find(
      ({ midi }) => midi === 60,
    )!;
    const scrolledStart = {
      x: tickToX(scrolledScene.geometry.timeAxis, 1600 as Tick),
      y: scrolledRow.y,
    };
    dispatch(scrolled, {
      type: 'pointer-down',
      area: 'roll',
      point: scrolledStart,
      pointerId: 1600,
    });
    dispatch(scrolled, {
      type: 'pointer-up',
      point: {
        ...scrolledStart,
        x: tickToX(scrolledScene.geometry.timeAxis, 1840 as Tick),
      },
      pointerId: 1600,
    });
    expect(
      scrolled.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    expect(scrolled.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 1440,
      duration: 480,
    });
    scrolled.dispose();
  });

  test('roll gesture moves only the scene head until commit, then cancel and undo restore the prior head', () => {
    const project = createDefaultProject();
    const previousHead = 600 as Tick;
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: previousHead },
    });
    const initial = editor.getSnapshot();
    const row = initial.scene.pitchRows.find(({ midi }) => midi === 60)!;
    const point = {
      x: tickToX(initial.scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 16,
    });
    expect(editor.getSnapshot().scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, 240 as Tick),
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, previousHead),
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 17,
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 17,
      point: { ...point, x: point.x - 30 },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);
    editor.dispose();
  });

  test('drag-end roll gestures move the displayed cross-section during the drag', () => {
    const project = createDefaultProject();
    const activeNote = noteFor(
      project,
      'head-cross-section',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [activeNote] },
      session: {
        ...createDefaultSession(project),
        headAfterInsert: 'drag-end',
      },
    });
    const initial = editor.getSnapshot();
    const row = initial.scene.pitchRows.find(({ midi }) => midi === 60)!;
    const start = {
      x: tickToX(initial.scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 19,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 19,
      point: {
        ...start,
        x: tickToX(initial.scene.geometry.timeAxis, 500 as Tick),
      },
    });

    const moving = editor.getSnapshot();
    expect(moving.scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, 480 as Tick),
    );
    expect(moving.editor.session.editHead).toBe(0);
    expect(
      moving.scene.pitchBands.find(({ midi }) => midi === 60)?.glow,
    ).toEqual({
      level: 'active',
      colorIndex: 0,
    });
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(
      editor.getSnapshot().scene.pitchBands.find(({ midi }) => midi === 60)
        ?.glow ?? null,
    ).toBeNull();
    editor.dispose();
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
    expect(editor.getSnapshot().scene.roll.previews[0]?.valid).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(0);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('moves the edit head to the chosen endpoint after insertion and restores it on undo', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'set-head-after-insert', value: 'drag-end' });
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

  test('moves the head to the piano-roll note endpoint and restores the previous position on undo', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 600 as Tick,
        headAfterInsert: 'drag-end',
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 18,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { ...start, x: start.x + 30 },
      pointerId: 18,
    });

    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 480,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(720);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();
  });

  test('selecting a piano-roll note leaves the edit head unchanged', () => {
    const project = createDefaultProject();
    const existing = noteFor(
      project,
      'selected',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
      session: {
        ...createDefaultSession(project),
        editHead: 600 as Tick,
      },
    });
    const note = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === existing.id)!;
    const point = {
      x: note.rect.x + note.rect.width / 2,
      y: note.rect.y + note.rect.height / 2,
    };
    finishPointer(editor, 'roll', point);

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      existing.id,
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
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

  test('moves the edit head for a complete duplicate without adding history', () => {
    const project = createDefaultProject();
    const existing = noteFor(
      project,
      'existing',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
      session: {
        ...createDefaultSession(project),
        editHead: 240 as Tick,
        headAfterInsert: 'drag-end',
      },
    });
    const scene = editor.getSnapshot().scene;
    const node = scene.tonnetz.nodes.find(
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
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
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
