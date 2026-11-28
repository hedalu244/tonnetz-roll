import { describe, expect, test } from 'vitest';
import type {
  EditorIntent,
  EditorController,
} from '../../src/application/interaction';
import type {
  AppConfig,
  PointerBinding,
  PointerButton,
  PointerModifiers,
} from '../../src/application/config';
import {
  applyConfigPatch,
  isButtonPointerInput,
} from '../../src/application/config';
import type { Project, TrackId } from '../../src/core/model';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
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
import { deepFreeze } from '../fixtures/project';
import {
  mapPointerContext,
  withoutPointerContext,
} from '../fixtures/mouse-bindings';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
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

const POINTER_ID = 41;
const POINT = Object.freeze({ x: 20, y: 30 });
const NO_MODIFIERS: PointerModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});
const BUTTON_MASK: Readonly<Record<PointerButton, number>> = Object.freeze({
  left: 1,
  right: 2,
  middle: 4,
});

function projectWithTracks(includePercussion = false): Project {
  const project = createDefaultProject();
  return deepFreeze({
    ...project,
    tracks: [
      project.tracks[0]!,
      {
        id: 'track-2' as TrackId,
        name: 'Track 2',
        midiChannel: 1,
        color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
        passthrough: [],
      },
      {
        id: 'track-3' as TrackId,
        name: 'Track 3',
        midiChannel: 2,
        color: { l: 0.73, c: 0.17, h: 265, alpha: 1 },
        passthrough: [],
      },
      ...(includePercussion
        ? [
            {
              id: 'track-drums' as TrackId,
              name: 'Drums',
              midiChannel: 9,
              color: { l: 0.76, c: 0.16, h: 315, alpha: 1 },
              passthrough: [],
            },
          ]
        : []),
    ],
  });
}

function createRuntime(
  config: AppConfig = DEFAULT_APP_CONFIG,
  includePercussion = false,
): EditorController {
  const project = projectWithTracks(includePercussion);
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
    size: Object.freeze({ width: 1100, height: 640 }),
    config,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
  });
  const now = makeAudioSeconds(0);
  if (!now.ok) throw new Error('zero is a valid audio time');
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => now.value,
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
    nextNoteId: () => 'unused-note-id',
    nextTrackId: () => 'unused-track-id',
    nextRunId: () => 'runtime-run',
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

function send(editor: EditorController, intent: EditorIntent): void {
  editor.dispatch(deepFreeze(intent));
}

function trackDown(
  editor: EditorController,
  trackId: TrackId,
  context: 'track-row' | 'track-visibility' | 'track-solo' = 'track-row',
  options: Readonly<{
    button?: PointerButton;
    buttons?: number;
    pointerId?: number;
    point?: Readonly<{ x: number; y: number }>;
    modifiers?: PointerModifiers;
  }> = {},
): void {
  const button = options.button ?? 'left';
  send(editor, {
    type: 'track-pointer-down',
    trackId,
    context,
    point: options.point ?? POINT,
    pointerId: options.pointerId ?? POINTER_ID,
    button,
    buttons: options.buttons ?? BUTTON_MASK[button],
    modifiers: options.modifiers ?? NO_MODIFIERS,
  });
}

function trackMove(
  editor: EditorController,
  pointerId: number,
  point: Readonly<{ x: number; y: number }>,
  toIndex: number,
  buttons = 1,
): void {
  send(editor, {
    type: 'track-pointer-move',
    pointerId,
    point,
    buttons,
    modifiers: NO_MODIFIERS,
    toIndex,
  });
}

function trackUp(
  editor: EditorController,
  pointerId = POINTER_ID,
  point: Readonly<{ x: number; y: number }> = POINT,
  toIndex = 0,
  buttons = 0,
): void {
  send(editor, {
    type: 'track-pointer-up',
    pointerId,
    point,
    buttons,
    modifiers: NO_MODIFIERS,
    toIndex,
  });
}

function clickCount(
  editor: EditorController,
  trackId: TrackId,
  context: 'track-row' | 'track-visibility' | 'track-solo',
  detail: number,
  pointerId = POINTER_ID,
  button: PointerButton = 'left',
): void {
  send(editor, {
    type: 'track-click-count',
    trackId,
    context,
    pointerId,
    button,
    detail,
  });
}

