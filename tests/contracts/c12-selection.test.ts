import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type {
  EditorController,
  GestureModifiers,
} from '../../src/application/interaction';
import type { TimelinePointRef } from '../../src/application/editor';
import type { AppConfig, PointerBinding } from '../../src/application/config';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  TrackId,
} from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import type { AudioPort, TimerPort } from '../../src/ports';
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
import { dispatchEditorIntent } from '../fixtures/editor-intent';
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
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const LOCKED_TRACK = 'locked-track' as TrackId;

const NO_MODIFIERS: GestureModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});

const TIMER_PORT: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function createProjectWithNotes(): Project {
  const base = createDefaultProject();
  const makeNote = (
    id: string,
    start: number,
    trackId = base.tracks[0]!.id,
  ): Note => ({
    id: id as NoteId,
    trackId,
    pitch: { basisId: base.space.basis.id, coord: { u: 0, v: 0 } },
    start: start as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Note['velocity'],
  });
  return deepFreeze({
    ...base,
    tracks: [
      ...base.tracks,
      {
        id: LOCKED_TRACK,
        name: 'Locked',
        midiChannel: 1,
        color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
        passthrough: [],
      },
    ],
    notes: [
      makeNote('selection-first', 240),
      makeNote('selection-second', 720),
      makeNote('selection-locked', 1200, LOCKED_TRACK),
    ],
  });
}

function createRuntime(
  options: {
    config?: AppConfig;
    selection?: readonly NoteId[];
    timelineSelection?: readonly TimelinePointRef[];
    editHead?: Tick;
    velocityLaneVisible?: boolean;
    timelineMaps?: boolean;
  } = {},
): EditorController {
  const baseProject = createProjectWithNotes();
  const project = options.timelineMaps
    ? deepFreeze({
        ...baseProject,
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 480 as Tick, microsecondsPerQuarter: 400_000 },
        ],
        meterMap: [
          { at: 0 as Tick, numerator: 4, denominator: 4 },
          { at: 480 as Tick, numerator: 3, denominator: 4 },
        ],
        scaleMap: [
          { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
          { at: 480 as Tick, scale: { fifths: 1, mode: 'major' as const } },
        ],
      })
    : options.timelineSelection?.length
      ? deepFreeze({
          ...baseProject,
          tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
        })
      : baseProject;
  const baseSession = createDefaultSession(project);
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...baseSession,
      editHead: options.editHead ?? (900 as Tick),
      selection: options.selection ?? [],
      timelineSelection: options.timelineSelection ?? [],
      velocityLaneVisible: options.velocityLaneVisible ?? false,
      velocityLaneMinimized:
        options.velocityLaneVisible === true
          ? false
          : baseSession.velocityLaneMinimized,
      trackViews: {
        [LOCKED_TRACK]: {
          visible: true,
          locked: true,
          muted: false,
          soloed: false,
        },
      },
    },
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: options.config ?? DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => audioTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  return createEditor(initial, {
    nextNoteId: () => 'unused-selection-note',
    nextTrackId: () => 'unused-selection-track',
    nextRunId: () => 'selection-run',
    audio,
    timers: TIMER_PORT,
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

function noteFor(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find((candidate) => candidate.id === id);
  if (note === undefined) throw new Error(`note ${id} is not visible`);
  return note;
}

function center(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function clickNote(
  editor: EditorController,
  id: string,
  modifiers: GestureModifiers = NO_MODIFIERS,
): void {
  const point = center(noteFor(editor, id).rect);
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point,
    pointerId: 11,
    button: 'left',
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point,
    pointerId: 11,
    modifiers,
  });
}

function rangeAround(
  editor: EditorController,
  id: string,
  button: 'left' | 'right',
  modifiers: GestureModifiers = NO_MODIFIERS,
): void {
  const { rect } = noteFor(editor, id);
  const start = { x: rect.x - 3, y: rect.y - 3 };
  const end = {
    x: rect.x + rect.width + 3,
    y: rect.y + rect.height + 3,
  };
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point: start,
    pointerId: 12,
    button,
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-move',
    point: end,
    pointerId: 12,
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point: end,
    pointerId: 12,
    modifiers,
  });
}

