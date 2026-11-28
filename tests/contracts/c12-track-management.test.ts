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
import { createProject, deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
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
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { OklchColor, Project, Track, TrackId } from '../../src/core/model';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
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
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function track(
  id: string,
  name: string,
  midiChannel: number,
  color: OklchColor,
): Track {
  return {
    id: id as TrackId,
    name,
    midiChannel,
    color,
    passthrough: [],
  };
}

function makeAudio(waitForReady = false): AudioPort {
  const now = makeAudioSeconds(0);
  if (!now.ok) throw new Error('zero is a valid audio time');
  return {
    ensureReady: () =>
      waitForReady
        ? new Promise(() => undefined)
        : Promise.resolve(ok(undefined)),
    now: () => now.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

function makeEditor(project: Project, audio = makeAudio()): EditorController {
  let id = 0;
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: createDefaultSession(project),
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
  return createEditor(initial, {
    nextNoteId: () => `track-management-note-${++id}`,
    nextTrackId: () => `track-management-${++id}`,
    nextRunId: () => 'track-management-run',
    audio,
    timers: TIMERS,
    autosave: NOOP_AUTOSAVE_PORT,
    files: DEFAULT_TEST_FILE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function dispatch<T extends EditorIntent['type']>(
  editor: EditorController,
  type: T,
  intent: Omit<Extract<EditorIntent, { type: T }>, 'type'>,
): void {
  dispatchEditorIntent(editor, {
    ...intent,
    type,
  } as Extract<EditorIntent, { type: T }>);
}

describe('C12 track management', () => {
  test('adds, renames, moves, changes channel, and deletes with undo and redo', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      tracks: [
        base.tracks[0]!,
        track(
          'track-three',
          'Track 3',
          1,
          DEFAULT_THEME_PRESETS.dark.trackPalette[4],
        ),
        track(
          'track-four',
          'Track 4',
          2,
          DEFAULT_THEME_PRESETS.dark.trackPalette[7],
        ),
      ],
    });
    const editor = makeEditor(project);

    dispatch(editor, 'add-track', {});
    let snapshot = editor.getSnapshot();
    const added = snapshot.editor.project.tracks[1]!;
    expect(added).toEqual({
      id: 'track-management-1',
      name: 'Track 2',
      midiChannel: 3,
      color: DEFAULT_THEME_PRESETS.dark.trackPalette[1],
      passthrough: [],
    });
    expect(snapshot.editor.session.editTrackId).toBe(added.id);
    expect(snapshot.dirty).toBe(true);
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.tracks).toEqual(project.tracks);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(
      project.tracks[0]!.id,
    );
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.tracks[1]).toEqual(added);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(
      project.tracks[0]!.id,
    );

    dispatch(editor, 'rename-track', { trackId: added.id, name: '  Lead  ' });
    expect(editor.getSnapshot().editor.project.tracks[1]?.name).toBe('Lead');
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.tracks[1]?.name).toBe('Track 2');
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.tracks[1]?.name).toBe('Lead');

    dispatch(editor, 'move-track', { trackId: added.id, toIndex: 99 });
    snapshot = editor.getSnapshot();
    expect(snapshot.editor.project.tracks.map(({ id }) => id)).toEqual([
      project.tracks[0]!.id,
      project.tracks[1]!.id,
      project.tracks[2]!.id,
      added.id,
    ]);
    expect(snapshot.editor.project.tracks.map(({ color }) => color)).toEqual([
      DEFAULT_THEME_PRESETS.dark.trackPalette[0],
      DEFAULT_THEME_PRESETS.dark.trackPalette[4],
      DEFAULT_THEME_PRESETS.dark.trackPalette[7],
      DEFAULT_THEME_PRESETS.dark.trackPalette[1],
    ]);
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.tracks[1]?.id).toBe(added.id);
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.id).toBe(
      added.id,
    );

    dispatch(editor, 'set-track-channel', { trackId: added.id, channel: 5 });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.midiChannel).toBe(
      5,
    );
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.midiChannel).toBe(
      3,
    );
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.midiChannel).toBe(
      5,
    );

    dispatch(editor, 'delete-track', { trackId: added.id });
    snapshot = editor.getSnapshot();
    expect(snapshot.editor.project.tracks.map(({ id }) => id)).toEqual([
      project.tracks[0]!.id,
      project.tracks[1]!.id,
      project.tracks[2]!.id,
    ]);
    expect(snapshot.editor.project.tracks.map(({ color }) => color)).toEqual([
      DEFAULT_THEME_PRESETS.dark.trackPalette[0],
      DEFAULT_THEME_PRESETS.dark.trackPalette[4],
      DEFAULT_THEME_PRESETS.dark.trackPalette[7],
    ]);
    expect(snapshot.editor.session.editTrackId).toBe(project.tracks[0]!.id);
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.id).toBe(
      added.id,
    );
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.tracks.at(-1)?.id).toBe(
      project.tracks[2]!.id,
    );
    editor.dispose();
  });

  test('reuses the least-used palette color and fills freed colors after recoloring', () => {
    const base = createDefaultProject();
    const palette = DEFAULT_THEME_PRESETS.dark.trackPalette;
    const allColorsProject = deepFreeze({
      ...base,
      tracks: [
        base.tracks[0]!,
        ...Array.from({ length: 7 }, (_, index) =>
          track(
            `palette-${index + 1}`,
            `Palette ${index + 1}`,
            index + 1,
            palette[index + 1]!,
          ),
        ),
      ],
    });

    const fullEditor = makeEditor(allColorsProject);
    dispatch(fullEditor, 'add-track', {});
    expect(fullEditor.getSnapshot().editor.project.tracks[1]?.color).toEqual(
      palette[0],
    );
    fullEditor.dispose();

    const recoloredEditor = makeEditor(allColorsProject);
    dispatch(recoloredEditor, 'set-track-color', {
      trackId: allColorsProject.tracks[3]!.id,
      color: deepFreeze({ l: 0.4, c: 0.1, h: 15, alpha: 1 }),
    });
    dispatch(recoloredEditor, 'add-track', {});
    expect(
      recoloredEditor.getSnapshot().editor.project.tracks[1]?.color,
    ).toEqual(palette[3]);
    recoloredEditor.dispose();
  });

  test('uses the active theme palette for new tracks and preserves existing colors', () => {
    const project = deepFreeze(createDefaultProject());
    const existingColor = project.tracks[0]!.color;
    const editor = makeEditor(project);

    dispatch(editor, 'update-appearance', { patch: { themePreset: 'light' } });
    dispatch(editor, 'add-track', {});

    expect(editor.getSnapshot().editor.project.tracks[0]?.color).toEqual(
      existingColor,
    );
    expect(editor.getSnapshot().editor.project.tracks[1]?.color).toEqual(
      DEFAULT_THEME_PRESETS.light.trackPalette[0],
    );
    editor.dispose();
  });

  test('deletes the next pitched track, then the previous one, skipping percussion', () => {
    const base = createDefaultProject();
    const drums = track(
      'drums',
      'Drums',
      9,
      DEFAULT_THEME_PRESETS.dark.trackPalette[0],
    );
    const next = track(
      'next',
      'Next',
      1,
      DEFAULT_THEME_PRESETS.dark.trackPalette[5],
    );
    const project = deepFreeze({
      ...base,
      tracks: [base.tracks[0]!, drums, next],
    });
    const editor = makeEditor(project);

    dispatch(editor, 'delete-track', { trackId: project.tracks[0]!.id });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(next.id);
    dispatch(editor, 'shortcut', { command: 'undo' });
    dispatch(editor, 'set-edit-track', { trackId: next.id });
    dispatch(editor, 'delete-track', { trackId: next.id });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(
      project.tracks[0]!.id,
    );
    expect(
      editor.getSnapshot().editor.project.tracks.map(({ color }) => color),
    ).toEqual([
      DEFAULT_THEME_PRESETS.dark.trackPalette[0],
      DEFAULT_THEME_PRESETS.dark.trackPalette[0],
    ]);
    editor.dispose();
  });

  test('keeps the last pitched track and ignores percussion channel edits', () => {
    const base = createDefaultProject();
    const drums = track(
      'drums',
      'Drums',
      9,
      DEFAULT_THEME_PRESETS.dark.trackPalette[1],
    );
    const project = deepFreeze({
      ...base,
      tracks: [base.tracks[0]!, drums],
    });
    const editor = makeEditor(project);
    const original = editor.getSnapshot().editor.project;

    dispatch(editor, 'delete-track', { trackId: project.tracks[0]!.id });
    dispatch(editor, 'set-track-channel', { trackId: drums.id, channel: 2 });
    dispatch(editor, 'set-track-channel', {
      trackId: project.tracks[0]!.id,
      channel: 9,
    });

    expect(editor.getSnapshot().editor.project).toBe(original);
    editor.dispose();
  });

  test('deletes notes and selection with their track', () => {
    const base = createProject();
    const project = deepFreeze({
      ...base,
      tracks: [
        ...base.tracks,
        track(
          'second',
          'Second',
          1,
          DEFAULT_THEME_PRESETS.dark.trackPalette[1],
        ),
      ],
    });
    const editor = makeEditor(project);
    const noteId = project.notes[0]!.id;
    dispatch(editor, 'shortcut', { command: 'select-all' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([noteId]);

    dispatch(editor, 'delete-track', { trackId: project.tracks[0]!.id });
    expect(editor.getSnapshot().editor.project.notes).toEqual([]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe('second');

    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual([]);
    editor.dispose();
  });

  test('allows track intents during playback and blocks them during a gesture', () => {
    const base = createProject();
    const project = deepFreeze({
      ...base,
      tracks: [
        ...base.tracks,
        track(
          'second',
          'Second',
          1,
          DEFAULT_THEME_PRESETS.dark.trackPalette[1],
        ),
      ],
    });
    const playing = makeEditor(project, makeAudio(true));
    dispatch(playing, 'shortcut', { command: 'toggle-playback' });
    expect(playing.getSnapshot().playing).toBe(true);
    dispatch(playing, 'add-track', {});
    const addedTrack = playing
      .getSnapshot()
      .editor.project.tracks.find(
        ({ id }) => !project.tracks.some((track) => track.id === id),
      );
    if (addedTrack === undefined) throw new Error('track was not added');
    dispatch(playing, 'rename-track', {
      trackId: project.tracks[0]!.id,
      name: 'Renamed',
    });
    dispatch(playing, 'move-track', {
      trackId: addedTrack.id,
      toIndex: 0,
    });
    dispatch(playing, 'set-track-channel', {
      trackId: addedTrack.id,
      channel: 2,
    });
    dispatch(playing, 'delete-track', { trackId: 'second' as TrackId });
    expect(playing.getSnapshot().editor.project).not.toBe(project);
    expect(
      playing
        .getSnapshot()
        .editor.project.tracks.find(({ id }) => id === project.tracks[0]!.id)
        ?.name,
    ).toBe('Renamed');
    expect(playing.getSnapshot().editor.project.tracks[0]?.midiChannel).toBe(2);
    expect(playing.getSnapshot().playing).toBe(true);
    playing.dispose();

    const editor = makeEditor(project);
    const note = editor.getSnapshot().scene.roll.notes[0]!;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: {
        x: note.rect.x + note.rect.width / 2,
        y: note.rect.y + note.rect.height / 2,
      },
      pointerId: 44,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, 'add-track', {});
    dispatch(editor, 'delete-track', { trackId: 'second' as TrackId });
    dispatch(editor, 'rename-track', {
      trackId: project.tracks[0]!.id,
      name: 'Renamed',
    });
    dispatch(editor, 'move-track', {
      trackId: 'second' as TrackId,
      toIndex: 0,
    });
    dispatch(editor, 'set-track-channel', {
      trackId: 'second' as TrackId,
      channel: 2,
    });
    expect(editor.getSnapshot().editor.project).toBe(project);
    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    editor.dispose();
  });

  test('edits color metadata on percussion tracks through undo and redo', () => {
    const base = createProject();
    const drums = track(
      'drums-color',
      'Drums',
      9,
      DEFAULT_THEME_PRESETS.dark.trackPalette[7],
    );
    const project = deepFreeze({ ...base, tracks: [...base.tracks, drums] });
    const editor = makeEditor(project);
    const color = deepFreeze({ l: 0.66, c: 0.21, h: 390, alpha: 0.8 });

    dispatch(editor, 'set-track-color', { trackId: drums.id, color });
    expect(
      editor
        .getSnapshot()
        .editor.project.tracks.find(({ id }) => id === drums.id)?.color,
    ).toEqual({ l: 0.66, c: 0.21, h: 30, alpha: 0.8 });
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === drums.id)?.color,
    ).toEqual({ l: 0.66, c: 0.21, h: 30, alpha: 0.8 });
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === drums.id)?.color,
    ).toEqual({ l: 0.66, c: 0.21, h: 30, alpha: 0.8 });
    dispatch(editor, 'shortcut', { command: 'undo' });
    expect(
      editor
        .getSnapshot()
        .editor.project.tracks.find(({ id }) => id === drums.id)?.color,
    ).toEqual(drums.color);
    dispatch(editor, 'shortcut', { command: 'redo' });
    expect(
      editor
        .getSnapshot()
        .editor.project.tracks.find(({ id }) => id === drums.id)?.color,
    ).toEqual({ l: 0.66, c: 0.21, h: 30, alpha: 0.8 });
    editor.dispose();
  });

  test('recolors a playing track without changing scheduled audio', async () => {
    const project = deepFreeze(createProject());
    const audioCalls = {
      schedule: 0,
      cancelRun: 0,
      cancelVoices: 0,
      stopAll: 0,
    };
    const audio: AudioPort = {
      ...makeAudio(),
      schedule: () => {
        audioCalls.schedule += 1;
        return ok(undefined);
      },
      cancelRun: () => {
        audioCalls.cancelRun += 1;
      },
      cancelVoices: () => {
        audioCalls.cancelVoices += 1;
      },
      stopAll: () => {
        audioCalls.stopAll += 1;
      },
    };
    const editor = makeEditor(project, audio);
    dispatch(editor, 'shortcut', { command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);
    const scheduledBefore = { ...audioCalls };
    const fillBefore =
      editor.getSnapshot().scene.roll.notes[0]?.colorSegments[0]?.style.fill;
    const trackId = project.tracks[0]!.id;

    dispatch(editor, 'set-track-color', {
      trackId,
      color: deepFreeze({ l: 0.64, c: 0.2, h: 165, alpha: 1 }),
    });
    const afterColor = editor.getSnapshot();
    const fillAfter =
      afterColor.scene.roll.notes[0]?.colorSegments[0]?.style.fill;
    expect(fillAfter).not.toEqual(fillBefore);
    expect(afterColor.dirty).toBe(true);
    expect(audioCalls).toEqual(scheduledBefore);

    const changedProject = afterColor.editor.project;
    const changedHistory = afterColor.editor.history;
    dispatch(editor, 'set-track-color', {
      trackId,
      color: deepFreeze({ l: 0.64, c: 0.2, h: 525, alpha: 1 }),
    });
    dispatch(editor, 'set-track-color', {
      trackId: 'unknown-track' as TrackId,
      color: deepFreeze({ l: 0.3, c: 0.1, h: 10, alpha: 1 }),
    });
    expect(editor.getSnapshot().editor.project).toBe(changedProject);
    expect(editor.getSnapshot().editor.history).toBe(changedHistory);
    const canUndoBeforeInvalid = editor.getSnapshot().canUndo;
    dispatch(editor, 'set-track-color', {
      trackId,
      color: { l: 2, c: -1, h: 165, alpha: 1 } as Track['color'],
    });
    const afterInvalid = editor.getSnapshot();
    expect(afterInvalid.editor.project).toBe(changedProject);
    expect(afterInvalid.editor.history).toBe(changedHistory);
    expect(afterInvalid.canUndo).toBe(canUndoBeforeInvalid);
    expect(afterInvalid.notices.at(-1)?.message).toContain('色が不正');
    expect(audioCalls).toEqual(scheduledBefore);
    editor.dispose();
  });
});
