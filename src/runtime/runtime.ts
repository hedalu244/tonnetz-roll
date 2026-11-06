import {
  canRedo,
  canUndo,
  clampViewport,
  createEditorState,
  editorAreaLayout,
  fitViewportToSong,
  panTonnetz,
  pitchScrollForCenter,
  editableSelection,
  isTrackShown,
  trackRows,
  scrollToRatio,
  scrollPitch,
  scrollTime,
  zoomPitch,
  zoomTime,
} from '../application/editor';
import type {
  EditorSession,
  EditorState,
  TrackView,
} from '../application/editor';
import { buildViewGeometry, createSceneBuilder } from '../application/scene';
import type { EditorScene, SceneSize } from '../application/scene';
import {
  gestureLoopRange,
  gestureHead,
  gestureSelection,
  gestureVelocities,
  emptyStepInputState,
} from '../application/interaction';
import { isPercussionTrack } from '../core/model';
import type {
  AppSnapshot,
  EditorController,
  EditorIntent,
  GestureInput,
  GestureState,
  HeadScrubState,
  Notice,
  StepInputState,
} from '../application/interaction';
import type { Note, NoteId, Project, TrackId } from '../core/model';
import type { TimeAxis } from '../core/geometry';
import {
  gridMap,
  gridRoundsToTicks,
  isValidGridSpec,
  meterAt,
  scaleAt,
  tempoAt,
} from '../core/timeline';
import { pitchToMidi } from '../core/pitch';
import type { MidiDeviceInfo } from '../ports';
import { createAudition } from './audition';
import { createAutosave } from './autosave';
import type {
  EditorInitialState,
  EditorPorts,
  EditorRuntimeContext,
} from './context';
export type { EditorInitialState, EditorPorts } from './context';
import { createPlayback } from './playback';
import { createProjectFile } from './project-file';
import { createSettings } from './settings';
import { createTimeMap } from './time-map';
import { createTracks } from './tracks';
import { createHead } from './head';
import { createStepInput } from './step-input';
import { createInputMemory, resetInputMemory } from './input-memory';
import { createNoteCommands } from './note-commands';
import { createPointer } from './pointer';
import { createTrackPointer } from './track-pointer';
import { gestureOverlapPreviews } from './note-overlap';

