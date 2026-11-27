import {
  canRedo,
  canUndo,
  hasTimelinePoint,
  reconcileTimelineSelection,
  timelineValueAt,
  trackRows,
  visibleTimelineLanes,
} from '../application/editor';
import type { EditorState } from '../application/editor';
import { buildViewGeometry, createSceneBuilder } from '../application/scene';
import type { EditorScene, SceneSize } from '../application/scene';
import {
  gestureHead,
  gestureLoopRange,
  gestureSelection,
  gestureTimelineMaps,
  gestureTimelineSelection,
  gestureVelocities,
} from '../application/interaction';
import type {
  AppSnapshot,
  GestureState,
  Notice,
  SoundFontSnapshot,
  TimelineEditorSnapshot,
} from '../application/interaction';
import type { Note, TrackId } from '../core/model';
import type { SoundOutput } from '../application/config';
import type { MidiDeviceInfo } from '../ports';
import type { EditorRuntimeContext } from './context';
import type { TimelineEditorTarget } from './state';
import type { FollowResumeRule } from './follow';
import type { createAutosave } from './autosave';
import type { createClipboard } from './clipboard';
import type { createHead } from './head';
import type { createPlayback } from './playback';
import type { createPointer } from './pointer';
import type { createProjectFile } from './project-file';
import type { createRecording } from './recording';
import type { createSettings } from './settings';
import type { createAudition } from './audition';
import type { createStepInput } from './step-input';
import type { createMidiOutput } from './midi-output';
import type { createSoundFont } from './soundfont';
import type { createTrackPointer } from './track-pointer';
import { sameSize } from './viewport-commands';
import { gestureOverlapPreviews } from './note-overlap';

export type RuntimeChangeCheckpoint = Readonly<{
  editor: EditorState;
  appearance: AppSnapshot['appearance'];
  layoutPreferences: AppSnapshot['layoutPreferences'];
  keymap: AppSnapshot['keymap'];
  mouse: AppSnapshot['mouse'];
  tonnetzShape: AppSnapshot['tonnetzShape'];
  tonnetzDisplay: AppSnapshot['tonnetzDisplay'];
  tonnetzDeformation: AppSnapshot['tonnetzDeformation'];
  sound: AppSnapshot['sound'];
  contextMenu: AppSnapshot['contextMenu'];
  timelineEditor: TimelineEditorTarget | null;
  gesture: GestureState;
  headScrub: ReturnType<ReturnType<typeof createHead>['headScrubState']>;
  navigationActive: boolean;
  trackDrag: AppSnapshot['trackDrag'];
  renamingTrackId: AppSnapshot['renamingTrackId'];
  size: SceneSize;
  notices: readonly Notice[];
  playback: ReturnType<ReturnType<typeof createPlayback>['comparisonState']>;
  followSuspension: FollowResumeRule | null;
  projectFile: ReturnType<
    ReturnType<typeof createProjectFile>['comparisonState']
  >;
  clipboard: readonly Note[];
  pendingPasteUnlock: readonly TrackId[] | null;
  midiDeviceId: string | null;
  midiDevices: readonly MidiDeviceInfo[];
  midiOutputDeviceId: string | null;
  midiOutputDevices: readonly MidiDeviceInfo[];
  recording: boolean;
  soundFont: SoundFontSnapshot;
}>;

type SnapshotDependencies = Readonly<{
  context: EditorRuntimeContext;
  settings: ReturnType<typeof createSettings>;
  autosave: Pick<
    ReturnType<typeof createAutosave>,
    'onProjectChanged' | 'onSnapshotPublished'
  >;
  playback: ReturnType<typeof createPlayback>;
  projectFile: ReturnType<typeof createProjectFile>;
  clipboard: ReturnType<typeof createClipboard>;
  pointer: ReturnType<typeof createPointer>;
  head: ReturnType<typeof createHead>;
  trackPointer: ReturnType<typeof createTrackPointer>;
  stepInput: ReturnType<typeof createStepInput>;
  midiOutput: ReturnType<typeof createMidiOutput>;
  soundFont: ReturnType<typeof createSoundFont>;
  audition: ReturnType<typeof createAudition>;
  soundDestination(): SoundOutput;
  recording: ReturnType<typeof createRecording>;
  followSuspension(): FollowResumeRule | null;
  notices(): readonly Notice[];
  listeners: ReadonlySet<() => void>;
}>;