function clickTrack(
  editor: EditorController,
  trackId: TrackId,
  context: 'track-row' | 'track-visibility' | 'track-solo' = 'track-row',
  detail = 1,
  modifiers = NO_MODIFIERS,
): void {
  trackDown(editor, trackId, context, { modifiers });
  trackUp(editor);
  clickCount(editor, trackId, context, detail);
}

function updateMouseBindings(
  editor: EditorController,
  bindings: readonly PointerBinding[],
): void {
  const resolved = applyConfigPatch(
    createDefaultAppConfig(),
    deepFreeze({ mouse: { bindings } }),
  );
  expect(resolved.ok, JSON.stringify(resolved)).toBe(true);
  send(editor, { type: 'update-mouse', patch: { bindings } });
  expect(editor.getSnapshot().mouse.bindings).toEqual(bindings);
}

function nonTrackBindings(): readonly PointerBinding[] {
  return withoutPointerContext(
    withoutPointerContext(
      withoutPointerContext(
        createDefaultAppConfig().mouse.bindings,
        'track-row',
      ),
      'track-visibility',
    ),
    'track-solo',
  );
}

function order(editor: EditorController): readonly TrackId[] {
  return editor.getSnapshot().editor.project.tracks.map(({ id }) => id);
}

describe('C12 track pointer', () => {
  test('uses default row, visibility, solo, drag threshold, undo, and double-click actions', () => {
    const editor = createRuntime();
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    clickTrack(editor, track2);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(track2);
    const threshold = createDefaultInteractionConfig().dragThresholdPx;
    trackDown(editor, track3);
    trackMove(editor, POINTER_ID, { x: POINT.x + threshold, y: POINT.y }, 0);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 1);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(track3);

    trackDown(editor, track1);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    expect(editor.getSnapshot().trackDrag).toEqual({
      trackId: track1,
      toIndex: 2,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    expect(order(editor)).toEqual([track2, track3, track1]);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    send(editor, { type: 'shortcut', command: 'undo' });
    expect(order(editor)).toEqual([track1, track2, track3]);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    const historyBeforeTrackViews = editor.getSnapshot().editor.history;

    clickTrack(editor, track2, 'track-row', 1);
    clickTrack(editor, track2, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBe(track2);

    const visibleBefore = editor
      .getSnapshot()
      .trackRows.find(({ id }) => id === track3)?.visible;
    clickTrack(editor, track3, 'track-visibility');
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track3)?.visible,
    ).toBe(!visibleBefore);
    clickTrack(editor, track2, 'track-visibility', 1, {
      ...NO_MODIFIERS,
      shift: true,
    });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(track2);
    expect(
      editor
        .getSnapshot()
        .trackRows.filter(({ percussion }) => !percussion)
        .filter(({ id }) => id !== track2)
        .every(({ visible }) => !visible),
    ).toBe(true);

    clickTrack(editor, track3, 'track-solo');
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track3)?.soloed,
    ).toBe(true);
    clickTrack(editor, track2, 'track-solo', 1, {
      ...NO_MODIFIERS,
      alt: true,
    });
    expect(
      editor
        .getSnapshot()
        .trackRows.filter(({ percussion }) => !percussion)
        .filter(({ id }) => id !== track2)
        .every(({ soloed }) => !soloed),
    ).toBe(true);
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track2)?.soloed,
    ).toBe(true);
    expect(editor.getSnapshot().editor.history).toBe(historyBeforeTrackViews);
    editor.dispose();
  });

  test('uses configured track bindings, including empty bindings and one-shot commands', () => {
    const defaults = createDefaultAppConfig().mouse.bindings;
    const changedBindings: PointerBinding[] = [
      ...nonTrackBindings(),
      {
        contexts: ['track-row'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'select-track' },
      },
      {
        contexts: ['track-row'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        action: { kind: 'rename-track' },
      },
      {
        contexts: ['track-row'],
        trigger: { kind: 'drag', button: 'middle' },
        modifiers: [],
        action: { kind: 'reorder-track' },
      },
      {
        contexts: ['track-visibility'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: [],
        action: { kind: 'toggle-track-visibility' },
      },
      {
        contexts: ['track-solo'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'solo-track' },
      },
      ...defaults.filter(({ contexts }) => contexts.includes('track-solo')),
    ];
    const editor = createRuntime();
    updateMouseBindings(editor, changedBindings);
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    const threshold = createDefaultInteractionConfig().dragThresholdPx;
    trackDown(editor, track1, 'track-row', { button: 'middle' });
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2, 4);
    expect(editor.getSnapshot().trackDrag).toEqual({
      trackId: track1,
      toIndex: 2,
    });
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    expect(order(editor)).toEqual([track2, track3, track1]);

    trackDown(editor, track1, 'track-row');
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 0);
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 0);
    expect(order(editor)).toEqual([track2, track3, track1]);

    clickTrack(editor, track3, 'track-solo');
    clickTrack(editor, track2, 'track-solo', 1, {
      ...NO_MODIFIERS,
      ctrl: true,
    });
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track2)?.soloed,
    ).toBe(true);
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track3)?.soloed,
    ).toBe(false);

    const editTrackId = editor.getSnapshot().editor.session.editTrackId;
    send(editor, { type: 'update-mouse', patch: { bindings: [] } });
    clickTrack(editor, track1);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(editTrackId);
    editor.dispose();

    const commandBindings: PointerBinding[] = [
      ...defaults,
      {
        contexts: ['track-row'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'command', command: 'next-edit-track' },
      },
    ];
    const commandEditor = createRuntime();
    updateMouseBindings(commandEditor, commandBindings);
    const [first, second] = order(commandEditor);
    if (first === undefined || second === undefined)
      throw new Error('test tracks are missing');
    trackDown(commandEditor, first, 'track-row', {
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    trackUp(commandEditor);
    clickCount(commandEditor, first, 'track-row', 1);
    clickCount(commandEditor, first, 'track-row', 2);
    expect(commandEditor.getSnapshot().editor.session.editTrackId).toBe(second);
    commandEditor.dispose();
  });

  test('cancels reordered tracks for added buttons, cancellation intents, and Escape', () => {
    const editor = createRuntime();
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    const threshold = createDefaultInteractionConfig().dragThresholdPx;

    trackDown(editor, track1);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    trackDown(editor, track1, 'track-row', {
      button: 'right',
      buttons: 3,
      point: { x: threshold + 1, y: 0 },
    });
    expect(editor.getSnapshot().trackDrag).toBeNull();
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2, 2);
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2, 0);
    expect(order(editor)).toEqual([track1, track2, track3]);

    trackDown(editor, track1);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    send(editor, { type: 'track-pointer-cancel', pointerId: POINTER_ID + 1 });
    expect(editor.getSnapshot().trackDrag).not.toBeNull();
    send(editor, { type: 'track-pointer-cancel', pointerId: POINTER_ID });
    expect(editor.getSnapshot().trackDrag).toBeNull();
    expect(order(editor)).toEqual([track1, track2, track3]);

    trackDown(editor, track1);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    send(editor, { type: 'cancel-gesture', reason: 'escape' });
    trackUp(editor);
    expect(order(editor)).toEqual([track1, track2, track3]);

    trackDown(editor, track1);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: 0 }, 2);
    send(editor, { type: 'shortcut', command: 'cancel' });
    trackUp(editor);
    expect(order(editor)).toEqual([track1, track2, track3]);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    editor.dispose();
  });

  test('uses the first click settings and target for double-click and runs it once', () => {
    const editor = createRuntime();
    const [, track2, track3] = order(editor);
    if (track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');

    trackDown(editor, track2);
    send(editor, { type: 'update-mouse', patch: { bindings: [] } });
    trackUp(editor);
    clickCount(editor, track2, 'track-row', 1);
    trackDown(editor, track2);
    trackUp(editor);
    clickCount(editor, track2, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBe(track2);
    editor.dispose();

    const defaults = createDefaultAppConfig().mouse.bindings;
    const commandBinding: PointerBinding = {
      contexts: ['track-row'],
      trigger: { kind: 'double-click', button: 'left' },
      modifiers: [],
      action: { kind: 'command', command: 'next-edit-track' },
    };
    const commandBindings: PointerBinding[] = [
      ...mapPointerContext(defaults, 'track-row', (binding) =>
        binding.trigger.kind === 'double-click' ? null : binding,
      ),
      commandBinding,
    ];
    const commandEditor = createRuntime();
    updateMouseBindings(commandEditor, commandBindings);
    const [first, second, third] = order(commandEditor);
    if (first === undefined || second === undefined || third === undefined)
      throw new Error('test tracks are missing');
    clickTrack(commandEditor, first, 'track-row', 1);
    clickTrack(commandEditor, first, 'track-row', 2);
    clickCount(commandEditor, first, 'track-row', 2);
    expect(commandEditor.getSnapshot().editor.session.editTrackId).toBe(second);
    expect(commandEditor.getSnapshot().editor.session.editTrackId).not.toBe(
      third,
    );
    commandEditor.dispose();
  });

  test('ignores double-click notifications for another track or context', () => {
    const editor = createRuntime();
    const [, track2, track3] = order(editor);
    if (track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    clickTrack(editor, track2, 'track-row', 1);
    trackDown(editor, track3);
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBeNull();

    trackDown(editor, track2);
    trackUp(editor);
    clickCount(editor, track2, 'track-row', 1);
    trackDown(editor, track3, 'track-visibility');
    trackUp(editor);
    clickCount(editor, track3, 'track-visibility', 2);
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    editor.dispose();
  });

  test('ignores percussion, edit-target visibility, and missing track targets', () => {
    const editor = createRuntime(DEFAULT_APP_CONFIG, true);
    const [editTrack, track2, , drums] = order(editor);
    if (editTrack === undefined || track2 === undefined || drums === undefined)
      throw new Error('test tracks are missing');
    const before = editor.getSnapshot().editor;
    clickTrack(editor, drums, 'track-row', 1);
    clickTrack(editor, drums, 'track-row', 2);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(editTrack);
    expect(editor.getSnapshot().renamingTrackId).toBeNull();

    const visibleBefore = editor
      .getSnapshot()
      .trackRows.find(({ id }) => id === editTrack)?.visible;
    clickTrack(editor, editTrack, 'track-visibility');
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === editTrack)
        ?.visible,
    ).toBe(visibleBefore);

    trackDown(editor, 'missing-track' as TrackId);
    trackMove(editor, POINTER_ID, { x: 50, y: 30 }, 2);
    trackUp(editor);
    clickCount(editor, 'missing-track' as TrackId, 'track-row', 1);
    expect(editor.getSnapshot().editor.project).toBe(before.project);
    editor.dispose();
  });

  test('clears rename state on commit, cancel, replacement, and track removal', () => {
    const editor = createRuntime();
    const [, track2, track3] = order(editor);
    if (track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    clickTrack(editor, track2, 'track-row', 1);
    clickTrack(editor, track2, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBe(track2);
    send(editor, { type: 'rename-track', trackId: track2, name: 'Renamed' });
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    expect(editor.getSnapshot().editor.project.tracks[1]?.name).toBe('Renamed');

    clickTrack(editor, track3, 'track-row', 1);
    clickTrack(editor, track3, 'track-row', 2);
    send(editor, { type: 'cancel-track-rename' });
    expect(editor.getSnapshot().renamingTrackId).toBeNull();

    clickTrack(editor, track3, 'track-row', 1);
    clickTrack(editor, track3, 'track-row', 2);
    send(editor, { type: 'new-project' });
    send(editor, { type: 'confirm-replace' });
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    editor.dispose();

    const removalEditor = createRuntime();
    const [, removedTrack] = order(removalEditor);
    if (removedTrack === undefined) throw new Error('test track is missing');
    clickTrack(removalEditor, removedTrack, 'track-row', 1);
    clickTrack(removalEditor, removedTrack, 'track-row', 2);
    send(removalEditor, { type: 'delete-track', trackId: removedTrack });
    expect(removalEditor.getSnapshot().renamingTrackId).toBeNull();
    removalEditor.dispose();
  });

  test('track view operations preserve history and old snapshots', () => {
    const editor = createRuntime();
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    const previous = editor.getSnapshot();
    const history = previous.editor.history;
    clickTrack(editor, track2);
    clickTrack(editor, track2, 'track-visibility');
    clickTrack(editor, track3, 'track-solo');
    expect(editor.getSnapshot().editor.history).toBe(history);
    expect(previous.trackDrag).toBeNull();
    expect(previous.renamingTrackId).toBeNull();
    expect(previous.editor.session.editTrackId).toBe(track1);
    expect(Object.isFrozen(previous)).toBe(true);
    editor.dispose();
  });

  test('minimized track rows skip reorder and rename bindings', () => {
    const editor = createRuntime();
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    const history = editor.getSnapshot().editor.history;
    const threshold = createDefaultInteractionConfig().dragThresholdPx;

    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: true },
    });
    trackDown(editor, track2);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    expect(order(editor)).toEqual([track1, track2, track3]);
    expect(editor.getSnapshot().editor.history).toBe(history);

    trackDown(editor, track3);
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 1);
    trackDown(editor, track3);
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(track3);

    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: false },
    });
    trackDown(editor, track2);
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    expect(editor.getSnapshot().trackDrag).toEqual({
      trackId: track2,
      toIndex: 2,
    });
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    expect(order(editor)).toEqual([track1, track3, track2]);
    send(editor, { type: 'shortcut', command: 'undo' });
    expect(order(editor)).toEqual([track1, track2, track3]);

    trackDown(editor, track3);
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 1);
    trackDown(editor, track3);
    trackUp(editor);
    clickCount(editor, track3, 'track-row', 2);
    expect(editor.getSnapshot().renamingTrackId).toBe(track3);
    editor.dispose();
  });

  test('track pointer uses minimized state from pointer down', () => {
    const editor = createRuntime();
    const [track1, track2, track3] = order(editor);
    if (track1 === undefined || track2 === undefined || track3 === undefined)
      throw new Error('test tracks are missing');
    const threshold = createDefaultInteractionConfig().dragThresholdPx;

    trackDown(editor, track2);
    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: true },
    });
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 2);
    expect(order(editor)).toEqual([track1, track3, track2]);

    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: true },
    });
    trackDown(editor, track2);
    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: false },
    });
    trackMove(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 0);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    trackUp(editor, POINTER_ID, { x: threshold + 1, y: POINT.y }, 0);
    expect(order(editor)).toEqual([track1, track3, track2]);
    editor.dispose();
  });

  test('minimized track rows keep other configured click actions', () => {
    const defaults = createDefaultAppConfig().mouse.bindings;
    const soloBindings = mapPointerContext(defaults, 'track-row', (binding) => {
      if (!isButtonPointerInput(binding)) return binding;
      if (binding.trigger.kind === 'double-click') return null;
      return binding.trigger.kind === 'click' &&
        binding.action.kind === 'select-track'
        ? { ...binding, action: { kind: 'toggle-track-solo' } }
        : binding;
    });
    const editor = createRuntime();
    const [track1, track2] = order(editor);
    if (track1 === undefined || track2 === undefined)
      throw new Error('test tracks are missing');
    updateMouseBindings(editor, soloBindings);
    send(editor, {
      type: 'update-layout',
      patch: { trackPanelMinimized: true },
    });
    clickTrack(editor, track2);
    expect(
      editor.getSnapshot().trackRows.find(({ id }) => id === track2)?.soloed,
    ).toBe(true);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(track1);

    const renameBindings = mapPointerContext(
      soloBindings,
      'track-row',
      (binding) =>
        isButtonPointerInput(binding) &&
        binding.trigger.kind === 'click' &&
        binding.action.kind === 'toggle-track-solo'
          ? { ...binding, action: { kind: 'rename-track' } }
          : binding,
    );
    updateMouseBindings(editor, renameBindings);
    clickTrack(editor, track2);
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    editor.dispose();
  });
});