const IDLE_GESTURE: GestureState = Object.freeze({ status: 'idle' });
const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });
type FollowResumeRule = 'operation' | 'stop' | 'manual';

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
  let disposed = false;
  let followSuspension: FollowResumeRule | null = null;
  let followSuspendedDuringDispatch = false;
  let clipboard: readonly Note[] = Object.freeze([]);
  let pendingPasteUnlock: readonly TrackId[] | null = null;
  let pendingPasteNotes: readonly Note[] | null = null;
  let contextMenu: AppSnapshot['contextMenu'] = null;
  let stepInput: StepInputState = emptyStepInputState();
  const inputMemory = createInputMemory();
  let midiDevices: readonly MidiDeviceInfo[] = Object.freeze([]);
  let midiDeviceId: string | null = null;
  let midiRefreshOperation = 0;
  let midiConnectionOperation = 0;
  const listeners = new Set<() => void>();
  let snapshot: AppSnapshot;
  const buildFrameScene = createSceneBuilder();
  let playbackIsPlaying = () => false;
  let stepInputActions: ReturnType<typeof createStepInput> | null = null;
  let trackPointerActions: ReturnType<typeof createTrackPointer> | null = null;
  const state = {
    get gesture() {
      return gesture;
    },
    set gesture(value: GestureState) {
      gesture = value;
    },
    get headScrub() {
      return headScrub;
    },
    set headScrub(value: HeadScrubState) {
      headScrub = value;
    },
    get headScrubAxis() {
      return headScrubAxis;
    },
    set headScrubAxis(value: TimeAxis | null) {
      headScrubAxis = value;
    },
    get headScrubBounds() {
      return headScrubBounds;
    },
    set headScrubBounds(
      value: Readonly<{ left: number; right: number }> | null,
    ) {
      headScrubBounds = value;
    },
    get clipboard() {
      return clipboard;
    },
    set clipboard(value: readonly Note[]) {
      clipboard = value;
    },
    get pendingPasteUnlock() {
      return pendingPasteUnlock;
    },
    set pendingPasteUnlock(value: readonly TrackId[] | null) {
      pendingPasteUnlock = value;
    },
    get pendingPasteNotes() {
      return pendingPasteNotes;
    },
    set pendingPasteNotes(value: readonly Note[] | null) {
      pendingPasteNotes = value;
    },
    get stepInput() {
      return stepInput;
    },
    set stepInput(value: StepInputState) {
      stepInput = value;
    },
    inputMemory,
    get midiDevices() {
      return midiDevices;
    },
    set midiDevices(value: readonly MidiDeviceInfo[]) {
      midiDevices = value;
    },
    get midiDeviceId() {
      return midiDeviceId;
    },
    set midiDeviceId(value: string | null) {
      midiDeviceId = value;
    },
    get midiRefreshOperation() {
      return midiRefreshOperation;
    },
    set midiRefreshOperation(value: number) {
      midiRefreshOperation = value;
    },
    get midiConnectionOperation() {
      return midiConnectionOperation;
    },
    set midiConnectionOperation(value: number) {
      midiConnectionOperation = value;
    },
  };
  const context: EditorRuntimeContext = {
    state,
    initial,
    ports,
    get editor() {
      return editor;
    },
    set editor(value) {
      editor = value;
    },
    get size() {
      return size;
    },
    set size(value) {
      size = value;
    },
    get disposed() {
      return disposed;
    },
    set disposed(value) {
      disposed = value;
    },
    get savedProject() {
      return savedProject;
    },
    set savedProject(value) {
      savedProject = value;
    },
    get fileName() {
      return fileName;
    },
    set fileName(value) {
      fileName = value;
    },
    get recoveredRecord() {
      return recoveredRecord;
    },
    set recoveredRecord(value) {
      recoveredRecord = value;
    },
    addNotice,
    publishSnapshot,
    updateSession,
    isPlaying: () => playbackIsPlaying(),
    isGestureActive,
    isFollowPlaybackSuspended: () => followSuspension !== null,
    suspendFollowPlayback,
  };
  const settings = createSettings(context);
  const autosave = createAutosave(context);
  const audition = createAudition(context);
  const { handleAudition, stopAudition } = audition;
  const headActions = createHead(context, {
    viewportContext,
    applyViewportResult,
  });
  const playback = createPlayback(context, {
    pagePlaybackHead(head): void {
      headActions.pagePlaybackHead(head);
    },
    onPlaybackStopped(): void {
      if (followSuspension === 'stop') followSuspension = null;
    },
  });
  playbackIsPlaying = playback.isPlaying;
  const timeMap = createTimeMap(context);
  const tracks = createTracks(context, playback);
  const projectFile = createProjectFile(context, {
    getSnapshot: () => snapshot,
    cancelHeadScrub(): void {
      headActions.cancelHeadScrub();
    },
    stopForReplacement,
    centeredScrollY,
    autosave,
  });
  const noteCommands = createNoteCommands(context, {
    head: headActions,
    tracks,
    makeSnapshot: () => snapshot,
    handleAudition,
    mouse: () => settings.mouse,
    cancelGesture(): void {
      if (gesture.status === 'active')
        applyGestureInput({ type: 'cancel', reason: 'escape' });
    },
  });
  const pointerActions = createPointer(context, {
    head: headActions,
    notes: noteCommands,
    tracks,
    getSnapshot: () => snapshot,
    makeScene,
    handleAudition,
    viewportContext,
    mouse: () => settings.mouse,
    openContextMenu(point, targetId): void {
      contextMenu = Object.freeze({
        point: Object.freeze({ ...point }),
        targetId,
      });
    },
    runShortcut(command): void {
      shortcut({ type: 'shortcut', command });
    },
  });
  trackPointerActions = createTrackPointer({
    context,
    tracks,
    mouse: () => settings.mouse,
    runShortcut(command): void {
      shortcut({ type: 'shortcut', command });
    },
  });
  stepInputActions = createStepInput(context, {
    getSnapshot: () => snapshot,
    makeNoteIds: noteCommands.makeNoteIds,
    commitNoteCommand: noteCommands.commitNoteCommand,
    handleAudition,
  });

  function midiInputSnapshot() {
    return (
      stepInputActions?.midiInputSnapshot() ??
      Object.freeze({
        status:
          midiDeviceId === null ? ('off' as const) : ('connected' as const),
        devices: midiDevices,
        deviceId: midiDeviceId,
      })
    );
  }

  function isPlaying(): boolean {
    return playback.isPlaying();
  }

  function suspendFollowPlayback(): void {
    if (
      followSuspension !== null ||
      !isPlaying() ||
      !editor.session.followPlayback
    )
      return;
    followSuspension = settings.mouse.navigation.followResume;
    followSuspendedDuringDispatch = true;
  }

  function isGestureActive(): boolean {
    return (
      gesture.status === 'active' ||
      headScrub.status === 'active' ||
      pointerActions.isNavigationActive() ||
      (trackPointerActions !== null && trackPointerActions.trackDrag() !== null)
    );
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
      settings.mouse.editing,
      size,
      initial.midiReference,
    );
    const stepPreviews =
      stepInputActions?.previews(stepInput, geometry.tonnetz) ?? [];
    const overlapPreview = gestureOverlapPreviews(
      editor.project,
      gesture,
      pointerActions.gestureOverlapPolicy(),
    );
    return buildFrameScene({
      project: editor.project,
      timelineDefaults: initial.timelineDefaults,
      appearance: settings.appearance,
      session,
      previews: Object.freeze([...overlapPreview.previews, ...stepPreviews]),
      hiddenNoteIds: overlapPreview.hiddenNoteIds,
      velocityPreview: gestureVelocities(gesture),
      marquee: pointerActions.marquee(),
      displayHead:
        playback.getPlayHead() ?? movingHead ?? editor.session.editHead,
      playHead: playback.getPlayHead(),
      view: initial.view,
      noteEditing: settings.mouse.editing,
      midiReference: initial.midiReference,
      size,
    });
  }

  function makeSnapshot(): AppSnapshot {
    const grid = gridMap(
      editor.project,
      editor.session.grid,
      initial.timelineDefaults,
    );
    const headTempo = tempoAt(
      editor.project,
      editor.session.editHead,
      initial.timelineDefaults,
    );
    const headMeter = meterAt(
      editor.project,
      editor.session.editHead,
      initial.timelineDefaults,
    );
    const headScaleResult = scaleAt(
      editor.project,
      editor.session.editHead,
      initial.timelineDefaults,
    );
    const headTempoPoint = editor.project.tempoMap.some(
      (point) => point.at === editor.session.editHead,
    );
    const headMeterPoint = editor.project.meterMap.some(
      (point) => point.at === editor.session.editHead,
    );
    const headScalePoint = editor.project.scaleMap.some(
      (point) => point.at === editor.session.editHead,
    );
    const hasTempoChange = editor.project.tempoMap.some(
      (point) => point.at <= editor.session.editHead,
    );
    const hasMeterChange = editor.project.meterMap.some(
      (point) => point.at <= editor.session.editHead,
    );
    const hasScaleChange = editor.project.scaleMap.some(
      (point) => point.at <= editor.session.editHead,
    );
    return Object.freeze({
      editor,
      scene: makeScene(),
      appearance: settings.appearance,
      keymap: settings.keymap,
      mouse: settings.mouse,
      contextMenu,
      trackRows: trackRows(
        editor.project,
        editor.session,
        settings.appearance.theme,
      ),
      gridRounded: gridRoundsToTicks(grid),
      gestureActive: isGestureActive(),
      trackDrag: trackPointerActions?.trackDrag() ?? null,
      renamingTrackId: trackPointerActions?.renamingTrackId() ?? null,
      playing: isPlaying(),
      followPlayback: !editor.session.followPlayback
        ? 'off'
        : followSuspension === null
          ? 'on'
          : 'suspended',
      canUndo: canUndo(editor),
      canRedo: canRedo(editor),
      pendingReplace: projectFile.comparisonState().pendingReplacement !== null,
      pendingRecovery: context.recoveredRecord?.fileName ?? null,
      dirty: editor.project !== context.savedProject,
      fileName: context.fileName,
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
      loading: projectFile.loading,
      notices,
      midiInput: midiInputSnapshot(),
      headTempo: Object.freeze({
        bpm: 60_000_000 / headTempo.microsecondsPerQuarter,
        hasPoint: headTempoPoint,
        isChangePoint: hasTempoChange,
      }),
      headMeter: Object.freeze({
        numerator: headMeter.numerator,
        denominator: headMeter.denominator,
        hasPoint: headMeterPoint,
        isChangePoint: hasMeterChange,
      }),
      headScale: Object.freeze({
        scale: headScaleResult.ok
          ? headScaleResult.value
          : initial.timelineDefaults.scale,
        hasPoint: headScalePoint,
        isChangePoint: hasScaleChange,
      }),
    });
  }

  snapshot = makeSnapshot();

  function publishIfChanged(
    previousEditor: EditorState,
    previousAppearance: AppSnapshot['appearance'],
    previousKeymap: AppSnapshot['keymap'],
    previousMouse: AppSnapshot['mouse'],
    previousContextMenu: AppSnapshot['contextMenu'],
    previousGesture: GestureState,
    previousHeadScrub: HeadScrubState,
    previousNavigationActive: boolean,
    previousTrackDrag: AppSnapshot['trackDrag'],
    previousRenamingTrackId: AppSnapshot['renamingTrackId'],
    previousSize: SceneSize,
    previousNotices: readonly Notice[],
    previousPlayback: ReturnType<typeof playback.comparisonState>,
    previousFollowSuspension: FollowResumeRule | null,
    previousProjectFile: ReturnType<typeof projectFile.comparisonState>,
    previousClipboard: readonly Note[],
    previousPendingPasteUnlock: readonly TrackId[] | null,
    previousMidiDeviceId: string | null,
    previousMidiDevices: readonly MidiDeviceInfo[],
  ): void {
    autosave.onProjectChanged(previousEditor.project, editor.project);
    const currentPlayback = playback.comparisonState();
    const currentProjectFile = projectFile.comparisonState();
    if (
      previousEditor === editor &&
      previousAppearance === settings.appearance &&
      previousKeymap === settings.keymap &&
      previousMouse === settings.mouse &&
      previousContextMenu === contextMenu &&
      previousGesture === gesture &&
      previousHeadScrub === headScrub &&
      previousNavigationActive === pointerActions.isNavigationActive() &&
      previousTrackDrag?.trackId ===
        trackPointerActions?.trackDrag()?.trackId &&
      previousTrackDrag?.toIndex ===
        trackPointerActions?.trackDrag()?.toIndex &&
      previousRenamingTrackId === trackPointerActions?.renamingTrackId() &&
      sameSize(previousSize, size) &&
      previousNotices === notices &&
      previousPlayback.transport === currentPlayback.transport &&
      previousPlayback.playing === currentPlayback.playing &&
      previousPlayback.playHead === currentPlayback.playHead &&
      previousFollowSuspension === followSuspension &&
      previousProjectFile.pendingReplacement ===
        currentProjectFile.pendingReplacement &&
      previousProjectFile.pendingRecovery ===
        currentProjectFile.pendingRecovery &&
      previousProjectFile.savedProject === currentProjectFile.savedProject &&
      previousProjectFile.fileName === currentProjectFile.fileName &&
      previousProjectFile.loading === currentProjectFile.loading &&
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
    playback.syncTransport();
    autosave.onSnapshotPublished();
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

  function clearStepInput(): void {
    if (stepInputActions !== null) stepInputActions.clearStepInput();
    else {
      stepInput = emptyStepInputState();
      handleAudition({ type: 'stop', mode: 'cut' });
    }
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

    settings.updatePreferences(previousSession, session);
  }

  function viewportContext() {
    return {
      project: editor.project,
      timelineDefaults: initial.timelineDefaults,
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

  function applyGestureInput(
    input: Extract<GestureInput, { type: 'cancel' }>,
  ): void {
    pointerActions.applyGestureInput(input);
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

  function stopForReplacement(): void {
    followSuspension = null;
    if (gesture.status === 'active')
      applyGestureInput({ type: 'cancel', reason: 'window-blur' });
    pointerActions.clearPress();
    trackPointerActions?.stopForReplacement();
    contextMenu = null;
    cancelHeadScrub();
    stopAudition();
    playback.stopForReplacement();
    resetInputMemory(inputMemory);
  }

  function requestDroppedFile(name: string, bytes: Uint8Array): void {
    projectFile.requestDroppedFile(name, bytes);
  }

  function requestReplacement(
    action: 'new' | 'open-project' | 'open-midi',
  ): void {
    projectFile.requestReplacement(action);
  }

  function saveProject(): void {
    projectFile.saveProject();
  }

  function saveProjectAs(): void {
    projectFile.saveProjectAs();
  }

  function exportProjectMidi(): void {
    projectFile.exportProjectMidi();
  }

  function cancelHeadScrub(): void {
    headActions.cancelHeadScrub();
  }

  function shortcut(intent: Extract<EditorIntent, { type: 'shortcut' }>): void {
    const command = intent.command;
    if (command === 'cancel') trackPointerActions?.clear();
    if (headActions.isScrubbing() && command !== 'cancel') return;
    if (headActions.handleShortcut(command)) {
      if (command === 'cancel') pointerActions.clearPress();
      return;
    }
    if (tracks.handleShortcut(command)) return;
    if (noteCommands.handleShortcut(intent)) {
      if (command === 'cancel') pointerActions.clearPress();
      return;
    }
    if (command === 'cancel') pointerActions.clearPress();

    switch (command) {
      case 'save-project':
        saveProject();
        return;
      case 'save-project-as':
        saveProjectAs();
        return;
      case 'open-project':
        requestReplacement('open-project');
        return;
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
      case 'toggle-playback':
        playback.togglePlayback(false);
        return;
      case 'toggle-loop':
        updateSession({ loopEnabled: !editor.session.loopEnabled });
        return;
      case 'toggle-metronome':
        updateSession({ metronomeEnabled: !editor.session.metronomeEnabled });
        playback.updateMetronome(editor.session.metronomeEnabled);
        return;
      case 'toggle-snap':
        updateSession({ snapEnabled: !editor.session.snapEnabled });
        return;
      default:
        return;
    }
  }

  const unsubscribeMidi = ports.midiInput.subscribe((event) =>
    stepInputActions?.handleMidiInput(event),
  );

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
      const wasGestureActive = isGestureActive();
      followSuspendedDuringDispatch = false;
      const previousEditor = editor;
      const previousAppearance = settings.appearance;
      const previousKeymap = settings.keymap;
      const previousMouse = settings.mouse;
      const previousContextMenu = contextMenu;
      const previousGesture = gesture;
      const previousHeadScrub = headScrub;
      const previousNavigationActive = pointerActions.isNavigationActive();
      const previousTrackDrag = trackPointerActions?.trackDrag() ?? null;
      const previousRenamingTrackId =
        trackPointerActions?.renamingTrackId() ?? null;
      const previousSize = size;
      const previousNotices = notices;
      const previousPlayback = playback.comparisonState();
      const previousFollowSuspension = followSuspension;
      const previousProjectFile = projectFile.comparisonState();
      const previousClipboard = clipboard;
      const previousPendingPasteUnlock = pendingPasteUnlock;
      const previousMidiDeviceId = midiDeviceId;
      const previousMidiDevices = midiDevices;

      if (
        intent.type === 'zoom-time' ||
        intent.type === 'zoom-pitch' ||
        intent.type === 'scroll-to' ||
        intent.type === 'scroll-time' ||
        intent.type === 'scroll-pitch' ||
        intent.type === 'pan-tonnetz' ||
        (intent.type === 'shortcut' && intent.command === 'fit-song')
      )
        suspendFollowPlayback();

      switch (intent.type) {
        case 'update-appearance':
          settings.updateAppearance(intent.patch);
          break;
        case 'update-keymap':
          settings.updateKeymap(intent.patch);
          break;
        case 'update-mouse':
          settings.updateMouse(intent.patch);
          break;
        case 'set-tempo-at-head':
        case 'delete-tempo-at-head':
        case 'set-meter-at-head':
        case 'delete-meter-at-head':
        case 'add-tempo-point-at-head':
        case 'add-meter-point-at-head':
        case 'set-scale-at-head':
        case 'delete-scale-at-head':
        case 'add-scale-point-at-head':
          timeMap.handleIntent(intent);
          break;
        case 'pointer-down':
          pointerActions.handleIntent(intent);
          break;
        case 'pointer-wheel':
          pointerActions.handleIntent(intent);
          break;
        case 'pointer-click-count':
          pointerActions.handleIntent(intent);
          break;
        case 'track-pointer-down':
        case 'track-pointer-move':
        case 'track-pointer-up':
        case 'track-pointer-cancel':
        case 'track-click-count':
          trackPointerActions?.handleIntent(intent);
          break;
        case 'close-context-menu':
          contextMenu = null;
          break;
        case 'open-dropped-file':
          requestDroppedFile(intent.name, intent.bytes);
          break;
        case 'pointer-move':
          headActions.handleIntent(intent);
          pointerActions.handleIntent(intent);
          break;
        case 'pointer-up':
          headActions.handleIntent(intent);
          pointerActions.handleIntent(intent);
          break;
        case 'pointer-modifiers':
          pointerActions.handleIntent(intent);
          break;
        case 'cancel-gesture':
          pointerActions.handleIntent(intent);
          trackPointerActions?.clear();
          headActions.handleIntent(intent);
          contextMenu = null;
          break;
        case 'app-hidden':
          pointerActions.handleIntent(intent);
          trackPointerActions?.clear();
          headActions.handleIntent(intent);
          contextMenu = null;
          clearStepInput();
          stopAudition();
          playback.stopPlayback(false);
          break;
        case 'refresh-midi-devices':
        case 'connect-midi-device':
        case 'disconnect-midi-device':
          stepInputActions?.handleIntent(intent);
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
          projectFile.confirmReplacement();
          break;
        }
        case 'cancel-replace':
          projectFile.cancelReplacement();
          break;
        case 'restore-autosave':
          autosave.restore(projectFile.replaceProject);
          break;
        case 'discard-autosave':
          autosave.discard();
          break;
        case 'set-paste-to-source-track':
        case 'confirm-paste-unlock':
        case 'cancel-paste-unlock':
          noteCommands.handleIntent(intent);
          break;
        case 'set-edit-track':
        case 'add-track':
        case 'delete-track':
        case 'move-track':
        case 'set-track-channel':
        case 'set-track-color':
        case 'set-track-view':
        case 'set-track-solo-exclusive': {
          tracks.handleIntent(intent);
          break;
        }
        case 'rename-track':
          trackPointerActions?.cancelRename(intent.trackId);
          tracks.handleIntent(intent);
          break;
        case 'cancel-track-rename':
          trackPointerActions?.handleIntent(intent);
          break;
        case 'show-only-track':
        case 'show-all-tracks':
          tracks.handleIntent(intent);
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
          if (!intent.value) followSuspension = null;
          updateSession({ followPlayback: intent.value });
          break;
        case 'resume-follow-playback':
          if (editor.session.followPlayback) followSuspension = null;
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
      const isGestureActiveAfter = isGestureActive();
      if (!wasGestureActive && isGestureActiveAfter) suspendFollowPlayback();
      if (
        followSuspension === 'operation' &&
        ((!isGestureActiveAfter && followSuspendedDuringDispatch) ||
          (wasGestureActive && !isGestureActiveAfter))
      )
        followSuspension = null;
      publishIfChanged(
        previousEditor,
        previousAppearance,
        previousKeymap,
        previousMouse,
        previousContextMenu,
        previousGesture,
        previousHeadScrub,
        previousNavigationActive,
        previousTrackDrag,
        previousRenamingTrackId,
        previousSize,
        previousNotices,
        previousPlayback,
        previousFollowSuspension,
        previousProjectFile,
        previousClipboard,
        previousPendingPasteUnlock,
        previousMidiDeviceId,
        previousMidiDevices,
      );
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      followSuspension = null;
      midiConnectionOperation += 1;
      midiRefreshOperation += 1;
      projectFile.dispose();
      autosave.dispose();
      if (gesture.status === 'active')
        applyGestureInput({ type: 'cancel', reason: 'window-blur' });
      pointerActions.clearPress();
      cancelHeadScrub();
      clearStepInput();
      stopAudition();
      playback.dispose();
      ports.audio.stopAll(ports.audio.now());
      ports.audio.dispose();
      unsubscribeMidi();
      ports.midiInput.disconnect();
      listeners.clear();
    },
  };
}
