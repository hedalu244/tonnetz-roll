import { describe, expect, test } from 'vitest';
import type {
  AppConfig,
  LayoutPreferences,
} from '../../src/application/config';
import { resolveConfig } from '../../src/application/config';
import { hitTest } from '../../src/application/scene';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultAppConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import { pitchToMidi } from '../../src/core/pitch';
import type { AudioPort } from '../../src/ports';
import {
  DEFAULT_APP_CONFIG,
  FakeConfigStorage as FakeSettings,
  flushConfigWrites as flush,
} from '../fixtures/settings';
import { createRuntime, dispatch } from '../fixtures/c12-runtime';

function runtime(
  settings = new FakeSettings(),
  config: AppConfig = DEFAULT_APP_CONFIG,
  audio?: AudioPort,
): Readonly<{ editor: EditorController; settings: FakeSettings }> {
  const project = createDefaultProject();
  const session = {
    ...createDefaultSession(project),
    velocityLaneVisible: false,
    velocityLaneMinimized: false,
  };
  return {
    editor: createRuntime({ project, session, config }, undefined, {
      config: settings,
      ...(audio === undefined ? {} : { audio }),
    }),
    settings,
  };
}

function rollPoint(editor: EditorController) {
  const scene = editor.getSnapshot().scene;
  const row = scene.pitchRows.find(({ midi }) => midi === 60);
  if (row === undefined) throw new Error('C4 row is missing');
  return { x: scene.geometry.layout.roll.x + 80, y: row.y };
}

function addKeyboardNote(editor: EditorController): void {
  const beforeNoteCount = editor.getSnapshot().editor.project.notes.length;
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find(({ midi }) => midi === 60);
  if (key === undefined) throw new Error('C4 key is missing');
  const point = {
    x: key.rect.x + key.rect.width / 2,
    y: key.rect.y + key.rect.height / 2,
  };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'keyboard',
    point,
    pointerId: 901,
  });
  dispatch(editor, {
    type: 'pointer-up',
    point,
    pointerId: 901,
  });
  const snapshot = editor.getSnapshot();
  expect(snapshot.editor.project.notes).toHaveLength(beforeNoteCount + 1);
  const note = snapshot.editor.project.notes.at(-1);
  expect(note).toBeDefined();
  if (note === undefined)
    throw new Error('Keyboard input did not create a note');
  const midi = pitchToMidi(
    snapshot.editor.project.space,
    note.pitch,
    DEFAULT_MIDI_REFERENCE,
  );
  expect(midi.ok).toBe(true);
  if (!midi.ok) throw new Error('Keyboard note pitch could not be mapped');
  expect(midi.value).toBe(60);
}

