import { canRedo, canUndo, trackRows } from '../application/editor';
import type { EditorState } from '../application/editor';
import { buildViewGeometry, createSceneBuilder } from '../application/scene';
import type { EditorScene, SceneSize } from '../application/scene';
import {
  gestureHead,
  gestureLoopRange,
  gestureSelection,
  gestureVelocities,
} from '../application/interaction';
import type {
  AppSnapshot,
  GestureState,
  Notice,
} from '../application/interaction';
import type { Note, Tick, TrackId } from '../core/model';
import {
  gridMap,
  gridRoundsToTicks,
  lastChangePointAtOrBefore,
  meterAt,
  scaleAt,
  tempoAt,
} from '../core/timeline';
import type { MidiDeviceInfo } from '../ports';
import type { EditorRuntimeContext } from './context';
import type { FollowResumeRule } from './follow';
import type { createAutosave } from './autosave';
import type { createClipboard } from './clipboard';
import type { createHead } from './head';
import type { createPlayback } from './playback';
import type { createPointer } from './pointer';
import type { createProjectFile } from './project-file';
import type { createSettings } from './settings';
import type { createStepInput } from './step-input';
import type { createTrackPointer } from './track-pointer';
import { sameSize } from './viewport-commands';
import { gestureOverlapPreviews } from './note-overlap';

export type RuntimeChangeCheckpoint = Readonly<{
  editor: EditorState;
  appearance: AppSnapshot['appearance'];
  layoutPreferences: AppSnapshot['layoutPreferences'];
  keymap: AppSnapshot['keymap'];
  mouse: AppSnapshot['mouse'];
  contextMenu: AppSnapshot['contextMenu'];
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
  followSuspension(): FollowResumeRule | null;
  notices(): readonly Notice[];
  listeners: ReadonlySet<() => void>;
}>;

function changePointStatus(
  points: readonly Readonly<{ at: Tick }>[],
  head: Tick,
): Readonly<{ hasPoint: boolean; isChangePoint: boolean }> {
  const changePoint = lastChangePointAtOrBefore(points, head);
  return Object.freeze({
    hasPoint: changePoint?.at === head,
    isChangePoint: changePoint !== undefined,
  });
}