function configWithEditing(
  editing: Partial<AppConfig['mouse']['editing']>,
): AppConfig {
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    mouse: {
      ...DEFAULT_APP_CONFIG.mouse,
      editing: { ...DEFAULT_APP_CONFIG.mouse.editing, ...editing },
    },
  });
}

function configWithLayout(layout: Partial<AppConfig['layout']>): AppConfig {
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    layout: { ...DEFAULT_APP_CONFIG.layout, ...layout },
  });
}

function keyPoint(editor: EditorController, step: number) {
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find((candidate) => candidate.step === step);
  if (key === undefined) throw new Error(`Step ${step} key is not visible`);
  return center(key.rect);
}

describe('C12 selection runtime', () => {
  test('select-all includes only visible timeline lanes', () => {
    const editor = createRuntime({
      config: configWithLayout({ scaleLaneVisible: false }),
      timelineMaps: true,
    });

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'select-all' });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 0 },
      { lane: 'tempo', at: 480 },
      { lane: 'meter', at: 0 },
      { lane: 'meter', at: 480 },
    ]);
    editor.dispose();
  });

  test('hiding a selected lane removes its selection and deletion leaves it intact', () => {
    const editor = createRuntime({ timelineMaps: true });
    const originalTempo = editor.getSnapshot().editor.project.tempoMap;
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'select-all' });
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'meter', at: 0 },
      { lane: 'meter', at: 480 },
      { lane: 'scale', at: 0 },
      { lane: 'scale', at: 480 },
    ]);

    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: true },
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'meter', at: 0 },
      { lane: 'meter', at: 480 },
      { lane: 'scale', at: 0 },
      { lane: 'scale', at: 480 },
    ]);
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'delete-selection',
    });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual(originalTempo);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);
    editor.dispose();
  });

  test('Undo restores a hidden lane point but reconciliation drops its selection', () => {
    const editor = createRuntime({
      timelineMaps: true,
      timelineSelection: [{ lane: 'tempo', at: 480 as Tick }],
    });
    const originalTempo = editor.getSnapshot().editor.project.tempoMap;
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'move-selection-right',
    });
    expect(editor.getSnapshot().editor.project.tempoMap).not.toEqual(
      originalTempo,
    );
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });

    expect(editor.getSnapshot().editor.project.tempoMap).toEqual(originalTempo);
    expect(
      editor
        .getSnapshot()
        .editor.session.timelineSelection.some(({ lane }) => lane === 'tempo'),
    ).toBe(false);
    editor.dispose();
  });

  test('time range selects only visible lanes during the drag and after release', () => {
    const editor = createRuntime({
      config: configWithLayout({ meterLaneVisible: false }),
      timelineMaps: true,
    });
    const before = editor.getSnapshot();
    const axis = before.scene.geometry.timeAxis;
    const start = {
      x: tickToX(axis, 0 as Tick),
      y: before.scene.geometry.layout.ruler.y + 4,
    };
    const end = { x: tickToX(axis, 700 as Tick), y: start.y };
    const modifiers = { ...NO_MODIFIERS, ctrl: true };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 80,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 80,
      modifiers,
    });

    const lanes = editor.getSnapshot().scene.ruler.lanes;
    expect(
      lanes.tempo.marks
        .filter(({ tick }) => tick === 0 || tick === 480)
        .map(({ tick, selected }) => ({ tick, selected })),
    ).toEqual([
      { tick: 0, selected: true },
      { tick: 480, selected: true },
    ]);
    expect(
      lanes.scale.marks
        .filter(({ tick }) => tick === 0 || tick === 480)
        .map(({ tick, selected }) => ({ tick, selected })),
    ).toEqual([
      { tick: 0, selected: true },
      { tick: 480, selected: true },
    ]);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 80,
      modifiers,
    });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 0 },
      { lane: 'tempo', at: 480 },
      { lane: 'scale', at: 0 },
      { lane: 'scale', at: 480 },
    ]);
    editor.dispose();
  });

  test('hiding the dialog lane closes edit and add dialogs but preserves other lanes', () => {
    const editor = createRuntime({ timelineMaps: true });
    const openTimelineTarget = (tick: number) => {
      const scene = editor.getSnapshot().scene;
      const row = scene.geometry.layout.rulerRows.tempo;
      const point = {
        x: tickToX(scene.geometry.timeAxis, tick as Tick),
        y: row.y + row.height / 2,
      };
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'ruler',
        point,
        pointerId: 81,
        button: 'right',
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point,
        pointerId: 81,
        modifiers: NO_MODIFIERS,
      });
    };

    openTimelineTarget(0);
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { meterLaneVisible: false },
    });
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('edit');
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    expect(editor.getSnapshot().timelineEditor).toBeNull();

    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: true },
    });
    openTimelineTarget(900);
    expect(editor.getSnapshot().timelineEditor?.mode).toBe('add');
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    editor.dispose();
  });

  test.each(['collapse', 'preserve'] as const)(
    'selected note click uses %s for the click path and keeps the full group on drag',
    (selectedNoteClick) => {
      const selection = ['selection-first', 'selection-second'] as NoteId[];
      const editor = createRuntime({
        config: configWithEditing({ selectedNoteClick }),
        selection,
        timelineSelection:
          selectedNoteClick === 'preserve'
            ? [{ lane: 'tempo', at: 0 as Tick }]
            : [],
      });
      const point = center(noteFor(editor, 'selection-first').rect);

      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId: 30,
        button: 'left',
        modifiers: NO_MODIFIERS,
      });
      expect(editor.getSnapshot().editor.session.selection).toEqual(selection);
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point,
        pointerId: 30,
        modifiers: NO_MODIFIERS,
      });
      expect(editor.getSnapshot().editor.session.selection).toEqual(
        selectedNoteClick === 'collapse' ? ['selection-first'] : selection,
      );
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
        selectedNoteClick === 'preserve' ? [{ lane: 'tempo', at: 0 }] : [],
      );
      editor.dispose();

      const dragging = createRuntime({
        config: configWithEditing({ selectedNoteClick }),
        selection,
      });
      const note = noteFor(dragging, 'selection-first');
      const axis = dragging.getSnapshot().scene.geometry.timeAxis;
      const start = center(note.rect);
      const end = { x: start.x + axis.pixelsPerTick * 240, y: start.y };
      dispatchEditorIntent(dragging, {
        type: 'pointer-down',
        area: 'roll',
        point: start,
        pointerId: 31,
        button: 'left',
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(dragging, {
        type: 'pointer-move',
        point: end,
        pointerId: 31,
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(dragging, {
        type: 'pointer-up',
        point: end,
        pointerId: 31,
        modifiers: NO_MODIFIERS,
      });
      expect(
        dragging
          .getSnapshot()
          .editor.project.notes.map(({ start: noteStart }) => noteStart),
      ).toEqual([480, 960, 1200]);
      expect(dragging.getSnapshot().editor.session.selection).toEqual(
        selection,
      );
      dragging.dispose();
    },
  );

  test.each(['replace', 'add', 'preserve'] as const)(
    'pointer input uses %s selection and restores before/after selection with Undo/Redo',
    (afterInputSelection) => {
      const beforeSelection = ['selection-second'] as NoteId[];
      const editor = createRuntime({
        config: configWithEditing({ afterInputSelection }),
        selection: beforeSelection,
        timelineSelection: [{ lane: 'tempo', at: 0 as Tick }],
      });
      const point = keyPoint(editor, 0);
      dispatchEditorIntent(editor, {
        type: 'pointer-down',
        area: 'keyboard',
        point,
        pointerId: 32,
        modifiers: NO_MODIFIERS,
      });
      dispatchEditorIntent(editor, {
        type: 'pointer-up',
        point,
        pointerId: 32,
        modifiers: NO_MODIFIERS,
      });

      const insertedId = 'unused-selection-note' as NoteId;
      const expectedSelection =
        afterInputSelection === 'replace'
          ? [insertedId]
          : afterInputSelection === 'add'
            ? [...beforeSelection, insertedId]
            : beforeSelection;
      expect(editor.getSnapshot().editor.session.selection).toEqual(
        expectedSelection,
      );
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
        afterInputSelection === 'replace' ? [] : [{ lane: 'tempo', at: 0 }],
      );
      expect(editor.getSnapshot().editor.project.notes).toHaveLength(4);
      expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
      const undone = editor.getSnapshot().editor;
      dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
      expect(editor.getSnapshot().editor.session.selection).toEqual(
        beforeSelection,
      );
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
        { lane: 'tempo', at: 0 },
      ]);
      dispatchEditorIntent(editor, { type: 'shortcut', command: 'redo' });
      expect(editor.getSnapshot().editor.session.selection).toEqual(
        expectedSelection,
      );
      expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
        afterInputSelection === 'replace' ? [] : [{ lane: 'tempo', at: 0 }],
      );
      expect(editor.getSnapshot().editor.project).toEqual(undone.project);
      editor.dispose();
    },
  );

  test('add input selects an existing note when the inserted note is an exact duplicate', () => {
    const beforeSelection = ['selection-second'] as NoteId[];
    const editor = createRuntime({
      config: configWithEditing({ afterInputSelection: 'add' }),
      selection: beforeSelection,
      editHead: 240 as Tick,
    });
    const originalProject = editor.getSnapshot().editor.project;
    const point = keyPoint(editor, 0);
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 33,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 33,
      modifiers: NO_MODIFIERS,
    });

    expect(editor.getSnapshot().editor.project).toBe(originalProject);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      ...beforeSelection,
      'selection-first',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('copy and transpose preserve timeline selection', () => {
    const timelineSelection: readonly TimelinePointRef[] = [
      { lane: 'tempo', at: 0 as Tick },
    ];
    const editor = createRuntime({
      selection: ['selection-first'] as NoteId[],
      timelineSelection,
      editHead: 4000 as Tick,
    });
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'copy' });
    expect(editor.getSnapshot().canPaste).toBe(true);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
      timelineSelection,
    );
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'transpose-up' });
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual(
      timelineSelection,
    );
    editor.dispose();

    const pasteEditor = createRuntime({
      selection: ['selection-first'] as NoteId[],
      timelineSelection,
      editHead: 4000 as Tick,
    });
    dispatchEditorIntent(pasteEditor, { type: 'shortcut', command: 'copy' });
    expect(pasteEditor.getSnapshot().canPaste).toBe(true);
    expect(pasteEditor.getSnapshot().editor.session.timelineSelection).toEqual(
      timelineSelection,
    );
    dispatchEditorIntent(pasteEditor, { type: 'shortcut', command: 'paste' });
    expect(pasteEditor.getSnapshot().editor.session.selection).toEqual([
      'unused-selection-note',
    ]);
    expect(pasteEditor.getSnapshot().editor.session.timelineSelection).toEqual(
      [],
    );
    pasteEditor.dispose();
  });

  test('menu and velocity selection replacement clear timeline selection', () => {
    const timelineSelection: readonly TimelinePointRef[] = [
      { lane: 'tempo', at: 0 as Tick },
    ];
    const menuEditor = createRuntime({ timelineSelection });
    const menuPoint = center(noteFor(menuEditor, 'selection-second').rect);
    dispatchEditorIntent(menuEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: menuPoint,
      pointerId: 41,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(menuEditor, {
      type: 'pointer-up',
      point: menuPoint,
      pointerId: 41,
      modifiers: NO_MODIFIERS,
    });
    expect(menuEditor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(menuEditor.getSnapshot().editor.session.timelineSelection).toEqual(
      [],
    );
    menuEditor.dispose();

    const velocityEditor = createRuntime({
      selection: ['selection-first'] as NoteId[],
      timelineSelection,
      velocityLaneVisible: true,
    });
    const stem = velocityEditor
      .getSnapshot()
      .scene.velocity?.stems.find(({ id }) => id === 'selection-second');
    if (stem === undefined) throw new Error('velocity stem is missing');
    const velocityPoint = { x: stem.x, y: stem.y };
    dispatchEditorIntent(velocityEditor, {
      type: 'pointer-down',
      area: 'velocity',
      point: velocityPoint,
      pointerId: 42,
      modifiers: NO_MODIFIERS,
    });
    expect(velocityEditor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(
      velocityEditor.getSnapshot().editor.session.timelineSelection,
    ).toEqual([]);
    velocityEditor.dispose();
  });

  test('direct input drag adds the new note to the starting selection', () => {
    const beforeSelection = ['selection-first'] as NoteId[];
    const editor = createRuntime({
      config: configWithEditing({ afterInputSelection: 'add' }),
      selection: beforeSelection,
    });
    const snapshot = editor.getSnapshot();
    const roll = snapshot.scene.geometry.layout.roll;
    const row = noteFor(editor, 'selection-first').rect;
    const start = {
      x: tickToX(snapshot.scene.geometry.timeAxis, 1020 as Tick),
      y: row.y + row.height / 2,
    };
    const end = {
      x: tickToX(snapshot.scene.geometry.timeAxis, 1140 as Tick),
      y: start.y,
    };
    if (start.x <= roll.x || end.x >= roll.x + roll.width)
      throw new Error('direct input test points must be within the roll');
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 34,
      button: 'left',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 34,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 34,
      modifiers: NO_MODIFIERS,
    });

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      ...beforeSelection,
      'unused-selection-note',
    ]);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(4);
    editor.dispose();
  });

  test('velocity background click clears selection while a curve drag preserves it', () => {
    const editor = createRuntime({
      selection: ['selection-first'] as NoteId[],
      timelineSelection: [{ lane: 'tempo', at: 0 as Tick }],
      velocityLaneVisible: true,
    });
    const clearSelectionBinding: PointerBinding = {
      contexts: ['velocity-background'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      action: { kind: 'clear-selection' },
    };
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({
        bindings: [...DEFAULT_APP_CONFIG.mouse.bindings, clearSelectionBinding],
      }),
    });
    const lane = editor.getSnapshot().scene.velocity;
    if (lane === null) throw new Error('velocity lane is not visible');
    const clickPoint = { x: lane.area.x + 5, y: lane.area.y + 5 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: clickPoint,
      pointerId: 35,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: clickPoint,
      pointerId: 35,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([]);

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'select-all' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 0 },
    ]);
    const curveStart = { x: lane.area.x + 5, y: lane.area.y + 5 };
    const curveEnd = { x: lane.area.x + 35, y: lane.area.y + 15 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point: curveStart,
      pointerId: 36,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: curveEnd,
      pointerId: 36,
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: curveEnd,
      pointerId: 36,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 0 },
    ]);
    editor.dispose();
  });

  test('Ctrl-clicking the keyboard selects editable notes at that step and Shift adds them', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-second');
    const before = editor.getSnapshot();
    const key = before.scene.keyboard.keys.find(({ step }) => step === 0);
    if (key === undefined) throw new Error('Step 0 key is not visible');
    const point = center(key.rect);

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 20,
      modifiers: { ...NO_MODIFIERS, ctrl: true, shift: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 20,
      modifiers: { ...NO_MODIFIERS, ctrl: true, shift: true },
    });

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
      'selection-first',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('Ctrl-dragging the ruler selects time overlaps without moving the head and Escape restores selection', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const axis = before.scene.geometry.timeAxis;
    const start = {
      x: tickToX(axis, 0 as Tick),
      y: before.scene.geometry.layout.ruler.y + 4,
    };
    const end = {
      x: tickToX(axis, 1100 as Tick),
      y: start.y,
    };
    const modifiers = { ...NO_MODIFIERS, ctrl: true };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 21,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 21,
      modifiers,
    });

    expect(editor.getSnapshot().scene.roll.marquee).toMatchObject({
      y: before.scene.geometry.layout.roll.y,
      height: before.scene.geometry.layout.roll.height,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.filter(({ selected }) => selected)
        .map(({ id }) => id),
    ).toEqual(['selection-first', 'selection-second']);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().scene.roll.marquee).toBeNull();
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 22,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 22,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 22,
      modifiers,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('toggles notes with Shift and Ctrl clicks and leaves the edit head unchanged', () => {
    const editor = createRuntime();
    const initialHead = editor.getSnapshot().editor.session.editHead;
    clickNote(editor, 'selection-first');
    clickNote(editor, 'selection-second', { ...NO_MODIFIERS, shift: true });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);

    clickNote(editor, 'selection-first', { ...NO_MODIFIERS, ctrl: true });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(initialHead);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('Ctrl-clicking an empty cell inserts a note', () => {
    const editor = createRuntime();
    const beforeNotes = editor.getSnapshot().editor.project.notes;
    const first = noteFor(editor, 'selection-first');
    const point = {
      x: first.rect.x + first.rect.width + 12,
      y: first.rect.y + first.rect.height / 2,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 13,
      button: 'left',
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 13,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });

    const afterNotes = editor.getSnapshot().editor.project.notes;
    expect(afterNotes).not.toBe(beforeNotes);
    expect(afterNotes).toHaveLength(beforeNotes.length + 1);
    expect(afterNotes.at(-1)).toMatchObject({
      id: 'unused-selection-note',
      start: 480,
      duration: 240,
      pitch: { basisId: editor.getSnapshot().editor.project.space.basis.id },
      velocity: 96,
    });
    editor.dispose();
  });

  test('right drag and Ctrl-left drag select notes while keeping changes transient until end', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const target = noteFor(editor, 'selection-second');
    const start = { x: target.rect.x - 3, y: target.rect.y - 3 };
    const end = {
      x: target.rect.x + target.rect.width + 3,
      y: target.rect.y + target.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 14,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 14,
      modifiers: NO_MODIFIERS,
    });

    const selecting = editor.getSnapshot();
    expect(selecting.editor.session.selection).toEqual(['selection-first']);
    expect(
      selecting.scene.roll.notes.find(({ id }) => id === 'selection-second')
        ?.selected,
    ).toBe(true);
    expect(selecting.scene.roll.marquee).not.toBeNull();
    expect(selecting.editor.history.past).toHaveLength(0);
    expect(selecting.editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 14,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);

    const firstTarget = noteFor(editor, 'selection-first');
    const emptyPoint = {
      x: firstTarget.rect.x - 3,
      y: firstTarget.rect.y - 3,
    };
    const firstEnd = {
      x: firstTarget.rect.x + firstTarget.rect.width + 3,
      y: firstTarget.rect.y + firstTarget.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: emptyPoint,
      pointerId: 15,
      button: 'left',
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: firstEnd,
      pointerId: 15,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: firstEnd,
      pointerId: 15,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    editor.dispose();
  });

  test('right click selects its menu target without changing history or head', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const point = center(noteFor(editor, 'selection-second').rect);
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 16,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 16,
      modifiers: NO_MODIFIERS,
    });

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    editor.dispose();
  });

  test('marquee cancel restores the previous selection without history or head movement', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const target = noteFor(editor, 'selection-second');
    const start = { x: target.rect.x - 3, y: target.rect.y - 3 };
    const end = {
      x: target.rect.x + target.rect.width + 3,
      y: target.rect.y + target.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 17,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 17,
      modifiers: NO_MODIFIERS,
    });
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.find(({ id }) => id === 'selection-second')?.selected,
    ).toBe(true);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);

    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(editor.getSnapshot().scene.roll.marquee).toBeNull();
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    editor.dispose();
  });

  test('marquee and select-all exclude locked notes and select-all keeps project order', () => {
    const editor = createRuntime();
    const bounds = editor.getSnapshot().scene.geometry.layout.roll;
    const start = { x: bounds.x + 2, y: bounds.y + 2 };
    const end = {
      x: bounds.x + bounds.width - 2,
      y: bounds.y + bounds.height - 2,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 18,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 18,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.project.notes[2]?.id).toBe(
      'selection-locked',
    );

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'select-all' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('allows range selection while playback is active', async () => {
    const editor = createRuntime();
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    rangeAround(editor, 'selection-second', 'right');
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });
});