describe('C12 layout runtime', () => {
  test('reuses track rows through layout previews and resize only', () => {
    const { editor } = runtime();
    const initial = editor.getSnapshot();

    dispatch(editor, {
      type: 'preview-layout',
      patch: {
        trackPanelWidthPx: initial.layoutPreferences.trackPanelWidthPx + 20,
      },
    });
    const preview = editor.getSnapshot();
    expect(preview).not.toBe(initial);
    expect(preview.trackRows).toBe(initial.trackRows);
    expect(preview.scene.geometry.contentLayout.roll.x).toBe(
      initial.scene.geometry.layout.roll.x,
    );

    dispatch(editor, {
      type: 'resize',
      size: { width: 1234, height: 789 },
    });
    const resized = editor.getSnapshot();
    expect(resized).not.toBe(preview);
    expect(resized.trackRows).toBe(initial.trackRows);
    expect(resized.scene.geometry.contentLayout.roll.x).toBe(
      initial.scene.geometry.layout.roll.x,
    );

    const firstRow = resized.trackRows[0];
    if (firstRow === undefined) throw new Error('First track row is missing');
    dispatch(editor, {
      type: 'set-track-view',
      trackId: firstRow.id,
      changes: { visible: !firstRow.visible },
    });
    const changed = editor.getSnapshot();
    expect(changed.trackRows).not.toBe(resized.trackRows);
    expect(changed.trackRows[0]?.visible).toBe(!firstRow.visible);
    editor.dispose();
  });

  test('persists timeline lane visibility independently from area sizes', async () => {
    const { editor, settings } = runtime();
    const initial = editor.getSnapshot();
    dispatch(editor, {
      type: 'update-layout',
      patch: { tempoLaneVisible: false },
    });
    expect(editor.getSnapshot().layoutPreferences.tempoLaneVisible).toBe(false);
    expect(editor.getSnapshot().scene.geometry.layout.ruler.height).toBe(
      initial.scene.geometry.layout.ruler.height - 16,
    );
    dispatch(editor, {
      type: 'update-layout',
      patch: { meterLaneVisible: false },
    });
    dispatch(editor, {
      type: 'update-layout',
      patch: { scaleLaneVisible: false },
    });
    expect(editor.getSnapshot().scene.geometry.layout.ruler.height).toBe(
      initial.scene.geometry.layout.ruler.height - 48,
    );
    await flush();
    expect(settings.writes.at(-1)).toMatchObject({
      layout: {
        tempoLaneVisible: false,
        meterLaneVisible: false,
        scaleLaneVisible: false,
      },
    });

    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    expect(editor.getSnapshot().layoutPreferences).toMatchObject({
      tonnetzWidthPx: 500,
      tempoLaneVisible: false,
      meterLaneVisible: false,
      scaleLaneVisible: false,
    });
    editor.dispose();
  });

  test('previews layout in scene geometry and persists the confirmed value once', async () => {
    const { editor, settings } = runtime();
    const initial = editor.getSnapshot();
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });

    const preview = editor.getSnapshot();
    expect(preview.layoutPreferences.tonnetzWidthPx).toBe(500);
    expect(preview.scene.geometry.layout.keyboard.x).toBe(500);
    expect(preview.scene.geometry.contentOffsets.keyboard.x).toBe(60);
    expect(preview.scene.geometry.contentLayout.keyboard.x).toBe(440);
    expect(preview.editor).toBe(initial.editor);
    expect(preview.dirty).toBe(initial.dirty);
    expect(preview.canUndo).toBe(initial.canUndo);
    expect(settings.writes).toHaveLength(0);

    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 550 },
    });
    const continuedPreview = editor.getSnapshot();
    expect(continuedPreview.scene.keyboard.keys).toBe(
      preview.scene.keyboard.keys,
    );

    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    await flush();
    const confirmed = editor.getSnapshot();
    expect(settings.writes).toHaveLength(1);
    expect(settings.writes[0]).toMatchObject({
      layout: { tonnetzWidthPx: 500 },
    });
    expect(confirmed.layoutPreferences.tonnetzWidthPx).toBe(500);
    expect(confirmed.scene.geometry.layout.keyboard.x).toBe(500);
    expect(confirmed.scene.geometry.contentOffsets.keyboard.x).toBe(0);
    expect(confirmed.scene.geometry.contentLayout).toBe(
      confirmed.scene.geometry.layout,
    );
    expect(confirmed.editor).toBe(initial.editor);
    expect(confirmed.dirty).toBe(initial.dirty);
    expect(confirmed.canUndo).toBe(initial.canUndo);
    editor.dispose();
  });

  test('cancel and app-hidden restore saved geometry without writing', async () => {
    const { editor, settings } = runtime();
    const initial = editor.getSnapshot();
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    dispatch(editor, { type: 'cancel-layout-preview' });
    expect(editor.getSnapshot().layoutPreferences).toBe(
      initial.layoutPreferences,
    );
    expect(editor.getSnapshot().scene.geometry.layout.keyboard.x).toBe(440);
    expect(editor.getSnapshot().scene.geometry.contentOffsets.keyboard.x).toBe(
      0,
    );
    expect(editor.getSnapshot().scene.geometry.contentLayout).toBe(
      editor.getSnapshot().scene.geometry.layout,
    );

    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 520 },
    });
    dispatch(editor, { type: 'app-hidden' });
    await flush();
    expect(editor.getSnapshot().layoutPreferences).toBe(
      initial.layoutPreferences,
    );
    expect(editor.getSnapshot().scene.geometry.layout.keyboard.x).toBe(440);
    expect(editor.getSnapshot().scene.geometry.contentOffsets.keyboard.x).toBe(
      0,
    );
    expect(editor.getSnapshot().scene.geometry.contentLayout).toBe(
      editor.getSnapshot().scene.geometry.layout,
    );
    expect(settings.writes).toHaveLength(0);
    editor.dispose();
  });

  test('ignores invalid previews and rejects invalid updates with one notice', async () => {
    const { editor, settings } = runtime();
    const initial = editor.getSnapshot();
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: Number.NaN },
    });
    expect(editor.getSnapshot()).toBe(initial);
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 0 },
    });
    expect(editor.getSnapshot()).toBe(initial);
    const unknownPatch: Partial<LayoutPreferences> = {};
    Reflect.defineProperty(unknownPatch, 'unknownWidthPx', {
      value: 500,
      enumerable: true,
    });
    dispatch(editor, { type: 'preview-layout', patch: unknownPatch });
    expect(editor.getSnapshot()).toBe(initial);

    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 0 },
    });
    await flush();
    expect(editor.getSnapshot().layoutPreferences).toBe(
      initial.layoutPreferences,
    );
    expect(editor.getSnapshot().scene.geometry.layout.keyboard.x).toBe(440);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    expect(editor.getSnapshot().notices[0]?.message).toBe(
      '領域の大きさと表示の設定が無効です。',
    );
    expect(settings.writes).toHaveLength(0);
    editor.dispose();
  });

  test('skips equivalent updates and removes a preview when confirming the saved value', async () => {
    const { editor, settings } = runtime();
    const initial = editor.getSnapshot();
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 440 },
    });
    expect(editor.getSnapshot()).toBe(initial);
    expect(settings.writes).toHaveLength(0);

    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 440 },
    });
    await flush();
    expect(editor.getSnapshot().layoutPreferences).toBe(
      initial.layoutPreferences,
    );
    expect(editor.getSnapshot().scene.geometry.layout.keyboard.x).toBe(440);
    expect(settings.writes).toHaveLength(0);
    editor.dispose();
  });

  test('ignores layout changes while an editing gesture is active', () => {
    const { editor, settings } = runtime();
    const point = rollPoint(editor);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 902,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 902,
      buttons: 1,
    });
    const active = editor.getSnapshot();
    expect(active.gestureActive).toBe(true);
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    expect(editor.getSnapshot().layoutPreferences.tonnetzWidthPx).toBe(440);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(settings.writes).toHaveLength(0);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    editor.dispose();
  });

  test('blocks new piano-roll, track-list and wheel input during a layout preview', async () => {
    const { editor } = runtime();
    const initialViewport = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    const point = rollPoint(editor);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 903,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 903,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 40, y: point.y },
      pointerId: 903,
    });
    const trackId = editor.getSnapshot().editor.project.tracks[0]?.id;
    if (trackId === undefined) throw new Error('First track is missing');
    dispatch(editor, {
      type: 'track-pointer-down',
      trackId,
      context: 'track-row',
      point: { x: 20, y: 20 },
      pointerId: 904,
      button: 'left',
      buttons: 1,
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    dispatch(editor, {
      type: 'track-pointer-move',
      point: { x: 80, y: 50 },
      pointerId: 904,
      toIndex: 0,
      buttons: 1,
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point,
      pointerId: 906,
      button: 'left',
      detail: 2,
    });
    dispatch(editor, {
      type: 'track-click-count',
      trackId,
      context: 'track-row',
      pointerId: 907,
      button: 'left',
      detail: 2,
    });
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 0,
      deltaY: 120,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().trackDrag).toBeNull();
    expect(editor.getSnapshot().renamingTrackId).toBeNull();
    expect(editor.getSnapshot().editor.session.viewport).toEqual(
      initialViewport,
    );

    dispatch(editor, { type: 'cancel-layout-preview' });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 905,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 905,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 40, y: point.y },
      pointerId: 905,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    await flush();
    editor.dispose();
  });

  test('preserves the viewport through preview, confirmation and cancellation', () => {
    const { editor } = runtime();
    const before = editor.getSnapshot().editor.session.viewport;
    const values = {
      pitchRowHeight: before.pitchRowHeight,
      scrollY: before.scrollY,
      pixelsPerTick: before.pixelsPerTick,
      scrollTick: before.scrollTick,
    };
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    expect(editor.getSnapshot().editor.session.viewport).toMatchObject(values);
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    expect(editor.getSnapshot().editor.session.viewport).toMatchObject(values);
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 520 },
    });
    dispatch(editor, { type: 'cancel-layout-preview' });
    expect(editor.getSnapshot().editor.session.viewport).toMatchObject(values);
    editor.dispose();
  });

  test('clamps bottom pitch scrolling when a shorter velocity lane expands the roll', () => {
    const { editor } = runtime();
    dispatch(editor, { type: 'set-velocity-lane-visible', value: true });
    dispatch(editor, {
      type: 'update-layout',
      patch: { velocityLaneHeightPx: 300 },
    });
    dispatch(editor, { type: 'scroll-to', axis: 'pitch', ratio: 1 });

    const atBottom = editor.getSnapshot();
    const tallLaneViewport = atBottom.editor.session.viewport;
    const tallLaneRollHeight = atBottom.scene.geometry.layout.roll.height;
    expect(tallLaneViewport.scrollY).toBe(
      128 * tallLaneViewport.pitchRowHeight - tallLaneRollHeight,
    );

    dispatch(editor, {
      type: 'update-layout',
      patch: { velocityLaneHeightPx: 48 },
    });
    const shorterLane = editor.getSnapshot();
    const shorterLaneViewport = shorterLane.editor.session.viewport;
    const shorterLaneRollHeight = shorterLane.scene.geometry.layout.roll.height;
    expect(shorterLaneRollHeight).toBe(tallLaneRollHeight + 252);
    expect(shorterLaneViewport.scrollY).toBe(
      128 * shorterLaneViewport.pitchRowHeight - shorterLaneRollHeight,
    );
    expect(shorterLaneViewport.pitchRowHeight).toBe(
      tallLaneViewport.pitchRowHeight,
    );
    expect(shorterLaneViewport.pixelsPerTick).toBe(
      tallLaneViewport.pixelsPerTick,
    );
    expect(shorterLaneViewport.scrollTick).toBe(tallLaneViewport.scrollTick);
    editor.dispose();
  });

  test('uses a changed lane height only when the hidden lane is shown', () => {
    const { editor } = runtime();
    const initialRollHeight =
      editor.getSnapshot().scene.geometry.layout.roll.height;

    dispatch(editor, {
      type: 'update-layout',
      patch: { velocityLaneHeightPx: 200 },
    });
    const hidden = editor.getSnapshot();
    expect(hidden.layoutPreferences.velocityLaneHeightPx).toBe(200);
    expect(hidden.scene.geometry.layout.velocity.height).toBe(0);
    expect(hidden.scene.geometry.layout.roll.height).toBe(initialRollHeight);

    dispatch(editor, { type: 'set-velocity-lane-visible', value: true });
    const shown = editor.getSnapshot();
    expect(shown.scene.geometry.layout.velocity.height).toBe(200);
    expect(shown.scene.geometry.layout.roll.height).toBe(
      initialRollHeight - 200,
    );
    editor.dispose();
  });

  test('minimized areas are absent from the scene and hit testing', () => {
    const { editor } = runtime();
    dispatch(editor, { type: 'set-velocity-lane-visible', value: true });
    const shown = editor.getSnapshot().scene;
    const velocityPoint = {
      x: shown.geometry.layout.velocity.x + 10,
      y: shown.geometry.layout.velocity.y + 10,
    };

    dispatch(editor, { type: 'set-velocity-lane-minimized', value: true });
    const minimizedVelocity = editor.getSnapshot().scene;
    expect(minimizedVelocity.velocity).toBeNull();
    expect(hitTest(minimizedVelocity, 'velocity', velocityPoint)).toBeNull();

    const tonnetzPoint = {
      x: minimizedVelocity.geometry.layout.tonnetz.x + 10,
      y: minimizedVelocity.geometry.layout.tonnetz.y + 10,
    };
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzMinimized: true },
    });
    const minimizedTonnetz = editor.getSnapshot().scene;
    expect(minimizedTonnetz.geometry.layout.tonnetz.width).toBe(0);
    expect(minimizedTonnetz.geometry.tonnetz).not.toBeNull();
    expect(hitTest(minimizedTonnetz, 'tonnetz', tonnetzPoint)).toBeNull();
    editor.dispose();
  });

  test('keeps keyboard pitch projection when the Tonnetz is hidden', async () => {
    const visible = runtime().editor;
    const hidden = runtime().editor;
    dispatch(hidden, {
      type: 'update-layout',
      patch: { tonnetzVisible: false },
    });
    expect(hidden.getSnapshot().scene.geometry.tonnetz).not.toBeNull();
    addKeyboardNote(visible);
    addKeyboardNote(hidden);
    const visibleNote = visible.getSnapshot().editor.project.notes[0];
    const hiddenNote = hidden.getSnapshot().editor.project.notes[0];
    expect(visibleNote).toBeDefined();
    expect(hiddenNote).toBeDefined();
    if (visibleNote === undefined || hiddenNote === undefined)
      throw new Error('Keyboard input did not create notes in both editors');
    expect(visibleNote.pitch.coord).toBeDefined();
    expect(hiddenNote.pitch.coord).toBeDefined();
    expect(hiddenNote.pitch.coord).toEqual(visibleNote.pitch.coord);
    await flush();
    visible.dispose();
    hidden.dispose();
  });

  test('does not suspend playback follow or cancel audio when layout changes', async () => {
    const time = makeAudioSeconds(0);
    if (!time.ok) throw new Error('zero is a valid audio time');
    const calls = { cancelRun: 0, cancelVoices: 0, stopAll: 0 };
    const audio: AudioPort = {
      ensureReady: async () => ok(undefined),
      now: () => time.value,
      schedule: () => ok(undefined),
      cancelRun: () => {
        calls.cancelRun += 1;
      },
      cancelVoices: () => {
        calls.cancelVoices += 1;
      },
      stopAll: () => {
        calls.stopAll += 1;
      },
      dispose: () => undefined,
    };
    const editor = runtime(
      new FakeSettings(),
      DEFAULT_APP_CONFIG,
      audio,
    ).editor;
    addKeyboardNote(editor);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().followPlayback).toBe('on');
    const before = { ...calls };
    dispatch(editor, {
      type: 'preview-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().followPlayback).toBe('on');
    expect(calls).toEqual(before);
    editor.dispose();
  });

  test('keeps a valid layout active after a failed write and permits a later update', async () => {
    const settings = new FakeSettings();
    settings.result = {
      ok: false,
      error: { code: 'WriteFailed', message: '設定を保存できませんでした。' },
    };
    const editor = runtime(settings).editor;
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    await flush();
    expect(editor.getSnapshot().layoutPreferences.tonnetzWidthPx).toBe(500);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    dispatch(editor, {
      type: 'update-layout',
      patch: { keyboardWidthPx: 104 },
    });
    await flush();
    expect(editor.getSnapshot().layoutPreferences).toMatchObject({
      tonnetzWidthPx: 500,
      keyboardWidthPx: 104,
    });
    expect(settings.writes).toHaveLength(2);
    editor.dispose();
  });

  test('restores the saved layout through config resolution and preserves old snapshots', async () => {
    const settings = new FakeSettings();
    const editor = runtime(settings).editor;
    const oldSnapshot = editor.getSnapshot();
    dispatch(editor, {
      type: 'update-layout',
      patch: { tonnetzWidthPx: 500 },
    });
    await flush();
    const savedConfig = settings.writes[0];
    const resolved = resolveConfig(createDefaultAppConfig(), savedConfig);
    expect(resolved.diagnostics).toHaveLength(0);
    const restored = runtime(new FakeSettings(), resolved.config).editor;
    expect(restored.getSnapshot().layoutPreferences.tonnetzWidthPx).toBe(500);
    expect(restored.getSnapshot().scene.geometry.layout.keyboard.x).toBe(500);
    expect(oldSnapshot.layoutPreferences.tonnetzWidthPx).toBe(440);
    expect(oldSnapshot.scene.geometry.layout.keyboard.x).toBe(440);
    expect(editor.getSnapshot().layoutPreferences.tonnetzWidthPx).toBe(500);
    restored.dispose();
    editor.dispose();
  });
});