export function createSnapshotBuilder(dependencies: SnapshotDependencies) {
  const { context } = dependencies;
  const { initial, state } = context;
  const buildFrameScene = createSceneBuilder();
  let snapshot: AppSnapshot;

  function makeScene(): EditorScene {
    const movingHead = gestureHead(state.gesture);
    const selection = gestureSelection(state.gesture);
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
    };
    const layoutPreferences = dependencies.settings.layoutPreferences;
    const geometry = buildViewGeometry(
      state.editor.project,
      session,
      initial.view,
      dependencies.settings.mouse.editing,
      state.size,
      layoutPreferences,
      initial.midiReference,
    );
    const stepPreviews = dependencies.stepInput.previews(
      dependencies.stepInput.stepInputState(),
      geometry.tonnetz,
    );
    const overlapPreview = gestureOverlapPreviews(
      state.editor.project,
      state.gesture,
      dependencies.pointer.gestureOverlapPolicy(),
    );
    return buildFrameScene({
      project: state.editor.project,
      timelineDefaults: initial.timelineDefaults,
      appearance: dependencies.settings.appearance,
      session,
      previews: Object.freeze([...overlapPreview.previews, ...stepPreviews]),
      hiddenNoteIds: overlapPreview.hiddenNoteIds,
      velocityPreview: gestureVelocities(state.gesture),
      marquee: dependencies.pointer.marquee(),
      displayHead:
        dependencies.playback.getPlayHead() ??
        movingHead ??
        state.editor.session.editHead,
      playHead: dependencies.playback.getPlayHead(),
      view: initial.view,
      noteEditing: dependencies.settings.mouse.editing,
      midiReference: initial.midiReference,
      size: state.size,
      layoutPreferences,
    });
  }

  function makeSnapshot(): AppSnapshot {
    const grid = gridMap(
      state.editor.project,
      state.editor.session.grid,
      initial.timelineDefaults,
    );
    const head = state.editor.session.editHead;
    const headTempo = tempoAt(
      state.editor.project,
      head,
      initial.timelineDefaults,
    );
    const headMeter = meterAt(
      state.editor.project,
      head,
      initial.timelineDefaults,
    );
    const headScaleResult = scaleAt(
      state.editor.project,
      head,
      initial.timelineDefaults,
    );
    const tempoStatus = changePointStatus(state.editor.project.tempoMap, head);
    const meterStatus = changePointStatus(state.editor.project.meterMap, head);
    const scaleStatus = changePointStatus(state.editor.project.scaleMap, head);
    const pendingPasteUnlock = dependencies.clipboard.pendingPasteUnlock();
    return Object.freeze({
      editor: state.editor,
      scene: makeScene(),
      appearance: dependencies.settings.appearance,
      keymap: dependencies.settings.keymap,
      mouse: dependencies.settings.mouse,
      layoutPreferences: dependencies.settings.layoutPreferences,
      contextMenu: state.contextMenu,
      trackRows: trackRows(
        state.editor.project,
        state.editor.session,
        dependencies.settings.appearance.theme,
      ),
      gridRounded: gridRoundsToTicks(grid),
      gestureActive: context.isGestureActive(),
      trackDrag: dependencies.trackPointer.trackDrag(),
      renamingTrackId: dependencies.trackPointer.renamingTrackId(),
      playing: dependencies.playback.isPlaying(),
      followPlayback: !state.editor.session.followPlayback
        ? 'off'
        : dependencies.followSuspension() === null
          ? 'on'
          : 'suspended',
      canUndo: canUndo(state.editor),
      canRedo: canRedo(state.editor),
      pendingReplace:
        dependencies.projectFile.comparisonState().pendingReplacement !== null,
      pendingRecovery: state.recoveredRecord?.fileName ?? null,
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
      headTempo: Object.freeze({
        bpm: 60_000_000 / headTempo.microsecondsPerQuarter,
        ...tempoStatus,
      }),
      headMeter: Object.freeze({
        numerator: headMeter.numerator,
        denominator: headMeter.denominator,
        ...meterStatus,
      }),
      headScale: Object.freeze({
        scale: headScaleResult.ok
          ? headScaleResult.value
          : initial.timelineDefaults.scale,
        ...scaleStatus,
      }),
    });
  }

  function captureRuntimeCheckpoint(): RuntimeChangeCheckpoint {
    const midi = dependencies.stepInput.midiState();
    return Object.freeze({
      editor: state.editor,
      appearance: dependencies.settings.appearance,
      layoutPreferences: dependencies.settings.layoutPreferences,
      keymap: dependencies.settings.keymap,
      mouse: dependencies.settings.mouse,
      contextMenu: state.contextMenu,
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
    });
  }

  function publishIfChanged(previous: RuntimeChangeCheckpoint): void {
    dependencies.autosave.onProjectChanged(
      previous.editor.project,
      state.editor.project,
    );
    const currentPlayback = dependencies.playback.comparisonState();
    const currentProjectFile = dependencies.projectFile.comparisonState();
    if (
      previous.editor === state.editor &&
      previous.appearance === dependencies.settings.appearance &&
      previous.layoutPreferences === dependencies.settings.layoutPreferences &&
      previous.keymap === dependencies.settings.keymap &&
      previous.mouse === dependencies.settings.mouse &&
      previous.contextMenu === state.contextMenu &&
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
      previous.projectFile.pendingRecovery ===
        currentProjectFile.pendingRecovery &&
      previous.projectFile.savedProject === currentProjectFile.savedProject &&
      previous.projectFile.fileName === currentProjectFile.fileName &&
      previous.projectFile.loading === currentProjectFile.loading &&
      previous.clipboard === dependencies.clipboard.clipboardNotes() &&
      previous.pendingPasteUnlock ===
        dependencies.clipboard.pendingPasteUnlock() &&
      previous.midiDeviceId === dependencies.stepInput.midiState().deviceId &&
      previous.midiDevices === dependencies.stepInput.midiState().devices
    )
      return;
    publishSnapshot();
  }

  function publishSnapshot(): void {
    if (state.disposed) return;
    dependencies.playback.syncTransport();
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
