import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type {
  EditorController,
  EditorIntent,
} from '../../src/application/interaction';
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
import type { Note, NoteId, Project, TrackId } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/midi';
import type {
  AudioPort,
  FilePort,
  MidiDecoder,
  TimerPort,
} from '../../src/ports';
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
import { defaultResolvedTonnetzShape } from '../fixtures/tonnetz-shapes';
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
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('clipboard fixture is invalid');
  return result.value;
}

function makeProject(): Project {
  const base = createDefaultProject();
  const tracks = [
    base.tracks[0]!,
    {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    },
  ];
  const project: Project = { ...base, tracks, notes: [] };
  const projection = {
    horizontalForm: defaultResolvedTonnetzShape().horizontalForm,
  };
  const makeProjectNote = (
    id: string,
    trackId: TrackId,
    midiNumber: number,
    start: number,
  ): Note => {
    const pitch = required(
      pitchFromMidi(
        project.space,
        required(makeMidiNote(midiNumber)),
        DEFAULT_MIDI_REFERENCE,
        projection,
      ),
    );
    return required(
      makeNote(
        {
          id: required(makeNoteId(id)),
          trackId,
          pitch,
          start: required(makeTick(start)),
          duration: required(makeDuration(240)),
          velocity: required(makeVelocity(96)),
        },
        project,
      ),
    );
  };
  return deepFreeze({
    ...project,
    notes: [
      makeProjectNote('source-a', tracks[0]!.id, 60, 480),
      makeProjectNote('source-b', tracks[1]!.id, 64, 960),
    ],
  });
}

function audioPort(schedule: () => void = () => undefined): AudioPort {
  const now = required(makeAudioSeconds(0));
  return {
    ensureReady: async () => ok(undefined),
    now: () => now,
    schedule: () => {
      schedule();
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
  sessionChanges: Partial<EditorInitialState['session']> = {},
  options: Readonly<{
    filePort?: FilePort;
    decodeMidi?: MidiDecoder;
    onSchedule?: () => void;
  }> = {},
): EditorController {
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...createDefaultSession(project),
      ...sessionChanges,
      selection,
    },
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
  });
  let nextId = 0;
  return createEditor(initial, {
    nextNoteId: () => `clipboard-${++nextId}`,
    nextTrackId: () => `clipboard-track-${++nextId}`,
    nextRunId: () => 'clipboard-run',
    audio: audioPort(options.onSchedule),
    timers: TIMERS,
    autosave: NOOP_AUTOSAVE_PORT,
    files: options.filePort ?? DEFAULT_TEST_FILE_PORT,
    decodeMidi:
      options.decodeMidi ??
      (() => ({
        ok: false,
        error: { code: 'InvalidFile', message: 'unused decoder' },
      })),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function dispatch(editor: EditorController, intent: EditorIntent): void {
  dispatchEditorIntent(editor, intent);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const project = makeProject();
const sourceA = required(makeNoteId('source-a'));
const sourceB = required(makeNoteId('source-b'));
const editableSecondTrack = {
  ['track-2' as TrackId]: {
    visible: true,
    locked: false,
    muted: false,
    soloed: false,
  },
};

describe('C12 clipboard runtime', () => {
  test('copies without history, pastes as one undoable edit, and cuts before pasting', () => {
    const editor = runtime(project, [sourceA]);
    expect(editor.getSnapshot().editor.session.pasteToSourceTrack).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    expect(editor.getSnapshot().canPaste).toBe(true);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);

    dispatch(editor, { type: 'shortcut', command: 'paste' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(3);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().canPaste).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'cut' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(2);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    editor.dispose();
  });

  test('routes a multi-track clipboard to the edit track when off and source tracks when on', () => {
    const editor = runtime(project, [sourceA, sourceB], {
      trackViews: editableSecondTrack,
    });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'set-edit-track', trackId: 'track-2' as TrackId });
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const pastedIntoEditTrack = editor
      .getSnapshot()
      .editor.project.notes.slice(2);
    expect(pastedIntoEditTrack.map(({ trackId }) => trackId)).toEqual([
      'track-2',
      'track-2',
    ]);
    dispatch(editor, { type: 'shortcut', command: 'undo' });

    dispatch(editor, { type: 'set-edit-track', trackId: 'track-1' as TrackId });
    dispatch(editor, {
      type: 'set-paste-to-source-track',
      value: true,
    });
    expect(editor.getSnapshot().canPaste).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const pastedToSources = editor.getSnapshot().editor.project.notes.slice(2);
    expect(pastedToSources.map(({ trackId }) => trackId)).toEqual([
      'track-1',
      'track-2',
    ]);
    editor.dispose();
  });

  test('waits for confirmation to unlock source tracks and preserves clipboard on cancel', () => {
    const editor = runtime(project, [sourceB], {
      trackViews: editableSecondTrack,
    });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-2' as TrackId,
      changes: { locked: true, visible: false },
    });
    dispatch(editor, { type: 'set-paste-to-source-track', value: true });
    const before = editor.getSnapshot();
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    expect(editor.getSnapshot().pendingPasteUnlock).toEqual(['Track 2']);
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    dispatch(editor, { type: 'cancel-paste-unlock' });
    expect(editor.getSnapshot().pendingPasteUnlock).toBeNull();
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().canPaste).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'paste' });
    expect(editor.getSnapshot().pendingPasteUnlock).toEqual(['Track 2']);
    dispatch(editor, { type: 'confirm-paste-unlock' });
    const snapshot = editor.getSnapshot();
    expect(snapshot.pendingPasteUnlock).toBeNull();
    expect(
      snapshot.editor.session.trackViews['track-2' as TrackId],
    ).toMatchObject({
      locked: false,
      visible: true,
    });
    expect(snapshot.editor.project.notes).toHaveLength(3);
    expect(snapshot.editor.project.notes[2]?.trackId).toBe('track-2');
    expect(snapshot.editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('keeps clipboard after replacing a project and notifies when a source track is missing', async () => {
    const original = runtime(
      project,
      [sourceB],
      {
        trackViews: editableSecondTrack,
      },
      {
        filePort: {
          open: async () =>
            ok({ name: 'replacement.mid', bytes: new Uint8Array() }),
          save: async () => ok('cancelled'),
        },
        decodeMidi: () =>
          ok({
            project: deepFreeze({
              ...project,
              tracks: [
                {
                  id: 'track-new' as TrackId,
                  name: 'New Track',
                  midiChannel: 0,
                  color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
                  passthrough: [],
                },
              ],
              notes: [],
            }),
            diagnostics: [],
          }),
      },
    );
    dispatch(original, { type: 'shortcut', command: 'copy' });
    dispatch(original, { type: 'open-file' });
    await flush();
    expect(original.getSnapshot().canPaste).toBe(true);
    dispatch(original, { type: 'set-paste-to-source-track', value: true });
    dispatch(original, { type: 'shortcut', command: 'paste' });
    expect(original.getSnapshot().editor.project.notes[0]?.trackId).toBe(
      'track-new',
    );
    expect(
      original.getSnapshot().notices.map(({ message }) => message),
    ).toContain('コピー元のトラックがないノートを編集対象へ貼り付けました。');
    original.dispose();
  });

  test('pastes while playback is active', async () => {
    let schedules = 0;
    const editor = runtime(
      project,
      [sourceA],
      {},
      { onSchedule: () => schedules++ },
    );
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    expect(editor.getSnapshot().playing).toBe(true);
    const before = editor.getSnapshot().editor.project;
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    expect(editor.getSnapshot().editor.project).not.toBe(before);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(schedules).toBeGreaterThan(0);
    editor.dispose();
  });
});
