import {
  canRedo,
  canUndo,
  clampViewport,
  commitEdit,
  createEditorState,
  editorAreaLayout,
  fitViewportToSong,
  pageViewportToHead,
  panTonnetz,
  pitchScrollForCenter,
  redo,
  audibleTrackIds,
  editableSelection,
  isTrackEditable,
  isTrackShown,
  trackRows,
  trackViewOf,
  scrollToRatio,
  scrollExtents,
  scrollPitch,
  scrollTime,
  undo,
  zoomPitch,
  zoomTime,
} from '../application/editor';
import type {
  EditorSession,
  EditorState,
  TrackView,
} from '../application/editor';
import type { EditCommand } from '../core/edit';
import type {
  AppConfig,
  AudioConfig,
  InteractionConfig,
  UserPreferences,
  ViewConfig,
} from '../application/config';
import { applyConfigPatch } from '../application/config';
import {
  buildScene,
  buildViewGeometry,
  editableNoteRects,
  hitTest,
} from '../application/scene';
import type { EditorScene, Hit, SceneSize } from '../application/scene';
import {
  gestureMarquee,
  gestureLoopRange,
  gestureHead,
  gesturePreviews,
  gestureHiddenNoteIds,
  gestureSelection,
  gestureVelocities,
  reduceGesture,
  reduceHeadScrub,
  duplicateNotes,
  joinNotes,
  moveNotesToTrack,
  pasteNotes,
  quantizeNotes,
  resizeNoteEnds,
  splitNotesAt,
  shiftNotes,
  transposeNotes,
  changeNoteVelocity,
  emptyStepInputState,
  reduceStepInput,
  stepInputPreviews,
} from '../application/interaction';
import type {
  AppSnapshot,
  AuditionRequest,
  CancelReason,
  EditorController,
  EditorIntent,
  GestureModifiers,
  GestureState,
  NoteEditTarget,
  NoteEditStart,
  TimeRangeStart,
  LoopRangeStart,
  VelocityEditStart,
  HeadScrubState,
  Notice,
  StepInputState,
} from '../application/interaction';
import {
  makeAudioSeconds,
  makeDuration,
  makeNoteId,
  makeRunId,
  makeTrackId,
  makeTick,
  makeVelocity,
  makeVoiceId,
  GM_PERCUSSION_CHANNEL,
  MIDI_CHANNEL_MAX,
  isPercussionTrack,
  type MeterPoint,
  type TempoPoint,
} from '../core/model';
import type {
  AudioSeconds,
  LatticePitch,
  MidiNote,
  Note,
  NoteId,
  Project,
  Result,
  RunId,
  Track,
  Tick,
  TrackId,
} from '../core/model';
import { representativeProjection, xToTick } from '../core/geometry';
import type { Point, Rect, SnapPolicy, TimeAxis } from '../core/geometry';
import {
  gridCellAt,
  gridLineAfter,
  gridLineBefore,
  gridMap,
  gridRoundsToTicks,
  isValidGridSpec,
  barLineAfter,
  barLineAtOrBefore,
  barLineBefore,
  lastNoteEnd,
  meterAt,
  tempoAt,
  withMeterPoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutTempoPoint,
} from '../core/timeline';
import {
  pitchFromMidi,
  pitchOffset,
  pitchToMidi,
  resolvePitch,
  inspectPitchSpace,
} from '../core/pitch';
import type { MidiPitchReference } from '../core/pitch';
import type {
  AudioPort,
  AutosavePort,
  AutosaveRecord,
  ConfigStoragePort,
  FileError,
  FilePort,
  MidiDecoder,
  MidiEncoder,
  OpenedFile,
  ProjectDecoder,
  ProjectEncoder,
  TimerPort,
  VoicePlan,
  MidiInputPort,
  MidiInputEvent,
  MidiDeviceInfo,
} from '../ports';
import type { AudioError } from '../ports';
import {
  playbackTick,
  planWindow,
  metronomeVoices,
  startTransport,
  sustainedVoiceIds,
  transportEndsAt,
} from '../application/transport';
import type { TransportState } from '../application/transport';
import {
  encodeProjectSaveFile,
  projectTitleFromFileName,
} from './project-file';

export type EditorPorts = Readonly<{
  nextNoteId: () => string;
  nextTrackId: () => string;
  audio: AudioPort;
  timers: TimerPort;
  nextRunId: () => string;
  files: FilePort;
  autosave: AutosavePort;
  decodeMidi: MidiDecoder;
  decodeProject: ProjectDecoder;
  encodeProject: ProjectEncoder;
  encodeMidi: MidiEncoder;
  config: ConfigStoragePort;
  midiInput: MidiInputPort;
}>;

export type EditorInitialState = Readonly<{
  project: Project;
  createNewProject: () => Project;
  session: EditorSession;
  view: ViewConfig;
  interaction: InteractionConfig;
  audio: AudioConfig;
  midiReference: MidiPitchReference;
  size: SceneSize;
  config: AppConfig;
  initialNotices: readonly string[];
  autosaveDelayMs: number;
  recovered: AutosaveRecord | null;
}>;

const IDLE_GESTURE: GestureState = Object.freeze({ status: 'idle' });
const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });
const STOPPED_TRANSPORT: TransportState = Object.freeze({ status: 'stopped' });
type PendingReplacement =
  'new' | 'open-project' | 'open-midi' | 'dropped-file' | null;
type PendingDroppedFile = Readonly<{
  kind: 'project' | 'midi';
  file: OpenedFile;
  projection: ReturnType<typeof representativeProjection> | null;
}>;
type OpenFileProjection = Readonly<{
  operation: number;
  value: ReturnType<typeof representativeProjection> | null;
}>;

type AutoScrollState = {
  pointerId: number;
  point: Point;
  modifiers: GestureModifiers;
  offsetX: number;
  offsetY: number;
  cleanup: (() => void) | null;
};

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function sameRect(left: Rect, right: Rect): boolean {
  return (
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height
  );
}

