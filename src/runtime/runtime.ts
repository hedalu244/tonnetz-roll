import {
  canRedo,
  canUndo,
  clampViewport,
  commitEdit,
  createEditorState,
  pageViewportToHead,
  panTonnetz,
  redo,
  scrollPitch,
  scrollTime,
  undo,
  zoomTime,
} from '../application/editor';
import type { EditorSession, EditorState } from '../application/editor';
import type {
  AudioConfig,
  InteractionConfig,
  ViewConfig,
} from '../application/config';
import { buildScene, hitTest } from '../application/scene';
import type { EditorScene, SceneSize } from '../application/scene';
import { reduceGesture } from '../application/interaction';
import type {
  AppSnapshot,
  AuditionRequest,
  CancelReason,
  EditorController,
  EditorIntent,
  GestureState,
  Notice,
} from '../application/interaction';
import {
  makeAudioSeconds,
  makeDuration,
  makeNoteId,
  makeRunId,
  makeTick,
  makeVelocity,
  makeVoiceId,
} from '../core/model';
import type {
  LatticePitch,
  MidiNote,
  NoteId,
  Project,
  Result,
  RunId,
  Tick,
  TrackId,
} from '../core/model';
import {
  representativeProjection,
  snapGridTicks,
  xToTick,
} from '../core/geometry';
import type { Point, SnapPolicy } from '../core/geometry';
import { pitchFromMidi, resolvePitch } from '../core/pitch';
import type { MidiPitchReference } from '../core/pitch';
import type { AudioPort, TimerPort, VoicePlan } from '../ports';
import type { AudioError } from '../ports';
import {
  playbackTick,
  planWindow,
  startTransport,
  transportEndsAt,
} from '../application/transport';
import type { TransportState } from '../application/transport';

export type EditorPorts = Readonly<{
  nextNoteId: () => string;
  audio: AudioPort;
  timers: TimerPort;
  nextRunId: () => string;
}>;

export type EditorInitialState = Readonly<{
  project: Project;
  session: EditorSession;
  view: ViewConfig;
  interaction: InteractionConfig;
  audio: AudioConfig;
  midiReference: MidiPitchReference;
  size: SceneSize;
}>;

const IDLE_GESTURE: GestureState = Object.freeze({ status: 'idle' });
const STOPPED_TRANSPORT: TransportState = Object.freeze({ status: 'stopped' });

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function sameGesturePreview(left: GestureState, right: GestureState): boolean {
  if (left.status !== 'active' || right.status !== 'active')
    return left.status === right.status;
  return (
    left.context === right.context &&
    left.preview.start === right.preview.start &&
    left.preview.duration === right.preview.duration &&
    left.preview.pitch.basisId === right.preview.pitch.basisId &&
    left.preview.pitch.coord.u === right.preview.pitch.coord.u &&
    left.preview.pitch.coord.v === right.preview.pitch.coord.v &&
    samePoint(left.preview.sourcePoint, right.preview.sourcePoint)
  );
}