function timelineEditorSnapshot(
  project: EditorState['project'],
  target: TimelineEditorTarget,
  defaults: EditorRuntimeContext['initial']['timelineDefaults'],
): TimelineEditorSnapshot {
  return Object.freeze({
    mode: target.mode,
    at: target.at,
    value: timelineValueAt(project, target.lane, target.at, defaults),
  });
}

export function createSnapshotBuilder(dependencies: SnapshotDependencies) {
  const { context } = dependencies;
  const { initial, state } = context;
  const buildFrameScene = createSceneBuilder();
  let trackRowsDependencies: Readonly<{
    tracks: EditorState['project']['tracks'];
    trackViews: EditorState['session']['trackViews'];
    editTrackId: EditorState['session']['editTrackId'];
  }> | null = null;
  let snapshotTrackRows: ReturnType<typeof trackRows> = Object.freeze([]);
  let snapshot: AppSnapshot;
  let reconciledTimelineState: Readonly<{
    project: EditorState['project'];
    timelineSelection: EditorState['session']['timelineSelection'];
    layoutPreferences: AppSnapshot['layoutPreferences'];
    timelineEditor: TimelineEditorTarget | null;
  }> | null = null;

  function reconcileTimelineState(): void {
    const project = state.editor.project;
    const timelineSelection = state.editor.session.timelineSelection;
    const layoutPreferences = dependencies.settings.layoutPreferences;
    const timelineEditor = state.timelineEditor;
    if (
      reconciledTimelineState !== null &&
      reconciledTimelineState.project === project &&
      reconciledTimelineState.timelineSelection === timelineSelection &&
      reconciledTimelineState.layoutPreferences === layoutPreferences &&
      reconciledTimelineState.timelineEditor === timelineEditor
    )
      return;

    const visibleLanes = visibleTimelineLanes(layoutPreferences);
    const reconciled = reconcileTimelineSelection(
      state.editor.session,
      project,
      visibleLanes,
    );
    if (reconciled !== state.editor.session)
      state.editor = Object.freeze({ ...state.editor, session: reconciled });

    if (
      timelineEditor !== null &&
      (!visibleLanes.includes(timelineEditor.lane) ||
        (timelineEditor.mode === 'edit' &&
          !hasTimelinePoint(project, timelineEditor.lane, timelineEditor.at)))
    )
      state.timelineEditor = null;

    reconciledTimelineState = Object.freeze({
      project: state.editor.project,
      timelineSelection: state.editor.session.timelineSelection,
      layoutPreferences: dependencies.settings.layoutPreferences,
      timelineEditor: state.timelineEditor,
    });
  }

  function rowsForSnapshot(): ReturnType<typeof trackRows> {
    const { project, session } = state.editor;
    const previous = trackRowsDependencies;
    if (
      previous === null ||
      previous.tracks !== project.tracks ||
      previous.trackViews !== session.trackViews ||
      previous.editTrackId !== session.editTrackId
    ) {
      trackRowsDependencies = Object.freeze({
        tracks: project.tracks,
        trackViews: session.trackViews,
        editTrackId: session.editTrackId,
      });
      snapshotTrackRows = trackRows(project, session);
    }
    return snapshotTrackRows;
  }

  function makeScene(): EditorScene {
    const movingHead = gestureHead(state.gesture);
    const selection = gestureSelection(state.gesture);
    const timelineSelection = gestureTimelineSelection(state.gesture);
    const gestureLoop = gestureLoopRange(state.gesture);
    const loopGestureActive =
      state.gesture.status === 'active' && state.gesture.kind === 'loop-range';
    const session = {
      ...state.editor.session,
      loop: loopGestureActive ? gestureLoop : state.editor.session.loop,
      loopEnabled: loopGestureActive
        ? gestureLoop !== null
        : state.editor.session.loopEnabled,
      ...(movingHead === null ? {} : { editHead: movingHead }),
      ...(selection === null ? {} : { selection }),
      ...(timelineSelection === null ? {} : { timelineSelection }),
    };
    const layoutPreferences = dependencies.settings.layoutPreferences;
    const geometry = buildViewGeometry({
      project: state.editor.project,
      session,
      view: dependencies.settings.viewConfig,
      tonnetzShape: dependencies.settings.resolvedTonnetzShape,
      noteEditing: dependencies.settings.mouse.editing,
      size: state.size,
      layoutPreferences,
      pitchSystem: dependencies.settings.pitchSystem,
    });
    const stepPreviews = dependencies.stepInput.previews(
      dependencies.stepInput.stepInputState(),
      geometry.tonnetz,
    );
    const recordingPreviews = dependencies.recording.previews();
    const overlapPreview = gestureOverlapPreviews(
      state.editor.project,
      state.gesture,
      dependencies.pointer.gestureOverlapPolicy(),
    );
    return buildFrameScene({
      project: state.editor.project,
      timelineMaps: gestureTimelineMaps(state.gesture),
      timelineDefaults: initial.timelineDefaults,
      timelineEditor: state.timelineEditor,
      appearance: dependencies.settings.appearance,
      session,
      previews: Object.freeze([
        ...overlapPreview.previews,
        ...stepPreviews,
        ...recordingPreviews,
      ]),
      hiddenNoteIds: overlapPreview.hiddenNoteIds,
      velocityPreview: gestureVelocities(state.gesture),
      marquee: dependencies.pointer.marquee(),
      displayHead:
        dependencies.playback.getPlayHead() ??
        movingHead ??
        state.editor.session.editHead,
      playHead: dependencies.playback.getPlayHead(),
      view: dependencies.settings.viewConfig,
      tonnetzShape: dependencies.settings.resolvedTonnetzShape,
      tonnetzDisplay: dependencies.settings.tonnetzDisplay,
      noteEditing: dependencies.settings.mouse.editing,
      pitchSystem: dependencies.settings.pitchSystem,
      size: state.size,
      layoutPreferences,
      layoutAnchor: dependencies.settings.layoutAnchor,
    });
  }

  function makeSnapshot(): AppSnapshot {
    const timelineEditor =
      state.timelineEditor === null
        ? null
        : timelineEditorSnapshot(
            state.editor.project,
            state.timelineEditor,
            initial.timelineDefaults,
          );
    const pendingPasteUnlock = dependencies.clipboard.pendingPasteUnlock();
    return Object.freeze({
      editor: state.editor,
      scene: makeScene(),
      appearance: dependencies.settings.appearance,
      keymap: dependencies.settings.keymap,
      mouse: dependencies.settings.mouse,
      tonnetzShape: dependencies.settings.tonnetzShape,
      tonnetzDisplay: dependencies.settings.tonnetzDisplay,
      tonnetzDeformation: dependencies.settings.tonnetzDeformation,
      sound: dependencies.settings.sound,
      soundDestination: dependencies.soundDestination(),
      layoutPreferences: dependencies.settings.layoutPreferences,
      contextMenu: state.contextMenu,
      timelineEditor,
      trackRows: rowsForSnapshot(),
      gestureActive: context.isGestureActive(),
      trackDrag: dependencies.trackPointer.trackDrag(),
      renamingTrackId: dependencies.trackPointer.renamingTrackId(),
      playing: dependencies.playback.isPlaying(),
      recording: dependencies.recording.isRecording(),
      followPlayback: !state.editor.session.followPlayback
        ? 'off'
        : dependencies.followSuspension() === null
          ? 'on'
          : 'suspended',
      canUndo: !dependencies.recording.isRecording() && canUndo(state.editor),
      canRedo: !dependencies.recording.isRecording() && canRedo(state.editor),
      pendingReplace:
        dependencies.projectFile.comparisonState().pendingReplacement !== null,
      dirty: state.editor.project !== state.savedProject,
      fileName: state.fileName,
      canPaste: dependencies.clipboard.canPaste(),
      pendingPasteUnlock:
        pendingPasteUnlock === null
          ? null
          : Object.freeze(
              pendingPasteUnlock.map(
                (id) =>
                  state.editor.project.tracks.find((track) => track.id === id)
                    ?.name ?? id,
              ),
            ),
      loading: dependencies.projectFile.loading,
      notices: dependencies.notices(),
      midiInput: dependencies.stepInput.midiInputSnapshot(),
      midiOutput: dependencies.midiOutput.midiOutputSnapshot(),
      soundFont: dependencies.soundFont.snapshot(),
    });
  }

  function captureRuntimeCheckpoint(): RuntimeChangeCheckpoint {
    const midi = dependencies.stepInput.midiState();
    const midiOutput = dependencies.midiOutput.midiState();
    return Object.freeze({
      editor: state.editor,
      appearance: dependencies.settings.appearance,
      layoutPreferences: dependencies.settings.layoutPreferences,
      keymap: dependencies.settings.keymap,
      mouse: dependencies.settings.mouse,
      tonnetzShape: dependencies.settings.tonnetzShape,
      tonnetzDisplay: dependencies.settings.tonnetzDisplay,
      tonnetzDeformation: dependencies.settings.tonnetzDeformation,
      sound: dependencies.settings.sound,
      contextMenu: state.contextMenu,
      timelineEditor: state.timelineEditor,
      gesture: state.gesture,
      headScrub: dependencies.head.headScrubState(),
      navigationActive: dependencies.pointer.isNavigationActive(),
      trackDrag: dependencies.trackPointer.trackDrag(),
      renamingTrackId: dependencies.trackPointer.renamingTrackId(),
      size: state.size,
      notices: dependencies.notices(),
      playback: dependencies.playback.comparisonState(),
      followSuspension: dependencies.followSuspension(),
      projectFile: dependencies.projectFile.comparisonState(),
      clipboard: dependencies.clipboard.clipboardNotes(),
      pendingPasteUnlock: dependencies.clipboard.pendingPasteUnlock(),
      midiDeviceId: midi.deviceId,
      midiDevices: midi.devices,
      midiOutputDeviceId: midiOutput.deviceId,
      midiOutputDevices: midiOutput.devices,
      recording: dependencies.recording.isRecording(),
      soundFont: dependencies.soundFont.snapshot(),
    });
  }

  function publishIfChanged(previous: RuntimeChangeCheckpoint): void {
    reconcileTimelineState();
    dependencies.autosave.onProjectChanged(
      previous.editor.project,
      state.editor.project,
    );
    const currentPlayback = dependencies.playback.comparisonState();
    const currentProjectFile = dependencies.projectFile.comparisonState();
    const soundFont = dependencies.soundFont.snapshot();
    if (
      previous.editor === state.editor &&
      previous.appearance === dependencies.settings.appearance &&
      previous.layoutPreferences === dependencies.settings.layoutPreferences &&
      previous.keymap === dependencies.settings.keymap &&
      previous.mouse === dependencies.settings.mouse &&
      previous.tonnetzShape === dependencies.settings.tonnetzShape &&
      previous.tonnetzDisplay === dependencies.settings.tonnetzDisplay &&
      previous.tonnetzDeformation ===
        dependencies.settings.tonnetzDeformation &&
      previous.sound === dependencies.settings.sound &&
      previous.contextMenu === state.contextMenu &&
      previous.timelineEditor === state.timelineEditor &&
      previous.gesture === state.gesture &&
      previous.headScrub === dependencies.head.headScrubState() &&
      previous.navigationActive === dependencies.pointer.isNavigationActive() &&
      previous.trackDrag?.trackId ===
        dependencies.trackPointer.trackDrag()?.trackId &&
      previous.trackDrag?.toIndex ===
        dependencies.trackPointer.trackDrag()?.toIndex &&
      previous.renamingTrackId ===
        dependencies.trackPointer.renamingTrackId() &&
      sameSize(previous.size, state.size) &&
      previous.notices === dependencies.notices() &&
      previous.playback.phase === currentPlayback.phase &&
      previous.playback.playHead === currentPlayback.playHead &&
      previous.followSuspension === dependencies.followSuspension() &&
      previous.projectFile.pendingReplacement ===
        currentProjectFile.pendingReplacement &&
      previous.projectFile.savedProject === currentProjectFile.savedProject &&
      previous.projectFile.fileName === currentProjectFile.fileName &&
      previous.projectFile.loading === currentProjectFile.loading &&
      previous.clipboard === dependencies.clipboard.clipboardNotes() &&
      previous.pendingPasteUnlock ===
        dependencies.clipboard.pendingPasteUnlock() &&
      previous.midiDeviceId === dependencies.stepInput.midiState().deviceId &&
      previous.midiDevices === dependencies.stepInput.midiState().devices &&
      previous.midiOutputDeviceId ===
        dependencies.midiOutput.midiState().deviceId &&
      previous.midiOutputDevices ===
        dependencies.midiOutput.midiState().devices &&
      previous.recording === dependencies.recording.isRecording() &&
      previous.soundFont.status === soundFont.status &&
      previous.soundFont.name === soundFont.name &&
      previous.soundFont.error === soundFont.error
    )
      return;
    publishSnapshot();
  }

  function publishSnapshot(): void {
    if (state.disposed) return;
    dependencies.playback.syncTransport();
    dependencies.audition.syncDestination();
    dependencies.autosave.onSnapshotPublished();
    snapshot = makeSnapshot();
    for (const listener of [...dependencies.listeners]) {
      if (dependencies.listeners.has(listener)) listener();
    }
  }

  snapshot = makeSnapshot();

  return Object.freeze({
    getSnapshot: () => snapshot,
    makeScene,
    captureRuntimeCheckpoint,
    publishIfChanged,
    publishSnapshot,
  });
}