function sameGesturePreview(left: GestureState, right: GestureState): boolean {
  if (left.status !== 'active' || right.status !== 'active')
    return left.status === right.status;
  if (left.kind !== right.kind || left.context !== right.context) return false;
  if (left.kind === 'marquee' && right.kind === 'marquee') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      sameSelection(left.selection, right.selection)
    );
  }
  if (left.kind === 'time-range' && right.kind === 'time-range') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      sameSelection(left.selection, right.selection)
    );
  }
  if (left.kind === 'loop-range' && right.kind === 'loop-range') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      left.loopRange?.start === right.loopRange?.start &&
      left.loopRange?.end === right.loopRange?.end
    );
  }
  if (left.kind === 'note-edit' && right.kind === 'note-edit') {
    return (
      left.dragged === right.dragged &&
      left.copy === right.copy &&
      left.semitones === right.semitones &&
      left.results.length === right.results.length &&
      left.results.every((note, index) => {
        const other = right.results[index];
        return (
          other !== undefined &&
          note.start === other.start &&
          note.duration === other.duration
        );
      })
    );
  }
  if (left.kind === 'velocity-edit' && right.kind === 'velocity-edit') {
    return (
      left.results.length === right.results.length &&
      left.results.every(
        (note, index) => note.velocity === right.results[index]?.velocity,
      )
    );
  }
  if (left.kind !== 'input' || right.kind !== 'input') return false;
  return (
    left.dragged === right.dragged &&
    left.preview.direction === right.preview.direction &&
    left.preview.start === right.preview.start &&
    left.preview.duration === right.preview.duration &&
    left.preview.pitch.basisId === right.preview.pitch.basisId &&
    left.preview.pitch.coord.u === right.preview.pitch.coord.u &&
    left.preview.pitch.coord.v === right.preview.pitch.coord.v &&
    (left.preview.sourcePoint === null
      ? right.preview.sourcePoint === null
      : right.preview.sourcePoint !== null &&
        samePoint(left.preview.sourcePoint, right.preview.sourcePoint))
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
  let savedProject = initial.project;
  let fileName = initial.project.title;
  let recoveredRecord = initial.recovered;
  let autosaveTimerCleanup: (() => void) | null = null;
  let autosaveQueue = Promise.resolve();
  let autosaveReplacementClearQueued = false;
  let hasSaveTarget = false;
  let gesture: GestureState = IDLE_GESTURE;
  let headScrub: HeadScrubState = IDLE_HEAD_SCRUB;
  let headScrubAxis: TimeAxis | null = null;
  let headScrubBounds: Readonly<{ left: number; right: number }> | null = null;
  let size: SceneSize = Object.freeze({ ...initial.size });
  let notices: readonly Notice[] = Object.freeze(
    initial.initialNotices.map((message, index) =>
      Object.freeze({
        id: `notice-${index + 1}`,
        severity: 'warning' as const,
        message,
      }),
    ),
  );
  let noticeIndex = notices.length;
  let config = initial.config;
  let configWriteFailedNotified = false;
  let autosaveWriteFailedNotified = false;
  let configWriteQueue = Promise.resolve();
  let disposed = false;
  let transport: TransportState = STOPPED_TRANSPORT;
  let playHead: number | null = null;
  let playbackPending = false;
  let playbackOperation = 0;
  let auditionOperation = 0;
  let auditionRun: RunId | null = null;
  let auditionStartedAt: AudioSeconds | null = null;
  let auditionReleased = false;
  let pendingReplacement: PendingReplacement = null;
  let pendingDroppedFile: PendingDroppedFile | null = null;
  let openFileProjection: OpenFileProjection | null = null;
  let autoScroll: AutoScrollState | null = null;
  let clipboard: readonly Note[] = Object.freeze([]);
  let pendingPasteUnlock: readonly TrackId[] | null = null;
  let pendingPasteNotes: readonly Note[] | null = null;
  let loading = false;
  let fileOpenOperation = 0;
  let playbackPlannedUntil = 0;
  let playbackCleanups: (() => void)[] = [];
  let rollPresses: readonly [NoteId | null, NoteId | null] = [null, null];
  let stepInput: StepInputState = emptyStepInputState();
  let midiDevices: readonly MidiDeviceInfo[] = Object.freeze([]);
  let midiDeviceId: string | null = null;
  let midiRefreshOperation = 0;
  let midiConnectionOperation = 0;
  const listeners = new Set<() => void>();

  function midiInputSnapshot() {
    return Object.freeze({
      status: midiDeviceId === null ? ('off' as const) : ('connected' as const),
      devices: midiDevices,
      deviceId: midiDeviceId,
    });
  }

  function isPlaybackLocked(): boolean {
    return playbackPending || transport.status === 'playing';
  }

  function isGestureActive(): boolean {
    return gesture.status === 'active' || headScrub.status === 'active';
  }

  function sceneMarquee(): Rect | null {
    const marquee = gestureMarquee(gesture);
    if (marquee === null) return null;
    return Object.freeze({
      ...marquee,
      x: marquee.x - (autoScroll?.offsetX ?? 0),
      y: marquee.y - (autoScroll?.offsetY ?? 0),
    });
  }

  function makeScene(): EditorScene {
    const movingHead = gestureHead(gesture);
    const selection = gestureSelection(gesture);
    const gestureLoop = gestureLoopRange(gesture);
    const loopGestureActive =
      gesture.status === 'active' && gesture.kind === 'loop-range';
    const session = {
      ...editor.session,
      loop: loopGestureActive ? gestureLoop : editor.session.loop,
      loopEnabled: loopGestureActive
        ? gestureLoop !== null
        : editor.session.loopEnabled,
      ...(movingHead === null ? {} : { editHead: movingHead }),
      ...(selection === null ? {} : { selection }),
    };
    const geometry = buildViewGeometry(
      editor.project,
      session,
      initial.view,
      size,
      initial.midiReference,
    );
    const stepPreviews =
      geometry.tonnetz === null
        ? []
        : stepInputPreviews(stepInput, {
            head: editor.session.editHead,
            trackId: editor.session.editTrackId,
            grid: gridMap(editor.project, editor.session.grid),
            space: editor.project.space,
            projection: representativeProjection(geometry.tonnetz),
            midiReference: initial.midiReference,
          });
    return buildScene({
      project: editor.project,
      session,
      previews: Object.freeze([...gesturePreviews(gesture), ...stepPreviews]),
      hiddenNoteIds: gestureHiddenNoteIds(gesture),
      velocityPreview: gestureVelocities(gesture),
      marquee: sceneMarquee(),
      displayHead: playHead ?? movingHead ?? editor.session.editHead,
      playHead,
      view: initial.view,
      midiReference: initial.midiReference,
      size,
    });
  }

  function makeSnapshot(): AppSnapshot {
    const grid = gridMap(editor.project, editor.session.grid);
    const headTempo = tempoAt(editor.project, editor.session.editHead);
    const headMeterTick = barLineAtOrBefore(
      editor.project,
      editor.session.editHead,
    );
    const headMeter = meterAt(editor.project, headMeterTick);
    return Object.freeze({
      editor,
      scene: makeScene(),
      trackRows: trackRows(editor.project, editor.session),
      gridRounded: gridRoundsToTicks(grid),
      gestureActive: isGestureActive(),
      playing: isPlaybackLocked(),
      canUndo: canUndo(editor),
      canRedo: canRedo(editor),
      pendingReplace: pendingReplacement !== null,
      pendingRecovery: recoveredRecord?.fileName ?? null,
      dirty: editor.project !== savedProject,
      fileName,
      canPaste: clipboard.length > 0,
      pendingPasteUnlock:
        pendingPasteUnlock === null
          ? null
          : Object.freeze(
              pendingPasteUnlock.map(
                (id) =>
                  editor.project.tracks.find((track) => track.id === id)
                    ?.name ?? id,
              ),
            ),
      loading,
      notices,
      midiInput: midiInputSnapshot(),
      headTempo: Object.freeze({
        bpm: 60_000_000 / headTempo.microsecondsPerQuarter,
        isChangePoint:
          headTempo.at !== 0 && headTempo.at === editor.session.editHead,
      }),
      headMeter: Object.freeze({
        numerator: headMeter.numerator,
        denominator: headMeter.denominator,
        isChangePoint: headMeter.at !== 0 && headMeter.at === headMeterTick,
      }),
    });
  }

  let snapshot = makeSnapshot();

  function publishIfChanged(
    previousEditor: EditorState,
    previousGesture: GestureState,
    previousHeadScrub: HeadScrubState,
    previousSize: SceneSize,
    previousNotices: readonly Notice[],
    previousTransport: TransportState,
    previousPlaybackLocked: boolean,
    previousPlayHead: number | null,
    previousPendingReplacement: PendingReplacement,
    previousPendingRecovery: string | null,
    previousSavedProject: Project,
    previousFileName: string,
    previousLoading: boolean,
    previousClipboard: readonly Note[],
    previousPendingPasteUnlock: readonly TrackId[] | null,
    previousMidiDeviceId: string | null,
    previousMidiDevices: readonly MidiDeviceInfo[],
  ): void {
    if (previousEditor.project !== editor.project) {
      if (editor.project !== savedProject) {
        scheduleAutosave(editor.project);
      } else {
        stopAutosaveTimer();
        if (!autosaveReplacementClearQueued) queueAutosaveClear();
      }
      autosaveReplacementClearQueued = false;
    }
    if (
      previousEditor === editor &&
      previousGesture === gesture &&
      previousHeadScrub === headScrub &&
      sameSize(previousSize, size) &&
      previousNotices === notices &&
      previousTransport === transport &&
      previousPlaybackLocked === isPlaybackLocked() &&
      previousPlayHead === playHead &&
      previousPendingReplacement === pendingReplacement &&
      previousPendingRecovery === (recoveredRecord?.fileName ?? null) &&
      previousSavedProject === savedProject &&
      previousFileName === fileName &&
      previousLoading === loading &&
      previousClipboard === clipboard &&
      previousPendingPasteUnlock === pendingPasteUnlock &&
      previousMidiDeviceId === midiDeviceId &&
      previousMidiDevices === midiDevices
    ) {
      return;
    }
    publishSnapshot();
  }

  function publishSnapshot(): void {
    if (disposed) return;
    autosaveReplacementClearQueued = false;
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

  function stopAutosaveTimer(): void {
    autosaveTimerCleanup?.();
    autosaveTimerCleanup = null;
  }

  function enqueueAutosave(task: () => Promise<void>): void {
    autosaveQueue = autosaveQueue
      .then(async () => {
        if (disposed) return;
        await task();
      })
      .catch(() => {
        if (disposed) return;
        addNotice('自動保存を実行できませんでした。');
        publishSnapshot();
      });
  }

  async function clearAutosaveRecord(): Promise<void> {
    let cleared: Awaited<ReturnType<AutosavePort['clear']>>;
    try {
      cleared = await ports.autosave.clear();
    } catch {
      cleared = {
        ok: false,
        error: {
          code: 'WriteFailed',
          message: '自動保存を消去できませんでした。',
        },
      };
    }
    if (!disposed && !cleared.ok) {
      addNotice(cleared.error.message);
      publishSnapshot();
    }
  }

  function queueAutosaveClear(): void {
    enqueueAutosave(clearAutosaveRecord);
  }

  function scheduleAutosave(project: Project): void {
    stopAutosaveTimer();
    autosaveTimerCleanup = ports.timers.after(initial.autosaveDelayMs, () => {
      autosaveTimerCleanup = null;
      if (disposed || editor.project !== project || project === savedProject)
        return;
      let encoded: ReturnType<EditorPorts['encodeProject']>;
      try {
        encoded = ports.encodeProject(project, editor.session.trackViews);
      } catch {
        addNotice('自動保存用のプロジェクトを作成できませんでした。');
        publishSnapshot();
        return;
      }
      if (!encoded.ok) {
        addNotice(encoded.error.message);
        publishSnapshot();
        return;
      }
      const record = Object.freeze({ fileName, text: encoded.value });
      enqueueAutosave(async () => {
        if (disposed || editor.project !== project || project === savedProject)
          return;
        let written: Awaited<ReturnType<AutosavePort['write']>>;
        try {
          written = await ports.autosave.write(record);
        } catch {
          written = {
            ok: false,
            error: {
              code: 'WriteFailed',
              message: '自動保存を書き込めませんでした。',
            },
          };
        }
        if (disposed || editor.project !== project) return;
        if (!written.ok) {
          if (!autosaveWriteFailedNotified) addNotice(written.error.message);
          autosaveWriteFailedNotified = true;
          publishSnapshot();
          return;
        }
        autosaveWriteFailedNotified = false;
        stopAutosaveTimer();
      });
    });
  }

  function sameGrid(
    left: EditorSession['grid'],
    right: EditorSession['grid'],
  ): boolean {
    return (
      left.noteQuarters === right.noteQuarters &&
      left.kind === right.kind &&
      left.swing === right.swing
    );
  }

  function persistConfig(nextConfig: AppConfig): void {
    configWriteQueue = configWriteQueue.then(async () => {
      let saved: Awaited<ReturnType<ConfigStoragePort['write']>>;
      try {
        saved = await ports.config.write(nextConfig);
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: '設定を保存できませんでした。',
          },
        };
      }
      if (disposed) return;
      if (!saved.ok) {
        if (!configWriteFailedNotified) addNotice(saved.error.message);
        configWriteFailedNotified = true;
        publishSnapshot();
        return;
      }
      configWriteFailedNotified = false;
    });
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
    auditionStartedAt = null;
    auditionReleased = false;
    if (run !== null) ports.audio.cancelRun(run, ports.audio.now());
  }

  function clearStepInput(): void {
    stepInput = emptyStepInputState();
    handleAudition({ type: 'stop', mode: 'cut' });
  }

  function handleMidiInput(event: MidiInputEvent): void {
    if (event.type === 'disconnected') {
      if (event.deviceId !== midiDeviceId) return;
      midiDeviceId = null;
      midiDevices = Object.freeze(
        midiDevices.filter(({ id }) => id !== event.deviceId),
      );
      clearStepInput();
      publishSnapshot();
      return;
    }
    if (event.deviceId !== midiDeviceId) return;
    if (event.type === 'note-on' && (isPlaybackLocked() || isGestureActive()))
      return;

    const transform = snapshot.scene.geometry.tonnetz;
    if (transform === null) return;
    const isFinalRelease =
      event.type === 'note-off' &&
      stepInput.held.has(`${event.channel}:${event.note}`) &&
      stepInput.held.size === 1;
    const ids = isFinalRelease ? makeNoteIds(stepInput.chord.length) : [];
    const transition = reduceStepInput(stepInput, event, {
      head: editor.session.editHead,
      headAfterInsert: editor.session.headAfterInsert,
      trackId: editor.session.editTrackId,
      grid: gridMap(editor.project, editor.session.grid),
      space: editor.project.space,
      projection: representativeProjection(transform),
      midiReference: initial.midiReference,
      ids: ids ?? [],
    });
    stepInput = transition.state;
    handleAudition(transition.audition);
    if (transition.error !== null) addNotice(transition.error.message);
    if (transition.commit !== null && !isPlaybackLocked() && !isGestureActive())
      commitNoteCommand(transition.commit);
    publishSnapshot();
  }

  function refreshMidiDevices(): void {
    const operation = ++midiRefreshOperation;
    void (async () => {
      let result: Awaited<ReturnType<MidiInputPort['listDevices']>> | null;
      try {
        result = await ports.midiInput.listDevices();
      } catch {
        result = null;
      }
      if (disposed || operation !== midiRefreshOperation) return;
      if (result === null) addNotice('MIDI機器を列挙できませんでした。');
      else if (!result.ok) addNotice(result.error.message);
      else
        midiDevices = Object.freeze(
          result.value.map((device) => Object.freeze({ ...device })),
        );
      publishSnapshot();
    })();
  }

  function connectMidiDevice(deviceId: string): void {
    const operation = ++midiConnectionOperation;
    ports.midiInput.disconnect();
    midiDeviceId = null;
    clearStepInput();
    void (async () => {
      let result: Awaited<ReturnType<MidiInputPort['connect']>> | null;
      try {
        result = await ports.midiInput.connect(deviceId);
      } catch {
        result = null;
      }
      if (disposed || operation !== midiConnectionOperation) return;
      if (result === null) addNotice('MIDI機器に接続できませんでした。');
      else if (!result.ok) addNotice(result.error.message);
      else midiDeviceId = deviceId;
      publishSnapshot();
    })();
  }

  function disconnectMidiDevice(): void {
    midiConnectionOperation += 1;
    ports.midiInput.disconnect();
    midiDeviceId = null;
    clearStepInput();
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
    isInitial: boolean,
  ): boolean {
    const fromTime = makeAudioSeconds(from);
    const toTime = makeAudioSeconds(to);
    if (!fromTime.ok || !toTime.ok) {
      stopWithNotice('再生時刻を計算できません。');
      return false;
    }
    const options = {
      includeSustainedAtStart: true,
      audibleTrackIds: audibleTrackIds(editor.project, editor.session),
      metronome: editor.session.metronomeEnabled,
    } as const;
    const range = {
      from: fromTime.value,
      to: toTime.value,
      initial: isInitial,
    } as const;
    const noteVoices = planWindow(state, range, options);
    const velocity = makeVelocity(initial.audio.metronomeVelocity);
    const clickVoices =
      options.metronome && velocity.ok
        ? metronomeVoices(state, range, {
            barHz: initial.audio.metronomeBarHz,
            beatHz: initial.audio.metronomeBeatHz,
            seconds: initial.audio.metronomeClickSeconds,
            velocity: velocity.value,
          })
        : Object.freeze([]);
    const voices = Object.freeze(
      [...noteVoices, ...clickVoices].sort(
        (left, right) => left.startsAt - right.startsAt,
      ),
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
    clearStepInput();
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
        editor.session.loopEnabled ? editor.session.loop : null,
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
      if (request.mode === 'cut') {
        stopAudition();
      } else if (auditionRun !== null) {
        auditionReleased = true;
        if (auditionStartedAt !== null) {
          const minEnd = makeAudioSeconds(
            auditionStartedAt + initial.audio.auditionMinSeconds,
          );
          if (!minEnd.ok) {
            addNotice(minEnd.error.message);
            return;
          }
          const now = ports.audio.now();
          ports.audio.cancelRun(
            auditionRun,
            now > minEnd.value ? now : minEnd.value,
          );
        }
      }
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
    auditionStartedAt = null;
    auditionReleased = false;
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
        addNotice(ready?.error.message ?? '音声を初期化できませんでした。');
        publishSnapshot();
        return;
      }
      const startsAt = ports.audio.now();
      auditionStartedAt = startsAt;
      const endsAt = makeAudioSeconds(
        startsAt +
          (auditionReleased
            ? initial.audio.auditionMinSeconds
            : initial.audio.auditionMaxSeconds),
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
        addNotice(endsAt.error.message);
        publishSnapshot();
        return;
      }
      const result = ports.audio.schedule(run, [voice]);
      if (!result.ok) {
        ports.audio.cancelRun(run, ports.audio.now());
        auditionRun = null;
        addNotice(result.error.message);
        publishSnapshot();
      }
    })();
  }

  function updateSession(changes: Partial<EditorSession>): void {
    const previousSession = editor.session;
    const candidate: EditorSession = {
      ...editor.session,
      ...changes,
    };
    const mustFilterSelection =
      'selection' in changes ||
      'trackViews' in changes ||
      'editTrackId' in changes;
    const nextSelection = mustFilterSelection
      ? editableSelection(
          editor.project,
          candidate,
          changes.selection ?? editor.session.selection,
        )
      : editor.session.selection;
    const sessionChanged =
      Object.entries(changes).some(([key, value]) => {
        if (key === 'selection')
          return !sameSelection(editor.session.selection, nextSelection);
        return editor.session[key as keyof EditorSession] !== value;
      }) || !sameSelection(editor.session.selection, nextSelection);
    if (!sessionChanged) return;

    const session: EditorSession = Object.freeze({
      ...candidate,
      trackViews: Object.freeze(
        Object.fromEntries(
          Object.entries(candidate.trackViews).map(([id, view]) => [
            id,
            Object.freeze({ ...view }),
          ]),
        ),
      ),
      selection: nextSelection,
    });
    editor = Object.freeze({ ...editor, session });

    if (previousSession.headAfterInsert !== session.headAfterInsert)
      clearStepInput();

    const preferences: {
      -readonly [Key in keyof UserPreferences]?: UserPreferences[Key];
    } = {};
    if (previousSession.headAfterInsert !== session.headAfterInsert)
      preferences.headAfterInsert = session.headAfterInsert;
    if (previousSession.snapEnabled !== session.snapEnabled)
      preferences.snapEnabled = session.snapEnabled;
    if (!sameGrid(previousSession.grid, session.grid))
      preferences.grid = session.grid;
    if (previousSession.followPlayback !== session.followPlayback)
      preferences.followPlayback = session.followPlayback;
    if (previousSession.metronomeEnabled !== session.metronomeEnabled)
      preferences.metronomeEnabled = session.metronomeEnabled;
    if (previousSession.pasteToSourceTrack !== session.pasteToSourceTrack)
      preferences.pasteToSourceTrack = session.pasteToSourceTrack;
    if (previousSession.velocityLaneVisible !== session.velocityLaneVisible)
      preferences.velocityLaneVisible = session.velocityLaneVisible;

    if (Object.keys(preferences).length === 0) return;
    const updatedConfig = applyConfigPatch(config, { preferences });
    if (!updatedConfig.ok) {
      addNotice('設定を保存できませんでした。');
      return;
    }
    config = updatedConfig.value;
    persistConfig(config);
  }

  function trackOf(id: TrackId) {
    return editor.project.tracks.find((track) => track.id === id);
  }

  function commitTracks(
    tracks: readonly Track[],
    deletedIds: readonly TrackId[] = [],
    editTrackId?: TrackId,
  ): void {
    const result = commitEdit(
      editor,
      {
        type: 'set-tracks',
        tracks: Object.freeze([...tracks]),
        deletedIds: Object.freeze([...deletedIds]),
      },
      editTrackId === undefined ? {} : { editTrackId },
    );
    if (!result.ok) {
      addNotice(result.error.message);
      return;
    }
    editor = result.value;
  }

  function commitTimeMap(command: EditCommand): void {
    const result = commitEdit(editor, command, {});
    if (!result.ok) {
      addNotice(result.error.message);
      return;
    }
    editor = result.value;
  }

  function setTempoAtHead(bpm: number): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    if (
      !Number.isFinite(bpm) ||
      bpm < initial.interaction.minTempoBpm ||
      bpm > initial.interaction.maxTempoBpm
    ) {
      addNotice(
        `テンポは ${initial.interaction.minTempoBpm}〜${initial.interaction.maxTempoBpm} BPM の範囲で入力してください。`,
      );
      return;
    }
    const currentBpm =
      60_000_000 /
      tempoAt(editor.project, editor.session.editHead).microsecondsPerQuarter;
    if (currentBpm === bpm) return;
    const microsecondsPerQuarter = 60_000_000 / bpm;
    const point: TempoPoint = Object.freeze({
      at: editor.session.editHead,
      microsecondsPerQuarter,
    });
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withTempoPoint(editor.project.tempoMap, point),
    });
  }

  function deleteTempoAtHead(): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const at = editor.session.editHead;
    if (at === 0 || !editor.project.tempoMap.some((point) => point.at === at))
      return;
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withoutTempoPoint(editor.project.tempoMap, at),
    });
  }

  function setMeterAtHead(numerator: number, denominator: number): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    if (
      !Number.isInteger(numerator) ||
      numerator < 1 ||
      numerator > initial.interaction.maxMeterNumerator ||
      !initial.interaction.meterDenominators.includes(denominator)
    ) {
      addNotice('拍子の値が範囲外です。');
      return;
    }
    const at = barLineAtOrBefore(editor.project, editor.session.editHead);
    const current = meterAt(editor.project, at);
    if (current.numerator === numerator && current.denominator === denominator)
      return;
    const point: MeterPoint = Object.freeze({
      at,
      numerator,
      denominator,
    });
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withMeterPoint(editor.project.meterMap, point),
    });
  }

  function deleteMeterAtHead(): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const at = barLineAtOrBefore(editor.project, editor.session.editHead);
    if (at === 0 || !editor.project.meterMap.some((point) => point.at === at))
      return;
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withoutMeterPoint(editor.project.meterMap, at),
    });
  }

  function addTrack(): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    let trackId: ReturnType<typeof makeTrackId>;
    try {
      trackId = makeTrackId(ports.nextTrackId());
    } catch {
      addNotice('トラックの ID を作成できませんでした。');
      return;
    }
    if (!trackId.ok) {
      addNotice(trackId.error.message);
      return;
    }
    if (trackOf(trackId.value) !== undefined) return;

    const names = new Set(editor.project.tracks.map(({ name }) => name));
    let nameIndex = 1;
    while (names.has(`Track ${nameIndex}`)) nameIndex += 1;
    const channels = new Set(
      editor.project.tracks.map(({ midiChannel }) => midiChannel),
    );
    let channel = 0;
    while (
      channel <= MIDI_CHANNEL_MAX &&
      (channel === GM_PERCUSSION_CHANNEL || channels.has(channel))
    )
      channel += 1;
    if (channel > MIDI_CHANNEL_MAX) channel = 0;
    const colors = new Set(
      editor.project.tracks.map(({ colorIndex }) => colorIndex),
    );
    let colorIndex = 0;
    while (colors.has(colorIndex)) colorIndex += 1;

    const track: Track = Object.freeze({
      id: trackId.value,
      name: `Track ${nameIndex}`,
      midiChannel: channel,
      colorIndex,
      passthrough: [],
    });
    const targetIndex = editor.project.tracks.findIndex(
      ({ id }) => id === editor.session.editTrackId,
    );
    const tracks = [...editor.project.tracks];
    tracks.splice(targetIndex + 1, 0, track);
    commitTracks(tracks, [], track.id);
  }

  function deleteTrack(trackId: TrackId): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const trackIndex = editor.project.tracks.findIndex(
      (track) => track.id === trackId,
    );
    if (trackIndex < 0 || editor.project.tracks.length <= 1) return;
    const track = editor.project.tracks[trackIndex];
    if (track === undefined) return;
    const pitchedTracks = editor.project.tracks.filter(
      (item) => !isPercussionTrack(item),
    );
    if (!isPercussionTrack(track) && pitchedTracks.length <= 1) return;

    const tracks = editor.project.tracks.filter((item) => item.id !== trackId);
    let nextEditTrackId: TrackId | undefined;
    if (editor.session.editTrackId === trackId) {
      nextEditTrackId =
        tracks.slice(trackIndex).find((item) => !isPercussionTrack(item))?.id ??
        [...tracks.slice(0, trackIndex)]
          .reverse()
          .find((item) => !isPercussionTrack(item))?.id ??
        tracks[0]?.id;
    }
    if (nextEditTrackId === undefined && editor.session.editTrackId === trackId)
      return;
    commitTracks(tracks, [trackId], nextEditTrackId);
  }

  function renameTrack(trackId: TrackId, name: string): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const track = trackOf(trackId);
    const trimmed = name.trim();
    if (
      track === undefined ||
      isPercussionTrack(track) ||
      trimmed.length === 0 ||
      trimmed === track.name
    )
      return;
    commitTracks(
      editor.project.tracks.map((item) =>
        item.id === trackId ? Object.freeze({ ...item, name: trimmed }) : item,
      ),
    );
  }

  function moveTrack(trackId: TrackId, toIndex: number): void {
    if (isPlaybackLocked() || isGestureActive() || !Number.isFinite(toIndex))
      return;
    const fromIndex = editor.project.tracks.findIndex(
      (track) => track.id === trackId,
    );
    if (fromIndex < 0) return;
    const tracks = [...editor.project.tracks];
    const destination = Math.max(
      0,
      Math.min(tracks.length - 1, Math.trunc(toIndex)),
    );
    if (fromIndex === destination) return;
    const [track] = tracks.splice(fromIndex, 1);
    if (track === undefined) return;
    tracks.splice(destination, 0, track);
    commitTracks(tracks);
  }

  function setTrackChannel(trackId: TrackId, channel: number): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const track = trackOf(trackId);
    if (
      track === undefined ||
      isPercussionTrack(track) ||
      !Number.isInteger(channel) ||
      channel < 0 ||
      channel > MIDI_CHANNEL_MAX ||
      channel === GM_PERCUSSION_CHANNEL ||
      channel === track.midiChannel
    )
      return;
    commitTracks(
      editor.project.tracks.map((item) =>
        item.id === trackId
          ? Object.freeze({ ...item, midiChannel: channel })
          : item,
      ),
    );
  }

  function updateTrackViews(
    update: (views: Record<TrackId, TrackView>) => void,
  ): void {
    if (isGestureActive()) return;
    const previousAudible = audibleTrackIds(editor.project, editor.session);
    const views: Record<TrackId, TrackView> = { ...editor.session.trackViews };
    update(views);
    const trackViews = Object.freeze(views);
    updateSession({ trackViews });
    if (transport.status !== 'playing') return;
    const nextAudible = audibleTrackIds(editor.project, editor.session);
    const silenced = new Set(
      [...previousAudible].filter((id) => !nextAudible.has(id)),
    );
    if (silenced.size === 0) return;
    const from = makeAudioSeconds(ports.audio.now());
    const to = makeAudioSeconds(playbackPlannedUntil);
    if (!from.ok || !to.ok || from.value >= to.value) return;
    const voiceIds = sustainedVoiceIds(
      transport,
      silenced,
      from.value,
      to.value,
    );
    ports.audio.cancelVoices(transport.runId, voiceIds, from.value);
  }

  function updateTrackView(
    trackId: TrackId,
    changes: Partial<TrackView>,
  ): void {
    const track = trackOf(trackId);
    if (track === undefined || isPercussionTrack(track) || isGestureActive())
      return;
    const current = trackViewOf(editor.session, trackId);
    const next = {
      ...current,
      ...changes,
      ...(changes.locked === false ? { visible: true } : {}),
    };
    updateTrackViews((views) => {
      views[trackId] = Object.freeze(next);
    });
  }

  function setEditTrack(trackId: TrackId): void {
    const track = trackOf(trackId);
    if (track === undefined || isPercussionTrack(track) || isGestureActive())
      return;
    updateSession({ editTrackId: trackId });
  }

  function cycleEditTrack(direction: -1 | 1): void {
    if (isGestureActive()) return;
    const tracks = editor.project.tracks.filter(
      (track) => !isPercussionTrack(track),
    );
    const index = tracks.findIndex(
      ({ id }) => id === editor.session.editTrackId,
    );
    const next =
      tracks[Math.max(0, Math.min(tracks.length - 1, index + direction))];
    if (next !== undefined) setEditTrack(next.id);
  }

  function updateHead(head: Tick): void {
    updateSession({ editHead: head });
  }

  function tickAtScrubPoint(x: number): Tick | null {
    if (headScrubAxis === null || headScrubBounds === null) return null;
    const snap = snapPolicy('nearest');
    const boundedX = Math.max(
      headScrubBounds.left,
      Math.min(headScrubBounds.right, x),
    );
    return xToTick(headScrubAxis, boundedX, snap);
  }

  function applyHeadScrubEnd(pointerId: number, point: Point): void {
    if (headScrub.status !== 'active' || headScrub.pointerId !== pointerId)
      return;
    const head = tickAtScrubPoint(point.x);
    if (head !== null) updateHead(head);
    const transition = reduceHeadScrub(headScrub, { type: 'end', pointerId });
    headScrub = transition.state;
    headScrubAxis = null;
    headScrubBounds = null;
  }

  function applyHeadScrubMove(pointerId: number, point: Point): void {
    if (headScrub.status !== 'active' || headScrub.pointerId !== pointerId)
      return;
    const head = tickAtScrubPoint(point.x);
    if (head !== null) updateHead(head);
  }

  function cancelHeadScrub(): void {
    const transition = reduceHeadScrub(headScrub, { type: 'cancel' });
    headScrub = transition.state;
    headScrubAxis = null;
    headScrubBounds = null;
    if (transition.restoreHead !== null) updateHead(transition.restoreHead);
  }

  function viewportContext() {
    return {
      project: editor.project,
      editHead: editor.session.editHead,
      view: initial.view,
      size,
      velocityLaneVisible: editor.session.velocityLaneVisible,
    } as const;
  }

  function applyViewportResult(result: ReturnType<typeof clampViewport>): void {
    if (result.ok) updateSession({ viewport: result.value });
    else addNotice(result.error.message);
  }

  function setVelocityLaneVisible(value: boolean): void {
    if (value === editor.session.velocityLaneVisible || isGestureActive())
      return;
    const viewport = clampViewport(editor.session.viewport, {
      ...viewportContext(),
      velocityLaneVisible: value,
    });
    if (!viewport.ok) {
      addNotice(viewport.error.message);
      return;
    }
    updateSession({ velocityLaneVisible: value, viewport: viewport.value });
  }

  function pagePlaybackHead(head: Tick): void {
    if (!editor.session.followPlayback) return;
    applyViewportResult(
      pageViewportToHead(editor.session.viewport, viewportContext(), head),
    );
  }

  function stopAutoScroll(): void {
    const active = autoScroll;
    autoScroll = null;
    active?.cleanup?.();
  }

  function edgeSpeed(
    position: number,
    start: number,
    end: number,
    margin: number,
    maximum: number,
  ): number {
    if (position < start + margin)
      return -maximum * Math.min(1, (start + margin - position) / margin);
    if (position > end - margin)
      return maximum * Math.min(1, (position - (end - margin)) / margin);
    return 0;
  }

  function runAutoScrollFrame(state: AutoScrollState): void {
    if (
      autoScroll !== state ||
      gesture.status !== 'active' ||
      (gesture.kind !== 'note-edit' && gesture.kind !== 'marquee')
    ) {
      stopAutoScroll();
      return;
    }
    const bounds = makeScene().geometry.layout.roll;
    const margin = initial.view.autoScrollMarginPx;
    const maximum = initial.view.autoScrollMaxSpeedPxPerFrame;
    if (
      !Number.isFinite(margin) ||
      margin <= 0 ||
      !Number.isFinite(maximum) ||
      maximum <= 0
    )
      return;
    const deltaX = edgeSpeed(
      state.point.x,
      bounds.x,
      bounds.x + bounds.width,
      margin,
      maximum,
    );
    const deltaY = edgeSpeed(
      state.point.y,
      bounds.y,
      bounds.y + bounds.height,
      margin,
      maximum,
    );
    if (deltaX === 0 && deltaY === 0) return;

    const previousViewport = editor.session.viewport;
    const context = viewportContext();
    const horizontal = scrollTime(previousViewport, context, deltaX);
    if (!horizontal.ok) return;
    const vertical = scrollPitch(horizontal.value, context, deltaY);
    if (!vertical.ok || vertical.value === previousViewport) return;
    updateSession({ viewport: vertical.value });
    state.offsetX +=
      (vertical.value.scrollTick - previousViewport.scrollTick) *
      previousViewport.pixelsPerTick;
    state.offsetY += vertical.value.scrollY - previousViewport.scrollY;
    applyGestureInput({
      type: 'move',
      pointerId: state.pointerId,
      point: state.point,
      modifiers: state.modifiers,
    });
    publishSnapshot();
  }

  function startAutoScroll(
    pointerId: number,
    point: Point,
    modifiers: GestureModifiers,
  ): void {
    if (
      gesture.status !== 'active' ||
      (gesture.kind !== 'note-edit' && gesture.kind !== 'marquee')
    )
      return;
    stopAutoScroll();
    const state: AutoScrollState = {
      pointerId,
      point,
      modifiers,
      offsetX: 0,
      offsetY: 0,
      cleanup: null,
    };
    autoScroll = state;
    try {
      state.cleanup = ports.timers.onFrame(() => runAutoScrollFrame(state));
    } catch {
      autoScroll = null;
      addNotice('自動スクロールを開始できませんでした。');
    }
  }

  function applyGestureInput(
    input:
      | Readonly<{
          type: 'move';
          pointerId: number;
          point: Point;
          modifiers: GestureModifiers;
        }>
      | Readonly<{
          type: 'end';
          pointerId: number;
          point: Point;
          modifiers: GestureModifiers;
        }>
      | Readonly<{ type: 'cancel'; reason: CancelReason }>,
  ): void {
    let gestureInput = input;
    const auto = autoScroll;
    if (input.type === 'cancel') {
      stopAutoScroll();
    } else if (auto !== null && input.pointerId === auto.pointerId) {
      auto.point = input.point;
      auto.modifiers = input.modifiers;
      gestureInput = {
        ...input,
        point: Object.freeze({
          x: input.point.x + auto.offsetX,
          y: input.point.y + auto.offsetY,
        }),
      };
      if (input.type === 'end') stopAutoScroll();
    }
    const transition = reduceGesture(gesture, gestureInput);
    const nextGesture =
      input.type === 'move' && sameGesturePreview(gesture, transition.state)
        ? gesture
        : transition.state;
    gesture = nextGesture;
    if (gesture.status !== 'active') stopAutoScroll();
    handleAudition(transition.audition);

    if (transition.commit !== null) {
      if ('loopRange' in transition.commit) {
        updateSession({
          loop: transition.commit.loopRange ?? null,
          loopEnabled: transition.commit.loopRange !== null,
        });
      } else if (transition.commit.command === null) {
        const selection = transition.commit.after.selection;
        if (selection !== undefined && selection !== 'affected')
          updateSession({ selection });
      } else {
        const result = commitEdit(
          editor,
          transition.commit.command,
          transition.commit.after,
        );
        if (result.ok) editor = result.value;
        else addNotice(result.error.message);
      }
    }
  }

  function snapPolicy(
    rounding: SnapPolicy['rounding'],
    alt = false,
  ): SnapPolicy {
    return {
      enabled: editor.session.snapEnabled && !alt,
      grid: gridMap(editor.project, editor.session.grid),
      rounding,
    };
  }

  function beginGesture(
    point: Point,
    pointerId: number,
    pitch: LatticePitch,
    anchor: Tick,
    trackId: TrackId,
    scene: EditorScene,
    alt = false,
  ): void {
    const snap = snapPolicy('nearest', alt);
    const clickDuration = gridCellAt(snap.grid, anchor);
    const minDuration = makeDuration(initial.interaction.minDurationTicks);
    const velocity = makeVelocity(initial.interaction.defaultVelocity);
    const noteId = makeNoteId(ports.nextNoteId());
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
        kind: 'input',
        pointerId,
        startPoint: point,
        pitch,
        anchor,
        trackId,
        velocity: velocity.value,
        noteId: noteId.value,
        pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
        durationPolicy: {
          clickDuration,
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

  function pitchRangeOfVisibleTracks(
    project: Project,
    session: EditorSession,
  ): Readonly<{ min: number; max: number }> | null {
    const visiblePitchTrackIds = new Set(
      project.tracks
        .filter(
          (track) => !isPercussionTrack(track) && isTrackShown(session, track),
        )
        .map(({ id }) => id),
    );
    let minMidi = Number.POSITIVE_INFINITY;
    let maxMidi = Number.NEGATIVE_INFINITY;
    for (const note of project.notes) {
      if (!visiblePitchTrackIds.has(note.trackId)) continue;
      const result = pitchToMidi(
        project.space,
        note.pitch,
        initial.midiReference,
      );
      if (!result.ok) continue;
      minMidi = Math.min(minMidi, result.value);
      maxMidi = Math.max(maxMidi, result.value);
    }
    return Number.isFinite(minMidi)
      ? Object.freeze({ min: minMidi, max: maxMidi })
      : null;
  }

  function centeredScrollY(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
  ): number {
    const range = pitchRangeOfVisibleTracks(project, {
      ...editor.session,
      trackViews,
    });
    const pitchCenter =
      range === null ? initial.midiReference.note : (range.min + range.max) / 2;
    const rowHeight = editor.session.viewport.pitchRowHeight;
    const pitchHeight = editorAreaLayout(
      initial.view,
      size,
      editor.session.velocityLaneVisible,
    ).roll.height;
    return pitchScrollForCenter(pitchCenter, rowHeight, pitchHeight);
  }

  function replaceProject(
    project: Project,
    trackViews: Readonly<Record<TrackId, TrackView>>,
    nextFileName: string,
    saveTarget: boolean,
    emptyTrackMessage = 'プロジェクトにトラックがありません。',
  ): void {
    stopForReplacement();
    const editTrack =
      project.tracks.find((track) => !isPercussionTrack(track)) ??
      project.tracks[0];
    if (editTrack === undefined) {
      addNotice(emptyTrackMessage);
      return;
    }

    const editHead = 0 as Tick;
    const session: EditorSession = {
      ...editor.session,
      editHead,
      loop: null,
      loopEnabled: false,
      selection: [],
      editTrackId: editTrack.id,
      trackViews,
      viewport: {
        ...editor.session.viewport,
        scrollTick: editHead,
        pixelsPerTick:
          (editor.session.viewport.pixelsPerTick * editor.project.ppq) /
          project.ppq,
        scrollY: centeredScrollY(project, trackViews),
      },
    };
    const viewport = clampViewport(session.viewport, {
      project,
      editHead,
      view: initial.view,
      size,
      velocityLaneVisible: session.velocityLaneVisible,
    });
    stopAutosaveTimer();
    queueAutosaveClear();
    autosaveReplacementClearQueued = true;
    recoveredRecord = null;
    editor = createEditorState(
      project,
      viewport.ok ? { ...session, viewport: viewport.value } : session,
    );
    savedProject = project;
    fileName = nextFileName;
    hasSaveTarget = saveTarget;
    if (!viewport.ok) addNotice(viewport.error.message);
  }

  function restoreAutosave(): void {
    const recovered = recoveredRecord;
    if (recovered === null) return;
    let decoded: ReturnType<ProjectDecoder>;
    try {
      decoded = ports.decodeProject(recovered.text);
    } catch {
      decoded = {
        ok: false,
        error: {
          code: 'InvalidJson',
          message: '自動保存のプロジェクトを解析できませんでした。',
        },
      };
    }
    if (!decoded.ok) {
      recoveredRecord = null;
      queueAutosaveClear();
      addNotice(decoded.error.message);
      return;
    }
    const capabilities = inspectPitchSpace(decoded.value.project.space);
    if (!capabilities.ok || !capabilities.value.supportsStandardKeyboard) {
      addNotice(
        capabilities.ok
          ? 'この音律は現在のキーボード表示に対応していません。'
          : capabilities.error.message,
      );
      return;
    }
    const projectBeforeRestore = editor.project;
    replaceProject(
      decoded.value.project,
      decoded.value.trackViews,
      recovered.fileName,
      false,
    );
    if (editor.project === decoded.value.project) {
      savedProject = projectBeforeRestore;
      recoveredRecord = null;
    }
  }

  function discardAutosave(): void {
    recoveredRecord = null;
    queueAutosaveClear();
  }

  function stopForReplacement(): void {
    if (gesture.status === 'active')
      applyGestureInput({ type: 'cancel', reason: 'window-blur' });
    cancelHeadScrub();
    stopAudition();
    stopPlayback(false);
    playHead = null;
    playbackPlannedUntil = 0;
  }

  function stopForFileOpen(): void {
    loading = true;
    stopForReplacement();
  }

  function startFileOpen(kind: 'project' | 'midi'): void {
    const operation = ++fileOpenOperation;
    openFileProjection = Object.freeze({
      operation,
      value:
        snapshot.scene.geometry.tonnetz === null
          ? null
          : representativeProjection(snapshot.scene.geometry.tonnetz),
    });
    pendingReplacement = null;
    pendingDroppedFile = null;
    stopForFileOpen();

    void (async () => {
      let opened: Result<OpenedFile | null, FileError>;
      try {
        opened = await ports.files.open(kind);
      } catch {
        opened = {
          ok: false,
          error: {
            code: 'ReadFailed',
            message: 'MIDI ファイルを読み込めませんでした。',
          },
        };
      }
      if (disposed || operation !== fileOpenOperation) return;
      if (!opened.ok) {
        loading = false;
        addNotice(opened.error.message);
        publishSnapshot();
        return;
      }
      if (opened.value === null) {
        loading = false;
        publishSnapshot();
        return;
      }
      applyOpenedFile(kind, opened.value, operation);
    })();
  }

  function applyOpenedFile(
    kind: 'project' | 'midi',
    file: OpenedFile,
    operation: number,
  ): void {
    if (disposed || operation !== fileOpenOperation) return;
    if (!loading) stopForFileOpen();
    pendingReplacement = null;
    pendingDroppedFile = null;
    const openedProjection =
      openFileProjection?.operation === operation
        ? openFileProjection.value
        : snapshot.scene.geometry.tonnetz === null
          ? null
          : representativeProjection(snapshot.scene.geometry.tonnetz);
    openFileProjection = null;
    const projection = kind === 'midi' ? openedProjection : null;
    if (kind === 'midi') {
      if (projection === null) {
        loading = false;
        addNotice('現在の表示設定では音高の代表座標を求められません。');
        publishSnapshot();
        return;
      }
      let idPrefix: string;
      try {
        idPrefix = `midi-${ports.nextNoteId()}`;
      } catch {
        loading = false;
        addNotice('MIDI 読み込み用の ID を作成できませんでした。');
        publishSnapshot();
        return;
      }

      let decoded: ReturnType<MidiDecoder>;
      try {
        const title = file.name.replace(/\.(mid|midi)$/i, '') || file.name;
        decoded = ports.decodeMidi(file.bytes, {
          space: editor.project.space,
          projection,
          midiReference: initial.midiReference,
          idPrefix,
          title,
        });
      } catch {
        decoded = {
          ok: false,
          error: {
            code: 'InvalidFile',
            message: 'MIDI ファイルを解析できませんでした。',
          },
        };
      }
      if (disposed || operation !== fileOpenOperation) return;
      loading = false;
      if (!decoded.ok) {
        addNotice(decoded.error.message);
        publishSnapshot();
        return;
      }

      const title = file.name.replace(/\.(mid|midi)$/i, '') || file.name;
      replaceProject(
        decoded.value.project,
        Object.freeze({}),
        title,
        false,
        '読み込んだ MIDI にトラックがありません。',
      );
      for (const diagnostic of decoded.value.diagnostics) {
        addNotice(diagnostic.message, diagnostic.severity);
      }
    } else {
      let decoded: ReturnType<ProjectDecoder>;
      try {
        decoded = ports.decodeProject(new TextDecoder().decode(file.bytes));
      } catch {
        decoded = {
          ok: false,
          error: {
            code: 'InvalidJson',
            message: 'プロジェクトの JSON を解析できませんでした。',
          },
        };
      }
      if (disposed || operation !== fileOpenOperation) return;
      loading = false;
      if (!decoded.ok) {
        addNotice(decoded.error.message);
        publishSnapshot();
        return;
      }
      const capabilities = inspectPitchSpace(decoded.value.project.space);
      if (!capabilities.ok || !capabilities.value.supportsStandardKeyboard) {
        addNotice(
          capabilities.ok
            ? 'この音律は現在のキーボード表示に対応していません。'
            : capabilities.error.message,
        );
        publishSnapshot();
        return;
      }
      replaceProject(
        decoded.value.project,
        decoded.value.trackViews,
        projectTitleFromFileName(file.name),
        true,
      );
      for (const diagnostic of decoded.value.diagnostics) {
        addNotice(diagnostic.message, diagnostic.severity);
      }
    }
    publishSnapshot();
  }

  function requestDroppedFile(name: string, bytes: Uint8Array): void {
    const match = /\.([^.]+)$/.exec(name);
    const extension = match?.[1]?.toLowerCase();
    const kind =
      extension === 'mid' || extension === 'midi'
        ? 'midi'
        : extension === 'json'
          ? 'project'
          : null;
    if (kind === null) {
      addNotice('対応していないファイル形式です。');
      return;
    }
    const file = Object.freeze({ name, bytes: new Uint8Array(bytes) });
    const transform = snapshot.scene.geometry.tonnetz;
    const projection =
      transform === null ? null : representativeProjection(transform);
    cancelHeadScrub();
    if (snapshot.dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = 'dropped-file';
      pendingDroppedFile = Object.freeze({ kind, file, projection });
      return;
    }
    const operation = ++fileOpenOperation;
    openFileProjection = Object.freeze({ operation, value: projection });
    applyOpenedFile(kind, file, operation);
  }

  function requestReplacement(action: Exclude<PendingReplacement, null>): void {
    cancelHeadScrub();
    pendingDroppedFile = null;
    openFileProjection = null;
    if (snapshot.dirty) {
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = action;
      return;
    }
    if (action === 'new') {
      fileOpenOperation += 1;
      const project = initial.createNewProject();
      replaceProject(project, Object.freeze({}), project.title, false);
      return;
    }
    startFileOpen(action === 'open-project' ? 'project' : 'midi');
  }

  function requestProjectSave(target: 'current' | 'new'): void {
    const projectAtStart = editor.project;
    const viewsAtStart = editor.session.trackViews;
    const encoded = encodeProjectSaveFile(
      projectAtStart,
      viewsAtStart,
      fileName,
      ports.encodeProject,
    );
    if (!encoded.ok) {
      addNotice(encoded.error.message);
      return;
    }
    void (async () => {
      let saved: Result<'saved' | 'cancelled', FileError>;
      try {
        saved = await ports.files.save(encoded.value, target);
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: 'プロジェクトを保存できませんでした。',
          },
        };
      }
      if (disposed) return;
      if (!saved.ok) {
        addNotice(saved.error.message);
        publishSnapshot();
        return;
      }
      if (saved.value === 'cancelled') return;
      savedProject = projectAtStart;
      hasSaveTarget = true;
      fileName = projectTitleFromFileName(encoded.value.name);
      if (editor.project === projectAtStart) {
        stopAutosaveTimer();
        queueAutosaveClear();
      }
      publishSnapshot();
    })();
  }

  function saveProject(): void {
    requestProjectSave(hasSaveTarget ? 'current' : 'new');
  }

  function saveProjectAs(): void {
    requestProjectSave('new');
  }

  function exportProjectMidi(): void {
    const projectAtStart = editor.project;
    const fileNameAtStart = fileName;
    const encoded = ports.encodeMidi(projectAtStart, {
      midiReference: initial.midiReference,
      overlap: 'truncate',
    });
    if (!encoded.ok) {
      addNotice(encoded.error.message);
      return;
    }
    for (const diagnostic of encoded.value.diagnostics) {
      if (diagnostic.severity === 'warning')
        addNotice(diagnostic.message, diagnostic.severity);
    }

    void (async () => {
      let saved: Result<'saved' | 'cancelled', FileError>;
      try {
        saved = await ports.files.save(
          {
            name: `${fileNameAtStart}.mid`,
            mimeType: 'audio/midi',
            bytes: encoded.value.bytes,
          },
          'export',
        );
      } catch {
        saved = {
          ok: false,
          error: {
            code: 'WriteFailed',
            message: 'MIDI を書き出せませんでした。',
          },
        };
      }
      if (disposed) return;
      if (!saved.ok) addNotice(saved.error.message);
      publishSnapshot();
    })();
  }

  function noteEditTargets(
    ids: readonly NoteId[],
  ): readonly NoteEditTarget[] | null {
    const notesById = new Map(
      editor.project.notes.map((note) => [note.id, note]),
    );
    const targets: NoteEditTarget[] = [];
    for (const id of ids) {
      const note = notesById.get(id);
      if (note === undefined) continue;
      const midi = pitchToMidi(
        editor.project.space,
        note.pitch,
        initial.midiReference,
      );
      if (!midi.ok) {
        addNotice(midi.error.message);
        return null;
      }
      targets.push(Object.freeze({ note, midi: midi.value }));
    }
    return Object.freeze(targets);
  }

  function beginNoteEdit(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    hit: Extract<Hit, { kind: 'note' }>,
    scene: EditorScene,
  ): void {
    const currentSelection = editor.session.selection;
    const selected = currentSelection.includes(hit.id);
    const toggle = (selection: readonly NoteId[]): readonly NoteId[] =>
      selection.includes(hit.id)
        ? selection.filter((id) => id !== hit.id)
        : [...selection, hit.id];
    let clickSelection: readonly NoteId[] | null = null;
    if (intent.modifiers.shift) {
      updateSession({ selection: toggle(currentSelection) });
      return;
    }
    if (intent.modifiers.ctrl) {
      clickSelection = toggle(currentSelection);
    } else if (!selected) {
      updateSession({ selection: [hit.id] });
    } else if (currentSelection.length > 1) {
      clickSelection = [hit.id];
    }
    if (isPlaybackLocked()) {
      if (clickSelection !== null) updateSession({ selection: clickSelection });
      return;
    }

    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      addNotice('現在の表示設定では音高の代表座標を求められません。');
      return;
    }
    const targetIds =
      intent.modifiers.ctrl && !selected
        ? [hit.id]
        : selected
          ? currentSelection
          : [hit.id];
    const orderedIds = [hit.id, ...targetIds.filter((id) => id !== hit.id)];
    const targets = noteEditTargets(orderedIds);
    if (targets === null) return;
    const grabbed = targets.find(({ note }) => note.id === hit.id);
    if (grabbed === undefined) return;
    const minDuration = makeDuration(initial.interaction.minDurationTicks);
    if (!minDuration.ok) {
      addNotice(minDuration.error.message);
      return;
    }
    const kind =
      hit.zone === 'start'
        ? 'resize-start'
        : hit.zone === 'end'
          ? 'resize-end'
          : 'move';
    const copyIds = kind === 'move' ? makeNoteIds(targets.length) : [];
    if (copyIds === null) return;
    const context: NoteEditStart = Object.freeze({
      kind,
      pointerId: intent.pointerId,
      startPoint: intent.point,
      grabbedId: hit.id,
      targets,
      copyIds: Object.freeze(copyIds),
      clickSelection,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      rowHeight: scene.geometry.pitchAxis.pixelsPerOctave / 12,
      grid: gridMap(editor.project, editor.session.grid),
      snapEnabled: editor.session.snapEnabled,
      minDuration: minDuration.value,
      dragThresholdPx: initial.interaction.dragThresholdPx,
      headAfterInsert: editor.session.headAfterInsert,
      space: editor.project.space,
      projection: representativeProjection(transform),
      velocity: grabbed.note.velocity,
    });
    const transition = reduceGesture(gesture, { type: 'begin', context });
    gesture = transition.state;
    handleAudition(transition.audition);
    startAutoScroll(intent.pointerId, intent.point, intent.modifiers);
  }

  function beginVelocityEdit(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    hit: Extract<Hit, { kind: 'velocity-stem' }>,
    scene: EditorScene,
  ): void {
    const currentSelection = editor.session.selection;
    const selected = currentSelection.includes(hit.id);
    if (!selected) updateSession({ selection: [hit.id] });
    if (isPlaybackLocked()) return;
    const ids = selected
      ? [hit.id, ...currentSelection.filter((id) => id !== hit.id)]
      : [hit.id];
    const notesById = new Map(
      editor.project.notes.map((note) => [note.id, note]),
    );
    const targets = ids.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
    const area = scene.velocity?.area;
    if (targets.length === 0 || area === undefined) return;
    const context: VelocityEditStart = Object.freeze({
      kind: 'velocity',
      pointerId: intent.pointerId,
      startPoint: intent.point,
      grabbedId: hit.id,
      targets: Object.freeze(targets),
      area,
    });
    gesture = reduceGesture(gesture, { type: 'begin', context }).state;
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
  ): void {
    if (isGestureActive()) return;
    const scene = snapshot.scene;
    const bounds = scene.geometry.layout.roll;
    const inRoll =
      intent.point.x >= bounds.x &&
      intent.point.x < bounds.x + bounds.width &&
      intent.point.y >= bounds.y &&
      intent.point.y < bounds.y + bounds.height;
    if (intent.button === 'right') {
      if (intent.area === 'ruler' && !isPlaybackLocked())
        beginLoopRange(intent.point, intent.pointerId, scene);
      if (intent.area === 'roll' && inRoll)
        beginMarquee(
          intent.point,
          intent.pointerId,
          'right',
          scene,
          intent.modifiers,
        );
      return;
    }
    if (intent.area === 'ruler' && intent.modifiers.ctrl) {
      beginTimeRange(intent.point, intent.pointerId, scene);
      return;
    }
    const hit = hitTest(scene, intent.area, intent.point);
    if (intent.area === 'velocity') {
      if (hit?.kind === 'velocity-stem') beginVelocityEdit(intent, hit, scene);
      return;
    }
    if (intent.area === 'roll' && inRoll) {
      rollPresses = Object.freeze([
        rollPresses[1],
        hit?.kind === 'note' ? hit.id : null,
      ]);
    }
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      addNotice('トネッツの表示変換を利用できないため、入力できません。');
      return;
    }
    if (
      intent.area === 'roll' &&
      inRoll &&
      intent.modifiers.ctrl &&
      (hit === null || hit.kind === 'roll-background')
    ) {
      beginMarquee(
        intent.point,
        intent.pointerId,
        'left',
        scene,
        intent.modifiers,
      );
      return;
    }
    if (hit === null) return;

    if (
      intent.area === 'keyboard' &&
      hit.kind === 'key' &&
      intent.modifiers.ctrl
    ) {
      const matching = editor.project.notes.flatMap((note) => {
        const track = trackOf(note.trackId);
        if (track === undefined || !isTrackEditable(editor.session, track))
          return [];
        const midi = pitchToMidi(
          editor.project.space,
          note.pitch,
          initial.midiReference,
        );
        return midi.ok && midi.value === hit.midi ? [note.id] : [];
      });
      updateSession({
        selection: intent.modifiers.shift
          ? [...new Set([...editor.session.selection, ...matching])]
          : matching,
      });
      return;
    }

    if (hit.kind === 'note') {
      beginNoteEdit(intent, hit, scene);
      return;
    }
    if (hit.kind === 'timeline-mark') {
      moveHead(hit.tick);
      return;
    }
    if (hit.kind === 'timeline') {
      if (isPlaybackLocked()) stopPlayback(false);
      const snap = snapPolicy('nearest');
      const transition = reduceHeadScrub(headScrub, {
        type: 'begin',
        pointerId: intent.pointerId,
        originHead: editor.session.editHead,
      });
      headScrub = transition.state;
      if (headScrub.status === 'active') {
        headScrubAxis = scene.geometry.timeAxis;
        headScrubBounds = Object.freeze({
          left: scene.geometry.layout.roll.x,
          right:
            scene.geometry.layout.roll.x + scene.geometry.layout.roll.width,
        });
        const boundedX = Math.max(
          headScrubBounds.left,
          Math.min(headScrubBounds.right, hit.x),
        );
        updateHead(xToTick(headScrubAxis, boundedX, snap));
      }
      return;
    }
    if (hit.kind === 'velocity-stem') return;

    if (isPlaybackLocked()) return;

    let pitch: LatticePitch | null;
    let anchor = editor.session.editHead;
    if (hit.kind === 'tonnetz-node') {
      pitch = {
        basisId: editor.project.space.basis.id,
        coord: hit.coord,
      };
    } else if (hit.kind === 'key') {
      pitch = pitchForMidi(scene, hit.midi);
    } else {
      pitch = pitchForMidi(scene, hit.midi);
      const snap = snapPolicy('floor', intent.modifiers.alt);
      anchor = xToTick(scene.geometry.timeAxis, hit.x, snap);
    }
    if (pitch === null) return;
    beginGesture(
      intent.point,
      intent.pointerId,
      pitch,
      anchor,
      editor.session.editTrackId,
      scene,
      intent.modifiers.alt,
    );
  }

  function beginMarquee(
    point: Point,
    pointerId: number,
    button: 'left' | 'right',
    scene: EditorScene,
    modifiers: GestureModifiers,
  ): void {
    const extent = scrollExtents(editor.session.viewport, viewportContext());
    const timeScale = scene.geometry.timeAxis.pixelsPerTick;
    const visibleBounds = scene.geometry.layout.roll;
    const bounds = extent.ok
      ? Object.freeze({
          x: visibleBounds.x - editor.session.viewport.scrollTick * timeScale,
          y: visibleBounds.y - editor.session.viewport.scrollY,
          width: extent.value.time.total * timeScale,
          height: extent.value.pitch.total,
        })
      : visibleBounds;
    const transition = reduceGesture(gesture, {
      type: 'begin',
      context: {
        kind: 'marquee',
        pointerId,
        startPoint: point,
        button,
        baseSelection: editor.session.selection,
        candidates: editableNoteRects({
          project: editor.project,
          session: editor.session,
          view: initial.view,
          midiReference: initial.midiReference,
          size,
        }),
        bounds,
        dragThresholdPx: initial.interaction.dragThresholdPx,
      },
    });
    gesture = transition.state;
    startAutoScroll(pointerId, point, modifiers);
  }

  function beginTimeRange(
    point: Point,
    pointerId: number,
    scene: EditorScene,
  ): void {
    const bounds = scene.geometry.layout.roll;
    const context: TimeRangeStart = Object.freeze({
      kind: 'time-range',
      pointerId,
      startPoint: point,
      baseSelection: editor.session.selection,
      candidates: Object.freeze(
        editor.project.notes.flatMap((note) => {
          const track = trackOf(note.trackId);
          return track !== undefined && isTrackEditable(editor.session, track)
            ? [
                Object.freeze({
                  id: note.id,
                  start: note.start,
                  end: (note.start + note.duration) as Tick,
                }),
              ]
            : [];
        }),
      ),
      bounds,
      originTick: scene.geometry.timeAxis.originTick,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      dragThresholdPx: initial.interaction.dragThresholdPx,
    });
    gesture = reduceGesture(gesture, { type: 'begin', context }).state;
  }

  function beginLoopRange(
    point: Point,
    pointerId: number,
    scene: EditorScene,
  ): void {
    const context: LoopRangeStart = Object.freeze({
      kind: 'loop-range',
      pointerId,
      startPoint: point,
      timeAxis: scene.geometry.timeAxis,
      snap: snapPolicy('nearest'),
      bounds: scene.geometry.layout.ruler,
      dragThresholdPx: initial.interaction.dragThresholdPx,
    });
    gesture = reduceGesture(gesture, { type: 'begin', context }).state;
  }

  function noteDoubleClick(point: Point): void {
    const [previous, latest] = rollPresses;
    rollPresses = Object.freeze([null, null]);
    if (isPlaybackLocked() || previous === null || previous !== latest) return;
    const hit = hitTest(snapshot.scene, 'roll', point);
    if (hit?.kind !== 'note' || hit.id !== latest) return;
    const result = commitEdit(
      editor,
      { type: 'delete-notes', ids: Object.freeze([hit.id]) },
      { selection: Object.freeze([]) },
    );
    if (result.ok) editor = result.value;
    else addNotice(result.error.message);
  }

  function seek(direction: -1 | 1): void {
    const current = editor.session.editHead;
    const grid = gridMap(editor.project, editor.session.grid);
    const next = makeTick(
      direction < 0
        ? gridLineBefore(grid, current)
        : gridLineAfter(grid, current),
    );
    if (!next.ok) {
      addNotice(next.error.message);
      return;
    }
    moveHead(next.value);
  }

  function moveHead(head: Tick): void {
    if (isPlaybackLocked()) stopPlayback(false);
    updateHead(head);
    revealHead(head);
  }

  function revealHead(head: Tick): void {
    applyViewportResult(
      pageViewportToHead(editor.session.viewport, viewportContext(), head),
    );
  }

  function selectedNotesInProjectOrder(): readonly Note[] {
    const selected = new Set(editor.session.selection);
    return editor.project.notes.filter((note) => selected.has(note.id));
  }

  function selectedNotesInSelectionOrder(): readonly Note[] {
    const notesById = new Map(
      editor.project.notes.map((note) => [note.id, note]),
    );
    return editor.session.selection.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
  }

  function noteCommandContext() {
    const minDuration = makeDuration(initial.interaction.minDurationTicks);
    if (!minDuration.ok) {
      addNotice(minDuration.error.message);
      return null;
    }
    return Object.freeze({
      grid: gridMap(editor.project, editor.session.grid),
      minDuration: minDuration.value,
      headAfterInsert: editor.session.headAfterInsert,
    });
  }

  function makeNoteIds(count: number): readonly NoteId[] | null {
    const ids: NoteId[] = [];
    try {
      for (let index = 0; index < count; index += 1) {
        const id = makeNoteId(ports.nextNoteId());
        if (!id.ok) {
          addNotice(id.error.message);
          return null;
        }
        ids.push(id.value);
      }
    } catch {
      addNotice('ノートの ID を作成できませんでした。');
      return null;
    }
    return Object.freeze(ids);
  }

  function commitNoteCommand(
    commit: ReturnType<typeof transposeNotes>,
    auditionNoteId?: NoteId,
  ): boolean {
    if (commit === null || commit.command === null) return false;
    const result = commitEdit(editor, commit.command, commit.after);
    if (!result.ok) {
      addNotice(result.error.message);
      return false;
    }
    if (result.value === editor) return false;
    editor = result.value;
    if (commit.after.editHead !== undefined)
      revealHead(editor.session.editHead);
    if (auditionNoteId !== undefined) {
      const note = editor.project.notes.find(({ id }) => id === auditionNoteId);
      if (note !== undefined) {
        handleAudition({
          type: 'start',
          pitch: note.pitch,
          velocity: note.velocity,
        });
        handleAudition({ type: 'stop', mode: 'finish' });
      }
    }
    return true;
  }

  function editSelectedNotes(
    command:
      | 'transpose-up'
      | 'transpose-down'
      | 'transpose-octave-up'
      | 'transpose-octave-down'
      | 'move-selection-left'
      | 'move-selection-right'
      | 'shorten-selection'
      | 'lengthen-selection'
      | 'quantize-selection'
      | 'split-at-head'
      | 'join-selection'
      | 'move-selection-to-edit-track',
  ): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    if (notes.length === 0) return;
    const context = noteCommandContext();
    if (context === null) return;
    if (command === 'quantize-selection') {
      commitNoteCommand(quantizeNotes(notes, context));
      return;
    }
    if (command === 'split-at-head') {
      const head = editor.session.editHead;
      const splitTargets = notes.filter(
        (note) => note.start < head && head < note.start + note.duration,
      );
      if (splitTargets.length === 0) return;
      const ids = makeNoteIds(splitTargets.length);
      if (ids === null) return;
      commitNoteCommand(splitNotesAt(notes, head, ids));
      return;
    }
    if (command === 'join-selection') {
      const targets = noteEditTargets(notes.map(({ id }) => id));
      if (targets === null) return;
      commitNoteCommand(joinNotes(targets, context));
      return;
    }
    if (command === 'move-selection-to-edit-track') {
      const editableNotes = notes.filter((note) => {
        const track = trackOf(note.trackId);
        return track !== undefined && isTrackEditable(editor.session, track);
      });
      commitNoteCommand(
        moveNotesToTrack(editableNotes, editor.session.editTrackId),
      );
      return;
    }
    if (
      command === 'move-selection-left' ||
      command === 'move-selection-right'
    ) {
      commitNoteCommand(
        shiftNotes(notes, command === 'move-selection-left' ? -1 : 1, context),
      );
      return;
    }
    if (command === 'shorten-selection' || command === 'lengthen-selection') {
      commitNoteCommand(
        resizeNoteEnds(
          notes,
          command === 'shorten-selection' ? -1 : 1,
          context,
        ),
      );
      return;
    }

    const targets = noteEditTargets(notes.map(({ id }) => id));
    if (targets === null || targets.length === 0) return;
    const transform = snapshot.scene.geometry.tonnetz;
    if (transform === null) {
      addNotice('現在の表示設定では音高の代表座標を求められません。');
      return;
    }
    const semitones =
      command === 'transpose-up'
        ? 1
        : command === 'transpose-down'
          ? -1
          : command === 'transpose-octave-up'
            ? 12
            : -12;
    const offset = pitchOffset(
      editor.project.space,
      semitones,
      representativeProjection(transform),
    );
    if (!offset.ok) {
      addNotice(offset.error.message);
      return;
    }
    commitNoteCommand(
      transposeNotes(targets, semitones, offset.value, context),
      targets[0]?.note.id,
    );
  }

  function pasteRoutes(notes: readonly Note[]): Readonly<{
    tracks: readonly TrackId[];
    missingSource: boolean;
  }> {
    let missingSource = false;
    const tracks = notes.map((note) => {
      if (!editor.session.pasteToSourceTrack) return editor.session.editTrackId;
      const source = trackOf(note.trackId);
      if (source !== undefined && !isPercussionTrack(source)) return source.id;
      if (source === undefined) missingSource = true;
      return editor.session.editTrackId;
    });
    return Object.freeze({ tracks: Object.freeze(tracks), missingSource });
  }

  function finishPaste(notes: readonly Note[]): void {
    const ids = makeNoteIds(notes.length);
    if (ids === null) return;
    const routes = pasteRoutes(notes);
    const routeById = new Map(
      notes.map((note, index) => [note, routes.tracks[index]]),
    );
    const context = noteCommandContext();
    if (context === null) return;
    const commit = pasteNotes(
      notes,
      ids,
      editor.session.editHead,
      (note) => routeById.get(note) ?? editor.session.editTrackId,
      context,
    );
    if (!commitNoteCommand(commit)) return;
    if (routes.missingSource)
      addNotice(
        'コピー元のトラックがないノートを編集対象へ貼り付けました。',
        'info',
      );
  }

  function pasteFromClipboard(): void {
    if (isPlaybackLocked() || isGestureActive() || clipboard.length === 0)
      return;
    const routes = pasteRoutes(clipboard);
    const lockedTrackIds = [...new Set(routes.tracks)].filter((id) => {
      const track = trackOf(id);
      return track !== undefined && !isTrackEditable(editor.session, track);
    });
    if (lockedTrackIds.length > 0) {
      pendingPasteUnlock = Object.freeze(lockedTrackIds);
      pendingPasteNotes = Object.freeze([...clipboard]);
      return;
    }
    finishPaste(clipboard);
  }

  function copySelection(): void {
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    clipboard = Object.freeze([...notes]);
  }

  function cutSelection(): void {
    if (isPlaybackLocked()) return;
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    clipboard = Object.freeze([...notes]);
    const result = commitEdit(
      editor,
      { type: 'delete-notes', ids: Object.freeze(notes.map(({ id }) => id)) },
      { selection: Object.freeze([]) },
    );
    if (result.ok) editor = result.value;
    else addNotice(result.error.message);
  }

  function duplicateSelection(): void {
    if (isPlaybackLocked() || isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    if (notes.length === 0) return;
    const ids = makeNoteIds(notes.length);
    if (ids === null) return;
    const context = noteCommandContext();
    if (context === null) return;
    commitNoteCommand(duplicateNotes(notes, ids, context));
  }

  function cancelSelectionOrGesture(): void {
    if (gesture.status === 'active') {
      applyGestureInput({ type: 'cancel', reason: 'escape' });
      return;
    }
    if (headScrub.status === 'active') {
      cancelHeadScrub();
      return;
    }
    if (editor.session.selection.length > 0) updateSession({ selection: [] });
  }

  function shortcut(
    command: Extract<EditorIntent, { type: 'shortcut' }>,
  ): void {
    if (headScrub.status === 'active' && command.command !== 'cancel') return;
    switch (command.command) {
      case 'save-project':
        saveProject();
        return;
      case 'save-project-as':
        saveProjectAs();
        return;
      case 'open-project':
        requestReplacement('open-project');
        return;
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
      case 'select-all':
        updateSession({
          selection: editableSelection(
            editor.project,
            editor.session,
            editor.project.notes.map(({ id }) => id),
          ),
        });
        return;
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
      case 'head-start':
        moveHead(0 as Tick);
        return;
      case 'head-end': {
        if (editor.project.notes.length === 0) return;
        const end = makeTick(lastNoteEnd(editor.project));
        if (end.ok) moveHead(end.value);
        else addNotice(end.error.message);
        return;
      }
      case 'head-previous-bar': {
        const previous = makeTick(
          barLineBefore(editor.project, editor.session.editHead),
        );
        if (previous.ok) moveHead(previous.value);
        else addNotice(previous.error.message);
        return;
      }
      case 'head-next-bar': {
        const next = makeTick(
          barLineAfter(editor.project, editor.session.editHead),
        );
        if (next.ok) moveHead(next.value);
        else addNotice(next.error.message);
        return;
      }
      case 'fit-song':
        if (isGestureActive()) return;
        applyViewportResult(
          fitViewportToSong(
            editor.session.viewport,
            viewportContext(),
            pitchRangeOfVisibleTracks(editor.project, editor.session),
          ),
        );
        return;
      case 'cancel':
        cancelSelectionOrGesture();
        return;
      case 'toggle-playback':
        togglePlayback(false);
        return;
      case 'toggle-loop':
        if (editor.session.loop !== null)
          updateSession({ loopEnabled: !editor.session.loopEnabled });
        return;
      case 'toggle-metronome':
        updateSession({ metronomeEnabled: !editor.session.metronomeEnabled });
        return;
      case 'toggle-snap':
        updateSession({ snapEnabled: !editor.session.snapEnabled });
        return;
      case 'velocity-up':
      case 'velocity-down':
      case 'velocity-up-fine':
      case 'velocity-down-fine': {
        if (isPlaybackLocked() || isGestureActive()) return;
        const delta =
          command.command === 'velocity-up'
            ? initial.interaction.velocityKeyStep
            : command.command === 'velocity-down'
              ? -initial.interaction.velocityKeyStep
              : command.command === 'velocity-up-fine'
                ? 1
                : -1;
        commitNoteCommand(
          changeNoteVelocity(selectedNotesInSelectionOrder(), delta),
        );
        return;
      }
      case 'quantize-selection':
      case 'split-at-head':
      case 'join-selection':
      case 'move-selection-to-edit-track':
        editSelectedNotes(command.command);
        return;
      case 'toggle-edit-track-mute': {
        const trackId = editor.session.editTrackId;
        updateTrackView(trackId, {
          muted: !trackViewOf(editor.session, trackId).muted,
        });
        return;
      }
      case 'toggle-edit-track-solo': {
        const trackId = editor.session.editTrackId;
        updateTrackView(trackId, {
          soloed: !trackViewOf(editor.session, trackId).soloed,
        });
        return;
      }
      case 'previous-edit-track':
        cycleEditTrack(-1);
        return;
      case 'next-edit-track':
        cycleEditTrack(1);
        return;
      case 'transpose-up':
      case 'transpose-down':
      case 'transpose-octave-up':
      case 'transpose-octave-down':
      case 'move-selection-left':
      case 'move-selection-right':
      case 'shorten-selection':
      case 'lengthen-selection':
        editSelectedNotes(command.command);
        return;
      case 'copy':
        copySelection();
        return;
      case 'cut':
        cutSelection();
        return;
      case 'paste':
        pasteFromClipboard();
        return;
      case 'duplicate':
        duplicateSelection();
        return;
    }
  }

  const unsubscribeMidi = ports.midiInput.subscribe(handleMidiInput);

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
      const previousHeadScrub = headScrub;
      const previousSize = size;
      const previousNotices = notices;
      const previousTransport = transport;
      const previousPlaybackLocked = isPlaybackLocked();
      const previousPlayHead = playHead;
      const previousPendingReplacement = pendingReplacement;
      const previousPendingRecovery = recoveredRecord?.fileName ?? null;
      const previousSavedProject = savedProject;
      const previousFileName = fileName;
      const previousLoading = loading;
      const previousClipboard = clipboard;
      const previousPendingPasteUnlock = pendingPasteUnlock;
      const previousMidiDeviceId = midiDeviceId;
      const previousMidiDevices = midiDevices;

      switch (intent.type) {
        case 'set-tempo-at-head':
          setTempoAtHead(intent.bpm);
          break;
        case 'delete-tempo-at-head':
          deleteTempoAtHead();
          break;
        case 'set-meter-at-head':
          setMeterAtHead(intent.numerator, intent.denominator);
          break;
        case 'delete-meter-at-head':
          deleteMeterAtHead();
          break;
        case 'pointer-down':
          pointerDown(intent);
          break;
        case 'select-note-at': {
          const hit = hitTest(snapshot.scene, 'roll', intent.point);
          if (
            hit?.kind === 'note' &&
            !editor.session.selection.includes(hit.id)
          )
            updateSession({ selection: [hit.id] });
          break;
        }
        case 'open-dropped-file':
          requestDroppedFile(intent.name, intent.bytes);
          break;
        case 'note-double-click':
          noteDoubleClick(intent.point);
          break;
        case 'pointer-move':
          if (headScrub.status === 'active') {
            applyHeadScrubMove(intent.pointerId, intent.point);
          } else {
            applyGestureInput({
              type: 'move',
              pointerId: intent.pointerId,
              point: intent.point,
              modifiers: intent.modifiers,
            });
          }
          break;
        case 'pointer-up':
          if (headScrub.status === 'active') {
            applyHeadScrubEnd(intent.pointerId, intent.point);
          } else {
            applyGestureInput({
              type: 'end',
              pointerId: intent.pointerId,
              point: intent.point,
              modifiers: intent.modifiers,
            });
          }
          break;
        case 'cancel-gesture':
          if (gesture.status === 'active')
            applyGestureInput({ type: 'cancel', reason: intent.reason });
          cancelHeadScrub();
          break;
        case 'app-hidden':
          if (gesture.status === 'active')
            applyGestureInput({ type: 'cancel', reason: 'window-blur' });
          cancelHeadScrub();
          clearStepInput();
          stopAudition();
          stopPlayback(false);
          break;
        case 'refresh-midi-devices':
          refreshMidiDevices();
          break;
        case 'connect-midi-device':
          connectMidiDevice(intent.deviceId);
          break;
        case 'disconnect-midi-device':
          disconnectMidiDevice();
          break;
        case 'new-project':
          requestReplacement('new');
          break;
        case 'open-project':
          requestReplacement('open-project');
          break;
        case 'save-project':
          saveProject();
          break;
        case 'save-project-as':
          saveProjectAs();
          break;
        case 'open-midi':
          requestReplacement('open-midi');
          break;
        case 'export-midi':
          exportProjectMidi();
          break;
        case 'confirm-replace': {
          const replacement = pendingReplacement;
          pendingReplacement = null;
          if (replacement === 'new') {
            fileOpenOperation += 1;
            const project = initial.createNewProject();
            replaceProject(project, Object.freeze({}), project.title, false);
          } else if (
            replacement === 'dropped-file' &&
            pendingDroppedFile !== null
          ) {
            const droppedFile = pendingDroppedFile;
            pendingDroppedFile = null;
            const operation = ++fileOpenOperation;
            openFileProjection = Object.freeze({
              operation,
              value: droppedFile.projection,
            });
            applyOpenedFile(droppedFile.kind, droppedFile.file, operation);
          } else if (replacement !== null) {
            startFileOpen(replacement === 'open-project' ? 'project' : 'midi');
          }
          break;
        }
        case 'cancel-replace':
          pendingReplacement = null;
          pendingDroppedFile = null;
          break;
        case 'restore-autosave':
          restoreAutosave();
          break;
        case 'discard-autosave':
          discardAutosave();
          break;
        case 'set-paste-to-source-track':
          updateSession({ pasteToSourceTrack: intent.value });
          break;
        case 'confirm-paste-unlock': {
          if (pendingPasteUnlock === null) break;
          const trackIds = pendingPasteUnlock;
          const notes = pendingPasteNotes;
          pendingPasteUnlock = null;
          pendingPasteNotes = null;
          updateTrackViews((views) => {
            for (const id of trackIds) {
              const track = trackOf(id);
              if (track === undefined || isPercussionTrack(track)) continue;
              views[id] = Object.freeze({
                ...trackViewOf(editor.session, id),
                locked: false,
                visible: true,
              });
            }
          });
          if (notes !== null && !isPlaybackLocked()) finishPaste(notes);
          break;
        }
        case 'cancel-paste-unlock':
          pendingPasteUnlock = null;
          pendingPasteNotes = null;
          break;
        case 'set-edit-track':
          setEditTrack(intent.trackId);
          break;
        case 'add-track':
          addTrack();
          break;
        case 'delete-track':
          deleteTrack(intent.trackId);
          break;
        case 'rename-track':
          renameTrack(intent.trackId, intent.name);
          break;
        case 'move-track':
          moveTrack(intent.trackId, intent.toIndex);
          break;
        case 'set-track-channel':
          setTrackChannel(intent.trackId, intent.channel);
          break;
        case 'set-track-view':
          updateTrackView(intent.trackId, intent.changes);
          break;
        case 'set-track-solo-exclusive': {
          const target = trackOf(intent.trackId);
          if (
            target === undefined ||
            isPercussionTrack(target) ||
            isGestureActive()
          )
            break;
          const pitchedTracks = editor.project.tracks.filter(
            (track) => !isPercussionTrack(track),
          );
          const targetView = trackViewOf(editor.session, intent.trackId);
          const isOnlySolo =
            targetView.soloed &&
            pitchedTracks.every(
              ({ id }) =>
                id === intent.trackId ||
                !trackViewOf(editor.session, id).soloed,
            );
          updateTrackViews((views) => {
            for (const track of editor.project.tracks) {
              const current = trackViewOf(editor.session, track.id);
              views[track.id] = Object.freeze({
                ...current,
                soloed: !isOnlySolo && track.id === intent.trackId,
              });
            }
          });
          break;
        }
        case 'show-only-track': {
          const target = trackOf(intent.trackId);
          if (
            target === undefined ||
            isPercussionTrack(target) ||
            isGestureActive()
          )
            break;
          updateTrackViews((views) => {
            for (const track of editor.project.tracks) {
              views[track.id] = Object.freeze({
                ...trackViewOf(editor.session, track.id),
                visible: track.id === intent.trackId,
              });
            }
          });
          updateSession({ editTrackId: intent.trackId });
          break;
        }
        case 'show-all-tracks':
          if (isGestureActive()) break;
          updateTrackViews((views) => {
            for (const track of editor.project.tracks) {
              views[track.id] = Object.freeze({
                ...trackViewOf(editor.session, track.id),
                visible: true,
              });
            }
          });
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
        case 'set-follow-playback':
          updateSession({ followPlayback: intent.value });
          break;
        case 'set-velocity-lane-visible':
          setVelocityLaneVisible(intent.value);
          break;
        case 'set-grid':
          if (!isValidGridSpec(intent.value)) {
            addNotice('スナップ間隔の設定が無効です。');
          } else {
            updateSession({ grid: Object.freeze({ ...intent.value }) });
          }
          break;
        case 'zoom-time':
          if (isGestureActive()) break;
          applyViewportResult(
            zoomTime(
              editor.session.viewport,
              viewportContext(),
              intent.factor,
              intent.anchorX,
            ),
          );
          break;
        case 'zoom-pitch':
          if (isGestureActive()) break;
          applyViewportResult(
            zoomPitch(
              editor.session.viewport,
              viewportContext(),
              intent.factor,
              intent.anchorY,
            ),
          );
          break;
        case 'scroll-pitch':
          if (isGestureActive()) break;
          applyViewportResult(
            scrollPitch(
              editor.session.viewport,
              viewportContext(),
              intent.deltaY,
            ),
          );
          break;
        case 'scroll-time':
          if (isGestureActive()) break;
          applyViewportResult(
            scrollTime(
              editor.session.viewport,
              viewportContext(),
              intent.deltaX,
            ),
          );
          break;
        case 'scroll-to':
          if (isGestureActive()) break;
          applyViewportResult(
            scrollToRatio(
              editor.session.viewport,
              viewportContext(),
              intent.axis,
              intent.ratio,
            ),
          );
          break;
        case 'pan-tonnetz':
          if (isGestureActive()) break;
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
        case 'dismiss-all-notices':
          if (notices.length > 0) notices = Object.freeze([]);
          break;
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
        previousHeadScrub,
        previousSize,
        previousNotices,
        previousTransport,
        previousPlaybackLocked,
        previousPlayHead,
        previousPendingReplacement,
        previousPendingRecovery,
        previousSavedProject,
        previousFileName,
        previousLoading,
        previousClipboard,
        previousPendingPasteUnlock,
        previousMidiDeviceId,
        previousMidiDevices,
      );
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      midiConnectionOperation += 1;
      midiRefreshOperation += 1;
      fileOpenOperation += 1;
      loading = false;
      pendingReplacement = null;
      stopAutosaveTimer();
      if (gesture.status === 'active')
        applyGestureInput({ type: 'cancel', reason: 'window-blur' });
      cancelHeadScrub();
      clearStepInput();
      stopAudition();
      stopPlayback();
      ports.audio.stopAll(ports.audio.now());
      ports.audio.dispose();
      unsubscribeMidi();
      ports.midiInput.disconnect();
      clearPlaybackTimers();
      listeners.clear();
    },
  };
}