function sameSelection(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

function sameSize(left: SceneSize, right: SceneSize): boolean {
  return left.width === right.width && left.height === right.height;
}

export function createEditor(
  initial: EditorInitialState,
  ports: EditorPorts,
): EditorController {
  let editor = createEditorState(initial.project, initial.session);
  let gesture: GestureState = IDLE_GESTURE;
  let size: SceneSize = Object.freeze({ ...initial.size });
  let notices: readonly Notice[] = Object.freeze([]);
  let noticeIndex = 0;
  let disposed = false;
  let transport: TransportState = STOPPED_TRANSPORT;
  let playHead: number | null = null;
  let playbackPending = false;
  let playbackOperation = 0;
  let auditionOperation = 0;
  let auditionRun: RunId | null = null;
  let auditionMidi: MidiNote | null = null;
  let playbackPlannedUntil = 0;
  let playbackCleanups: (() => void)[] = [];
  const listeners = new Set<() => void>();

  function isPlaybackLocked(): boolean {
    return playbackPending || transport.status === 'playing';
  }

  function currentPreview() {
    return gesture.status === 'active' ? gesture.preview : null;
  }

  function makeScene(): EditorScene {
    return buildScene({
      project: editor.project,
      session: editor.session,
      preview: currentPreview(),
      auditionMidi: auditionMidi === null ? [] : [auditionMidi],
      displayHead: playHead ?? editor.session.editHead,
      playHead,
      view: initial.view,
      midiReference: initial.midiReference,
      size,
    });
  }

  function makeSnapshot(): AppSnapshot {
    return Object.freeze({
      editor,
      scene: makeScene(),
      gestureActive: gesture.status === 'active',
      playing: isPlaybackLocked(),
      canUndo: canUndo(editor),
      canRedo: canRedo(editor),
      notices,
    });
  }

  let snapshot = makeSnapshot();

  function publishIfChanged(
    previousEditor: EditorState,
    previousGesture: GestureState,
    previousSize: SceneSize,
    previousNotices: readonly Notice[],
    previousTransport: TransportState,
    previousPlaybackLocked: boolean,
    previousPlayHead: number | null,
    previousAuditionMidi: MidiNote | null,
  ): void {
    if (
      previousEditor === editor &&
      previousGesture === gesture &&
      sameSize(previousSize, size) &&
      previousNotices === notices &&
      previousTransport === transport &&
      previousPlaybackLocked === isPlaybackLocked() &&
      previousPlayHead === playHead &&
      previousAuditionMidi === auditionMidi
    ) {
      return;
    }
    publishSnapshot();
  }

  function publishSnapshot(): void {
    if (disposed) return;
    snapshot = makeSnapshot();
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener();
    }
  }

  function addNotice(
    message: string,
    severity: Notice['severity'] = 'warning',
  ) {
    noticeIndex += 1;
    notices = Object.freeze([
      ...notices,
      Object.freeze({
        id: `notice-${noticeIndex}`,
        severity,
        message,
      }),
    ]);
  }

  function clearPlaybackTimers(): void {
    const cleanups = playbackCleanups;
    playbackCleanups = [];
    for (const cleanup of cleanups) cleanup();
  }

  function stopAudition(): void {
    auditionOperation += 1;
    const run = auditionRun;
    auditionRun = null;
    auditionMidi = null;
    if (run !== null) ports.audio.cancelRun(run, ports.audio.now());
  }

  function finishAudition(): void {
    auditionMidi = null;
  }

  function stopPlayback(publish = true): void {
    playbackOperation += 1;
    playbackPending = false;
    const current = transport;
    const wasPlaying = current.status === 'playing';
    if (wasPlaying) {
      transport = STOPPED_TRANSPORT;
      playHead = null;
      clearPlaybackTimers();
      ports.audio.cancelRun(current.runId, ports.audio.now());
    }
    if (wasPlaying && publish) publishSnapshot();
  }

  function stopWithNotice(message: string): void {
    addNotice(message);
    stopPlayback(false);
    publishSnapshot();
  }

  function scheduleWindow(
    state: Extract<TransportState, { status: 'playing' }>,
    from: number,
    to: number,
    initial: boolean,
  ): boolean {
    const fromTime = makeAudioSeconds(from);
    const toTime = makeAudioSeconds(to);
    if (!fromTime.ok || !toTime.ok) {
      stopWithNotice('再生時刻を計算できません。');
      return false;
    }
    const voices = planWindow(
      state,
      { from: fromTime.value, to: toTime.value, initial },
      { includeSustainedAtStart: true },
    );
    const result = ports.audio.schedule(state.runId, voices);
    if (!result.ok) {
      ports.audio.cancelRun(state.runId, ports.audio.now());
      stopWithNotice(result.error.message);
      return false;
    }
    return true;
  }

  function scheduleNextWindow(runId: RunId): void {
    if (disposed || transport.status !== 'playing' || transport.runId !== runId)
      return;
    const state = transport;
    const now = ports.audio.now();
    if (now >= transportEndsAt(state)) {
      stopPlayback();
      return;
    }
    const ahead = initial.audio.scheduleAheadSeconds;
    if (now - playbackPlannedUntil >= ahead) {
      stopWithNotice('再生タイマーが停止したため、再生を終了しました。');
      return;
    }
    const to = Math.min(now + ahead, transportEndsAt(state));
    if (to <= playbackPlannedUntil) {
      const readiness = ports.audio.schedule(runId, []);
      if (!readiness.ok) stopWithNotice(readiness.error.message);
      return;
    }
    const from = playbackPlannedUntil;
    if (!scheduleWindow(state, from, to, false)) return;
    playbackPlannedUntil = to;
  }

  function updatePlaybackHead(runId: RunId): void {
    if (disposed || transport.status !== 'playing' || transport.runId !== runId)
      return;
    const state = transport;
    const now = ports.audio.now();
    if (now >= transportEndsAt(state)) {
      stopPlayback();
      return;
    }
    const next = playbackTick(state, now);
    if (next === null || next === playHead) return;
    const nextTick = makeTick(Math.floor(next));
    if (!nextTick.ok) return;
    playHead = next;
    pagePlaybackHead(nextTick.value);
    publishSnapshot();
  }

  function activatePlayback(
    state: Extract<TransportState, { status: 'playing' }>,
  ): void {
    transport = state;
    playHead = state.startTick;
    pagePlaybackHead(state.startTick);
    const initialTo = Math.min(
      state.audioStartedAt + initial.audio.scheduleAheadSeconds,
      transportEndsAt(state),
    );
    if (!scheduleWindow(state, state.audioStartedAt, initialTo, true)) return;
    playbackPlannedUntil = initialTo;
    const cleanups: (() => void)[] = [];
    try {
      cleanups.push(
        ports.timers.every(initial.audio.schedulerIntervalMs, () =>
          scheduleNextWindow(state.runId),
        ),
      );
      cleanups.push(
        ports.timers.onFrame(() => updatePlaybackHead(state.runId)),
      );
      playbackCleanups = cleanups;
    } catch {
      for (const cleanup of cleanups) cleanup();
      stopWithNotice('再生タイマーを開始できません。');
      return;
    }
    publishSnapshot();
  }

  function startPlayback(): void {
    if (isPlaybackLocked() || disposed) return;
    if (gesture.status === 'active')
      applyGestureInput({ type: 'cancel', reason: 'playback-start' });
    stopAudition();
    playbackOperation += 1;
    const operation = playbackOperation;
    playbackPending = true;
    const madeRunId = makeRunId(ports.nextRunId());
    if (!madeRunId.ok) {
      playbackPending = false;
      addNotice(madeRunId.error.message);
      publishSnapshot();
      return;
    }
    const runId = madeRunId.value;
    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (disposed || operation !== playbackOperation) return;
      playbackPending = false;
      if (ready === null || !ready.ok) {
        addNotice(ready?.error.message ?? '音声を初期化できませんでした。');
        publishSnapshot();
        return;
      }
      const now = ports.audio.now();
      const startTime = makeAudioSeconds(now + initial.audio.startLeadSeconds);
      if (!startTime.ok) {
        addNotice(startTime.error.message);
        publishSnapshot();
        return;
      }
      const state = startTransport(
        editor.project,
        editor.session.editHead,
        runId,
        startTime.value,
      );
      if (state === null) {
        publishSnapshot();
        return;
      }
      activatePlayback(state);
    })();
  }

  function togglePlayback(publish = true): void {
    if (isPlaybackLocked()) {
      stopPlayback(publish);
      return;
    }
    startPlayback();
  }

  function handleAudition(request: AuditionRequest | null): void {
    if (request === null) return;
    if (request.type === 'stop') {
      if (request.mode === 'finish') finishAudition();
      else stopAudition();
      return;
    }
    if (isPlaybackLocked() || disposed) return;
    stopAudition();
    const operation = ++auditionOperation;
    const madeRunId = makeRunId(ports.nextRunId());
    if (!madeRunId.ok) {
      addNotice(madeRunId.error.message);
      return;
    }
    const pitch = resolvePitch(editor.project.space, request.pitch);
    if (!pitch.ok) {
      addNotice(pitch.error.message);
      return;
    }
    const run = madeRunId.value;
    const voiceId = makeVoiceId(`audition:${run}`);
    if (!voiceId.ok) {
      addNotice(voiceId.error.message);
      return;
    }
    auditionRun = run;
    auditionMidi = request.midi;
    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (disposed || operation !== auditionOperation || auditionRun !== run) {
        return;
      }
      if (ready === null || !ready.ok) {
        auditionRun = null;
        auditionMidi = null;
        addNotice(ready?.error.message ?? '音声を初期化できませんでした。');
        publishSnapshot();
        return;
      }
      const startsAt = ports.audio.now();
      const endsAt = makeAudioSeconds(
        startsAt + initial.audio.auditionDurationSeconds,
      );
      const voice: VoicePlan = Object.freeze({
        voiceId: voiceId.value,
        frequencyHz: pitch.value.frequencyHz,
        velocity: request.velocity,
        startsAt,
        endsAt: endsAt.ok ? endsAt.value : startsAt,
      });
      if (!endsAt.ok) {
        auditionRun = null;
        auditionMidi = null;
        addNotice(endsAt.error.message);
        publishSnapshot();
        return;
      }
      const result = ports.audio.schedule(run, [voice]);
      if (!result.ok) {
        ports.audio.cancelRun(run, ports.audio.now());
        auditionRun = null;
        auditionMidi = null;
        addNotice(result.error.message);
        publishSnapshot();
      }
    })();
  }

  function updateSession(changes: Partial<EditorSession>): void {
    const nextSelection = changes.selection ?? editor.session.selection;
    const sessionChanged = Object.entries(changes).some(([key, value]) => {
      if (key === 'selection')
        return !sameSelection(editor.session.selection, nextSelection);
      return editor.session[key as keyof EditorSession] !== value;
    });
    if (!sessionChanged) return;

    const session: EditorSession = Object.freeze({
      ...editor.session,
      ...changes,
      selection: Object.freeze([...nextSelection]),
    });
    editor = Object.freeze({ ...editor, session });
  }

  function updateHead(head: Tick): void {
    updateSession({ editHead: head });
  }

  function viewportContext() {
    return {
      project: editor.project,
      editHead: editor.session.editHead,
      view: initial.view,
      size,
    } as const;
  }

  function applyViewportResult(result: ReturnType<typeof clampViewport>): void {
    if (result.ok) updateSession({ viewport: result.value });
    else addNotice(result.error.message);
  }

  function pagePlaybackHead(head: Tick): void {
    applyViewportResult(
      pageViewportToHead(editor.session.viewport, viewportContext(), head),
    );
  }

  function applyGestureInput(
    input:
      | Readonly<{ type: 'move'; pointerId: number; point: Point }>
      | Readonly<{ type: 'end'; pointerId: number; point: Point }>
      | Readonly<{ type: 'cancel'; reason: CancelReason }>,
  ): void {
    const transition = reduceGesture(gesture, input);
    const nextGesture =
      input.type === 'move' && sameGesturePreview(gesture, transition.state)
        ? gesture
        : transition.state;
    gesture = nextGesture;
    handleAudition(transition.audition);

    if (transition.commit !== null) {
      const result = commitEdit(
        editor,
        transition.commit.command,
        transition.commit.after,
      );
      if (result.ok) editor = result.value;
      else addNotice(result.error.message);
    }
  }

  function snapGridInterval(): number | null {
    const interval = snapGridTicks(
      editor.project.ppq,
      editor.session.snapQuarters,
    );
    if (!Number.isFinite(interval) || interval <= 0) {
      addNotice('スナップ間隔の設定が無効です。');
      return null;
    }
    return interval;
  }

  function snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy | null {
    const gridTicks = snapGridInterval();
    if (gridTicks === null) return null;
    return {
      enabled: editor.session.snapEnabled,
      gridTicks,
      rounding,
    };
  }

  function beginGesture(
    source: 'tonnetz' | 'keyboard' | 'roll',
    point: Point,
    pointerId: number,
    pitch: LatticePitch,
    midi: MidiNote,
    start: Tick,
    trackId: TrackId,
    scene: EditorScene,
  ): void {
    const snap = snapPolicy('nearest');
    if (snap === null) return;

    const defaultDurationValue = Math.round(
      initial.interaction.defaultNoteQuarters * editor.project.ppq,
    );
    const defaultDuration = makeDuration(defaultDurationValue);
    const minDuration = makeDuration(initial.interaction.minDurationTicks);
    const velocity = makeVelocity(initial.interaction.defaultVelocity);
    const noteId = makeNoteId(ports.nextNoteId());
    if (!defaultDuration.ok) {
      addNotice(defaultDuration.error.message);
      return;
    }
    if (!minDuration.ok) {
      addNotice(minDuration.error.message);
      return;
    }
    if (!velocity.ok) {
      addNotice(velocity.error.message);
      return;
    }
    if (!noteId.ok) {
      addNotice(noteId.error.message);
      return;
    }

    const transition = reduceGesture(gesture, {
      type: 'begin',
      context: {
        source,
        pointerId,
        startPoint: point,
        pitch,
        midi,
        start,
        trackId,
        velocity: velocity.value,
        noteId: noteId.value,
        pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
        durationPolicy: {
          defaultDuration: defaultDuration.value,
          minDuration: minDuration.value,
          dragThresholdPx: initial.interaction.dragThresholdPx,
          snap,
        },
        headAfterInsert: editor.session.headAfterInsert,
      },
    });
    gesture = transition.state;
    handleAudition(transition.audition);
  }

  function pitchForMidi(
    scene: EditorScene,
    midi: MidiNote,
  ): LatticePitch | null {
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      addNotice('現在の表示設定では音高の代表座標を求められません。');
      return null;
    }
    const result = pitchFromMidi(
      editor.project.space,
      midi,
      initial.midiReference,
      representativeProjection(transform),
    );
    if (!result.ok) {
      addNotice(result.error.message);
      return null;
    }
    return result.value;
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
  ): void {
    if (gesture.status === 'active') return;
    const scene = snapshot.scene;
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      addNotice('トネッツの表示変換を利用できないため、入力できません。');
      return;
    }
    const hit = hitTest(scene, intent.area, intent.point);
    if (hit === null) return;

    if (hit.kind === 'note') {
      updateSession({ selection: [hit.id] });
      return;
    }
    if (hit.kind === 'timeline') {
      if (isPlaybackLocked()) stopPlayback(false);
      const snap = snapPolicy('nearest');
      if (snap === null) return;
      updateHead(xToTick(scene.geometry.timeAxis, hit.x, snap));
      return;
    }

    if (isPlaybackLocked()) return;

    let source: 'tonnetz' | 'keyboard' | 'roll';
    let pitch: LatticePitch | null;
    let start = editor.session.editHead;
    let midi: MidiNote;
    if (hit.kind === 'tonnetz-node') {
      source = 'tonnetz';
      pitch = {
        basisId: editor.project.space.basis.id,
        coord: hit.coord,
      };
      midi = hit.midi;
    } else if (hit.kind === 'key') {
      source = 'keyboard';
      midi = hit.midi;
      pitch = pitchForMidi(scene, hit.midi);
    } else {
      source = 'roll';
      midi = hit.midi;
      pitch = pitchForMidi(scene, hit.midi);
      const snap = snapPolicy('floor');
      if (snap === null) return;
      start = xToTick(scene.geometry.timeAxis, hit.x, snap);
    }
    if (pitch === null) return;
    beginGesture(
      source,
      intent.point,
      intent.pointerId,
      pitch,
      midi,
      start,
      editor.session.editTrackId,
      scene,
    );
  }

  function seek(direction: -1 | 1): void {
    const interval = snapGridInterval();
    if (interval === null) return;
    const current = editor.session.editHead;
    const multiple =
      direction < 0
        ? Math.max(0, Math.ceil((current - 0.5) / interval) - 1)
        : Math.max(1, Math.ceil((current + 0.5) / interval));
    const tick = Math.floor(multiple * interval + 0.5);
    const next = makeTick(tick);
    if (!next.ok) {
      addNotice(next.error.message);
      return;
    }
    if (
      (direction > 0 && next.value <= current) ||
      (direction < 0 && current > 0 && next.value >= current)
    ) {
      const adjustedMultiple = multiple + direction;
      const adjustedTick = Math.floor(adjustedMultiple * interval + 0.5);
      const adjusted = makeTick(adjustedTick);
      if (!adjusted.ok) {
        addNotice(adjusted.error.message);
        return;
      }
      updateHead(adjusted.value);
      return;
    }
    updateHead(next.value);
  }

  function cancelSelectionOrGesture(): void {
    if (gesture.status === 'active') {
      applyGestureInput({ type: 'cancel', reason: 'escape' });
      return;
    }
    if (editor.session.selection.length > 0) updateSession({ selection: [] });
  }

  function shortcut(
    command: Extract<EditorIntent, { type: 'shortcut' }>,
  ): void {
    switch (command.command) {
      case 'delete-selection': {
        if (isPlaybackLocked()) return;
        if (editor.session.selection.length === 0) return;
        const result = commitEdit(
          editor,
          { type: 'delete-notes', ids: editor.session.selection },
          { selection: [] },
        );
        if (result.ok) editor = result.value;
        else addNotice(result.error.message);
        return;
      }
      case 'undo':
        if (isPlaybackLocked()) return;
        editor = undo(editor);
        return;
      case 'redo':
        if (isPlaybackLocked()) return;
        editor = redo(editor);
        return;
      case 'seek-previous-grid':
        seek(-1);
        return;
      case 'seek-next-grid':
        seek(1);
        return;
      case 'cancel':
        cancelSelectionOrGesture();
        return;
      case 'toggle-playback':
        togglePlayback(false);
        return;
    }
  }

  return {
    getSnapshot(): AppSnapshot {
      return snapshot;
    },
    subscribe(listener: () => void): () => void {
      if (disposed) return () => undefined;
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    dispatch(intent: EditorIntent): void {
      if (disposed) return;
      const previousEditor = editor;
      const previousGesture = gesture;
      const previousSize = size;
      const previousNotices = notices;
      const previousTransport = transport;
      const previousPlaybackLocked = isPlaybackLocked();
      const previousPlayHead = playHead;
      const previousAuditionMidi = auditionMidi;

      switch (intent.type) {
        case 'pointer-down':
          pointerDown(intent);
          break;
        case 'pointer-move':
          applyGestureInput({
            type: 'move',
            pointerId: intent.pointerId,
            point: intent.point,
          });
          break;
        case 'pointer-up':
          applyGestureInput({
            type: 'end',
            pointerId: intent.pointerId,
            point: intent.point,
          });
          break;
        case 'cancel-gesture':
          applyGestureInput({ type: 'cancel', reason: intent.reason });
          break;
        case 'app-hidden':
          if (gesture.status === 'active')
            applyGestureInput({ type: 'cancel', reason: 'window-blur' });
          stopAudition();
          stopPlayback(false);
          break;
        case 'shortcut':
          shortcut(intent);
          break;
        case 'set-head-after-insert':
          updateSession({ headAfterInsert: intent.value });
          break;
        case 'set-snap-enabled':
          updateSession({ snapEnabled: intent.value });
          break;
        case 'set-snap-quarters':
          if (!Number.isFinite(intent.value) || intent.value <= 0) {
            addNotice('スナップ間隔の設定が無効です。');
          } else {
            updateSession({ snapQuarters: intent.value });
          }
          break;
        case 'zoom-time':
          if (gesture.status === 'active') break;
          applyViewportResult(
            zoomTime(
              editor.session.viewport,
              viewportContext(),
              intent.factor,
              intent.anchorX,
            ),
          );
          break;
        case 'scroll-pitch':
          if (gesture.status === 'active') break;
          applyViewportResult(
            scrollPitch(
              editor.session.viewport,
              viewportContext(),
              intent.deltaY,
            ),
          );
          break;
        case 'scroll-time':
          if (gesture.status === 'active') break;
          applyViewportResult(
            scrollTime(
              editor.session.viewport,
              viewportContext(),
              intent.deltaX,
            ),
          );
          break;
        case 'pan-tonnetz':
          if (gesture.status === 'active') break;
          applyViewportResult(
            panTonnetz(editor.session.viewport, intent.deltaX),
          );
          break;
        case 'dismiss-notice': {
          const nextNotices = notices.filter(({ id }) => id !== intent.id);
          if (nextNotices.length !== notices.length)
            notices = Object.freeze(nextNotices);
          break;
        }
        case 'resize':
          if (!sameSize(size, intent.size)) {
            size = Object.freeze({ ...intent.size });
            applyViewportResult(
              clampViewport(editor.session.viewport, viewportContext()),
            );
          }
          break;
      }
      publishIfChanged(
        previousEditor,
        previousGesture,
        previousSize,
        previousNotices,
        previousTransport,
        previousPlaybackLocked,
        previousPlayHead,
        previousAuditionMidi,
      );
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (gesture.status === 'active')
        applyGestureInput({ type: 'cancel', reason: 'window-blur' });
      stopAudition();
      stopPlayback();
      ports.audio.stopAll(ports.audio.now());
      ports.audio.dispose();
      clearPlaybackTimers();
      listeners.clear();
    },
  };
}
