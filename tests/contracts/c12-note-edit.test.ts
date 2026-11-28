import { describe, expect, test } from 'vitest';
import { gridMapWithDefaults, timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { EditorController } from '../../src/application/interaction';
import { createEditor, type EditorInitialState } from '../../src/runtime';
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
  Tick,
  TrackId,
} from '../../src/core/model';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { pitchFromMidi } from '../../src/core/midi';
import { tickToX, xToTick } from '../../src/core/geometry';
import type { AudioPort, TimerPort } from '../../src/ports';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { deepFreeze } from '../fixtures/project';
import { createPitchSystemFixture } from '../fixtures/pitch';
import {
  DEGENERATE_TONNETZ_DEFORMATION,
  defaultResolvedTonnetzShape,
} from '../fixtures/tonnetz-shapes';
import { mapPointerContext } from '../fixtures/mouse-bindings';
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
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const NO_MODIFIERS = Object.freeze({ ctrl: false, shift: false, alt: false });
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note edit runtime fixture is invalid');
  return result.value;
}

function note(
  project: Project,
  id: string,
  trackId: TrackId,
  midiNumber: number,
  start: number,
  duration = 240,
): Note {
  const spaceProjection = {
    horizontalForm: defaultResolvedTonnetzShape().horizontalForm,
  };
  const pitch = required(
    pitchFromMidi(
      project.space,
      required(makeMidiNote(midiNumber)),
      DEFAULT_MIDI_REFERENCE,
      spaceProjection,
    ),
  );
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function audioPort(onSchedule: () => void = () => undefined): AudioPort {
  const now = required(makeAudioSeconds(0));
  return {
    ensureReady: async () => ok(undefined),
    now: () => now,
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

function runtime(
  project: Project,
  selection: readonly NoteId[] = [],
  overrides: Partial<EditorInitialState> = {},
  ids: () => string = (() => {
    let value = 0;
    return () => `edit-${++value}`;
  })(),
  onSchedule: () => void = () => undefined,
): EditorController {
  const session = createDefaultSession(project);
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...session,
      velocityLaneVisible: false,
      ...overrides.session,
      velocityLaneMinimized:
        overrides.session?.velocityLaneVisible === true
          ? false
          : (overrides.session?.velocityLaneMinimized ?? false),
      selection,
    },
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition:
      overrides.pitchSystemDefinition ?? DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: overrides.initialFile ?? null,
  });
  return createEditor(initial, {
    nextNoteId: ids,
    nextTrackId: () => 'unused-track-id',
    nextRunId: () => 'note-edit-run',
    audio: audioPort(onSchedule),
    timers: TIMERS,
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

function rectangle(editor: EditorController, id: string) {
  const target = editor
    .getSnapshot()
    .scene.roll.notes.find((item) => item.id === id);
  if (target === undefined) throw new Error(`note ${id} is not visible`);
  return target.rect;
}

function center(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function clickNote(editor: EditorController, id: string): void {
  const point = center(rectangle(editor, id));
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point,
    pointerId: 3,
    modifiers: NO_MODIFIERS,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point,
    pointerId: 3,
    modifiers: NO_MODIFIERS,
  });
}

function noteProject() {
  const base = createDefaultProject();
  const secondTrack = {
    id: 'track-2' as TrackId,
    name: 'Track 2',
    midiChannel: 1,
    color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
    passthrough: [],
  };
  const project: Project = {
    ...base,
    tracks: [...base.tracks, secondTrack],
    notes: [
      note(base, 'move-me', base.tracks[0]!.id, 60, 480),
      note(
        { ...base, tracks: [...base.tracks, secondTrack] },
        'other-track',
        secondTrack.id,
        64,
        960,
      ),
    ],
  };
  return deepFreeze(project);
}

function velocityProject(starts: readonly number[]): Project {
  const base = createDefaultProject();
  return deepFreeze({
    ...base,
    notes: starts.map((start, index) =>
      note(base, `velocity-${index}`, base.tracks[0]!.id, 60 + index, start),
    ),
  });
}

describe('C12 note edit runtime', () => {
  test('keeps note movement, resizing, and velocity editing when Tonnetz transform is unavailable', () => {
    const project = noteProject();
    const config = deepFreeze({
      ...DEFAULT_APP_CONFIG,
      tonnetzDeformation: DEGENERATE_TONNETZ_DEFORMATION,
    });

    const moveEditor = runtime(project, [], { config });
    expect(moveEditor.getSnapshot().scene.geometry.tonnetz).toBeNull();
    const movePoint = center(rectangle(moveEditor, 'move-me'));
    dispatchEditorIntent(moveEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: movePoint,
      pointerId: 84,
    });
    dispatchEditorIntent(moveEditor, {
      type: 'pointer-move',
      point: { x: movePoint.x + 40, y: movePoint.y },
      pointerId: 84,
    });
    dispatchEditorIntent(moveEditor, {
      type: 'pointer-up',
      point: { x: movePoint.x + 40, y: movePoint.y },
      pointerId: 84,
    });
    expect(
      moveEditor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'move-me')?.start,
    ).not.toBe(project.notes.find(({ id }) => id === 'move-me')?.start);
    moveEditor.dispose();

    const withDragAction = (action: 'resize-left' | 'velocity-drag') => {
      const bindings = mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'note-body',
        (binding) => (binding.trigger.kind === 'drag' ? null : binding),
      ).concat([
        {
          contexts: ['note-body'],
          trigger: { kind: 'drag' as const, button: 'left' as const },
          modifiers: [],
          action: { kind: action },
        },
      ]);
      return runtime(project, [], {
        config: { ...config, mouse: { ...config.mouse, bindings } },
      });
    };

    const resizeEditor = withDragAction('resize-left');
    const resizePoint = center(rectangle(resizeEditor, 'move-me'));
    dispatchEditorIntent(resizeEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: resizePoint,
      pointerId: 85,
    });
    dispatchEditorIntent(resizeEditor, {
      type: 'pointer-move',
      point: { x: resizePoint.x - 40, y: resizePoint.y },
      pointerId: 85,
    });
    dispatchEditorIntent(resizeEditor, {
      type: 'pointer-up',
      point: { x: resizePoint.x - 40, y: resizePoint.y },
      pointerId: 85,
    });
    const resized = resizeEditor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'move-me');
    expect(resized?.start).toBeLessThan(project.notes[0]!.start);
    expect(resized!.start + resized!.duration).toBe(
      project.notes[0]!.start + project.notes[0]!.duration,
    );
    resizeEditor.dispose();

    const velocityEditor = withDragAction('velocity-drag');
    const velocityPoint = center(rectangle(velocityEditor, 'move-me'));
    dispatchEditorIntent(velocityEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: velocityPoint,
      pointerId: 86,
    });
    dispatchEditorIntent(velocityEditor, {
      type: 'pointer-move',
      point: { x: velocityPoint.x, y: velocityPoint.y - 20 },
      pointerId: 86,
    });
    dispatchEditorIntent(velocityEditor, {
      type: 'pointer-up',
      point: { x: velocityPoint.x, y: velocityPoint.y - 20 },
      pointerId: 86,
    });
    expect(
      velocityEditor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'move-me')?.velocity,
    ).not.toBe(96);
    velocityEditor.dispose();
  });

  test('resolves a configured body drag to left resize', () => {
    const project = noteProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) => (binding.trigger.kind === 'drag' ? null : binding),
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'resize-left' },
      },
    ]);
    const editor = runtime(project, [], {
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const point = center(rectangle(editor, 'move-me'));
    const initialRect = rectangle(editor, 'move-me');
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 85,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: point.x - 40, y: point.y },
      pointerId: 85,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().scene.roll.previews[0]?.rect.x).toBeLessThan(
      initialRect.x,
    );
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: point.x - 40, y: point.y },
      pointerId: 85,
    });

    const edited = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'move-me');
    if (edited === undefined) throw new Error('edited note is missing');
    expect(edited.start).toBeLessThan(project.notes[0]!.start);
    expect(edited.start + edited.duration).toBe(
      project.notes[0]!.start + project.notes[0]!.duration,
    );
    editor.dispose();
  });

  test('resolves a configured body drag to velocity editing', () => {
    const project = noteProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) => (binding.trigger.kind === 'drag' ? null : binding),
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'velocity-drag' },
      },
    ]);
    const run = (velocityLaneVisible: boolean) => {
      const editor = runtime(project, [], {
        session: {
          ...createDefaultSession(project),
          velocityLaneVisible,
        },
        config: {
          ...DEFAULT_APP_CONFIG,
          mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
        },
      });
      const scene = editor.getSnapshot().scene;
      const valueAreaHeight = scene.geometry.velocityValueArea.height;
      const point = center(rectangle(editor, 'move-me'));
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId: 86,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-move',
        point: { x: point.x, y: point.y - 20 },
        pointerId: 86,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point: { x: point.x, y: point.y - 20 },
        pointerId: 86,
      });
      const velocity = editor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'move-me')?.velocity;
      editor.dispose();
      return { velocity, valueAreaHeight };
    };
    const visibleVelocity = run(true);
    const hiddenVelocity = run(false);
    expect(visibleVelocity.valueAreaHeight).toBe(87);
    expect(visibleVelocity.velocity).not.toBe(96);
    // 127 × 20 / 87 ≈ 29.2 を四捨五入して、96 に足す。
    expect(visibleVelocity.velocity).toBe(125);
    expect(hiddenVelocity.velocity).toBe(visibleVelocity.velocity);
  });

  test('quantize, split, join, and track move each undo as one edit', () => {
    const base = noteProject();
    const firstId = required(makeNoteId('move-me'));
    const quantizeProject = deepFreeze({
      ...base,
      notes: [
        { ...base.notes[0]!, start: required(makeTick(510)) },
        base.notes[1]!,
      ],
    });
    const quantizeEditor = runtime(quantizeProject, [firstId], {
      session: {
        ...createDefaultSession(quantizeProject),
        editHead: required(makeTick(650)),
      },
    });
    dispatchEditorIntent(quantizeEditor, {
      type: 'shortcut',
      command: 'quantize-selection',
    });
    expect(
      quantizeEditor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'move-me')?.start,
    ).toBe(480);
    expect(quantizeEditor.getSnapshot().editor.session.editHead).toBe(480);
    expect(quantizeEditor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatchEditorIntent(quantizeEditor, { type: 'shortcut', command: 'undo' });
    expect(quantizeEditor.getSnapshot().editor.project).toEqual(
      quantizeProject,
    );
    expect(quantizeEditor.getSnapshot().editor.session.editHead).toBe(650);
    quantizeEditor.dispose();

    const splitProject = deepFreeze({
      ...base,
      notes: [
        {
          ...base.notes[0]!,
          start: required(makeTick(480)),
          duration: required(makeDuration(480)),
        },
        base.notes[1]!,
      ],
    });
    const splitEditor = runtime(splitProject, [firstId], {
      session: {
        ...createDefaultSession(splitProject),
        editHead: required(makeTick(600)),
      },
    });
    dispatchEditorIntent(splitEditor, {
      type: 'shortcut',
      command: 'split-at-head',
    });
    expect(splitEditor.getSnapshot().editor.project.notes).toHaveLength(3);
    expect(
      splitEditor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'move-me'),
    ).toMatchObject({ start: 480, duration: 120 });
    expect(
      splitEditor
        .getSnapshot()
        .editor.project.notes.find(
          ({ id }) => id !== 'move-me' && id !== 'other-track',
        ),
    ).toMatchObject({ start: 600, duration: 360 });
    expect(splitEditor.getSnapshot().editor.session.editHead).toBe(600);
    expect(splitEditor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatchEditorIntent(splitEditor, { type: 'shortcut', command: 'undo' });
    expect(splitEditor.getSnapshot().editor.project).toEqual(splitProject);
    splitEditor.dispose();

    const joinProject = deepFreeze({
      ...base,
      notes: [
        note(base, 'join-first', base.tracks[0]!.id, 60, 480),
        note(base, 'join-next', base.tracks[0]!.id, 60, 720, 360),
      ],
    });
    const joinEditor = runtime(joinProject, [
      required(makeNoteId('join-first')),
      required(makeNoteId('join-next')),
    ]);
    dispatchEditorIntent(joinEditor, {
      type: 'shortcut',
      command: 'join-selection',
    });
    expect(joinEditor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(joinEditor.getSnapshot().editor.project.notes[0]).toMatchObject({
      id: 'join-first',
      start: 480,
      duration: 600,
    });
    expect(joinEditor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatchEditorIntent(joinEditor, { type: 'shortcut', command: 'undo' });
    expect(joinEditor.getSnapshot().editor.project).toEqual(joinProject);
    joinEditor.dispose();

    const moveProject = noteProject();
    const moveEditor = runtime(
      moveProject,
      [required(makeNoteId('other-track'))],
      {
        session: {
          ...createDefaultSession(moveProject),
          trackViews: {
            ['track-2' as TrackId]: {
              visible: true,
              locked: false,
              muted: false,
              soloed: false,
            },
          },
        },
      },
    );
    dispatchEditorIntent(moveEditor, {
      type: 'shortcut',
      command: 'move-selection-to-edit-track',
    });
    expect(
      moveEditor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'other-track')?.trackId,
    ).toBe(moveProject.tracks[0]?.id);
    expect(moveEditor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatchEditorIntent(moveEditor, { type: 'shortcut', command: 'undo' });
    expect(moveEditor.getSnapshot().editor.project).toEqual(moveProject);
    moveEditor.dispose();
  });

  test('does nothing for an empty selection, commits playback edits, and leaves locked source notes in place', async () => {
    const source = noteProject();
    const project = deepFreeze({
      ...source,
      notes: source.notes.map((note) =>
        note.id === 'move-me'
          ? Object.freeze({ ...note, start: 60 as Tick })
          : note,
      ),
    });
    const empty = runtime(project);
    for (const command of [
      'quantize-selection',
      'split-at-head',
      'join-selection',
      'move-selection-to-edit-track',
    ] as const) {
      dispatchEditorIntent(empty, { type: 'shortcut', command });
    }
    expect(empty.getSnapshot().editor.project).toBe(project);
    expect(empty.getSnapshot().editor.history.past).toHaveLength(0);
    empty.dispose();

    const playback = runtime(project, [required(makeNoteId('move-me'))]);
    dispatchEditorIntent(playback, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    await Promise.resolve();
    await Promise.resolve();
    const before = playback.getSnapshot();
    dispatchEditorIntent(playback, {
      type: 'shortcut',
      command: 'quantize-selection',
    });
    expect(playback.getSnapshot().editor.project).not.toBe(
      before.editor.project,
    );
    expect(playback.getSnapshot().editor.history.past).toHaveLength(
      before.editor.history.past.length + 1,
    );
    expect(playback.getSnapshot().playing).toBe(true);
    playback.dispose();

    const locked = runtime(project, [required(makeNoteId('other-track'))], {
      session: {
        ...createDefaultSession(project),
        trackViews: {
          ['track-2' as TrackId]: {
            visible: true,
            locked: true,
            muted: false,
            soloed: false,
          },
        },
      },
    });
    dispatchEditorIntent(locked, {
      type: 'shortcut',
      command: 'move-selection-to-edit-track',
    });
    expect(
      locked
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'other-track')?.trackId,
    ).toBe('track-2');
    expect(locked.getSnapshot().editor.history.past).toHaveLength(0);
    locked.dispose();
  });

  test('commits a velocity drag once, supports undo, and keeps the head fixed', () => {
    const project = noteProject();
    const selected = [required(makeNoteId('move-me'))];
    const editor = runtime(project, selected, {
      session: {
        ...createDefaultSession(project),
        editHead: 1200 as Tick,
        velocityLaneVisible: true,
      },
    });
    const scene = editor.getSnapshot().scene;
    const lane = scene.velocity;
    const stem = lane?.stems.find(({ id }) => id === 'move-me');
    if (lane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const beforeHead = editor.getSnapshot().editor.session.editHead;
    const beforeHistoryLength = editor.getSnapshot().editor.history.past.length;
    const point = { x: stem.x, y: stem.y };

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point,
      pointerId: 31,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.velocity).toBe(96);
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    const endPoint = {
      x: stem.x,
      y: valueArea.y + valueArea.height + 10,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 31,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 31,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.velocity).toBe(1);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      beforeHistoryLength + 1,
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(beforeHead);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes[0]?.velocity).toBe(96);
    expect(editor.getSnapshot().editor.session.editHead).toBe(beforeHead);
    editor.dispose();
  });

  test('drags an unselected velocity tip without creating a selection', () => {
    const project = noteProject();
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const stem = lane?.stems.find(({ id }) => id === 'move-me');
    if (lane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const point = { x: stem.x, y: stem.y };
    const originalNotes = editor.getSnapshot().editor.project.notes;
    const originalHistory = editor.getSnapshot().editor.history.past.length;

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point,
      pointerId: 41,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 41,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project.notes).toEqual(originalNotes);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      originalHistory,
    );

    const currentStem = editor
      .getSnapshot()
      .scene.velocity?.stems.find(({ id }) => id === 'move-me');
    if (currentStem === undefined)
      throw new Error('velocity stem disappeared after click');
    const startPoint = { x: currentStem.x, y: currentStem.y };
    const endPoint = { x: startPoint.x, y: startPoint.y - 30 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: startPoint,
      pointerId: 42,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 42,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 42,
      modifiers: NO_MODIFIERS,
    });
    const after = editor.getSnapshot();
    expect(
      after.editor.project.notes.find(({ id }) => id === 'move-me')?.velocity,
    ).not.toBe(96);
    expect(
      after.editor.project.notes.find(({ id }) => id === 'other-track')
        ?.velocity,
    ).toBe(96);
    expect(after.editor.session.selection).toEqual([]);
    expect(after.editor.history.past).toHaveLength(originalHistory + 1);
    editor.dispose();
  });

  test('moves all selected velocities by the same delta and preserves selection order', () => {
    const base = noteProject();
    const second = {
      ...note(base, 'selected-too', base.tracks[0]!.id, 72, 720),
      velocity: required(makeVelocity(80)),
    };
    const project = deepFreeze({ ...base, notes: [...base.notes, second] });
    const selection = [
      required(makeNoteId('selected-too')),
      required(makeNoteId('move-me')),
    ];
    const editor = runtime(project, selection, {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const stem = lane?.stems.find(({ id }) => id === 'move-me');
    if (lane === null || stem === undefined)
      throw new Error('selected velocity stem is not visible');
    const startPoint = { x: stem.x, y: stem.y };
    const endPoint = { x: startPoint.x, y: startPoint.y - 20 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: startPoint,
      pointerId: 43,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 43,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 43,
      modifiers: NO_MODIFIERS,
    });
    const after = editor.getSnapshot();
    const grabbed = after.editor.project.notes.find(
      ({ id }) => id === 'move-me',
    );
    const selectedToo = after.editor.project.notes.find(
      ({ id }) => id === 'selected-too',
    );
    expect(grabbed?.velocity).not.toBe(96);
    expect((grabbed?.velocity ?? 0) - (selectedToo?.velocity ?? 0)).toBe(16);
    expect(after.editor.session.selection).toEqual(selection);
    editor.dispose();
  });

  test('selects a velocity tip outside the selection before editing it', () => {
    const project = noteProject();
    const previouslySelected = required(makeNoteId('other-track'));
    const editor = runtime(project, [previouslySelected], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const stem = lane?.stems.find(({ id }) => id === 'move-me');
    if (lane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const startPoint = { x: stem.x, y: stem.y };
    const endPoint = { x: startPoint.x, y: startPoint.y + 20 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: startPoint,
      pointerId: 44,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual(['move-me']);
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 44,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 44,
      modifiers: NO_MODIFIERS,
    });
    const after = editor.getSnapshot();
    expect(
      after.editor.project.notes.find(({ id }) => id === 'move-me')?.velocity,
    ).not.toBe(96);
    expect(
      after.editor.project.notes.find(({ id }) => id === 'other-track')
        ?.velocity,
    ).toBe(96);
    expect(after.editor.session.selection).toEqual(['move-me']);
    editor.dispose();
  });

  test('curves across unselected velocity stems as one undoable edit', () => {
    const project = velocityProject([480, 960]);
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
        editHead: required(makeTick(1200)),
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const first = lane?.stems.find(({ id }) => id === 'velocity-0');
    const second = lane?.stems.find(({ id }) => id === 'velocity-1');
    if (lane === null || first === undefined || second === undefined)
      throw new Error('velocity stems are not visible');
    const before = editor.getSnapshot().editor;
    const beforeHistory = before.history.past.length;
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    const bottom = valueArea.y + valueArea.height;
    const startPoint = { x: first.x - 10, y: bottom };
    const endPoint = { x: second.x + 10, y: bottom };

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: startPoint,
      pointerId: 45,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 45,
      modifiers: NO_MODIFIERS,
    });

    const after = editor.getSnapshot().editor;
    expect(after.project.notes.map(({ velocity }) => velocity)).toEqual([1, 1]);
    expect(after.session.selection).toEqual([]);
    expect(after.session.editHead).toBe(before.session.editHead);
    expect(after.history.past).toHaveLength(beforeHistory + 1);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project).toEqual(project);
    editor.dispose();
  });

  test('uses selection as a mask for crossed velocity stems', () => {
    const project = velocityProject([480, 960, 1440, 1920]);
    const selection = [
      required(makeNoteId('velocity-0')),
      required(makeNoteId('velocity-2')),
      required(makeNoteId('velocity-3')),
    ];
    const editor = runtime(project, selection, {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const first = lane?.stems.find(({ id }) => id === 'velocity-0');
    const third = lane?.stems.find(({ id }) => id === 'velocity-2');
    if (lane === null || first === undefined || third === undefined)
      throw new Error('velocity stems are not visible');
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    const bottom = valueArea.y + valueArea.height;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: { x: first.x - 10, y: bottom },
      pointerId: 46,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: third.x + 10, y: bottom },
      pointerId: 46,
      modifiers: NO_MODIFIERS,
    });

    const after = editor.getSnapshot().editor;
    const velocities = new Map(
      after.project.notes.map(({ id, velocity }) => [id, velocity]),
    );
    expect(velocities.get(required(makeNoteId('velocity-0')))).toBe(1);
    expect(velocities.get(required(makeNoteId('velocity-1')))).toBe(96);
    expect(velocities.get(required(makeNoteId('velocity-2')))).toBe(1);
    expect(velocities.get(required(makeNoteId('velocity-3')))).toBe(96);
    expect(after.session.selection).toEqual(selection);
    editor.dispose();
  });

  test('maps velocity curves and tip drags through the value area', () => {
    const project = velocityProject([480, 960]);
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const first = lane?.stems[0];
    const second = lane?.stems[1];
    if (lane === null || first === undefined || second === undefined)
      throw new Error('velocity stems are not visible');

    const drawCurve = (y: number, pointerId: number) => {
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'velocity',
        point: { x: first.x - 10, y },
        pointerId,
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point: { x: second.x + 10, y },
        pointerId,
        modifiers: NO_MODIFIERS,
      });
    };

    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    drawCurve(valueArea.y, 51);
    expect(
      editor.getSnapshot().editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([127, 127]);
    drawCurve(valueArea.y + valueArea.height, 52);
    expect(
      editor.getSnapshot().editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([1, 1]);
    editor.dispose();

    const initial = velocityProject([480]);
    const hundredVelocity = {
      ...initial,
      notes: initial.notes.map((item) => ({
        ...item,
        velocity: required(makeVelocity(100)),
      })),
    };
    const dragEditor = runtime(hundredVelocity, [], {
      session: {
        ...createDefaultSession(hundredVelocity),
        velocityLaneVisible: true,
      },
    });
    const dragLane = dragEditor.getSnapshot().scene.velocity;
    const stem = dragLane?.stems[0];
    if (dragLane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const startPoint = { x: stem.x, y: stem.y };
    const dragValueArea =
      dragEditor.getSnapshot().scene.geometry.velocityValueArea;
    const endPoint = {
      x: stem.x,
      y: stem.y + (dragValueArea.height * 27) / 127,
    };
    dispatchEditorIntent(dragEditor, {
      type: 'pointer-down',
      area: 'velocity',
      point: startPoint,
      pointerId: 53,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(dragEditor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 53,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(dragEditor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 53,
      modifiers: NO_MODIFIERS,
    });
    expect(dragEditor.getSnapshot().editor.project.notes[0]?.velocity).toBe(73);
    dragEditor.dispose();
  });

  test('a click on a stem away from its tip changes no value, selection, or history', () => {
    const project = velocityProject([480]);
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const stem = lane?.stems[0];
    if (lane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    const point = {
      x: stem.x,
      y: (stem.y + valueArea.y + valueArea.height) / 2,
    };
    const original = editor.getSnapshot().editor;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point,
      pointerId: 47,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 47,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project).toBe(original.project);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      original.history.past.length,
    );
    editor.dispose();
  });

  test('starts a curve on a locked tip and edits only crossed editable stems', () => {
    const project = noteProject();
    const lockedTrack = {
      visible: true,
      locked: true,
      muted: false,
      soloed: false,
    } as const;
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
        trackViews: { ['track-2' as TrackId]: lockedTrack },
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const locked = lane?.stems.find(({ id }) => id === 'other-track');
    const editable = lane?.stems.find(({ id }) => id === 'move-me');
    if (lane === null || locked === undefined || editable === undefined)
      throw new Error('velocity stems are not visible');
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: { x: locked.x, y: locked.y },
      pointerId: 48,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: {
        x: editable.x,
        y: valueArea.y + valueArea.height,
      },
      pointerId: 48,
      modifiers: NO_MODIFIERS,
    });
    const notes = new Map(
      editor
        .getSnapshot()
        .editor.project.notes.map(({ id, velocity }) => [id, velocity]),
    );
    expect(notes.get(required(makeNoteId('move-me')))).toBe(1);
    expect(notes.get(required(makeNoteId('other-track')))).toBe(96);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    editor.dispose();
  });

  test('uses the previous move as the next curve segment origin', () => {
    const project = velocityProject([480]);
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const lane = editor.getSnapshot().scene.velocity;
    const stem = lane?.stems[0];
    if (lane === null || stem === undefined)
      throw new Error('velocity stem is not visible');
    const valueArea = editor.getSnapshot().scene.geometry.velocityValueArea;
    const bottom = valueArea.y + valueArea.height;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: {
        x: stem.x - 10,
        y: valueArea.y,
      },
      pointerId: 49,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: stem.x - 5, y: bottom },
      pointerId: 49,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: stem.x + 5, y: bottom },
      pointerId: 49,
      modifiers: NO_MODIFIERS,
    });

    expect(editor.getSnapshot().editor.project.notes[0]?.velocity).toBe(1);
    editor.dispose();
  });

  test('previews curve values without changing the project and Escape cancels them', () => {
    const project = velocityProject([480, 960]);
    const editor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const before = editor.getSnapshot();
    const lane = before.scene.velocity;
    const first = lane?.stems[0];
    const last = lane?.stems.at(-1);
    if (lane === null || first === undefined || last === undefined)
      throw new Error('velocity stems are not visible');
    const valueArea = before.scene.geometry.velocityValueArea;
    const bottom = valueArea.y + valueArea.height;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: { x: first.x - 10, y: bottom },
      pointerId: 50,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: last.x + 10, y: valueArea.y },
      pointerId: 50,
      modifiers: NO_MODIFIERS,
    });
    const preview = editor.getSnapshot();
    expect(preview.editor.project).toBe(before.editor.project);
    expect(
      preview.scene.velocity?.stems.map(({ velocity }) => velocity),
    ).not.toEqual([96, 96]);
    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    const canceled = editor.getSnapshot();
    expect(canceled.editor.project).toBe(before.editor.project);
    expect(
      canceled.scene.velocity?.stems.map(({ velocity }) => velocity),
    ).toEqual([96, 96]);
    editor.dispose();
  });

  test('commits velocity drags during playback and blocks locked tracks', () => {
    const project = noteProject();
    const playbackEditor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
      },
    });
    const playbackStem = playbackEditor
      .getSnapshot()
      .scene.velocity?.stems.find(({ id }) => id === 'move-me');
    if (playbackStem === undefined)
      throw new Error('playback velocity stem is not visible');
    dispatchEditorIntent(playbackEditor, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    const point = { x: playbackStem.x, y: playbackStem.y };
    dispatchEditorIntent(playbackEditor, {
      type: 'pointer-down',
      area: 'velocity',
      point,
      pointerId: 32,
      modifiers: NO_MODIFIERS,
    });
    expect(playbackEditor.getSnapshot().gestureActive).toBe(true);
    expect(playbackEditor.getSnapshot().editor.session.selection).toEqual([]);
    dispatchEditorIntent(playbackEditor, {
      type: 'pointer-move',
      point: { x: point.x, y: point.y + 24 },
      pointerId: 32,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(playbackEditor, {
      type: 'pointer-up',
      point: { x: point.x, y: point.y + 24 },
      pointerId: 32,
      modifiers: NO_MODIFIERS,
    });
    expect(
      playbackEditor.getSnapshot().editor.project.notes[0]?.velocity,
    ).not.toBe(96);
    expect(playbackEditor.getSnapshot().playing).toBe(true);
    playbackEditor.dispose();

    const lockedTrack = {
      visible: true,
      locked: true,
      muted: false,
      soloed: false,
    } as const;
    const lockedEditor = runtime(project, [], {
      session: {
        ...createDefaultSession(project),
        velocityLaneVisible: true,
        trackViews: { ['track-2' as TrackId]: lockedTrack },
      },
    });
    const lockedLane = lockedEditor.getSnapshot().scene.velocity;
    const lockedStem = lockedLane?.stems.find(({ id }) => id === 'other-track');
    if (lockedLane === null || lockedStem === undefined)
      throw new Error('locked velocity stem is not visible');
    expect(lockedStem.editable).toBe(false);
    dispatchEditorIntent(lockedEditor, {
      type: 'pointer-down',
      area: 'velocity',
      point: {
        x: lockedStem.x,
        y: lockedStem.y,
      },
      pointerId: 33,
      modifiers: NO_MODIFIERS,
    });
    expect(lockedEditor.getSnapshot().gestureActive).toBe(true);
    dispatchEditorIntent(lockedEditor, {
      type: 'pointer-up',
      point: { x: lockedStem.x, y: lockedStem.y },
      pointerId: 33,
      modifiers: NO_MODIFIERS,
    });
    expect(lockedEditor.getSnapshot().gestureActive).toBe(false);
    expect(lockedEditor.getSnapshot().editor.session.selection).toEqual([]);
    expect(lockedEditor.getSnapshot().editor.project).toEqual(project);
    expect(lockedEditor.getSnapshot().editor.history.past).toHaveLength(0);
    lockedEditor.dispose();
  });

  test('keyboard edits honor both head settings, undo, and audition a transposition once', async () => {
    const project = noteProject();
    const selection = [required(makeNoteId('move-me'))];
    let schedules = 0;
    const editor = runtime(
      project,
      selection,
      {
        session: {
          ...createDefaultSession(project),
          editHead: 100 as Tick,
          headAfterInsert: 'drag-start',
        },
      },
      undefined,
      () => schedules++,
    );

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'transpose-up' });
    await Promise.resolve();
    await Promise.resolve();
    const transposed = editor.getSnapshot();
    expect(transposed.editor.project.notes[0]?.pitch).not.toEqual(
      project.notes[0]?.pitch,
    );
    expect(transposed.editor.session.editHead).toBe(480);
    expect(transposed.editor.history.past).toHaveLength(1);
    expect(schedules).toBe(1);

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().editor.session.editHead).toBe(100);

    dispatchEditorIntent(editor, {
      type: 'set-head-after-insert',
      value: 'drag-end',
    });
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'move-selection-right',
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(720);
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().editor.session.editHead).toBe(100);
    editor.dispose();
  });

  test('Shift+Up transposes by the current pitch system period', () => {
    const base = createDefaultProject();
    const { space, projection, system } = createPitchSystemFixture({
      stepsPerPeriod: 19,
    });
    if (system.stepsPerPeriod !== 19)
      throw new Error('19-tone fixture must expose its period');
    const pitch = required(representGridStep(space, 0, projection));
    const source = required(
      makeNote(
        {
          id: required(makeNoteId('period-transpose')),
          trackId: base.tracks[0]!.id,
          pitch,
          start: required(makeTick(0)),
          duration: required(makeDuration(240)),
          velocity: required(makeVelocity(96)),
        },
        { ...base, space },
      ),
    );
    const project = deepFreeze({ ...base, space, notes: [source] });
    const editor = runtime(project, [source.id]);

    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'transpose-octave-up',
    });

    const transposed = editor.getSnapshot().editor.project.notes[0];
    if (transposed === undefined) throw new Error('transposed note is missing');
    expect(resolvePitch(space, transposed.pitch)).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 19 },
    });
    expect(transposed.pitch).toEqual({ two: 31, three: -19 });
    editor.dispose();
  });

  test('moves the edit head to the nearest grid after a snapped keyboard move', () => {
    const base = createDefaultProject();
    const source = note(base, 'off-grid-keyboard', base.tracks[0]!.id, 60, 850);
    const project = deepFreeze({ ...base, notes: [source] });
    const editor = runtime(project, [source.id], {
      session: {
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        grid: { noteQuarters: 0.25, kind: 'straight', swing: 0 },
        snapEnabled: true,
      },
    });

    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'move-selection-right',
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(1090);
    expect(editor.getSnapshot().editor.session.editHead).toBe(1200);
    editor.dispose();
  });

  test('commits a drag as one undoable edit and Escape leaves history and head alone', () => {
    const project = noteProject();
    const session = {
      ...createDefaultSession(project),
      editHead: 100 as Tick,
      headAfterInsert: 'drag-end' as const,
      trackViews: {
        ['track-2' as TrackId]: {
          visible: true,
          locked: false,
          muted: false,
          soloed: false,
        },
      },
    };
    const editor = runtime(project, [], { session });
    const original = rectangle(editor, 'move-me');
    const point = center(original);
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 8,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: point.x + 30, y: point.y - 16 },
      pointerId: 8,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: point.x + 30, y: point.y - 16 },
      pointerId: 8,
      modifiers: NO_MODIFIERS,
    });
    const moved = editor.getSnapshot();
    const edited = moved.editor.project.notes.find(
      ({ id }) => id === 'move-me',
    );
    expect(edited?.start).toBe(720);
    expect(edited?.pitch).not.toEqual(project.notes[0]!.pitch);
    expect(moved.editor.session.selection).toEqual(['move-me']);
    expect(moved.editor.session.editHead).toBe(960);
    expect(moved.editor.history.past).toHaveLength(1);

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().editor.session.selection).toEqual(['move-me']);
    expect(editor.getSnapshot().editor.session.editHead).toBe(100);

    const beforeCancel = editor.getSnapshot();
    const restored = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: restored,
      pointerId: 9,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: restored.x + 30, y: restored.y },
      pointerId: 9,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(
      beforeCancel.editor.project,
    );
    expect(editor.getSnapshot().editor.history).toBe(
      beforeCancel.editor.history,
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(100);
    editor.dispose();
  });

  test('ignores delete-selection during a note move and commits the move on release', () => {
    const project = noteProject();
    const selection = [required(makeNoteId('move-me'))];
    const editor = runtime(project, selection);
    const point = center(rectangle(editor, 'move-me'));
    const destination = { x: point.x + 48, y: point.y };

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 27,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: destination,
      pointerId: 27,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'delete-selection',
    });
    const during = editor.getSnapshot();
    expect(during.editor.project.notes).toEqual(project.notes);
    expect(during.editor.project.tempoMap).toEqual(project.tempoMap);
    expect(during.editor.project.meterMap).toEqual(project.meterMap);
    expect(during.editor.project.scaleMap).toEqual(project.scaleMap);

    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: destination,
      pointerId: 27,
      modifiers: NO_MODIFIERS,
    });
    const after = editor.getSnapshot();
    expect(after.editor.project.notes).toHaveLength(project.notes.length);
    expect(
      after.editor.project.notes.find(({ id }) => id === 'move-me')?.start,
    ).not.toBe(project.notes[0]!.start);
    expect(after.editor.project.tempoMap).toEqual(project.tempoMap);
    expect(after.editor.project.meterMap).toEqual(project.meterMap);
    expect(after.editor.project.scaleMap).toEqual(project.scaleMap);
    expect(after.editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('copies a multi-track selection onto each source track', () => {
    const project = noteProject();
    const selection = [
      required(makeNoteId('move-me')),
      required(makeNoteId('other-track')),
    ];
    const session = {
      ...createDefaultSession(project),
      trackViews: {
        ['track-2' as TrackId]: {
          visible: true,
          locked: false,
          muted: false,
          soloed: false,
        },
      },
    };
    const editor = runtime(project, selection, { session });
    const point = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 10,
      modifiers: { ctrl: true, shift: false, alt: false },
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'move-me',
      'other-track',
    ]);
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: point.x + 30, y: point.y },
      pointerId: 10,
      modifiers: { ctrl: true, shift: false, alt: false },
    });
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(2);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: point.x + 30, y: point.y },
      pointerId: 10,
      modifiers: { ctrl: true, shift: false, alt: false },
    });
    const added = editor.getSnapshot().editor.project.notes.slice(2);
    expect(added).toHaveLength(2);
    expect(added.map(({ trackId }) => trackId)).toEqual([
      project.notes[0]!.trackId,
      project.notes[1]!.trackId,
    ]);
    expect(editor.getSnapshot().editor.session.selection).toEqual(
      added.map(({ id }) => id),
    );
    editor.dispose();
  });

  test('keeps playback and locked notes out of editing and deletes only a true double click', () => {
    const project = noteProject();
    const session = {
      ...createDefaultSession(project),
      trackViews: {
        ['track-2' as TrackId]: {
          visible: true,
          locked: true,
          muted: false,
          soloed: false,
        },
      },
    };
    const editor = runtime(project, [], { session });
    const lockedPoint = center(rectangle(editor, 'other-track'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: lockedPoint,
      pointerId: 11,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: lockedPoint,
      pointerId: 11,
      modifiers: NO_MODIFIERS,
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === 'other-track'),
    ).toEqual(project.notes[1]);
    expect(editor.getSnapshot().editor.session.selection).not.toContain(
      'other-track',
    );

    clickNote(editor, 'move-me');
    const point = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point,
      pointerId: 12,
      button: 'left',
      detail: 1,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point,
      pointerId: 12,
      button: 'left',
      detail: 2,
      modifiers: NO_MODIFIERS,
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.some(({ id }) => id === 'move-me'),
    ).toBe(false);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);

    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    const midiRow = editor
      .getSnapshot()
      .scene.pitchRows.find(({ step }) => step === 0);
    if (midiRow === undefined) throw new Error('step 0 row is not visible');
    const emptyPoint = { x: roll.x + 100, y: midiRow.y };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: emptyPoint,
      pointerId: 13,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: emptyPoint,
      pointerId: 13,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: emptyPoint,
      pointerId: 13,
      button: 'left',
      detail: 1,
      modifiers: NO_MODIFIERS,
    });
    const afterInput = editor.getSnapshot().editor.project.notes;
    const inputNote = afterInput.find(({ id }) => id !== 'other-track');
    if (inputNote === undefined)
      throw new Error('empty-cell input did not create a note');
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: emptyPoint,
      pointerId: 13,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: emptyPoint,
      pointerId: 13,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: emptyPoint,
      pointerId: 13,
      button: 'left',
      detail: 2,
      modifiers: NO_MODIFIERS,
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.some(({ id }) => id === inputNote.id),
    ).toBe(true);
    editor.dispose();
  });

  test('moves a note during playback and keeps playback running', () => {
    const project = noteProject();
    const session = {
      ...createDefaultSession(project),
      trackViews: {
        ['track-2' as TrackId]: {
          visible: true,
          locked: false,
          muted: false,
          soloed: false,
        },
      },
    };
    const editor = runtime(project, [required(makeNoteId('move-me'))], {
      session,
    });
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    const point = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 15,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.selection).toEqual(['move-me']);
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    const destination = { x: point.x + 48, y: point.y };
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: destination,
      pointerId: 15,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: destination,
      pointerId: 15,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.project.notes).not.toEqual(
      project.notes,
    );
    expect(editor.getSnapshot().editor.session.selection).toEqual(['move-me']);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('keeps the selection when Ctrl-drag is canceled with Escape', () => {
    const project = noteProject();
    const selection = [required(makeNoteId('move-me'))];
    const editor = runtime(project, selection);
    const point = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 16,
      modifiers: { ctrl: true, shift: false, alt: false },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual(selection);
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: point.x + 30, y: point.y },
      pointerId: 16,
      modifiers: { ctrl: true, shift: false, alt: false },
    });
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'cancel',
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual(selection);
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    editor.dispose();
  });

  test('pins mouse gesture modifiers until end and applies updates to the next gesture', () => {
    const project = noteProject();
    const editor = runtime(project);
    const point = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 21,
    });
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: { gestureModifiers: [] },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: point.x + 30, y: point.y },
      pointerId: 21,
      modifiers: { ctrl: true },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(3);

    const nextPoint = center(rectangle(editor, 'move-me'));
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: nextPoint,
      pointerId: 22,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: { x: nextPoint.x + 30, y: nextPoint.y },
      pointerId: 22,
      modifiers: { ctrl: true },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(3);
    editor.dispose();
  });

  test('restores the session snap mode after a Shift snap override without moving the input anchor', () => {
    const runInput = (snapEnabled: boolean) => {
      const project = createDefaultProject();
      const session = {
        ...createDefaultSession(project),
        snapEnabled,
      };
      const mouse = {
        ...DEFAULT_APP_CONFIG.mouse,
        gestureModifiers: [
          {
            scopes: ['input'] as const,
            modifiers: ['shift'] as const,
            effect: {
              kind: 'snap' as const,
              value: snapEnabled ? ('off' as const) : ('on' as const),
            },
          },
        ],
      };
      const editor = runtime(project, [], {
        session,
        config: { ...DEFAULT_APP_CONFIG, mouse },
      });
      const scene = editor.getSnapshot().scene;
      const axis = scene.geometry.timeAxis;
      const grid = gridMapWithDefaults(project, session.grid);
      const startX = tickToX(axis, required(makeTick(243)));
      const endX = tickToX(axis, required(makeTick(338)));
      const rawAnchor = xToTick(axis, startX, {
        enabled: false,
        grid,
        rounding: 'floor',
      });
      const snappedAnchor = xToTick(axis, startX, {
        enabled: true,
        grid,
        rounding: 'floor',
      });
      const y = scene.geometry.layout.roll.y + 20;
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: { x: startX, y },
        pointerId: 61,
        modifiers: { shift: true },
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point: { x: endX, y },
        pointerId: 61,
      });
      const note = editor.getSnapshot().editor.project.notes[0];
      editor.dispose();
      return { note, rawAnchor, snappedAnchor };
    };

    const restoredOn = runInput(true);
    expect(restoredOn.rawAnchor).toBe(243);
    expect(restoredOn.snappedAnchor).toBe(240);
    expect(restoredOn.note).toMatchObject({ start: 243, duration: 240 });

    const restoredOff = runInput(false);
    expect(restoredOff.rawAnchor).toBe(243);
    expect(restoredOff.snappedAnchor).toBe(240);
    expect(restoredOff.note).toMatchObject({ start: 240, duration: 98 });
  });
});
